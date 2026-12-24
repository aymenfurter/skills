import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
	ConfigureBroker,
	defaultSettings,
	sanitizeSettings,
} from "./configure.mjs";
import { CONFIGURE_RESOURCE_URI } from "./configure-ui.mjs";
import {
	computeMedian,
	HillClimbEngine,
	parseRevisionUri,
	pickBestCandidate,
} from "./engine.mjs";
import { LADDER_RESOURCE_URI } from "./ladder-ui.mjs";
import {
	configureBroker,
	handleMessage,
	engine as serverEngine,
} from "./server.mjs";
import { MCP_APP_MIME_TYPE } from "./ui-kit.mjs";


const CHANGES = ["Moved the primary action", "Grouped the filters", "Added an empty state"];

test("computeMedian handles odd and even judge counts", () => {
	assert.equal(computeMedian([6.0, 8.0, 7.2]), 7.2);
	assert.equal(computeMedian([6.0, 8.0]), 7.0);
	assert.equal(computeMedian([]), null);
});

test("engine tracks score progression and stops on target score", () => {
	const engine = new HillClimbEngine();
	const run = engine.startRun({
		title: "Weekly Digest",
		task_kind: "ui",
		rubric: ["Hierarchy", "Density", "Clarity"],
		max_rounds: 3,
		target_score: 9.0,
	});

	const r1 = engine.recordRound({
		run_id: run.runId,
		round: 1,
		judges: [
			{
				model: "Claude",
				score: 5.5,
				summary: "Plain layout",
				strengths: ["Clean data"],
				improvements: ["Add hero ring"],
			},
			{
				model: "GPT",
				score: 5.2,
				summary: "Flat hierarchy",
				strengths: ["Readable"],
				improvements: ["Group KPIs"],
			},
			{
				model: "Gemini",
				score: 5.8,
				summary: "Basic table",
				strengths: ["Accurate"],
				improvements: ["Highlight actions"],
			},
		],
	});
	assert.equal(r1.run.bestScore, 5.5);
	assert.equal(r1.decision.nextAction, "revise");

	const r2 = engine.recordRound({
		run_id: run.runId,
		round: 2,
		changes: CHANGES,
		judges: [
			{
				model: "Claude",
				score: 9.2,
				summary: "Strong upgrade",
				strengths: ["Hero ring"],
				improvements: [],
			},
			{
				model: "GPT",
				score: 9.0,
				summary: "Cohesive KPIs",
				strengths: ["KPI grid"],
				improvements: [],
			},
			{
				model: "Gemini",
				score: 9.1,
				summary: "Clear CTA",
				strengths: ["Action card"],
				improvements: [],
			},
		],
	});
	assert.equal(r2.run.bestScore, 9.1);
	assert.equal(r2.run.totalDelta, 3.6);
	assert.equal(r2.decision.nextAction, "stop");
	assert.match(r2.decision.stopReason, /Reached target 9\.0\/10/);
});

