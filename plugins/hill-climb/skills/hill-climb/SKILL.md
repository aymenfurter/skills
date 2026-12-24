---
name: hill-climb
description: Improve UI, text, draw.io diagrams, code or architecture with independent judges and an inline MCP App score ladder. Use for /hill-climb, UI or text hill climbs, and requests to hill-climb a .drawio file by comparing rendered diagrams.
---

# Hill Climb (Comparative Pairwise / Delta Judging)

Improve a work product over the rounds that the user selects (3 by default) using independent multi-model judges, pairwise before-vs-current scoring, and automatic regression rollback through the `hill-climb` MCP App.

## Prerequisites

- The `hill-climb` MCP server provides: `configure_run`, `await_setup`, `start_run`, `record_candidates`, `record_round`, `get_run`, and `rollback_to_best`.
- The `configure_ready`, `configure_hold`, `configure_submit`, and `configure_cancel` tools are for the setup card only. Do not call them.
- Use the same rubric and judge panel throughout a run. Include each judge's model ID in its result.

## Workflow

### 1. Show the setup card

1. Inspect the current deliverable (git diff, modified files, or latest assistant output).
2. Call `hill-climb:configure_run` with `title`, a one-sentence `request`, and your best guess for `detected_task_kind` (`ui`, `code`, `writing`, `design`, `drawio` for `.drawio` files, `slides`, `icons`, `analysis`, or `general`). Set `target_exists` to `true` when the user asks to improve work that already exists (a file, a screen, a diff, or text in the conversation). Set it to `false` for new work. When the user gives a number of rounds or a target score, pass it as `default_rounds` or `default_target_score`, so that the card shows it.
3. `configure_run` returns at once with a `setup_id`, and the app shows the card. The card shows the task type, the revision kind, best-of-N sampling, the rounds, the target score, and the judges. Best-of-N sampling is on by default only when `target_exists` is `false`. It starts with the defaults after a 10-second countdown. When the user changes a setting, the countdown stops and the card waits for **Start now**.
4. Call `hill-climb:await_setup` with the `setup_id` immediately. Do not write a reply between the two calls. `await_setup` returns when the user starts or cancels, or when the countdown ends.
5. If the result has `status: "cancelled"`, stop. Do not call `start_run`.
6. Otherwise, use `settings` from the result in the steps that follow.

### 2. Define the rubric and start the run

1. Choose 3–5 concrete rubric criteria tailored to the user's request.
   - **UI:** Use the existing components and reference screenshots. Compare clarity, usability and consistency at the same viewport and state.
   - **Writing:** Establish the purpose, audience, channel, facts, tone and length limit. Trim each draft before review. Ask judges to flag factual changes and assess whether the reader can complete the intended task.
   - **draw.io:** Follow [the diagram workflow](DRAWIO.md) before starting. Edit the source and judge the rendered image, including for best-of-N.
2. Call `hill-climb:start_run`:
   - `title`: short label (for example `"Weekly Digest screen"` or `"Auth refactor"`).
   - `task_kind`: `settings.task_type`.
   - `rubric`: the 3–5 criteria.
   - `workspace_path`: absolute git workspace path (when editing files) so the server captures checkpoints and can roll back regressions automatically.
   - `max_rounds`: `settings.rounds`.
   - `target_score`: `settings.target_score`.
   - `focus`: optional user-requested focus.
   - `candidates`: `settings.candidates` when `settings.best_of_n` is `true`, otherwise `0`.

### 3. Best-of-N sampling (only when `settings.best_of_n` is `true`)

The first idea is often not the best one. Before round 1, make `settings.candidates` first drafts and keep the best one as the seed of the climb. Skip this section when `settings.best_of_n` is `false`.

1. **Make the candidates.** Make each candidate a different approach (layout, structure, tone, or algorithm), not a small change of one idea. Give each candidate a short `label` and a one-sentence `summary` of the approach. For file-based work, make the candidates one after the other in the workspace (or in a scratch directory), capture a revision of each, then reset the files before the next candidate.
2. **Score all candidates together.** Launch one judge subagent per model in `settings.judges`, as in round 1. Give each judge all candidates in one call, with the same grading scale. Ask for one JSON object per candidate, in candidate order: `[{"candidate": 1, "score": 6.5, "summary": "...", "strengths": ["..."], "improvements": ["..."]}, ...]`.
3. **Record them.** Call `hill-climb:record_candidates` with `run_id` and `candidates`: an array of `{ label, summary, revision, judges }` in candidate order. Each `judges` array holds one result from each judge model for that candidate. The server picks the candidate with the highest median score and returns `winner`.
4. **Apply the winner.** Put the winning candidate in the workspace or in the output.
5. **Record round 1 from the winner.** Call `hill-climb:record_round` with `run_id`, `round: 1`, and `from_candidate: <winner>`. Do not send `judges` or a `revision`. The server reuses the winner's scores and revision, and saves a checkpoint of the workspace. Then go to section 5 (Rounds 2..N). Do not do section 4.

