#!/usr/bin/env node
import { createInterface } from "node:readline";
import {
	ConfigureBroker,
	JUDGE_CHOICES,
	MAX_CANDIDATES,
	MIN_CANDIDATES,
	TASK_TYPES,
} from "./configure.mjs";
import {
	CONFIGURE_RESOURCE_URI,
	renderConfigureHtml,
} from "./configure-ui.mjs";
import {
	HillClimbEngine,
	parseRevisionUri,
	REVISION_KINDS,
} from "./engine.mjs";
import { LADDER_RESOURCE_URI, renderLadderHtml } from "./ladder-ui.mjs";
import { MCP_APP_MIME_TYPE } from "./ui-kit.mjs";

const SERVER_NAME = "hill-climb";
const SERVER_VERSION = "0.2.0";
// Inline-only, so the host does not offer "Open in side panel" before the View boots.
const INLINE_ONLY_RESOURCE_META = {
	ui: { prefersBorder: false },
	"openai/ui": { availableDisplayModes: ["inline"] },
};

export const engine = new HillClimbEngine();
export const configureBroker = new ConfigureBroker();

const LADDER_META = {
	ui: { resourceUri: LADDER_RESOURCE_URI, visibility: ["model", "app"] },
};
// Only start_run shows the ladder card. The card then polls get_run and
// updates in place, so the other run tools show no card of their own.
const MODEL_ONLY_META = { ui: { visibility: ["model"] } };
const MODEL_AND_APP_META = { ui: { visibility: ["model", "app"] } };
const APP_ONLY_META = { ui: { visibility: ["app"] } };
const SETUP_ID_SCHEMA = {
	type: "string",
	description: "The setup_id that configure_run returned.",
};

const REVISION_SCHEMA = {
	type: "object",
	description:
		"Snapshot of what the judges scored. For drawio, supply the rendered image for each candidate and round unless reusing a candidate. Use image for UI screenshots, text for code or prose, or chart for numeric results.",
	properties: {
		kind: { type: "string", enum: REVISION_KINDS },
		title: {
			type: "string",
			description: "Short caption, for example the file name.",
		},
		path: {
			type: "string",
			description:
				"Absolute path to a PNG, JPEG, WebP or GIF (kind image, 2 MB max).",
		},
		text: {
			type: "string",
			description: "Text, code or diff (kind text, 64 KB max).",
		},
		language: {
			type: "string",
			description: "Optional language of the text, for example tsx.",
		},
		points: {
			type: "array",
			description: "Data points (kind chart, 200 max).",
			items: {
				type: "object",
				properties: {
					label: { type: "string" },
					value: { type: "number" },
				},
				required: ["value"],
			},
		},
	},
	required: ["kind"],
};

const JUDGES_SCHEMA = {
	type: "array",
	minItems: 1,
	items: {
		type: "object",
		properties: {
			model: {
				type: "string",
				description: "Judge model name or identifier.",
			},
			score: { type: "number", minimum: 0, maximum: 10 },
			summary: { type: "string" },
			strengths: { type: "array", items: { type: "string" } },
			improvements: { type: "array", items: { type: "string" } },
		},
		required: ["model", "score", "summary", "strengths", "improvements"],
	},
};

