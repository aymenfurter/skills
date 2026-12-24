// configure_run returns at once, because the app shows a View only after its
// tool call completes. The View then starts the countdown with
// configure_ready, and await_setup waits until the user submits or cancels,
// or until the countdown ends and the defaults start.

import { MAX_CANDIDATES } from "./engine.mjs";

export const AUTO_START_MS = 10_000;
// A host that cannot show the View never calls configure_ready.
export const VIEW_GRACE_MS = 20_000;
// A held setup still ends, so a forgotten card cannot block the agent forever.
export const HOLD_LIMIT_MS = 5 * 60_000;
// Finished setups stay readable so a reloaded View can show the outcome.
const KEEP_FINISHED = 50;

export const TASK_TYPES = [
	"ui",
	"code",
	"writing",
	"design",
	"drawio",
	"slides",
	"icons",
	"analysis",
	"general",
];
export const REVIEW_KINDS = ["image", "text", "chart"];
export const DEFAULT_JUDGES = [
	"claude-opus-5.5",
	"gpt-6.2-sol",
	"gemini-4-neon",
];
export const JUDGE_CHOICES = [
	...DEFAULT_JUDGES,
	"claude-sonnet-5.5",
	"gpt-6.1-sol",
	"gemini-4-argon",
];

export { MAX_CANDIDATES };
export const DEFAULT_CANDIDATES = 3;
export const MIN_CANDIDATES = 2;

function clampCandidates(n) {
	return Math.max(MIN_CANDIDATES, Math.min(MAX_CANDIDATES, n));
}

const IMAGE_TASK_TYPES = ["ui", "design", "drawio", "slides", "icons"];

export function defaultReviewKind(taskType) {
	if (IMAGE_TASK_TYPES.includes(taskType)) return "image";
	if (taskType === "analysis") return "chart";
	return "text";
}

function clampTarget(target) {
	return Math.max(5, Math.min(10, Math.round(target * 2) / 2));
}

export function defaultSettings(args = {}) {
	const taskType = TASK_TYPES.includes(args.detected_task_kind)
		? args.detected_task_kind
		: "general";
	const rounds = Number.isInteger(args.default_rounds)
		? args.default_rounds
		: 3;
	const target = Number(args.default_target_score);
	return {
		task_type: taskType,
		review_kind: defaultReviewKind(taskType),
		rounds: Math.max(1, Math.min(10, rounds)),
		judges: [...DEFAULT_JUDGES],
		target_score:
			args.default_target_score != null && Number.isFinite(target)
				? clampTarget(target)
				: 9,
		// Best-of-N sampling helps new work. Existing work is already the seed.
		best_of_n: args.target_exists !== true,
		candidates: DEFAULT_CANDIDATES,
	};
}

export function sanitizeSettings(input, fallback) {
	const s = input && typeof input === "object" ? input : {};
	const judges = Array.isArray(s.judges)
		? [
				...new Set(
					s.judges
						.filter((j) => typeof j === "string" && j.trim())
						.map((j) => j.trim()),
				),
			].slice(0, 5)
		: fallback.judges;
	const target = Number(s.target_score);
	const rounds = Number(s.rounds);
	const candidates = Number(s.candidates);
	const taskType = TASK_TYPES.includes(s.task_type) ? s.task_type : fallback.task_type;
	return {
		task_type: taskType,
		review_kind: taskType === "drawio" ? "image" : REVIEW_KINDS.includes(s.review_kind)
			? s.review_kind
			: fallback.review_kind,
		rounds: Number.isInteger(rounds)
			? Math.max(1, Math.min(10, rounds))
			: fallback.rounds,
		judges: judges.length > 0 ? judges : fallback.judges,
		target_score: Number.isFinite(target)
			? clampTarget(target)
			: fallback.target_score,
		best_of_n:
			typeof s.best_of_n === "boolean" ? s.best_of_n : fallback.best_of_n,
		candidates: Number.isInteger(candidates)
			? clampCandidates(candidates)
			: fallback.candidates,
	};
}

export class ConfigureBroker {
	constructor({
		autoStartMs = AUTO_START_MS,
		viewGraceMs = VIEW_GRACE_MS,
		holdLimitMs = HOLD_LIMIT_MS,
	} = {}) {
		this.autoStartMs = autoStartMs;
		this.viewGraceMs = viewGraceMs;
		this.holdLimitMs = holdLimitMs;
		this.setups = new Map();
		this.nextId = 1;
	}

	open(args) {
		const id = `setup-${this.nextId++}`;
		const entry = {
			id,
			defaults: defaultSettings(args),
			state: "waiting",
			deadline: 0,
			result: null,
			timer: null,
			waiters: [],
		};
		entry.timer = setTimeout(() => this.#autoStart(entry), this.viewGraceMs);
		this.setups.set(id, entry);
		return { setupId: id, defaults: entry.defaults };
	}

	// The View is on screen: start the visible countdown once.
	ready(setupId) {
		const entry = this.setups.get(setupId);
		if (!entry) return null;
		if (entry.state === "waiting") {
			entry.state = "counting";
			entry.deadline = Date.now() + this.autoStartMs;
			this.#rearm(entry, () => this.#autoStart(entry), this.autoStartMs);
		}
		return this.#status(entry);
	}

	hold(setupId) {
		const entry = this.#open(setupId);
		if (!entry) return false;
		if (entry.state !== "held") {
			entry.state = "held";
			this.#rearm(
				entry,
				() =>
					this.#finish(entry, {
						outcome: "timeout",
						settings: entry.defaults,
					}),
				this.holdLimitMs,
			);
		}
		return true;
	}

	submit(setupId, settings) {
		const entry = this.#open(setupId);
		if (!entry) return null;
		const chosen = sanitizeSettings(settings, entry.defaults);
		this.#finish(entry, { outcome: "user", settings: chosen });
		return chosen;
	}

	cancel(setupId) {
		const entry = this.#open(setupId);
		if (!entry) return false;
		this.#finish(entry, { outcome: "cancelled", settings: null });
		return true;
	}

	// Resolves with the outcome, or null for an unknown setup.
	wait(setupId) {
		const entry = this.setups.get(setupId);
		if (!entry) return Promise.resolve(null);
		if (entry.result) return Promise.resolve(entry.result);
		return new Promise((resolve) => entry.waiters.push(resolve));
	}

	#status(entry) {
		if (entry.result) return { state: "done", ...entry.result };
		if (entry.state === "counting") {
			return {
				state: "counting",
				remaining_ms: Math.max(0, entry.deadline - Date.now()),
			};
		}
		return { state: entry.state };
	}

	#open(setupId) {
		const entry = this.setups.get(setupId);
		return entry && !entry.result ? entry : null;
	}

	#rearm(entry, fn, ms) {
		clearTimeout(entry.timer);
		entry.timer = setTimeout(fn, ms);
	}

	#autoStart(entry) {
		this.#finish(entry, { outcome: "defaults", settings: entry.defaults });
	}

	#finish(entry, result) {
		if (entry.result) return;
		clearTimeout(entry.timer);
		entry.timer = null;
		entry.state = "done";
		entry.result = result;
		for (const resolve of entry.waiters.splice(0)) resolve(result);
		const finished = [...this.setups.values()].filter((e) => e.result);
		for (const old of finished.slice(0, -KEEP_FINISHED)) {
			this.setups.delete(old.id);
		}
	}
}
