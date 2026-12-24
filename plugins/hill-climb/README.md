# Hill Climb Plugin (MCP App + Skill)

Zero-dependency Copilot plugin for multi-judge pairwise hill climbing. It has two inline MCP App Views:

- `ui://hill-climb/configure`: the setup card. It shows the task type, the revision kind, best-of-N sampling, the rounds, the target score, and the judges. `configure_run` returns at once so that the app can show the card. The card counts down for 10 seconds and then starts with the defaults. A change stops the countdown. The agent calls `await_setup` to get the final settings.
- `ui://hill-climb/ladder`: the score ladder. Only `start_run` shows it. The card then reads `get_run` every 1.5 seconds and updates in place until the run is finished. When best-of-N sampling is on, a **Best of N** row comes first. Expand it to see each candidate, its score, and the picked one. Each round shows a score sparkline. Expand a round to see its revision (screenshot, text, or chart) and the judge critiques. **Restore best** restores the best round's workspace files.

Both Views stay inline in the conversation.

## draw.io

Example: `/hill-climb architecture.drawio for two rounds. Make the data flow easier to follow.`

Use draw.io Desktop with `drawio` on `PATH` or an equivalent PNG exporter.
The agent edits the `.drawio` source and gives each judge the rendered PNG,
not the XML. The setup card selects **draw.io** and locks the revision to
**Image**. The [diagram workflow](skills/hill-climb/DRAWIO.md) keeps each
source with its render and delivers the best pair. The server stores image
revisions in memory, not permanent backups of the source.

## Best-of-N sampling

Best-of-N sampling (also called generate-then-rank) addresses a weak first idea. Before round 1, the agent makes N different first drafts (2–10, default 3). The judges score all of them, and `record_candidates` keeps the draft with the highest median score. A tie goes to the higher mean score, then to the earlier candidate. Round 1 then uses the winner (`record_round` with `from_candidate`) and does not judge it again.

The setup card turns the stage on by default for new work and off when `configure_run` gets `target_exists: true`. The user can change both settings on the card.

## Contents

- `plugin.json` and `.mcp.json`: plugin manifest and local stdio MCP server declaration.
- `mcp-server/server.mjs`: stdio JSON-RPC 2.0 MCP server with SEP-1865 MCP App UI resources. `resources/read` also returns stored revisions (`hill-climb://revision/<run>/<round>`, and `hill-climb://revision/<run>/c<n>` for best-of-N candidates).
- `mcp-server/configure.mjs`: setup defaults, settings validation, and the broker that keeps each setup until the user or the countdown starts the run. `await_setup` waits on it.
- `mcp-server/engine.mjs`: score median, stopping criteria, revision snapshots, and in-memory git workspace checkpoint and rollback. A regression restores the best round and retries; 2 regressions in a row stop the run.
- `mcp-server/ui-kit.mjs`: shared View styles and the host bridge.
- `mcp-server/configure-ui.mjs`: the setup card View.
- `mcp-server/ladder-ui.mjs`: the score ladder View.
- `skills/hill-climb/SKILL.md`: the hill-climb workflow.

## Validation

```bash
node --test plugins/hill-climb/mcp-server/*.test.mjs
```