const TOOLS = [
	{
		name: "configure_run",
		description:
			"Show the hill-climb setup card. Returns at once with a setup_id. Then call await_setup with that setup_id to get the settings for start_run. The card starts with the defaults after a 10-second countdown unless the user changes a setting. Call this before start_run.",
		inputSchema: {
			type: "object",
			properties: {
				title: {
					type: "string",
					description: "Short title for the work being hill-climbed.",
				},
				request: {
					type: "string",
					description: "The user's request, in one sentence.",
				},
				detected_task_kind: {
					type: "string",
					enum: TASK_TYPES,
					description:
						"Your best guess of the task type. The card preselects it.",
				},
				default_rounds: {
					type: "integer",
					minimum: 1,
					maximum: 10,
					description: "Default rounds (3). Use the user's number if they give one.",
				},
				default_target_score: {
					type: "number",
					minimum: 5,
					maximum: 10,
					description:
						"Default target score (9.0). Use the user's target if they give one.",
				},
				target_exists: {
					type: "boolean",
					description:
						"True when the user asks to improve work that already exists (a file, screen, diff or text). False for new work. Best-of-N sampling is on by default only for new work.",
				},
			},
			required: ["title", "detected_task_kind", "target_exists"],
		},
		_meta: {
			ui: { resourceUri: CONFIGURE_RESOURCE_URI, visibility: ["model"] },
		},
	},
	{
		name: "await_setup",
		description:
			"Wait until the user starts or cancels the hill-climb setup card, or until its countdown starts the defaults. Returns the settings to pass to start_run, or a cancellation.",
		inputSchema: {
			type: "object",
			properties: { setup_id: SETUP_ID_SCHEMA },
			required: ["setup_id"],
		},
	},
	{
		name: "configure_ready",
		description: "The setup card is on screen. Start its countdown.",
		inputSchema: {
			type: "object",
			properties: { setup_id: SETUP_ID_SCHEMA },
			required: ["setup_id"],
		},
		_meta: APP_ONLY_META,
	},
	{
		name: "configure_hold",
		description:
			"Stop the setup countdown because the user is changing settings.",
		inputSchema: {
			type: "object",
			properties: { setup_id: SETUP_ID_SCHEMA },
			required: ["setup_id"],
		},
		_meta: APP_ONLY_META,
	},
	{
		name: "configure_submit",
		description: "Start the hill climb with the settings that the user chose.",
		inputSchema: {
			type: "object",
			properties: {
				setup_id: SETUP_ID_SCHEMA,
				settings: {
					type: "object",
					properties: {
						task_type: { type: "string", enum: TASK_TYPES },
						review_kind: { type: "string", enum: REVISION_KINDS },
						rounds: { type: "integer", minimum: 1, maximum: 10 },
						judges: { type: "array", items: { type: "string" } },
						target_score: { type: "number", minimum: 5, maximum: 10 },
						best_of_n: { type: "boolean" },
						candidates: {
							type: "integer",
							minimum: MIN_CANDIDATES,
							maximum: MAX_CANDIDATES,
						},
					},
				},
			},
			required: ["setup_id", "settings"],
		},
		_meta: APP_ONLY_META,
	},
	{
		name: "configure_cancel",
		description: "Cancel the hill climb before it starts.",
		inputSchema: {
			type: "object",
			properties: { setup_id: SETUP_ID_SCHEMA },
			required: ["setup_id"],
		},
		_meta: APP_ONLY_META,
	},
	{
		name: "start_run",
		description:
			"Start a new multi-judge pairwise hill-climb run, capture an initial workspace checkpoint, and render the inline score ladder.",
		inputSchema: {
			type: "object",
			properties: {
				title: {
					type: "string",
					description: "Short title for the work being hill-climbed.",
				},
				task_kind: {
					type: "string",
					enum: TASK_TYPES,
					description: "Category of output being refined.",
				},
				rubric: {
					type: "array",
					items: { type: "string" },
					description: "3 to 5 concrete evaluation criteria.",
				},
				workspace_path: {
					type: "string",
					description:
						"Optional absolute path to the git workspace for automatic best-round checkpointing and regression rollback.",
				},
				max_rounds: {
					type: "integer",
					minimum: 1,
					maximum: 10,
					description: "Maximum evaluation rounds (default 3).",
				},
				target_score: {
					type: "number",
					minimum: 1,
					maximum: 10,
					description:
						"Target median score that stops climbing early (default 9.0).",
				},
				focus: {
					type: "string",
					description: "Optional user-requested focus area.",
				},
				candidates: {
					type: "integer",
					minimum: 0,
					maximum: MAX_CANDIDATES,
					description:
						"Number of best-of-N candidates to score before round 1. Use settings.candidates when settings.best_of_n is true, otherwise 0.",
				},
			},
			required: ["title", "rubric"],
		},
		_meta: LADDER_META,
	},
	{
		name: "record_candidates",
		description:
			"Record the judge scores for the best-of-N candidates (different first drafts) before round 1. Picks the candidate with the highest median score as the seed for the hill climb.",
		inputSchema: {
			type: "object",
			properties: {
				run_id: {
					type: "string",
					description: "Run ID returned by start_run.",
				},
				candidates: {
					type: "array",
					minItems: MIN_CANDIDATES,
					maxItems: MAX_CANDIDATES,
					items: {
						type: "object",
						properties: {
							label: {
								type: "string",
								description:
									"Short name for the approach, for example 'Card grid'.",
							},
							summary: {
								type: "string",
								description: "One sentence about how this candidate differs.",
							},
							revision: REVISION_SCHEMA,
							judges: JUDGES_SCHEMA,
						},
						required: ["label", "judges"],
					},
				},
			},
			required: ["run_id", "candidates"],
		},
		_meta: MODEL_ONLY_META,
	},
	{
		name: "record_round",
		description:
			"Record one round of multi-judge scores and critiques, update the inline score ladder, checkpoint the workspace on a new best score, or auto-rollback on regression.",
		inputSchema: {
			type: "object",
			properties: {
				run_id: {
					type: "string",
					description: "Run ID returned by start_run.",
				},
				round: {
					type: "integer",
					minimum: 1,
					description: "1-based round number.",
				},
				summary: {
					type: "string",
					description:
						"One sentence about the main change in this round.",
				},
				changes: {
					type: "array",
					items: { type: "string" },
					description:
						"Required from round 2: at least 3 concrete changes that you made in this round, one per item (for example \"Moved the primary action into the header\").",
				},
				revision: REVISION_SCHEMA,
				judges: {
					...JUDGES_SCHEMA,
					description:
						"The judge results. Omit when from_candidate is set; the winner's results are used.",
				},
				from_candidate: {
					type: "integer",
					minimum: 1,
					description:
						"Round 1 only: the best-of-N winner from record_candidates. Reuses its judge results and revision, so the judges do not run again.",
				},
			},
			required: ["run_id", "round"],
		},
		_meta: MODEL_ONLY_META,
	},
	{
		name: "get_run",
		description:
			"Read the current state of a hill-climb run. The score ladder card from start_run updates by itself.",
		inputSchema: {
			type: "object",
			properties: {
				run_id: {
					type: "string",
					description: "Run ID returned by start_run.",
				},
			},
			required: ["run_id"],
		},
		annotations: { readOnlyHint: true },
		_meta: MODEL_AND_APP_META,
	},
	{
		name: "rollback_to_best",
		description:
			"Restore workspace files to the highest-scoring round checkpoint for a hill-climb run.",
		inputSchema: {
			type: "object",
			properties: {
				run_id: {
					type: "string",
					description: "Run ID returned by start_run.",
				},
			},
			required: ["run_id"],
		},
		_meta: MODEL_AND_APP_META,
	},
];

