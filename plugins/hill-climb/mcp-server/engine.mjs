import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
	existsSync,
	mkdirSync,
	readFileSync,
	rmSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { dirname, extname, isAbsolute, resolve, sep } from "node:path";

export const DEFAULT_MAX_ROUNDS = 3;
export const DEFAULT_TARGET_SCORE = 9.0;
export const MIN_SCORE_IMPROVEMENT = 0.15;
// Regressions in a row before the run stops. A single regression restores the best version and retries.
export const MAX_CONSECUTIVE_REGRESSIONS = 2;
// Rounds after the first must report this many concrete changes, so each
// revision acts on the critique instead of making a small tweak.
export const MIN_ROUND_CHANGES = 3;
export const MAX_CANDIDATES = 10;
const MAX_CHECKPOINT_FILES = 64;
const MAX_CHECKPOINT_FILE_BYTES = 512 * 1024;

export const REVISION_URI_PREFIX = "hill-climb://revision/";
export const REVISION_KINDS = ["image", "text", "chart"];
const MAX_REVISION_IMAGE_BYTES = 2 * 1024 * 1024;
const MAX_REVISION_TEXT_CHARS = 64 * 1024;
const MAX_REVISION_CHART_POINTS = 200;
const IMAGE_MIME_TYPES = {
	".png": "image/png",
	".jpg": "image/jpeg",
	".jpeg": "image/jpeg",
	".webp": "image/webp",
	".gif": "image/gif",
};

const IGNORED_PREFIXES = [
	".git/",
	"node_modules/",
	"dist/",
	"target/",
];

export function clampScore(score) {
	const num = Number(score);
	if (!Number.isFinite(num)) return 0;
	const clamped = Math.max(0, Math.min(10, num));
	return Math.round(clamped * 10) / 10;
}

export function computeMedian(scores) {
	const valid = scores
		.filter((s) => typeof s === "number" && Number.isFinite(s))
		.sort((a, b) => a - b);
	if (valid.length === 0) return null;
	const mid = Math.floor(valid.length / 2);
	const median =
		valid.length % 2 === 1 ? valid[mid] : (valid[mid - 1] + valid[mid]) / 2;
	return Math.round(median * 10) / 10;
}