### 4. Evaluate Round 1 (Baseline) with parallel judges

Launch one parallel `task` subagent (`agent_type: "explore"`, `mode: "sync"`) for each model in `settings.judges`. Set the `model` of each subagent to that judge model.

Give every judge:
- The original user request and rubric.
- The current deliverable (exact diff/code or output text; for UI tasks, include any visual inspection evidence or screenshot path if captured).
- This strict grading instruction:

> Grade strictly on a 0.0–10.0 scale (one decimal place):
> - 4.0–5.9: weak or generic baseline with major structural, functional, or craft gaps
> - 6.0–6.9: functional baseline with clear structural or polish gaps
> - 7.0–7.9: solid work with noticeable room for higher-leverage improvement
> - 8.0–8.9: strong, cohesive work with clear hierarchy and minor remaining flaws
> - 9.0–9.5: exceptional, shipping-grade craft
> - 9.6–10.0: virtually flawless
>
> Do not inflate scores. Return ONLY valid JSON:
> `{"score": 6.5, "summary": "one sentence", "strengths": ["..."], "improvements": ["high-leverage structural improvement 1", "..."]}`

Call `hill-climb:record_round` with `run_id`, `round: 1`, the parsed judge objects, and a `revision` of kind `settings.review_kind`:

- `image`: capture a screenshot of the rendered UI to an absolute path (PNG, JPEG, WebP, or GIF, 2 MB maximum). Pass `{ "kind": "image", "path": "/abs/path.png", "title": "..." }`.
  - For `drawio`, use the fresh PNG export that all judges inspected.
  - For `slides`, render the deck as one contact sheet with all slides in reading order.
  - For `icons`, render the icon set as one grid at each target size, on a light and a dark background.
- `text`: pass the code, diff, or prose that the judges scored: `{ "kind": "text", "text": "...", "language": "tsx" }`.
- `chart`: pass the measured values: `{ "kind": "chart", "points": [{ "label": "p95", "value": 120 }] }`.

The server keeps a copy of each revision. The user can expand each round in the score ladder to see the revision and the judge critiques.

### 5. Revise and pairwise re-judge (Rounds 2..N)

While `decision.next_action === "revise"`:

1. **Act at once, with bold structural changes.** Do not reply to the user and do not ask for approval between rounds. Each round is a large step, not a polish pass.
   - Apply every item in `must_apply` from the last `record_round` result. Each item must cause a change that a judge can see in the new revision.
   - Then address the other items in `structural_improvements`, if you can do so without a regression.
   - Prefer changes to structure, layout, flow, information hierarchy, or behavior. Changes to spacing, color, or wording only are not sufficient for a round.
   - Preserve every item in `keep_strengths` (no regressions).
   - Verify the build, tests, or rendered UI before re-judging.
   - Write down each concrete change that you made. `record_round` rejects rounds 2 and later that have fewer than 3 items in `changes`.
2. **Re-judge pairwise (Previous vs. Current)**:
   - Launch the same parallel judge models with both the **Previous round snapshot** (previous diff/summary + previous median score) and the **Current round snapshot**.
   - Instruct judges:
     - Compare Previous vs. Current directly.
     - Reward substantial structural upgrades that clearly outperform the previous version.
     - Penalize timid or cosmetic-only edits that leave the main gaps intact.
     - Score lower than the previous round if regressions, broken layout/logic, or clutter were introduced.
3. **Record the round** via `hill-climb:record_round`, with a new `revision`, a one-sentence `summary`, and `changes` (at least 3 concrete changes, one per item). The score ladder shows the changes for each round.
   - If the median score reaches `target_score`, stalls for 2 rounds, hits `max_rounds`, or regresses below `best_score - 0.15` in 2 rounds in a row, the MCP server returns `next_action: "stop"`.
   - On a regression, the MCP server automatically restores the best-scoring round's workspace files and shows a rollback notice in the score ladder. If rounds remain, it returns `next_action: "revise"` with `retry_from_round`. Start again from that best round and try a different structural approach. Do not repeat the change that regressed.

### 6. Finish cleanly

For UI and writing, show the original and best result together. For draw.io, deliver the best editable source and its matching PNG.

Only `start_run` shows the score ladder card. The card updates in place for each later call, so do not call `get_run` to show it again. When a better earlier round is not active in the workspace, the ladder shows **Restore best**. The user can select it to call `rollback_to_best`. Summarize the score progression (`R1 -> Best`), key structural upgrades, and whether any rollback occurred.
