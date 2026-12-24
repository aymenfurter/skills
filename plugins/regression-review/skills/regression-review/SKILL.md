---
name: regression-review
description: Review a pull request for user-visible regressions by running risk-based ephemeral end-to-end tests against both the base and PR revisions, then report evidence-backed results and draft review comments. In the GitHub Copilot app, the plan and the result show as a live inline MCP App card. Use for any regression, blast-radius, or differential PR review.
---

# Differential Regression Review

This skill uses the `regression-review` MCP App for the Plan and the Result in the GitHub Copilot app.

The base branch is the control, the PR branch is the experiment. Reading code produces hypotheses. Only end-to-end behavior counts as evidence.

- Pin intent from the PR description, linked issues, and spec. Ask the user only when the written intent can't settle a question (the sources contradict each other, or a test finds a difference none of them explain), or when a found regression needs a check that it isn't intentional. If no PR exists, ask for one comparison point (branch, tag, or commit) and review locally.

- Assume every risky change broke something, then write ephemeral e2e tests to catch it. When subagents are available, have 2-3 identify risks independently from the intent, diff, and history, each on the most capable current model at maximum reasoning effort, across different providers if possible (2026: Fable 5 Max, Opus 5 Max, GPT-5.6 Sol Max, Grok 4.6), then merge and deduplicate before scoring. Their analysis is hypotheses, never evidence. These tests are probes: built in the disposable worktrees for this review only, never added to the PR or the real test suite, and deleted at the end. A change is exonerated only by surviving them. Being disposable is an advantage: push each test as close to production behavior as possible, using real dependencies, staging endpoints, and even local credentials that could never be committed to CI. The safety rules below still bind, and when in doubt whether something is safe to touch, ask the user. Each hypothesis must trace a causal chain from the diff; skip invented disasters and assertions on differences no user would notice. Plan up to 100 numbered tests at public boundaries (browser, API, CLI, service contract), highest severity first, spread across four classes: the new feature's contract, preservation of adjacent journeys the diff didn't touch (including paths that must still fail correctly: permission denials, validation rejections), realistic limits, and recovery or compatibility paths. Risks outside the new feature count. Also cover: flag states guarding changed code (test the production default; ask if unclear), clock variation when the diff touches time or timezone logic, and writes read back through a public interface. Out of scope unless asked: resource leaks, observability, accessibility.

- Create two disposable worktrees with equivalent setup, one at the PR head and one at the merge-base. Treat the checkout and branches as read-only. Never commit or push. Delete all temporary files; the final `git status` must match the initial one. Restore pinned dependencies in each worktree. If using CI artifacts, verify each against its revision and platform. Use the repository's existing e2e framework, building a minimal harness only if none exists. Run unchanged base controls before matched probes. If a control fails, isolate the cause and report the blocker for that probe only. Continue independent journeys.

- Run each test twice on PR and once on base, transferring only the test changes. Parallelize for elapsed time only across isolation: the two worktrees may run concurrently, and test groups too when they share no state, ports, services, or rate limits. Default to sequential; rerun any flaky parallel result sequentially before classifying it. Execution subagents also take the strongest available model, but one step below maximum reasoning effort (e.g., GPT-5.6 on very high). A regression means base passes, PR fails consistently, and the failure is the predicted, unintended user effect. Classify everything else as Pass, Expected difference, Expected absent (verified missing on base), Inconclusive, Blocked, or Not tested, each with a reason. For Critical and High risks, show the test can fail for the predicted fault, failing at the assertion rather than from a crash or setup error. A regression can also be non-functional: a journey consistently slower on the PR by a margin users would feel, compared as medians over repeated runs rather than single timings, meets the same gate.

- Score each risk as S (Critical 4 to Low 1) times P (Likely 3 to Remote 1), and expect defects: human industry rates run 10-20 per 1,000 new lines, and studies find AI-authored code carries more review issues, not fewer. Also check each changed area's git history (SZZ-style: fix and revert commits point back to the changes that caused them): if its past commits were often followed by fixes or reverts, bump its P one level. History ranks risks; it is never evidence of a regression. Residual score = pre-score times 1/4 after a pass with proven sensitivity, 1/2 after an unproven pass, 1 otherwise, including when the trigger environment (an unavailable OS, say) was never exercised. Round residuals up to whole points. A confirmed regression becomes a finding at certainty, where severity is all that remains. Scores are rankings, not probabilities.