function rpcResult(id, result) {
	return { jsonrpc: "2.0", id, result };
}

function rpcError(id, code, message) {
	return { jsonrpc: "2.0", id, error: { code, message } };
}

function textResult(payload, structuredContent) {
	return {
		content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
		...(structuredContent ? { structuredContent } : {}),
	};
}

function configureRun(args) {
	const { setupId, defaults } = configureBroker.open(args);
	return textResult(
		{
			status: "pending",
			setup_id: setupId,
			defaults,
			instruction: `The setup card is on screen. Call await_setup with setup_id "${setupId}" now to get the settings.`,
		},
		{ setup: { status: "pending", setup_id: setupId, defaults } },
	);
}

async function awaitSetup(args) {
	const result = await configureBroker.wait(args?.setup_id);
	if (!result) return appToolError("Unknown setup_id. Call configure_run.");
	if (result.outcome === "cancelled") {
		return textResult({
			status: "cancelled",
			instruction: "The user cancelled the hill climb. Do not call start_run.",
		});
	}
	return textResult({
		status: "ready",
		source: result.outcome === "user" ? "user" : "defaults",
		settings: result.settings,
		instruction: result.settings.best_of_n
			? `Call start_run now with candidates = ${result.settings.candidates}. Use task_kind = settings.task_type, max_rounds = settings.rounds and target_score = settings.target_score. Use settings.judges as the judge models. Then make ${result.settings.candidates} deliberately different candidates, score them, and call record_candidates before round 1. Pass a revision of kind settings.review_kind for each candidate and each round.`
			: "Call start_run now with candidates = 0. Use task_kind = settings.task_type, max_rounds = settings.rounds and target_score = settings.target_score. Use settings.judges as the judge models. Pass a revision of kind settings.review_kind to each record_round.",
	});
}

