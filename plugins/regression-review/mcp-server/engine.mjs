// Scoring and state for a differential regression review. The model reports
// risks and outcomes. The engine calculates levels, residuals and the verdict,
// so the numbers in the View always follow the same rules.

import { randomBytes } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const SEVERITIES = ["critical", "high", "medium", "low"];
export const LIKELIHOODS = ["likely", "possible", "remote"];
export const CLASSIFICATIONS = [
	"pass",
	"expected_difference",
	"expected_absent",
	"inconclusive",
	"blocked",
	"not_tested",
	"regression",
];
export const SENSITIVITIES = ["proven", "unproven", "not_applicable"];
export const TRACK_CELLS = 12;

const SEVERITY_POINTS = { critical: 4, high: 3, medium: 2, low: 1 };
const LIKELIHOOD_POINTS = { likely: 3, possible: 2, remote: 1 };
const CONCLUSIVE = new Set([
	"pass",
	"expected_difference",
	"expected_absent",
	"regression",
]);
const PASS_LIKE = new Set(["pass", "expected_difference", "expected_absent"]);
const MAX_RISKS = 100;
const MAX_TEXT = 400;
const KEEP_REVIEWS = 20;

function text(value, max = MAX_TEXT) {
	return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function pick(value, allowed, field) {
	const v = typeof value === "string" ? value.trim().toLowerCase() : "";
	if (!allowed.includes(v)) {
		throw new Error(`${field} must be one of: ${allowed.join(", ")}.`);
	}
	return v;
}

export function riskScore(severity, likelihood, historyBump = false) {
	const s = SEVERITY_POINTS[severity];
	const p = Math.min(3, LIKELIHOOD_POINTS[likelihood] + (historyBump ? 1 : 0));
	return s * p;
}

export function levelFor(score) {
	if (score >= 10) return "SEVERE";
	if (score >= 7) return "ELEVATED";
	if (score >= 4) return "MODERATE";
	return "LOW";
}

export function residualFor(preScore, classification, sensitivity) {
	if (classification === "regression") return null;
	if (!PASS_LIKE.has(classification)) return preScore;
	const factor = sensitivity === "proven" ? 4 : 2;
	return Math.ceil(preScore / factor);
}

// Destination of the FROM -> TO transition, with the tone the View uses.
export function transitionFor(risk) {
	const from = levelFor(risk.score);
	const r = risk.result;
	if (!r) return { from, to: from, tone: toneForLevel(from) };
	if (r.classification === "regression") {
		return {
			from,
			to: `CONFIRMED ${risk.severity.toUpperCase()}`,
			tone: "finding",
		};
	}
	const to = levelFor(r.residual);
	if (r.classification === "pass") return { from, to, tone: "pass" };
	if (PASS_LIKE.has(r.classification)) return { from, to, tone: "expected" };
	return { from, to, tone: toneForLevel(to) };
}

export function toneForLevel(level) {
	return level.toLowerCase();
}

export function summarize(review) {
	let before = 0;
	let after = 0;
	let findings = 0;
	let critHighTotal = 0;
	let critHighConclusive = 0;
	const unresolved = [];
	for (const risk of review.risks) {
		const r = risk.result;
		const classification = r ? r.classification : "not_tested";
		const severe = risk.severity === "critical" || risk.severity === "high";
		if (severe) critHighTotal++;
		if (CONCLUSIVE.has(classification)) {
			if (severe) critHighConclusive++;
		} else {
			unresolved.push(risk.id);
		}
		if (classification === "regression") {
			findings++;
			continue;
		}
		before += risk.score;
		after += r ? r.residual : risk.score;
	}
	const reduction = before > 0 ? Math.round(((before - after) / before) * 100) : 0;
	let verdict = "LIKELY OK";
	if (findings > 0) verdict = "NEEDS WORK";
	else if (unresolved.length === 0) verdict = "LGTM";
	return {
		openRiskReduction: reduction,
		findings,
		critHighConclusive,
		critHighTotal,
		unresolved,
		verdict,
	};
}

function normalizeRisk(input, index, seen) {
	if (!input || typeof input !== "object") {
		throw new Error(`risks[${index}] must be an object.`);
	}
	const id = text(input.id, 12) || `R${index + 1}`;
	if (seen.has(id)) throw new Error(`Duplicate risk id ${id}.`);
	seen.add(id);
	const label = text(input.label, 160);
	if (!label) throw new Error(`Risk ${id} needs a user-visible label.`);
	const severity = pick(input.severity, SEVERITIES, `Risk ${id} severity`);
	const likelihood = pick(input.likelihood, LIKELIHOODS, `Risk ${id} likelihood`);
	const historyBump = input.history_bump === true;
	return {
		id,
		label,
		severity,
		likelihood,
		historyBump,
		area: text(input.area, 160),
		hypothesis: text(input.hypothesis),
		score: riskScore(severity, likelihood, historyBump),
		status: "queued",
		result: null,
	};
}

function normalizeResult(input, risk) {
	const classification = pick(
		input.classification,
		CLASSIFICATIONS,
		`Risk ${risk.id} classification`,
	);
	const sensitivity = input.sensitivity
		? pick(input.sensitivity, SENSITIVITIES, `Risk ${risk.id} sensitivity`)
		: "not_applicable";
	const prRuns = Array.isArray(input.pr_runs)
		? input.pr_runs.slice(0, 2).map((v) => text(v, 120))
		: [];
	return {
		classification,
		sensitivity,
		base: text(input.base, 120),
		prRuns,
		reason: text(input.reason),
		residual: residualFor(risk.score, classification, sensitivity),
	};
}

export class ReviewEngine {
	// With a stateDir, each review is also kept on disk, so a card in a
	// reopened chat still finds its review after the server restarts.
	constructor({ stateDir } = {}) {
		this.reviews = new Map();
		this.stateDir = stateDir || null;
	}

	createReview(args = {}) {
		const list = Array.isArray(args.risks) ? args.risks : [];
		if (list.length === 0) throw new Error("Give at least one risk.");
		if (list.length > MAX_RISKS) {
			throw new Error(`Give at most ${MAX_RISKS} risks.`);
		}
		const seen = new Set();
		const risks = list
			.map((r, i) => normalizeRisk(r, i, seen))
			// Bar length = score, sort order = test order.
			.sort((a, b) => b.score - a.score);
		const review = {
			reviewId: `review-${Date.now().toString(36)}-${randomBytes(3).toString("hex")}`,
			title: text(args.title, 120) || "Regression review",
			base: text(args.base, 80),
			head: text(args.head, 80),
			phase: "plan",
			risks,
			summary: null,
		};
		this.reviews.set(review.reviewId, review);
		this.#trim();
		this.#save(review);
		return review;
	}

	updateRisks(args = {}) {
		const review = this.#get(args.review_id);
		if (review.phase === "result") {
			throw new Error("This review is finished. Start a new review_plan.");
		}
		const updates = Array.isArray(args.updates) ? args.updates : [];
		if (updates.length === 0) throw new Error("Give at least one update.");
		for (const u of updates) {
			const risk = review.risks.find((r) => r.id === text(u?.id, 12));
			if (!risk) throw new Error(`Unknown risk id ${String(u?.id)}.`);
			if (u.classification) {
				risk.result = normalizeResult(u, risk);
				risk.status = "done";
			} else {
				risk.status = "running";
			}
		}
		review.phase = "running";
		this.#save(review);
		return review;
	}

	finishReview(args = {}) {
		const review = this.#get(args.review_id);
		for (const risk of review.risks) {
			if (!risk.result) {
				risk.result = normalizeResult(
					{
						classification: "not_tested",
						reason: "No result was recorded for this risk.",
					},
					risk,
				);
			}
			risk.status = "done";
		}
		review.phase = "result";
		review.summary = summarize(review);
		this.#save(review);
		return review;
	}

	getReview(reviewId) {
		return this.#get(reviewId);
	}

	#get(reviewId) {
		const review = this.reviews.get(reviewId) ?? this.#load(reviewId);
		if (!review) throw new Error("Unknown review_id. Call review_plan first.");
		return review;
	}

	#file(reviewId) {
		if (!this.stateDir || !/^review-[a-z0-9-]+$/.test(String(reviewId))) return null;
		return join(this.stateDir, `${reviewId}.json`);
	}

	#load(reviewId) {
		const file = this.#file(reviewId);
		if (!file) return null;
		try {
			const review = JSON.parse(readFileSync(file, "utf8"));
			this.reviews.set(review.reviewId, review);
			this.#trim();
			return review;
		} catch {
			return null;
		}
	}

	#save(review) {
		const file = this.#file(review.reviewId);
		if (!file) return;
		try {
			mkdirSync(this.stateDir, { recursive: true });
			writeFileSync(file, JSON.stringify(review));
			this.#pruneFiles();
		} catch {
			// Persistence is a convenience. The review still works in memory.
		}
	}

	#pruneFiles() {
		const files = readdirSync(this.stateDir)
			.filter((f) => /^review-.*\.json$/.test(f))
			.map((f) => ({ f, t: statSync(join(this.stateDir, f)).mtimeMs }))
			.sort((a, b) => b.t - a.t);
		for (const { f } of files.slice(KEEP_REVIEWS)) {
			rmSync(join(this.stateDir, f), { force: true });
		}
	}

	#trim() {
		const ids = [...this.reviews.keys()];
		for (const id of ids.slice(0, -KEEP_REVIEWS)) this.reviews.delete(id);
	}
}

// Plain text that the model can read back, without raw scores.
export function describeReview(review) {
	const lines = review.risks.map((risk) => {
		const t = transitionFor(risk);
		const state =
			review.phase === "result" ? `${t.from} -> ${t.to}` : `${t.from}`;
		return `${risk.id} ${state} ${risk.label}`;
	});
	if (review.summary) {
		const s = review.summary;
		lines.push(
			`Open risk -${s.openRiskReduction}% · ${s.findings} finding(s) · Critical/High conclusive: ${s.critHighConclusive} of ${s.critHighTotal} · Verdict ${s.verdict}`,
		);
		if (s.unresolved.length) lines.push(`Unresolved: ${s.unresolved.join(", ")}`);
	}
	return lines.join("\n");
}
