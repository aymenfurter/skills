# Regression Review Plugin (MCP App + Skill)

Zero-dependency Copilot plugin for differential regression review. The base branch is the control and the PR branch is the experiment. Only end-to-end behavior counts as evidence.

It has one inline MCP App View, `ui://regression-review/board`. The View shows two states:

- **Plan**: the ranked risk bars, before execution. Each bar is labeled with the user-visible failure. The card polls the server and updates live while the agent runs the probes.
- **Result**: the `FROM → TO` transition of each risk, then three cards: the open-risk reduction, the confirmed findings, and the verdict (`LGTM`, `LIKELY OK`, or `NEEDS WORK`).

The server calculates the levels, the residual scores, the reduction, and the verdict. Thus the agent cannot round or color them incorrectly.

## Tools

- `review_plan`: start a review with the scored risks. Shows the Plan card.
- `update_risks`: record probe outcomes. The Plan card updates live.
- `finish_review`: close the review. Shows the Result card.
- `get_review`: read the current state. The View uses it to poll.

The server keeps each review in memory and also writes it to disk. Thus a reopened conversation still shows the correct card after an app restart. The default folder is `<tmpdir>/regression-review`. Set `REGRESSION_REVIEW_STATE_DIR` to use a different folder. The server keeps the 20 newest reviews.

## Contents

- `plugin.json` and `.mcp.json`: plugin manifest and local stdio MCP server declaration.
- `mcp-server/server.mjs`: stdio JSON-RPC 2.0 MCP server with SEP-1865 MCP App UI resources.
- `mcp-server/engine.mjs`: risk scoring, residuals, transitions, verdict, and review persistence.
- `mcp-server/ui-kit.mjs`: shared View styles and the host bridge.
- `mcp-server/board-ui.mjs`: the Plan and Result View.
- `skills/regression-review/SKILL.md`: the review workflow.

## Validation

```bash
node --test plugins/regression-review/mcp-server/engine.test.mjs
```