function appToolError(text) {
	return { isError: true, content: [{ type: "text", text }] };
}

function handleToolCall(name, args) {
	if (name === "configure_run") return configureRun(args);
	if (name === "await_setup") return awaitSetup(args);
	if (name === "configure_ready") {
		const status = configureBroker.ready(args?.setup_id);
		return status
			? textResult(status, { setup: status })
			: appToolError("Unknown setup.");
	}
	if (name === "configure_hold") {
		return configureBroker.hold(args?.setup_id)
			? textResult({ held: true })
			: appToolError("This setup already started.");
	}
	if (name === "configure_submit") {
		const settings = configureBroker.submit(args?.setup_id, args?.settings);
		return settings
			? textResult({ started: true, settings })
			: appToolError("This setup already started.");
	}
	if (name === "configure_cancel") {
		return configureBroker.cancel(args?.setup_id)
			? textResult({ cancelled: true })
			: appToolError("This setup already started.");
	}
	if (name === "start_run") {
		const run = engine.startRun(args);
		return {
			content: [
				{
					type: "text",
					text: JSON.stringify(
						{
							run_id: run.runId,
							max_rounds: run.maxRounds,
							target_score: run.targetScore,
							candidates: run.candidateCount,
							rubric: run.rubric,
						},
						null,
						2,
					),
				},
			],
			structuredContent: { run },
		};
	}
	if (name === "record_round") {
		const { run, decision } = engine.recordRound(args);
		const latest = run.rounds[run.rounds.length - 1];
		return {
			content: [
				{
					type: "text",
					text: JSON.stringify(
						{
							run_id: run.runId,
							round: latest.round,
							median_score: latest.medianScore,
							delta: latest.delta,
							best_score: run.bestScore,
							next_action: decision.nextAction,
							stop_reason: decision.stopReason,
							rolled_back: decision.rolledBack,
							rolled_back_to_round: decision.rolledBackToRound,
							retry_from_round: decision.retryFromRound,
							keep_strengths: decision.keepStrengths,
							structural_improvements: decision.structuralImprovements,
							...(decision.nextAction === "revise"
								? {
										must_apply: decision.structuralImprovements.slice(0, 3),
										instruction:
											(decision.retryFromRound
												? `This round regressed. ${decision.rolledBack ? `The workspace is restored to Round ${decision.retryFromRound}` : `Revert the output to Round ${decision.retryFromRound}`}, the best version. Start from it and try a different structural approach; do not repeat the change that regressed. `
												: "") +
											"Revise now, in this turn. Do not reply to the user and do not ask for approval. Apply every item in must_apply in the workspace (or output) with clearly visible changes, plus any other structural improvement that you can make without losing a strength. Small polish only (spacing, color, wording) does not count. Verify the result, judge it pairwise, then call record_round with at least 3 items in changes.",
									}
								: {}),
						},
						null,
						2,
					),
				},
			],
			structuredContent: { run, decision },
		};
	}
	if (name === "record_candidates") {
		const { run, decision } = engine.recordCandidates(args);
		return {
			content: [
				{
					type: "text",
					text: JSON.stringify(
						{
							run_id: run.runId,
							winner: decision.winner,
							winner_label: decision.winnerLabel,
							winner_score: decision.winnerScore,
							keep_strengths: decision.keepStrengths,
							structural_improvements: decision.structuralImprovements,
							instruction: `Put candidate ${decision.winner} in the workspace (or output) if it is not there. Then call record_round with round 1 and from_candidate ${decision.winner}. Do not judge it again.`,
						},
						null,
						2,
					),
				},
			],
			structuredContent: { run, decision },
		};
	}
	if (name === "get_run") {
		const run = engine.getRun(args?.run_id);
		return {
			content: [{ type: "text", text: JSON.stringify(run, null, 2) }],
			structuredContent: { run },
		};
	}
	if (name === "rollback_to_best") {
		const res = engine.rollbackToBest(args?.run_id);
		return {
			content: [
				{
					type: "text",
					text: JSON.stringify(
						{
							restored: res.restored,
							restored_round: res.restoredRound ?? null,
							reason: res.reason ?? null,
						},
						null,
						2,
					),
				},
			],
			structuredContent: { run: res.run },
		};
	}
	return null;
}

