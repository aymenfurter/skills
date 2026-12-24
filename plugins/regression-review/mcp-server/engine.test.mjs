import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
	levelFor,
	ReviewEngine,
	residualFor,
	riskScore,
	summarize,
	transitionFor,
} from "./engine.mjs";

test("score is severity times likelihood, with a capped history bump", () => {
	assert.equal(riskScore("critical", "likely"), 12);
	assert.equal(riskScore("high", "possible"), 6);
	assert.equal(riskScore("high", "possible", true), 9);
	assert.equal(riskScore("low", "likely", true), 3);
});

test("levels follow the 1-3, 4-6, 7-9, 10-12 bands", () => {
	assert.deepEqual(
		[1, 3, 4, 6, 7, 9, 10, 12].map(levelFor),
		["LOW", "LOW", "MODERATE", "MODERATE", "ELEVATED", "ELEVATED", "SEVERE", "SEVERE"],
	);
});

test("residual rounds up after a pass and stays put otherwise", () => {
	assert.equal(residualFor(9, "pass", "proven"), 3);
	assert.equal(residualFor(9, "pass", "unproven"), 5);
	assert.equal(residualFor(9, "blocked", "not_applicable"), 9);
	assert.equal(residualFor(9, "regression", "proven"), null);
});

function sampleReview(engine) {
	return engine.createReview({
		title: "Cart totals",
		risks: [
			{ id: "R3", label: "Search is stale", severity: "medium", likelihood: "likely" },
			{ id: "R1", label: "Totals miss tax", severity: "critical", likelihood: "likely" },
			{ id: "R2", label: "Filters lost", severity: "high", likelihood: "likely" },
		],
	});
}

test("plan sorts risks by score, highest first", () => {
	const review = sampleReview(new ReviewEngine());
	assert.deepEqual(
		review.risks.map((r) => r.id),
		["R1", "R2", "R3"],
	);
	assert.equal(review.phase, "plan");
});

test("a finding gives NEEDS WORK and leaves the reduction to the other risks", () => {
	const engine = new ReviewEngine();
	const { reviewId } = sampleReview(engine);
	engine.updateRisks({
		review_id: reviewId,
		updates: [
			{ id: "R1", classification: "pass", sensitivity: "proven" },
			{ id: "R2", classification: "inconclusive" },
			{ id: "R3", classification: "regression", sensitivity: "proven" },
		],
	});
	const review = engine.finishReview({ review_id: reviewId });
	assert.deepEqual(review.summary, {
		openRiskReduction: 43,
		findings: 1,
		critHighConclusive: 1,
		critHighTotal: 2,
		unresolved: ["R2"],
		verdict: "NEEDS WORK",
	});
	assert.deepEqual(transitionFor(review.risks[0]), {
		from: "SEVERE",
		to: "LOW",
		tone: "pass",
	});
	assert.equal(transitionFor(review.risks[2]).to, "CONFIRMED MEDIUM");
});

test("verdict is LGTM only when every risk has conclusive evidence", () => {
	const engine = new ReviewEngine();
	const { reviewId } = sampleReview(engine);
	engine.updateRisks({
		review_id: reviewId,
		updates: [
			{ id: "R1", classification: "pass", sensitivity: "proven" },
			{ id: "R2", classification: "expected_difference", sensitivity: "proven" },
		],
	});
	const partial = engine.finishReview({ review_id: reviewId });
	assert.equal(partial.summary.verdict, "LIKELY OK");
	assert.equal(partial.risks[2].result.classification, "not_tested");

	const all = new ReviewEngine();
	const second = sampleReview(all);
	all.updateRisks({
		review_id: second.reviewId,
		updates: ["R1", "R2", "R3"].map((id) => ({
			id,
			classification: "pass",
			sensitivity: "proven",
		})),
	});
	assert.equal(summarize(all.finishReview({ review_id: second.reviewId })).verdict, "LGTM");
});

test("running updates mark risks without a result", () => {
	const engine = new ReviewEngine();
	const { reviewId } = sampleReview(engine);
	const review = engine.updateRisks({ review_id: reviewId, updates: [{ id: "R2" }] });
	assert.equal(review.risks.find((r) => r.id === "R2").status, "running");
	assert.equal(review.phase, "running");
});

test("a new engine with the same stateDir finds the review after a restart", () => {
	const stateDir = mkdtempSync(join(tmpdir(), "rr-state-"));
	try {
		const first = new ReviewEngine({ stateDir });
		const { reviewId } = sampleReview(first);
		first.updateRisks({ review_id: reviewId, updates: [{ id: "R1", classification: "pass", sensitivity: "proven" }] });
		const restarted = new ReviewEngine({ stateDir });
		const review = restarted.getReview(reviewId);
		assert.equal(review.risks.find((r) => r.id === "R1").status, "done");
		assert.notEqual(sampleReview(restarted).reviewId, reviewId);
	} finally {
		rmSync(stateDir, { recursive: true, force: true });
	}
});

test("bad input fails with a clear message", () => {
	const engine = new ReviewEngine();
	assert.throws(() => engine.createReview({ risks: [] }), /at least one risk/);
	assert.throws(
		() => engine.createReview({ risks: [{ label: "x", severity: "huge", likelihood: "likely" }] }),
		/severity must be one of/,
	);
	const { reviewId } = sampleReview(engine);
	assert.throws(
		() => engine.updateRisks({ review_id: reviewId, updates: [{ id: "R9" }] }),
		/Unknown risk id/,
	);
	engine.finishReview({ review_id: reviewId });
	assert.throws(
		() => engine.updateRisks({ review_id: reviewId, updates: [{ id: "R1" }] }),
		/finished/,
	);
});