- Run nothing destructive against production. Get approval before side effects. Secrets may be used to run tests but never recorded in commands, fixtures, logs, screenshots, or output.

**Output:** Show ranked risk bars as the plan before execution (bar length = score, sort order = test order). Label each bar with the concrete user-visible failure — what breaks, for whom — never with a description of the test that probes it. In text, draw each bar on a fixed 12-cell track, one cell per score point: `█` open risk, `▒` retired, `░` unused track, findings full-width `▓`, all in a monospace code block with aligned columns. Display levels, never raw scores: LOW 1-3, MODERATE 4-6, ELEVATED 7-9, SEVERE 10-12; after execution show only each `FROM → TO` transition in the result table, with no trailing comment or reason, plus the percent reduction in open risk and the share of Critical/High risks with conclusive evidence. Give outcome reasons only in the numbered results below the table. Sample:

```
R1  ████████████  SEVERE    Guest checkout shows totals without tax
R2  █████████░░░  ELEVATED  Saved filters lost after profile edit
R3  ██████░░░░░░  MODERATE  Search returns stale results after rename
```
```
R1  ███▒▒▒▒▒▒▒▒▒  SEVERE → LOW
R2  █████████░░░  ELEVATED → ELEVATED
R3  ▓▓▓▓▓▓▓▓▓▓▓▓  MODERATE → CONFIRMED MEDIUM
Open risk −67% · 1 finding · Critical/High conclusive: 2 of 3
```

**GitHub Copilot app rendering (MCP App):** When the `regression-review`
MCP server is available, use its tools for the Plan and the Result. Do not
draw the monospace blocks, KaTeX tables or cards yourself. The cards show
levels, transitions, tracks, the numbered results, the open-risk reduction,
the findings and the verdict. The server calculates all of them from your
input, with the rules above.

1. Before E2E execution, call `review_plan` once. Give `title`, `base`,
   `head` and every risk: `id`, the user-visible failure as `label`,
   `severity` (critical, high, medium, low), `likelihood` (likely, possible,
   remote), `history_bump`, `area` and `hypothesis`. The server sorts the
   risks by score. Test in the order that it returns.
2. When the tests of a risk start, call `update_risks` with `{id}`. When its
   runs are done, call `update_risks` with `id`, `classification`,
   `sensitivity`, `base`, `pr_runs` (two short results) and `reason`. You can
   send more than one update in one call. The plan card shows the progress
   live.
3. After all runs, call `finish_review` once. It shows the Result card.
4. Do not repeat the cards as text. After the card, write only:
   - one sentence with the verdict and the open-risk reduction,
   - the unresolved risks and the verification they need,
   - the draft review comments or the recommended actions (see below),
   - the offer of another iteration, if it applies.

If the `regression-review` tools are not available, use the monospace
format above, then give the cards as one line:
`Open risk −NN% · N findings · Verdict`.

The numbered results (base behavior, both PR runs, sensitivity,
classification and reason) are in the Result card. Without the MCP App, give
them as a numbered list below the Result block. Include no test code and make
no production fixes.

If a PR exists, give evidence-backed draft review comments anchored as
`<path>:<line>`. Never post them without explicit user confirmation. If
there are no comments, write `No evidence-backed review comments.`

If no PR exists, give a prioritized list of recommended actions based on
confirmed findings and unresolved risks. Include the related risk ID,
expected corrected behavior, and required verification.

The verdict follows these rules. The MCP App applies them for you:

- `LGTM`: there are no confirmed regressions, no required follow-up
  actions, and all Critical/High risks have conclusive evidence.
- `LIKELY OK`: there are no confirmed regressions, but some risks
  remain open, blocked, inconclusive, or untested. Do not call the PR safe.
  In the text, name the unresolved risks and required verification.
- `NEEDS WORK`: there is one or more confirmed regressions.

Do not describe blocked, inconclusive, or untested results as confirmed
regressions. Never submit a review, approve a PR, post comments, or make
fixes without explicit user confirmation.

If the run uncovered something new, end by offering the user another iteration: reassess the risks with what was learned and propose the additional verification it suggests.