test("engine auto-rolls back workspace files on regression", () => {
	const dir = mkdtempSync(join(tmpdir(), "hill-climb-test-"));
	try {
		execFileSync("git", ["init", "-q"], { cwd: dir });
		execFileSync("git", ["config", "user.email", "test@example.com"], {
			cwd: dir,
		});
		execFileSync("git", ["config", "user.name", "Test"], { cwd: dir });
		writeFileSync(join(dir, "app.txt"), "initial\n");
		execFileSync("git", ["add", "app.txt"], { cwd: dir });
		execFileSync("git", ["commit", "-q", "-m", "init"], { cwd: dir });

		const engine = new HillClimbEngine();
		const run = engine.startRun({
			title: "Rollback test",
			rubric: ["Quality"],
			workspace_path: dir,
			max_rounds: 4,
		});

		// Round 1 good edit
		writeFileSync(join(dir, "app.txt"), "round-1-good\n");
		const r1 = engine.recordRound({
			run_id: run.runId,
			round: 1,
			judges: [
				{
					model: "Claude",
					score: 8.2,
					summary: "Good",
					strengths: ["Works"],
					improvements: ["Polish"],
				},
			],
		});
		assert.equal(r1.decision.nextAction, "revise");

		// Round 2 regressed edit + stray untracked file
		writeFileSync(join(dir, "app.txt"), "round-2-broken\n");
		writeFileSync(join(dir, "stray.txt"), "temp\n");
		const r2 = engine.recordRound({
			run_id: run.runId,
			round: 2,
			changes: CHANGES,
			judges: [
				{
					model: "Claude",
					score: 6.4,
					summary: "Broken",
					strengths: [],
					improvements: ["Revert"],
				},
			],
		});

		// One regression restores the best round and retries.
		assert.equal(r2.decision.nextAction, "revise");
		assert.equal(r2.decision.retryFromRound, 1);
		assert.equal(r2.decision.rolledBack, true);
		assert.equal(r2.decision.rolledBackToRound, 1);
		assert.equal(readFileSync(join(dir, "app.txt"), "utf8"), "round-1-good\n");
		assert.throws(() => readFileSync(join(dir, "stray.txt"), "utf8"));

		// A second regression in a row stops the run, again on the best round.
		writeFileSync(join(dir, "app.txt"), "round-3-broken\n");
		const r3 = engine.recordRound({
			run_id: run.runId,
			round: 3,
			changes: CHANGES,
			judges: [
				{
					model: "Claude",
					score: 6.9,
					summary: "Still broken",
					strengths: [],
					improvements: ["Revert"],
				},
			],
		});
		assert.equal(r3.decision.nextAction, "stop");
		assert.equal(r3.decision.retryFromRound, null);
		assert.equal(r3.decision.rolledBackToRound, 1);
		assert.equal(readFileSync(join(dir, "app.txt"), "utf8"), "round-1-good\n");
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("MCP protocol exposes SEP-1865 tools and ui:// resource", () => {
	const init = handleMessage({
		jsonrpc: "2.0",
		id: 1,
		method: "initialize",
		params: { protocolVersion: "2025-06-18" },
	});
	assert.equal(init.result.serverInfo.name, "hill-climb");

	const list = handleMessage({
		jsonrpc: "2.0",
		id: 2,
		method: "tools/list",
		params: {},
	});
	const startTool = list.result.tools.find((t) => t.name === "start_run");
	assert.equal(startTool._meta.ui.resourceUri, LADDER_RESOURCE_URI);
	// One card per run: the later run tools update it in place.
	for (const name of ["record_candidates", "record_round", "get_run", "rollback_to_best"]) {
		const tool = list.result.tools.find((t) => t.name === name);
		assert.equal(tool._meta.ui.resourceUri, undefined, name);
	}
	assert.deepEqual(
		list.result.tools.find((t) => t.name === "get_run")._meta.ui.visibility,
		["model", "app"],
	);

	const res = handleMessage({
		jsonrpc: "2.0",
		id: 3,
		method: "resources/read",
		params: { uri: LADDER_RESOURCE_URI },
	});
	assert.equal(res.result.contents[0].mimeType, MCP_APP_MIME_TYPE);
	assert.match(res.result.contents[0].text, /ui\/initialize/);
	assert.match(res.result.contents[0].text, /ui\/notifications\/tool-result/);
});

const judge = (score) => [
	{ model: "Claude", score, summary: "", strengths: [], improvements: [] },
];

test("record_round stores a revision snapshot that resources/read returns", () => {
	const dir = mkdtempSync(join(tmpdir(), "hill-climb-rev-"));
	try {
		const png = join(dir, "shot.png");
		writeFileSync(png, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
		const run = serverEngine.startRun({
			title: "Revisions",
			rubric: ["Quality"],
			max_rounds: 3,
		});
		const r1 = serverEngine.recordRound({
			run_id: run.runId,
			round: 1,
			judges: judge(6),
			revision: { kind: "image", path: png, title: "Home page" },
		});
		// The snapshot must not change when the file changes after the round.
		writeFileSync(png, "changed");
		const read = handleMessage({
			jsonrpc: "2.0",
			id: 1,
			method: "resources/read",
			params: { uri: r1.run.rounds[0].revision.uri },
		});
		assert.equal(read.result.contents[0].mimeType, "image/png");
		assert.equal(
			read.result.contents[0].blob,
			Buffer.from([0x89, 0x50, 0x4e, 0x47]).toString("base64"),
		);

		const r2 = serverEngine.recordRound({
			run_id: run.runId,
			round: 2,
			changes: CHANGES,
			judges: judge(7),
			revision: {
				kind: "chart",
				points: [
					{ label: "a", value: 1 },
					{ label: "b", value: "x" },
				],
			},
		});
		const chart = handleMessage({
			jsonrpc: "2.0",
			id: 2,
			method: "resources/read",
			params: { uri: r2.run.rounds[1].revision.uri },
		});
		assert.deepEqual(JSON.parse(chart.result.contents[0].text), {
			points: [{ label: "a", value: 1 }],
		});

		assert.throws(
			() =>
				serverEngine.recordRound({
					run_id: run.runId,
					round: 3,
					changes: CHANGES,
					judges: judge(8),
					revision: { kind: "image", path: "shot.png" },
				}),
			/absolute/,
		);
		const missing = handleMessage({
			jsonrpc: "2.0",
			id: 3,
			method: "resources/read",
			params: { uri: "hill-climb://revision/nope/1" },
		});
		assert.equal(missing.error.code, -32002);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("canRestore is true only when a better earlier round is not active", () => {
	const dir = mkdtempSync(join(tmpdir(), "hill-climb-restore-"));
	try {
		execFileSync("git", ["init", "-q"], { cwd: dir });
		writeFileSync(join(dir, "app.txt"), "initial\n");
		const engine = new HillClimbEngine();
		const run = engine.startRun({
			title: "Restore",
			rubric: ["Quality"],
			workspace_path: dir,
			max_rounds: 4,
		});
		writeFileSync(join(dir, "app.txt"), "round-1\n");
		const r1 = engine.recordRound({
			run_id: run.runId,
			round: 1,
			judges: judge(8.2),
		});
		assert.equal(r1.run.canRestore, false);
		writeFileSync(join(dir, "app.txt"), "round-2\n");
		const r2 = engine.recordRound({
			run_id: run.runId,
			round: 2,
			changes: CHANGES,
			judges: judge(8.1),
		});
		assert.equal(r2.run.canRestore, true);
		const restored = engine.rollbackToBest(run.runId);
		assert.equal(restored.run.canRestore, false);
		assert.equal(readFileSync(join(dir, "app.txt"), "utf8"), "round-1\n");
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("ConfigureBroker counts down only after the View is ready", async () => {
	const broker = new ConfigureBroker({
		autoStartMs: 20,
		viewGraceMs: 200,
		holdLimitMs: 60,
	});
	const args = { title: "Page", detected_task_kind: "ui" };

	const auto = broker.open(args);
	assert.equal(auto.defaults.review_kind, "image");
	await new Promise((r) => setTimeout(r, 40));
	assert.equal(broker.ready(auto.setupId).state, "counting");
	const autoResult = await broker.wait(auto.setupId);
	assert.equal(autoResult.outcome, "defaults");
	assert.equal(broker.ready(auto.setupId).state, "done");

	const unseen = new ConfigureBroker({ autoStartMs: 1000, viewGraceMs: 20 });
	const lost = unseen.open(args);
	assert.equal((await unseen.wait(lost.setupId)).outcome, "defaults");

	const held = broker.open(args);
	broker.ready(held.setupId);
	assert.equal(broker.hold(held.setupId), true);
	await new Promise((r) => setTimeout(r, 40));
	assert.equal(
		broker.submit(held.setupId, {
			rounds: 99,
			target_score: 8.3,
			judges: ["a", "a", " b "],
		}).rounds,
		10,
	);
	const chosen = await broker.wait(held.setupId);
	assert.equal(chosen.outcome, "user");
	assert.deepEqual(chosen.settings.judges, ["a", "b"]);
	assert.equal(chosen.settings.target_score, 8.5);

	const timedOut = broker.open(args);
	broker.hold(timedOut.setupId);
	assert.equal((await broker.wait(timedOut.setupId)).outcome, "timeout");

	const cancelled = broker.open(args);
	assert.equal(broker.cancel(cancelled.setupId), true);
	assert.equal((await broker.wait(cancelled.setupId)).outcome, "cancelled");
	assert.equal(broker.cancel(cancelled.setupId), false);
	assert.equal(broker.submit("setup-unknown", {}), null);
	assert.equal(await broker.wait("setup-unknown"), null);
});

test("configure_run returns at once and await_setup returns the chosen settings", async () => {
	const call = (id, name, args) =>
		handleMessage({
			jsonrpc: "2.0",
			id,
			method: "tools/call",
			params: { name, arguments: args },
		});
	const opened = call(7, "configure_run", {
		title: "Digest",
		request: "Polish it",
		detected_task_kind: "writing",
	});
	const setup = opened.result.structuredContent.setup;
	assert.equal(setup.status, "pending");
	assert.equal(setup.defaults.task_type, "writing");

	const waiting = call(8, "await_setup", { setup_id: setup.setup_id });
	assert.equal(typeof waiting.then, "function");
	assert.equal(
		call(9, "configure_ready", { setup_id: setup.setup_id }).result
			.structuredContent.setup.state,
		"counting",
	);
	const submit = call(10, "configure_submit", {
		setup_id: setup.setup_id,
		settings: { rounds: 2 },
	});
	assert.equal(submit.result.isError, undefined);
	const reply = JSON.parse((await waiting).result.content[0].text);
	assert.equal(reply.source, "user");
	assert.equal(reply.settings.rounds, 2);

	const again = call(11, "configure_hold", { setup_id: setup.setup_id });
	assert.equal(again.result.isError, true);

	const resources = handleMessage({
		jsonrpc: "2.0",
		id: 12,
		method: "resources/list",
		params: {},
	});
	assert.deepEqual(
		resources.result.resources.map((r) => r.uri).sort(),
		[CONFIGURE_RESOURCE_URI, LADDER_RESOURCE_URI].sort(),
	);
});

const fullJudge = (model, score) => ({
	model,
	score,
	summary: `${model} view`,
	strengths: [`${model} strength`],
	improvements: [`${model} fix`],
});

test("best-of-N is on by default only for new work, and candidates clamp to 2-10", () => {
	assert.equal(defaultSettings({}).best_of_n, true);
	assert.equal(defaultSettings({}).candidates, 3);
	assert.equal(defaultSettings({ target_exists: true }).best_of_n, false);
	assert.equal(defaultSettings({}).target_score, 9);
	assert.equal(defaultSettings({ default_target_score: 9.6 }).target_score, 9.5);
	assert.equal(defaultSettings({ default_target_score: 12 }).target_score, 10);
	const fallback = defaultSettings({});
	assert.equal(sanitizeSettings({ candidates: 40 }, fallback).candidates, 10);
	assert.equal(sanitizeSettings({ candidates: 1 }, fallback).candidates, 2);
	assert.equal(
		sanitizeSettings({ best_of_n: "yes" }, fallback).best_of_n,
		true,
	);
});

test("pickBestCandidate prefers median, then mean, then the earlier candidate", () => {
	const entry = (candidate, scores) => ({
		candidate,
		medianScore: computeMedian(scores),
		judges: scores.map((score) => ({ score })),
	});
	assert.equal(
		pickBestCandidate([entry(1, [6, 7]), entry(2, [8, 8])]).candidate,
		2,
	);
	assert.equal(
		pickBestCandidate([entry(1, [7, 7, 7]), entry(2, [6, 7, 9])]).candidate,
		2,
	);
	assert.equal(
		pickBestCandidate([entry(1, [7, 8]), entry(2, [8, 7])]).candidate,
		1,
	);
});

test("draw.io requires rendered candidates and rounds and keeps the winning image", (t) => {
	const settings = defaultSettings({ detected_task_kind: "drawio" });
	assert.equal(settings.task_type, "drawio");
	assert.equal(settings.review_kind, "image");
	assert.equal(sanitizeSettings({ review_kind: "text" }, settings).review_kind, "image");

	const dir = mkdtempSync(join(tmpdir(), "hill-climb-drawio-"));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	const engine = new HillClimbEngine();
	const { runId: run_id } = engine.startRun({
		title: "Diagram", task_kind: settings.task_type, rubric: ["Flow"], candidates: 2,
	});
	const judges = [fullJudge("a", 7)];
	const xml = { judges, revision: { kind: "text", text: "<mxfile/>" } };
	assert.throws(() => engine.recordCandidates({ run_id, candidates: [xml, xml] }), /rendered diagram/);
	assert.throws(() => engine.recordRound({ run_id, judges }), /rendered diagram/);

	const path = join(dir, "diagram.png");
	const revision = { kind: "image", path };
	writeFileSync(path, "winning export");
	const { decision } = engine.recordCandidates({
		run_id,
		candidates: [{ judges, revision }, { judges: [fullJudge("b", 8)], revision }],
	});
	writeFileSync(path, "next export");
	const { run } = engine.recordRound({ run_id, from_candidate: decision.winner });
	const snapshot = engine.getRevision(run.rounds[0].revision.uri);
	assert.equal(Buffer.from(snapshot.blob, "base64").toString(), "winning export");
	assert.throws(() => engine.recordRound({ run_id, changes: CHANGES, ...xml }), /rendered diagram/);
});

test("record_candidates picks a seed that round 1 reuses without new judging", () => {
	const engine = new HillClimbEngine();
	const run = engine.startRun({
		title: "Landing",
		rubric: ["Clarity"],
		candidates: 3,
	});
	assert.equal(run.candidateCount, 3);
	assert.throws(
		() =>
			engine.recordCandidates({
				run_id: run.runId,
				candidates: [{ label: "A", judges: [fullJudge("x", 5)] }],
			}),
		/at least 2 candidates/,
	);

	const { decision } = engine.recordCandidates({
		run_id: run.runId,
		candidates: [
			{ label: "Cards", judges: [fullJudge("a", 6), fullJudge("b", 6.5)] },
			{
				label: "Hero",
				judges: [fullJudge("a", 8), fullJudge("b", 7.5)],
				revision: { kind: "text", text: "hero" },
			},
			{ label: "List", judges: [fullJudge("a", 5), fullJudge("b", 5)] },
		],
	});
	assert.equal(decision.winner, 2);
	assert.equal(decision.winnerLabel, "Hero");
	assert.deepEqual(parseRevisionUri(`hill-climb://revision/${run.runId}/c2`), {
		runId: run.runId,
		candidate: 2,
	});
	assert.throws(
		() => engine.recordCandidates({ run_id: run.runId, candidates: [] }),
		/already recorded/,
	);
	assert.throws(
		() =>
			engine.recordRound({ run_id: run.runId, round: 1, from_candidate: 9 }),
		/Unknown best-of-N candidate/,
	);

	const { run: after } = engine.recordRound({
		run_id: run.runId,
		round: 1,
		from_candidate: 2,
	});
	const r1 = after.rounds[0];
	assert.equal(r1.medianScore, 7.8);
	assert.equal(r1.summary, "Best-of-3 pick: Hero");
	assert.equal(engine.getRevision(r1.revision.uri).text, "hero");
	assert.throws(
		() =>
			engine.recordRound({ run_id: run.runId, round: 2, from_candidate: 2 }),
		/only for round 1/,
	);
});

test("record_candidates fails for a run without a best-of-N stage", () => {
	const engine = new HillClimbEngine();
	const run = engine.startRun({
		title: "Fix",
		rubric: ["Clarity"],
		candidates: 1,
	});
	assert.equal(run.candidateCount, 0);
	assert.throws(
		() => engine.recordCandidates({ run_id: run.runId, candidates: [] }),
		/no best-of-N stage/,
	);
});

test("record_round numbers rounds by order, not by the agent's round value", () => {
	const engine = new HillClimbEngine();
	const run = engine.startRun({
		title: "Numbering",
		task_kind: "writing",
		rubric: ["Clarity"],
		max_rounds: 3,
		target_score: 9.5,
	});
	const judge = (score) => [{ model: "A", score, summary: "s" }];
	engine.recordRound({ run_id: run.runId, round: 1, judges: judge(6) });
	const second = engine.recordRound({
		run_id: run.runId,
		round: 3,
		changes: CHANGES,
		judges: judge(7),
	});
	assert.deepEqual(
		second.run.rounds.map((r) => r.round),
		[1, 2],
	);
	assert.equal(second.decision.nextAction, "revise");
});

test("record_round rejects a later round with fewer than 3 changes", () => {
	const engine = new HillClimbEngine();
	const run = engine.startRun({
		title: "Steer",
		task_kind: "ui",
		rubric: ["Clarity"],
	});
	const judge = (score) => [{ model: "A", score, summary: "s" }];
	engine.recordRound({ run_id: run.runId, round: 1, judges: judge(6) });
	assert.throws(
		() =>
			engine.recordRound({
				run_id: run.runId,
				round: 2,
				judges: judge(7),
				changes: ["Only one change", "only one change"],
			}),
		/at least 3 concrete changes/,
	);
	const { run: after } = engine.recordRound({
		run_id: run.runId,
		round: 2,
		judges: judge(7),
		changes: CHANGES,
	});
	assert.deepEqual(after.rounds[1].changes, CHANGES);
});
