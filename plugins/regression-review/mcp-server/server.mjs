#!/usr/bin/env node
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { BOARD_RESOURCE_URI, renderBoardHtml } from "./board-ui.mjs";
import {
	CLASSIFICATIONS,
	describeReview,
	LIKELIHOODS,
	ReviewEngine,
	SENSITIVITIES,
	SEVERITIES,
} from "./engine.mjs";
import { MCP_APP_MIME_TYPE } from "./ui-kit.mjs";

const SERVER_NAME = "regression-review";
const SERVER_VERSION = "0.1.0";
// Inline-only, so the host does not offer "Open in side panel" before the View boots.
const INLINE_ONLY_RESOURCE_META = {
	ui: { prefersBorder: false },
	"openai/ui": { availableDisplayModes: ["inline"] },
};

export const engine = new ReviewEngine({
	stateDir: process.env.REGRESSION_REVIEW_STATE_DIR || join(tmpdir(), "regression-review"),
});

const BOARD_META = {
	ui: { resourceUri: BOARD_RESOURCE_URI, visibility: ["model", "app"] },
};
const MODEL_ONLY_META = { ui: { visibility: ["model"] } };
const APP_ONLY_META = { ui: { visibility: ["app"] } };
const REVIEW_ID_SCHEMA = {
	type: "string",
	description: "The review_id that review_plan returned.",
};

const TOOLS = [
	{
		name: "review_plan",
		description:
			"Show the ranked risk plan of a differential regression review as an inline card, before any E2E test runs. The card stays live: it shows each risk as queued, testing or done while you call update_risks. Give each risk a concrete user-visible failure as its label (what breaks, for whom), never a test description. The server calculates the score, the level and the order.",
		inputSchema: {
			type: "object",
			properties: {
				title: {
					type: "string",
					description: "Short name of the change, for example the PR title.",
				},
				base: {
					type: "string",
					description: "Base ref (the control), for example main or a merge-base SHA.",
				},
				head: {
					type: "string",
					description: "PR head ref (the experiment).",
				},
				risks: {
					type: "array",
					minItems: 1,
					maxItems: 100,
					items: {
						type: "object",
						properties: {
							id: { type: "string", description: "R1, R2, ..." },
							label: {
								type: "string",
								description: "The user-visible failure, in a few words.",
							},
							severity: { type: "string", enum: SEVERITIES },
							likelihood: { type: "string", enum: LIKELIHOODS },
							history_bump: {
								type: "boolean",
								description:
									"True when the changed area's past commits were often followed by fixes or reverts.",
							},
							area: {
								type: "string",
								description: "Changed area, for example a file or module.",
							},
							hypothesis: {
								type: "string",
								description: "The causal chain from the diff to the failure.",
							},
						},
						required: ["id", "label", "severity", "likelihood"],
					},
				},
			},
			required: ["title", "risks"],
		},
		_meta: BOARD_META,
	},
	{
		name: "update_risks",
		description:
			"Update the live plan card. Send {id} alone when a risk's tests start. Send {id, classification, ...} when its runs are done: base result, both PR runs, sensitivity and the reason. This tool shows no new card.",
		inputSchema: {
			type: "object",
			properties: {
				review_id: REVIEW_ID_SCHEMA,
				updates: {
					type: "array",
					minItems: 1,
					items: {
						type: "object",
						properties: {
							id: { type: "string" },
							classification: { type: "string", enum: CLASSIFICATIONS },
							sensitivity: {
								type: "string",
								enum: SENSITIVITIES,
								description:
									"proven = the test failed at its assertion for the predicted fault.",
							},
							base: { type: "string", description: "Base run result, short." },
							pr_runs: {
								type: "array",
								maxItems: 2,
								items: { type: "string" },
								description: "PR run 1 and PR run 2 results, short.",
							},
							reason: { type: "string" },
						},
						required: ["id"],
					},
				},
			},
			required: ["review_id", "updates"],
		},
		_meta: MODEL_ONLY_META,
	},
	{
		name: "finish_review",
		description:
			"Show the review result as an inline card: the FROM -> TO transitions, the evidence tracks, the numbered results and three cards (open-risk reduction, confirmed findings, verdict). Risks without a result become Not tested. Call it once, after all E2E runs.",
		inputSchema: {
			type: "object",
			properties: { review_id: REVIEW_ID_SCHEMA },
			required: ["review_id"],
		},
		_meta: BOARD_META,
	},
	{
		name: "get_review",
		description: "Read the current state of a review.",
		inputSchema: {
			type: "object",
			properties: { review_id: REVIEW_ID_SCHEMA },
			required: ["review_id"],
		},
		_meta: APP_ONLY_META,
	},
];

function rpcResult(id, result) {
	return { jsonrpc: "2.0", id, result };
}

function rpcError(id, code, message) {
	return { jsonrpc: "2.0", id, error: { code, message } };
}

function result(text, structuredContent) {
	return { content: [{ type: "text", text }], structuredContent };
}

function handleToolCall(name, args) {
	if (name === "review_plan") {
		const review = engine.createReview(args);
		return result(
			`review_id: ${review.reviewId}\nThe plan card is on screen. Do not repeat it as text or KaTeX. Test in this order:\n${describeReview(review)}`,
			{ view: "plan", review },
		);
	}
	if (name === "update_risks") {
		const review = engine.updateRisks(args);
		const done = review.risks.filter((r) => r.result).length;
		return result(`Updated. ${done} of ${review.risks.length} risks have a result.`, {
			review,
		});
	}
	if (name === "finish_review") {
		const review = engine.finishReview(args);
		return result(
			`The result card is on screen with the transitions, the numbered results and the cards. Do not repeat them as text or KaTeX.\n${describeReview(review)}`,
			{ view: "result", review },
		);
	}
	if (name === "get_review") {
		const review = engine.getReview(args?.review_id);
		return result(describeReview(review), { review });
	}
	return null;
}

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
		case "tools/call":
			try {
				const res = handleToolCall(params.name, params.arguments ?? {});
				if (!res) {
					return rpcError(id, -32602, `Unknown tool: ${String(params.name)}`);
				}
				return rpcResult(id, res);
			} catch (err) {
				return rpcResult(id, {
					isError: true,
					content: [{ type: "text", text: String(err?.message ?? err) }],
				});
			}
		case "resources/list":
			return rpcResult(id, {
				resources: [
					{
						uri: BOARD_RESOURCE_URI,
						name: "Regression review",
						mimeType: MCP_APP_MIME_TYPE,
						_meta: INLINE_ONLY_RESOURCE_META,
					},
				],
			});
		case "resources/templates/list":
			return rpcResult(id, { resourceTemplates: [] });
		case "resources/read":
			if (params.uri === BOARD_RESOURCE_URI) {
				return rpcResult(id, {
					contents: [
						{
							uri: BOARD_RESOURCE_URI,
							mimeType: MCP_APP_MIME_TYPE,
							text: renderBoardHtml(),
							_meta: INLINE_ONLY_RESOURCE_META,
						},
					],
				});
			}
			return rpcError(id, -32002, `Resource not found: ${String(params.uri)}`);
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
			const reply = handleMessage(JSON.parse(trimmed));
			if (reply) process.stdout.write(`${JSON.stringify(reply)}\n`);
		} catch (err) {
			process.stdout.write(
				`${JSON.stringify(rpcError(null, -32700, `Parse error: ${String(err?.message ?? err)}`))}\n`,
			);
		}
	});
}