function isIgnoredPath(relPath) {
	const normalized = relPath.replaceAll("\\", "/").replace(/^\.\//, "");
	return IGNORED_PREFIXES.some(
		(prefix) =>
			normalized === prefix.slice(0, -1) || normalized.startsWith(prefix),
	);
}

function safeJoin(root, relPath) {
	const absRoot = resolve(root);
	const full = resolve(absRoot, relPath);
	if (full !== absRoot && !full.startsWith(absRoot + sep)) {
		return null;
	}
	return full;
}

export function listDirtyWorkspacePaths(workspacePath) {
	if (!workspacePath || !existsSync(workspacePath)) return null;
	try {
		const output = execFileSync("git", ["status", "--porcelain=v1", "-uall"], {
			cwd: workspacePath,
			encoding: "utf8",
			stdio: ["ignore", "pipe", "ignore"],
		});
		const paths = [];
		for (const rawLine of output.split(/\r?\n/)) {
			if (rawLine.length < 4) continue;
			let rel = rawLine.slice(3).trim();
			if (rel.includes(" -> ")) {
				rel = rel.split(" -> ").pop().trim();
			}
			if (rel.startsWith('"') && rel.endsWith('"')) {
				try {
					rel = JSON.parse(rel);
				} catch {
					rel = rel.slice(1, -1);
				}
			}
			if (!rel || isAbsolute(rel) || isIgnoredPath(rel)) continue;
			paths.push(rel);
			if (paths.length >= MAX_CHECKPOINT_FILES) break;
		}
		return paths;
	} catch {
		return null;
	}
}

export function captureWorkspaceCheckpoint(workspacePath) {
	const paths = listDirtyWorkspacePaths(workspacePath);
	if (!paths) return null;
	const files = new Map();
	for (const rel of paths) {
		const full = safeJoin(workspacePath, rel);
		if (!full) continue;
		if (!existsSync(full)) {
			files.set(rel, null);
			continue;
		}
		try {
			const st = statSync(full);
			if (!st.isFile() || st.size > MAX_CHECKPOINT_FILE_BYTES) continue;
			files.set(rel, readFileSync(full));
		} catch {
			// Skip unreadable entries.
		}
	}
	return { files };
}

export function restoreWorkspaceCheckpoint(workspacePath, checkpoint) {
	if (!workspacePath || !checkpoint) return false;
	const currentDirty = listDirtyWorkspacePaths(workspacePath) ?? [];
	let restoredAny = false;

	for (const [rel, content] of checkpoint.files.entries()) {
		const full = safeJoin(workspacePath, rel);
		if (!full) continue;
		try {
			if (content === null) {
				if (existsSync(full)) {
					rmSync(full, { force: true });
					restoredAny = true;
				}
			} else {
				mkdirSync(dirname(full), { recursive: true });
				writeFileSync(full, content);
				restoredAny = true;
			}
		} catch {
			// Best-effort restore.
		}
	}

	// Remove files newly created in the regressed round that were not in the best checkpoint.
	for (const rel of currentDirty) {
		if (checkpoint.files.has(rel)) continue;
		const full = safeJoin(workspacePath, rel);
		if (!full) continue;
		try {
			const isTracked = (() => {
				try {
					execFileSync("git", ["ls-files", "--error-unmatch", "--", rel], {
						cwd: workspacePath,
						stdio: ["ignore", "ignore", "ignore"],
					});
					return true;
				} catch {
					return false;
				}
			})();
			if (isTracked) {
				execFileSync("git", ["checkout", "--", rel], {
					cwd: workspacePath,
					stdio: ["ignore", "ignore", "ignore"],
				});
				restoredAny = true;
			} else if (existsSync(full)) {
				rmSync(full, { force: true });
				restoredAny = true;
			}
		} catch {
			// Best-effort cleanup.
		}
	}

	return restoredAny;
}

// `step` is a round number, or `c<n>` for best-of-N candidate n.
export function revisionUri(runId, step) {
	return `${REVISION_URI_PREFIX}${encodeURIComponent(runId)}/${step}`;
}

function candidateStep(candidate) {
	return `c${candidate}`;
}

export function parseRevisionUri(uri) {
	if (typeof uri !== "string" || !uri.startsWith(REVISION_URI_PREFIX))
		return null;
	const [rawRunId, rawRound, ...rest] = uri
		.slice(REVISION_URI_PREFIX.length)
		.split("/");
	if (rest.length > 0 || !rawRunId) return null;
	const runId = decodeURIComponent(rawRunId);
	const candidate = /^c([1-9]\d*)$/.exec(rawRound ?? "");
	if (candidate) return { runId, candidate: Number(candidate[1]) };
	const round = Number(rawRound);
	if (!Number.isInteger(round) || round < 1) return null;
	return { runId, round };
}

function trimmedString(value, limit) {
	if (typeof value !== "string") return null;
	const trimmed = value.trim();
	if (!trimmed) return null;
	return trimmed.length > limit ? trimmed.slice(0, limit) : trimmed;
}

// Copies the revision content into memory. The workspace changes between
// rounds, so a later read of the path would show the wrong revision.
export function snapshotRevision(input, taskKind) {
	if (taskKind === "drawio" && input?.kind !== "image") {
		throw new Error("A draw.io revision requires a rendered diagram image.");
	}
	if (!input || typeof input !== "object") return null;
	const kind = REVISION_KINDS.includes(input.kind) ? input.kind : null;
	if (!kind) {
		throw new Error(
			`revision.kind must be one of: ${REVISION_KINDS.join(", ")}.`,
		);
	}
	const title = trimmedString(input.title, 120);

	if (kind === "image") {
		const path = trimmedString(input.path, 4096);
		if (!path || !isAbsolute(path)) {
			throw new Error("An image revision requires an absolute revision.path.");
		}
		const mimeType = IMAGE_MIME_TYPES[extname(path).toLowerCase()];
		if (!mimeType) {
			throw new Error(
				"An image revision must be a PNG, JPEG, WebP or GIF file.",
			);
		}
		let st;
		try {
			st = statSync(path);
		} catch {
			throw new Error(`The revision image does not exist: ${path}`);
		}
		if (!st.isFile())
			throw new Error(`The revision image is not a file: ${path}`);
		if (st.size > MAX_REVISION_IMAGE_BYTES) {
			throw new Error(
				"The revision image is larger than 2 MB. Use a smaller screenshot.",
			);
		}
		return {
			kind,
			title,
			mimeType,
			blob: readFileSync(path).toString("base64"),
		};
	}

	if (kind === "text") {
		const text = typeof input.text === "string" ? input.text : null;
		if (!text || !text.trim())
			throw new Error("A text revision requires revision.text.");
		return {
			kind,
			title,
			language: trimmedString(input.language, 32),
			text:
				text.length > MAX_REVISION_TEXT_CHARS
					? text.slice(0, MAX_REVISION_TEXT_CHARS)
					: text,
			truncated: text.length > MAX_REVISION_TEXT_CHARS,
		};
	}

	const points = (Array.isArray(input.points) ? input.points : [])
		.slice(0, MAX_REVISION_CHART_POINTS)
		.map((p, idx) => ({
			label: trimmedString(p?.label, 40) ?? String(idx + 1),
			value: Number(p?.value),
		}))
		.filter((p) => Number.isFinite(p.value));
	if (points.length === 0) {
		throw new Error(
			"A chart revision requires revision.points with numeric values.",
		);
	}
	return { kind, title, points };
}

function dedupeStrings(items, limit) {
	const seen = new Set();
	const out = [];
	for (const raw of items) {
		const trimmed = typeof raw === "string" ? raw.trim() : "";
		if (!trimmed) continue;
		const key = trimmed.toLowerCase();
		if (seen.has(key)) continue;
		seen.add(key);
		out.push(trimmed);
		if (out.length >= limit) break;
	}
	return out;
}

function normalizeJudges(rawJudges, idPrefix) {
	return rawJudges.map((j, idx) => ({
		id: `${idPrefix}-j${idx + 1}`,
		model:
			typeof j?.model === "string" && j.model.trim()
				? j.model.trim()
				: `Judge ${idx + 1}`,
		score: clampScore(j?.score),
		summary: typeof j?.summary === "string" ? j.summary.trim() : "",
		strengths: Array.isArray(j?.strengths) ? dedupeStrings(j.strengths, 5) : [],
		improvements: Array.isArray(j?.improvements)
			? dedupeStrings(j.improvements, 5)
			: [],
	}));
}

function meanScore(judges) {
	if (judges.length === 0) return 0;
	return judges.reduce((sum, j) => sum + j.score, 0) / judges.length;
}

// Highest median wins. A tie goes to the higher mean, then the earlier candidate.
export function pickBestCandidate(entries) {
	let best = null;
	for (const entry of entries) {
		if (entry.medianScore === null) continue;
		if (
			!best ||
			entry.medianScore > best.medianScore ||
			(entry.medianScore === best.medianScore &&
				meanScore(entry.judges) > meanScore(best.judges))
		) {
			best = entry;
		}
	}
	return best;
}

export class HillClimbEngine {
	constructor() {
		this.runs = new Map();
		this.checkpoints = new Map();
		this.revisions = new Map();
	}

	startRun(input = {}) {
		// Unique across server restarts, because a card in an old chat
		// polls get_run with its run ID.
		const id = `hc-${Date.now().toString(36)}-${randomBytes(3).toString("hex")}`;
		const maxRounds = Math.max(
			1,
			Math.min(
				10,
				Math.round(
					Number(input.max_rounds ?? DEFAULT_MAX_ROUNDS) || DEFAULT_MAX_ROUNDS,
				),
			),
		);
		const targetScore = clampScore(input.target_score ?? DEFAULT_TARGET_SCORE);
		const rubric = Array.isArray(input.rubric)
			? dedupeStrings(input.rubric, 6)
			: [];
		const candidateCount = Number.isInteger(Number(input.candidates))
			? Math.max(0, Math.min(MAX_CANDIDATES, Number(input.candidates)))
			: 0;
		const workspacePath =
			typeof input.workspace_path === "string" && input.workspace_path.trim()
				? input.workspace_path.trim()
				: null;

		const run = {
			runId: id,
			title:
				typeof input.title === "string" && input.title.trim()
					? input.title.trim()
					: "Hill climb",
			taskKind:
				typeof input.task_kind === "string" && input.task_kind.trim()
					? input.task_kind.trim()
					: "general",
			focus:
				typeof input.focus === "string" && input.focus.trim()
					? input.focus.trim()
					: null,
			rubric,
			workspacePath,
			maxRounds,
			targetScore,
			status: "running",
			stopReason: null,
			bestRoundIndex: null,
			bestScore: null,
			rolledBackToRound: null,
			consecutiveRegressions: 0,
			// Best-of-N sampling before round 1. Off when fewer than 2 candidates.
			candidateCount: candidateCount >= 2 ? candidateCount : 0,
			candidates: null,
			rounds: [],
			createdAt: new Date().toISOString(),
			updatedAt: new Date().toISOString(),
		};

		this.runs.set(id, run);
		if (workspacePath) {
			const cp = captureWorkspaceCheckpoint(workspacePath);
			if (cp) {
				this.checkpoints.set(id, { round: 0, checkpoint: cp });
			}
		}

		return this.publicView(run);
	}

	getRun(runId) {
		const run = this.runs.get(runId);
		if (!run) {
			throw new Error(`Unknown hill-climb run: ${runId}`);
		}
		return this.publicView(run);
	}

	recordRound(input) {
		const run = this.runs.get(input?.run_id);
		if (!run) {
			throw new Error(`Unknown hill-climb run: ${input?.run_id}`);
		}
		// Number rounds by order. A wrong `round` from the agent must not skip
		// labels or reach max_rounds early.
		const roundNumber = run.rounds.length + 1;
		const fromCandidate = this.#candidateEntry(run, input.from_candidate);
		if (fromCandidate && run.rounds.length > 0) {
			throw new Error("from_candidate is valid only for round 1.");
		}
		let rawJudges = Array.isArray(input.judges) ? input.judges : [];
		if (rawJudges.length === 0 && fromCandidate)
			rawJudges = fromCandidate.judges;
		if (rawJudges.length === 0) {
			throw new Error("record_round requires at least one judge evaluation.");
		}
		const changes = Array.isArray(input.changes)
			? dedupeStrings(
					input.changes.filter((c) => typeof c === "string"),
					12,
				)
			: [];
		if (run.rounds.length > 0 && changes.length < MIN_ROUND_CHANGES) {
			throw new Error(
				`Round ${roundNumber} requires at least ${MIN_ROUND_CHANGES} concrete changes in "changes". Apply the structural improvements from the last round in the workspace first, then list each change that you made.`,
			);
		}
		const revision =
			input.revision || !fromCandidate
				? snapshotRevision(input.revision, run.taskKind)
				: (this.revisions.get(
						revisionUri(run.runId, candidateStep(fromCandidate.candidate)),
					) ?? null);

		const judges = normalizeJudges(rawJudges, `r${roundNumber}`);

		const medianScore = computeMedian(judges.map((j) => j.score));
		const prevRound = run.rounds[run.rounds.length - 1];
		const delta =
			medianScore !== null && prevRound?.medianScore != null
				? Math.round((medianScore - prevRound.medianScore) * 10) / 10
				: null;

		const roundEntry = {
			round: roundNumber,
			medianScore,
			delta,
			summary:
				typeof input.summary === "string" && input.summary.trim()
					? input.summary.trim()
					: fromCandidate
						? `Best-of-${run.candidates.entries.length} pick: ${fromCandidate.label}`
						: "",
			changes,
			judges,
			revision: revision
				? {
						kind: revision.kind,
						title: revision.title,
						uri: revisionUri(run.runId, roundNumber),
					}
				: null,
			recordedAt: new Date().toISOString(),
		};
		if (revision) {
			this.revisions.set(revisionUri(run.runId, roundNumber), revision);
		}

		const roundIdx = run.rounds.length;
		run.rounds.push(roundEntry);

		const prevBestScore = run.bestScore;
		const isNewBest =
			medianScore !== null &&
			(prevBestScore === null || medianScore >= prevBestScore);

		if (isNewBest) {
			run.bestScore = medianScore;
			run.bestRoundIndex = roundIdx;
			run.rolledBackToRound = null;
			if (run.workspacePath) {
				const cp = captureWorkspaceCheckpoint(run.workspacePath);
				if (cp) {
					this.checkpoints.set(run.runId, {
						round: roundNumber,
						checkpoint: cp,
					});
				}
			}
		}

		// Evaluate stopping rules.
		let nextAction = "revise";
		let stopReason = null;
		let rolledBack = false;
		let retryFromRound = null;

		if (medianScore !== null && medianScore >= run.targetScore) {
			nextAction = "stop";
			stopReason = `Reached target ${run.targetScore.toFixed(1)}/10`;
		} else if (
			prevBestScore !== null &&
			medianScore !== null &&
			medianScore < prevBestScore - MIN_SCORE_IMPROVEMENT
		) {
			run.consecutiveRegressions = (run.consecutiveRegressions || 0) + 1;
			const bestRoundNum =
				run.bestRoundIndex !== null ? run.rounds[run.bestRoundIndex].round : 1;
			if (run.workspacePath) {
				const saved = this.checkpoints.get(run.runId);
				if (
					saved &&
					restoreWorkspaceCheckpoint(run.workspacePath, saved.checkpoint)
				) {
					rolledBack = true;
					run.rolledBackToRound = bestRoundNum;
				}
			}
			const best = `Round ${bestRoundNum} (${prevBestScore.toFixed(1)}/10)`;
			if (
				run.consecutiveRegressions >= MAX_CONSECUTIVE_REGRESSIONS ||
				roundNumber >= run.maxRounds
			) {
				nextAction = "stop";
				stopReason = rolledBack
					? `Regressed; restored ${best}`
					: `Regressed below ${best}`;
			} else {
				retryFromRound = bestRoundNum;
			}
		} else if (roundNumber >= run.maxRounds) {
			nextAction = "stop";
			stopReason = `Completed ${run.maxRounds} rounds`;
		} else if (run.rounds.length >= 3) {
			const rA = run.rounds[run.rounds.length - 3].medianScore;
			const rB = run.rounds[run.rounds.length - 2].medianScore;
			const rC = run.rounds[run.rounds.length - 1].medianScore;
			if (
				rA !== null &&
				rB !== null &&
				rC !== null &&
				rB - rA < MIN_SCORE_IMPROVEMENT &&
				rC - rB < MIN_SCORE_IMPROVEMENT
			) {
				nextAction = "stop";
				stopReason = "Score plateaued";
			}
		}

		if (retryFromRound === null && nextAction === "revise") {
			run.consecutiveRegressions = 0;
		}
		if (nextAction === "stop") {
			run.status = "completed";
			run.stopReason = stopReason;
		}
		run.updatedAt = new Date().toISOString();

		const keepStrengths = dedupeStrings(
			judges.flatMap((j) => j.strengths),
			6,
		);
		const structuralImprovements = dedupeStrings(
			judges.flatMap((j) => j.improvements),
			6,
		);

		return {
			run: this.publicView(run),
			decision: {
				nextAction,
				stopReason,
				rolledBack,
				rolledBackToRound: run.rolledBackToRound,
				retryFromRound,
				keepStrengths,
				structuralImprovements,
			},
		};
	}

	// Scores the best-of-N candidates and picks the seed for round 1.
	recordCandidates(input) {
		const run = this.runs.get(input?.run_id);
		if (!run) {
			throw new Error(`Unknown hill-climb run: ${input?.run_id}`);
		}
		if (!run.candidateCount) {
			throw new Error(
				"This run has no best-of-N stage. Pass candidates to start_run.",
			);
		}
		if (run.candidates) {
			throw new Error("The candidates for this run are already recorded.");
		}
		if (run.rounds.length > 0) {
			throw new Error("Record the candidates before round 1.");
		}
		const raw = Array.isArray(input.candidates) ? input.candidates : [];
		if (raw.length < 2) {
			throw new Error("record_candidates requires at least 2 candidates.");
		}
		const snapshots = [];
		const entries = raw.slice(0, MAX_CANDIDATES).map((c, idx) => {
			const candidate = idx + 1;
			const rawJudges = Array.isArray(c?.judges) ? c.judges : [];
			if (rawJudges.length === 0) {
				throw new Error(`Candidate ${candidate} has no judge evaluations.`);
			}
			const judges = normalizeJudges(rawJudges, `c${candidate}`);
			const revision = snapshotRevision(c.revision, run.taskKind);
			const uri = revisionUri(run.runId, candidateStep(candidate));
			if (revision) snapshots.push([uri, revision]);
			return {
				candidate,
				label: trimmedString(c.label, 80) ?? `Candidate ${candidate}`,
				summary: trimmedString(c.summary, 400) ?? "",
				medianScore: computeMedian(judges.map((j) => j.score)),
				judges,
				revision: revision
					? { kind: revision.kind, title: revision.title, uri }
					: null,
			};
		});
		const winner = pickBestCandidate(entries);
		for (const [uri, revision] of snapshots) this.revisions.set(uri, revision);
		run.candidates = { entries, winner: winner?.candidate ?? null };
		run.updatedAt = new Date().toISOString();

		const winnerJudges = winner?.judges ?? [];
		return {
			run: this.publicView(run),
			decision: {
				winner: winner?.candidate ?? null,
				winnerLabel: winner?.label ?? null,
				winnerScore: winner?.medianScore ?? null,
				keepStrengths: dedupeStrings(
					winnerJudges.flatMap((j) => j.strengths),
					6,
				),
				structuralImprovements: dedupeStrings(
					winnerJudges.flatMap((j) => j.improvements),
					6,
				),
			},
		};
	}

	#candidateEntry(run, value) {
		if (value === undefined || value === null) return null;
		const n = Number(value);
		const entry = run.candidates?.entries.find((e) => e.candidate === n);
		if (!entry) {
			throw new Error(`Unknown best-of-N candidate: ${String(value)}`);
		}
		return entry;
	}

	rollbackToBest(runId) {
		const run = this.runs.get(runId);
		if (!run) {
			throw new Error(`Unknown hill-climb run: ${runId}`);
		}
		if (!run.workspacePath) {
			return {
				restored: false,
				reason: "No workspace_path was registered for this run.",
				run: this.publicView(run),
			};
		}
		const saved = this.checkpoints.get(runId);
		if (!saved) {
			return {
				restored: false,
				reason: "No workspace checkpoint was captured for this run.",
				run: this.publicView(run),
			};
		}
		const restored = restoreWorkspaceCheckpoint(
			run.workspacePath,
			saved.checkpoint,
		);
		if (restored) {
			run.rolledBackToRound = saved.round;
			run.status = "completed";
			run.stopReason = `Restored Round ${saved.round} checkpoint`;
			run.updatedAt = new Date().toISOString();
		}
		return {
			restored,
			restoredRound: saved.round,
			run: this.publicView(run),
		};
	}

	getRevision(uri) {
		return this.revisions.get(uri) ?? null;
	}

	publicView(run) {
		const scored = run.rounds
			.map((r) => r.medianScore)
			.filter((s) => typeof s === "number");
		const startScore = scored.length > 0 ? scored[0] : null;
		const totalDelta =
			startScore !== null && run.bestScore !== null && run.rounds.length > 1
				? Math.round((run.bestScore - startScore) * 10) / 10
				: null;
		return {
			runId: run.runId,
			title: run.title,
			taskKind: run.taskKind,
			focus: run.focus,
			rubric: run.rubric,
			maxRounds: run.maxRounds,
			targetScore: run.targetScore,
			status: run.status,
			stopReason: run.stopReason,
			startScore,
			bestScore: run.bestScore,
			totalDelta,
			bestRoundIndex: run.bestRoundIndex,
			rolledBackToRound: run.rolledBackToRound,
			canRestore: this.canRestore(run),
			candidateCount: run.candidateCount,
			candidates: run.candidates,
			rounds: run.rounds,
		};
	}

	canRestore(run) {
		const saved = this.checkpoints.get(run.runId);
		if (!run.workspacePath || !saved || run.bestRoundIndex === null)
			return false;
		const latest = run.rounds[run.rounds.length - 1];
		return (
			latest !== undefined &&
			saved.round !== latest.round &&
			run.rolledBackToRound !== saved.round
		);
	}
}