const UI_RESOURCES = {
	[LADDER_RESOURCE_URI]: {
		name: "Hill Climb rounds",
		render: renderLadderHtml,
	},
	[CONFIGURE_RESOURCE_URI]: {
		name: "Hill Climb setup",
		render: () => renderConfigureHtml({ judgeChoices: JUDGE_CHOICES }),
	},
};

function revisionContent(uri, revision) {
	if (revision.kind === "image") {
		return {
			uri,
			mimeType: revision.mimeType,
			blob: revision.blob,
			_meta: { title: revision.title },
		};
	}
	if (revision.kind === "text") {
		return {
			uri,
			mimeType: "text/plain",
			text: revision.text,
			_meta: {
				title: revision.title,
				language: revision.language,
				truncated: revision.truncated,
			},
		};
	}
	return {
		uri,
		mimeType: "application/json",
		text: JSON.stringify({ points: revision.points }),
		_meta: { title: revision.title },
	};
}

// Returns a reply, a Promise of a reply (await_setup waits for the user) or null.
export function handleMessage(message) {
	if (!message || typeof message !== "object" || !("id" in message)) {
		return null;
	}
	const { id, method, params = {} } = message;

	switch (method) {
		case "initialize":
			return rpcResult(id, {
				protocolVersion:
					typeof params.protocolVersion === "string"
						? params.protocolVersion
						: "2025-06-18",
				capabilities: { tools: {}, resources: {} },
				serverInfo: { name: SERVER_NAME, version: SERVER_VERSION },
			});
		case "ping":
			return rpcResult(id, {});
		case "tools/list":
			return rpcResult(id, { tools: TOOLS });
		case "tools/call": {
			const toToolError = (err) =>
				rpcResult(id, appToolError(String(err?.message ?? err)));
			try {
				const result = handleToolCall(params.name, params.arguments ?? {});
				if (!result) {
					return rpcError(id, -32602, `Unknown tool: ${String(params.name)}`);
				}
				if (typeof result.then === "function") {
					return result.then((value) => rpcResult(id, value), toToolError);
				}
				return rpcResult(id, result);
			} catch (err) {
				return toToolError(err);
			}
		}
		case "resources/list":
			return rpcResult(id, {
				resources: Object.entries(UI_RESOURCES).map(([uri, { name }]) => ({
					uri,
					name,
					mimeType: MCP_APP_MIME_TYPE,
					_meta: INLINE_ONLY_RESOURCE_META,
				})),
			});
		case "resources/templates/list":
			return rpcResult(id, { resourceTemplates: [] });
		case "resources/read": {
			const ui = UI_RESOURCES[params.uri];
			if (ui) {
				return rpcResult(id, {
					contents: [
						{
							uri: params.uri,
							mimeType: MCP_APP_MIME_TYPE,
							text: ui.render(),
							_meta: INLINE_ONLY_RESOURCE_META,
						},
					],
				});
			}
			const revision = parseRevisionUri(params.uri)
				? engine.getRevision(params.uri)
				: null;
			if (revision) {
				return rpcResult(id, {
					contents: [revisionContent(params.uri, revision)],
				});
			}
			return rpcError(id, -32002, `Resource not found: ${String(params.uri)}`);
		}
		default:
			return rpcError(id, -32601, `Method not found: ${String(method)}`);
	}
}

if (import.meta.url === `file://${process.argv[1]}`) {
	const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
	rl.on("line", (line) => {
		const trimmed = line.trim();
		if (!trimmed) return;
		try {
			const parsed = JSON.parse(trimmed);
			Promise.resolve(handleMessage(parsed)).then((reply) => {
				if (reply) process.stdout.write(`${JSON.stringify(reply)}\n`);
			});
		} catch (err) {
			process.stdout.write(
				`${JSON.stringify(rpcError(null, -32700, `Parse error: ${String(err?.message ?? err)}`))}\n`,
			);
		}
	});
}
