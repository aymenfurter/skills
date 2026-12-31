# Skills

One Copilot marketplace with three independently installable plugins.

| Plugin | Contents |
| --- | --- |
| [Hill Climb](plugins/hill-climb/README.md) | Improve UI, text, code or draw.io diagrams with independent judges, a live score ladder and rollback. [Demo](docs/media/hill-climb.gif) |
| [Regression Review](plugins/regression-review/README.md) | Compare base and PR behavior with temporary end-to-end tests. Follow the live risk plan and result card. [Demo](docs/media/regression-review.gif) |
| [aymenfurter-skills](plugins/aymenfurter-skills/plugin.json) | Seven skills that do not require an MCP server. |

## Install

Add `aymenfurter/skills` in Copilot's marketplace settings or use the CLI.
Install only the plugins you need. For a local checkout, replace
`aymenfurter/skills` with the absolute path to the repository root.

```bash
copilot plugin marketplace add aymenfurter/skills
copilot plugin install hill-climb@aymenfurter-skills
copilot plugin install regression-review@aymenfurter-skills
copilot plugin install aymenfurter-skills@aymenfurter-skills
```

Both MCP Apps use Node.js 18 or later without npm dependencies. If available,
enable **Settings > Experimental > Inline MCP Apps** in GitHub Copilot and
restart the app to see the cards.

**Upgrading:** Update the general plugin to version 2 and install the two
MCP plugins separately. Remove older copies from `aymenfurter-mcp-apps` or
standalone installations to avoid duplicate skills. Use `/hill-climb` instead
of `/ui-hill-climb` or `/text-hill-climb`, and `/regression-review` instead
of `/differential-regression-review`. In version 2.2, `/cost-by-outcome`
replaces `/pr-costs`.

For example, ask `/hill-climb system.drawio to reduce connector crossings`.
This requires a PNG exporter such as draw.io Desktop and judges that can
inspect images. The result includes editable source and a matching PNG.

## General skills

| Skill | Purpose |
| --- | --- |
| [Clean-room design review](plugins/aymenfurter-skills/skills/clean-room-design-review/SKILL.md) | Rebuild a pull request's required outcomes without its design, then compare both designs. |
| [Draw.io pitch](plugins/aymenfurter-skills/skills/drawio-pitch/SKILL.md) | Research the subject and visual direction, then create a dense A5 diagram and PNG. |
| [Draw.io iterate](plugins/aymenfurter-skills/skills/drawio-iterate/SKILL.md) | Complete at least four PNG review passes: an 800% diagram-code increase, then corrections only. |
| [Narrated PR walkthrough](plugins/aymenfurter-skills/skills/narrated-pr-walkthrough/SKILL.md) | Create an animated HTML walkthrough by default, or a narrated MP4 video when requested. |
| [Cost by outcome](plugins/aymenfurter-skills/skills/cost-by-outcome/SKILL.md) | Use `/cost-by-outcome` to see estimated AI Credits by topic and repository, plus the top 20 pull requests. Copilot Decisions can help classify the work. [Chat report format](plugins/aymenfurter-skills/skills/cost-by-outcome/SKILL.md#report-template) |
| [Simple diff](plugins/aymenfurter-skills/skills/simple-diff/SKILL.md) | Show only key changes in a before-and-after HTML file, without test code or boilerplate, on a `#121213` background. |
| [Poka-yoke](plugins/aymenfurter-skills/skills/poka-yoke/SKILL.md) | Find repeated agent mistakes and make them impossible through architecture, types, lint/hooks/CI, behavior tests, and verified evals. |

Use `drawio-pitch` for the initial proposal, then `drawio-iterate` to refine it.
The skills do not prescribe a visual style or PNG export tool.
Differential regression review requires Git and the target project's test dependencies.
Clean-room design review requires Git, Python 3, and an agent tool that can start a separate autonomous agent.
Narrated PR walkthrough uses HTML by default. The video option requires both
draw.io skills, GPT-6 Astra subagents, a draw.io PNG export tool, Docker,
FFmpeg, and FFprobe. The skill works best with a Claude Opus 5.5 or higher
subagent for the HTML option. The video option uses the model requirements in
its instructions and the linked draw.io skills.
Use `simple-diff` for a short HTML explanation instead of a full walkthrough.
It uses a self-contained HTML template with syntax highlighting and no external libraries.

### Individual general skills

From a local checkout, use GitHub CLI 2.90.0 or later:

```bash
gh skill install ./plugins/aymenfurter-skills --all \
  --from-local --agent github-copilot --scope user
```

To install one skill, replace `--all` with its name.
Use either the plugin or individual skill installation to avoid duplicate
copies.

## Diagram samples

**Recommended model: GPT-6 Astra.** It delivered the best result in this comparison.
Both models refined the same AI Engineer Coach draft through four
`drawio-iterate` passes.

### GPT-6 Astra

![AI Engineer Coach architecture: local analysis, hosting environments, and optional model calls](samples/ai-engineer-coach-gpt-6-astra.png)

<details>
<summary>GPT-5.6 Sol reference output</summary>

Kept for comparison only. This version has clipped labels and omits some
secondary connectors that are present in the Astra result.

![AI Engineer Coach architecture reference produced by GPT-5.6 Sol](samples/ai-engineer-coach-gpt-5.6-sol.png)

</details>

[Source and asset credits](samples/NOTICE.md).

## Source and license

The [marketplace catalog](.github/plugin/marketplace.json) lists the plugins.
The MCP Apps and demos came from
[aymenfurter/mcp-apps at 6b3ab11](https://github.com/aymenfurter/mcp-apps/tree/6b3ab11dca8ab085757d44e0b44bb20229b7118d).
Regression Review builds on
[aymenfurter/differential-regression-review](https://github.com/aymenfurter/differential-regression-review/tree/d2304f1292473cd6708a61bbadffa36760f41ce7).

[MIT License](LICENSE).
