import { UI_BASE_CSS, UI_BRIDGE_JS } from "./ui-kit.mjs";

export const BOARD_RESOURCE_URI = "ui://regression-review/board";

const BOARD_CSS = `
  :root {
    --t-severe: #cf222e; --t-elevated: #bc4c00; --t-moderate: #9a6700; --t-low: #0969da;
    --t-pass: #1a7f37; --t-expected: #8250df; --t-finding: #cf222e;
    --t-retired: #afb8c1; --t-residual: #1f2328; --t-unused: #e6eaef; --t-findtrack: #6e7781;
  }
  html[data-theme="dark"] {
    --t-severe: #ff7b72; --t-elevated: #f59e0b; --t-moderate: #eab308; --t-low: #58a6ff;
    --t-pass: #3fb950; --t-expected: #d2a8ff; --t-finding: #ff7b72;
    --t-retired: #8b949e; --t-residual: #f0f6fc; --t-unused: #30363d; --t-findtrack: #c9d1d9;
  }
  .hd { padding: 10px 12px; }
  .segs { display: inline-flex; gap: 2px; flex: none; }
  .segs i { width: 7px; height: 6px; border-radius: 2px; background: var(--bd); }
  .segs i.d { background: var(--ok); }
  .segs i.a { background: var(--info); }
  .grid { display: grid; grid-template-columns: 12px 16px 28px minmax(0, 1fr) 118px var(--last, 84px); align-items: center; column-gap: 10px; }
  .cols { padding: 6px 12px; border-top: 1px solid var(--bd2); font-size: 11px; line-height: 16px; font-weight: 600; color: var(--fg2); }
  .rw { width: 100%; padding: 7px 12px; border: 0; border-top: 1px solid var(--bd2); background: transparent; text-align: left; cursor: default; }
  .rw:hover { background: var(--bg3); }
  .chev { width: 12px; height: 12px; color: var(--fg2); transition: transform 120ms ease-out; }
  .rw[aria-expanded="true"] .chev { transform: rotate(90deg); }
  .id { font: 12px/18px var(--mono); color: var(--fg2); }
  .track { display: grid; grid-template-columns: repeat(12, 8px); gap: 2px; }
  .track i { height: 8px; border-radius: 2px; background: var(--t-unused); }
  .track i.retired { background: var(--t-retired); }
  .track i.residual { background: var(--t-residual); }
  .track i.finding { background: repeating-linear-gradient(135deg, var(--t-findtrack) 0 2px, transparent 2px 3px); }
  .lv { font-size: 11px; line-height: 16px; font-weight: 600; letter-spacing: 0.04em; white-space: nowrap; }
  .lv .from { color: var(--t-retired); font-weight: 500; }
  .lv .arrow { color: var(--fg2); margin: 0 4px; }
  .severe { color: var(--t-severe); } .elevated { color: var(--t-elevated); }
  .moderate { color: var(--t-moderate); } .low { color: var(--t-low); }
  .pass { color: var(--t-pass); } .expected { color: var(--t-expected); } .finding { color: var(--t-finding); }
  .track i.severe { background: var(--t-severe); } .track i.elevated { background: var(--t-elevated); }
  .track i.moderate { background: var(--t-moderate); } .track i.low { background: var(--t-low); }
  .spin { width: 16px; height: 16px; border-radius: 50%; border: 2px solid var(--bd); border-top-color: var(--info); animation: spin 0.9s linear infinite; }
  @keyframes spin { to { transform: rotate(360deg); } }
  .detail { padding: 2px 12px 12px 76px; display: grid; gap: 6px; }
  .detail p { margin: 0; }
  .facts { display: grid; grid-template-columns: max-content 1fr; gap: 2px 12px; margin: 0; }
  .facts dt { color: var(--fg2); }
  .facts dd { margin: 0; min-width: 0; overflow-wrap: anywhere; }
  .stats { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; padding: 12px; border-top: 1px solid var(--bd2); }
  .stat { border: 1px solid var(--bd); border-radius: var(--r-md); background: var(--bg); padding: 14px 8px 10px; text-align: center; display: grid; gap: 4px; }
  .stat b { font-size: 26px; line-height: 32px; font-weight: 600; white-space: nowrap; }
  .stat span { font-size: 11px; line-height: 14px; font-weight: 600; letter-spacing: 0.06em; color: var(--fg2); }
  .good { color: var(--t-pass); } .bad { color: var(--t-finding); }
  .foot { padding: 6px 12px; border-top: 1px solid var(--bd2); }
  .err { color: var(--danger); }
`;

const BOARD_JS = `
  let review = null;
  let view = "plan";
  let pollTimer = null;
  let pollErrors = 0;
  const expanded = new Set();

  const CHEVRON = "M6.22 3.22a.75.75 0 0 1 1.06 0l4.25 4.25a.75.75 0 0 1 0 1.06l-4.25 4.25a.75.75 0 0 1-1.06-1.06L9.94 8 6.22 4.28a.75.75 0 0 1 0-1.06Z";
  const chevron = () => el("svg", { class: "chev", viewBox: "0 0 16 16", "aria-hidden": "true" }, [
    el("path", { d: CHEVRON, fill: "currentColor" }),
  ]);

  const SEVERITY = { critical: "Critical", high: "High", medium: "Medium", low: "Low" };
  const LIKELIHOOD = { likely: "Likely", possible: "Possible", remote: "Remote" };
  const OUTCOME = {
    pass: "Pass", expected_difference: "Expected difference", expected_absent: "Expected absent",
    inconclusive: "Inconclusive", blocked: "Blocked", not_tested: "Not tested", regression: "Regression",
  };
  const SENSITIVITY = { proven: "Proven", unproven: "Not proven", not_applicable: "Not applicable" };
  const PASS_LIKE = new Set(["pass", "expected_difference", "expected_absent"]);

  function levelFor(score) {
    if (score >= 10) return "SEVERE";
    if (score >= 7) return "ELEVATED";
    if (score >= 4) return "MODERATE";
    return "LOW";
  }

  function transition(risk) {
    const from = levelFor(risk.score);
    const r = risk.result;
    if (!r) return { from, to: from, tone: from.toLowerCase() };
    if (r.classification === "regression") return { from, to: "CONFIRMED " + risk.severity.toUpperCase(), tone: "finding" };
    const to = levelFor(r.residual);
    if (r.classification === "pass") return { from, to, tone: "pass" };
    if (PASS_LIKE.has(r.classification)) return { from, to, tone: "expected" };
    return { from, to, tone: to.toLowerCase() };
  }

  function track(cells) {
    return el("span", { class: "track", "aria-hidden": "true" }, cells.map((c) => el("i", { class: c || null })));
  }

  function planTrack(risk) {
    const tone = levelFor(risk.score).toLowerCase();
    return track(Array.from({ length: 12 }, (_, i) => (i < risk.score ? tone : null)));
  }

  function resultTrack(risk) {
    const r = risk.result;
    if (r.classification === "regression") return track(Array.from({ length: 12 }, () => "finding"));
    return track(Array.from({ length: 12 }, (_, i) =>
      i < risk.score - r.residual ? "retired" : i < risk.score ? "residual" : null));
  }

  function statusIcon(risk) {
    if (risk.status === "running") return el("span", { class: "spin", "aria-hidden": "true" });
    if (!risk.result) return el("span", { class: "chk", "aria-hidden": "true" });
    const c = risk.result.classification;
    const kind = c === "regression" ? "bad" : PASS_LIKE.has(c) ? "ok" : "warn";
    return el("span", { class: "chk " + kind, "aria-hidden": "true" });
  }

  function statusText(risk) {
    if (risk.status === "running") return "Testing now";
    if (!risk.result) return "Queued";
    return OUTCOME[risk.result.classification];
  }

  function resultFacts(r) {
    const runs = r.prRuns || [];
    const rows = [
      ["Base", r.base],
      ["PR run 1", runs[0]],
      ["PR run 2", runs[1]],
      ["Sensitivity", SENSITIVITY[r.sensitivity]],
      ["Outcome", OUTCOME[r.classification]],
      ["Reason", r.reason],
    ].filter(([, v]) => v);
    return el("dl", { class: "facts small" }, rows.flatMap(([k, v]) => [el("dt", null, [k]), el("dd", null, [v])]));
  }

  function riskRow(risk, mode) {
    const open = expanded.has(risk.id);
    const detailId = "risk-" + risk.id;
    const t = transition(risk);
    const last = mode === "plan"
      ? el("span", { class: "lv " + levelFor(risk.score).toLowerCase() }, [levelFor(risk.score)])
      : el("span", { class: "lv" }, [
          el("span", { class: "from" }, [t.from]),
          el("span", { class: "arrow", "aria-hidden": "true" }, ["→"]),
          el("span", { class: t.tone }, [t.to]),
        ]);
    const row = el("button", {
      type: "button",
      class: "rw grid",
      "aria-expanded": open ? "true" : "false",
      "aria-controls": detailId,
      onClick: () => {
        if (open) expanded.delete(risk.id); else expanded.add(risk.id);
        render();
      },
    }, [
      chevron(),
      statusIcon(risk),
      el("span", { class: "id" }, [risk.id]),
      el("span", { class: "ellipsis", title: risk.label }, [risk.label]),
      mode === "plan" ? planTrack(risk) : resultTrack(risk),
      last,
      el("span", { class: "sr-only" }, [
        mode === "plan" ? ", " + statusText(risk) : ", " + t.from + " to " + t.to,
      ]),
    ]);
    if (!open) return [row];
    const sevLine = SEVERITY[risk.severity] + " severity × " + LIKELIHOOD[risk.likelihood]
      + (risk.historyBump ? " · raised by change history" : "");
    return [row, el("div", { class: "detail", id: detailId }, [
      el("p", { class: "small muted" }, [sevLine + (risk.area ? " · " + risk.area : "")]),
      risk.hypothesis ? el("p", { class: "small" }, [risk.hypothesis]) : null,
      risk.result ? resultFacts(risk.result) : el("p", { class: "small muted" }, [statusText(risk)]),
    ])];
  }

  function header(mode) {
    const total = review.risks.length;
    const done = review.risks.filter((r) => r.result).length;
    const running = review.risks.some((r) => r.status === "running");
    let lead;
    let meta;
    if (mode === "result") {
      const v = review.summary.verdict;
      lead = el("span", { class: "chk " + (v === "LGTM" ? "ok" : v === "NEEDS WORK" ? "bad" : "warn"), "aria-hidden": "true" });
      meta = total + (total === 1 ? " risk" : " risks") + " tested";
    } else {
      lead = el("span", { class: "segs", "aria-hidden": "true" }, review.risks.map((r) =>
        el("i", { class: r.result ? "d" : r.status === "running" ? "a" : null })));
      if (review.phase === "result") meta = "Finished · the result is below";
      else if (done === 0 && !running) meta = "Plan · " + total + (total === 1 ? " risk" : " risks") + ", highest first";
      else meta = "Tested " + done + " of " + total;
    }
    const range = review.base && review.head ? review.base + " → " + review.head : "";
    return el("div", { class: "row hd" }, [
      lead,
      el("span", { class: "sb" }, [mode === "result" ? "Review result" : "Review plan"]),
      el("span", { class: "muted grow ellipsis" }, [[review.title, range, meta].filter(Boolean).join(" · ")]),
    ]);
  }

  function stats() {
    const s = review.summary;
    const v = s.verdict;
    const stat = (value, tone, a, b) => el("div", { class: "stat" }, [
      el("b", { class: tone }, [value]),
      el("span", null, [a, el("br"), b]),
    ]);
    return el("div", { class: "stats" }, [
      stat((s.openRiskReduction > 0 ? "−" : "") + s.openRiskReduction + "%", "good", "OPEN RISK", "REDUCTION"),
      stat(String(s.findings), s.findings ? "bad" : "good", "CONFIRMED", "FINDINGS"),
      stat(v, v === "NEEDS WORK" ? "bad" : "good", "REVIEW", "VERDICT"),
    ]);
  }

  function render() {
    const root = document.getElementById("root");
    root.replaceChildren();
    if (!review) {
      root.appendChild(el("div", { class: "card" }, [
        el("div", { class: "row hd" }, [el("span", { class: "sb" }, ["Regression review"]), el("span", { class: "muted" }, ["Loading…"])]),
      ]));
      return;
    }
    const mode = view === "result" && review.summary ? "result" : "plan";
    const unresolved = mode === "result" ? review.summary.unresolved : [];
    const card = el("section", { class: "card", "aria-label": (mode === "result" ? "Review result: " : "Review plan: ") + review.title }, [
      header(mode),
      el("div", { class: "cols grid", "aria-hidden": "true", style: mode === "result" ? "--last: 232px" : null }, [
        el("span"), el("span"), el("span", null, ["ID"]), el("span", null, ["User-visible risk"]),
        el("span", null, [mode === "result" ? "Evidence" : "Open risk"]),
        el("span", null, [mode === "result" ? "Transition" : "Level"]),
      ]),
      el("div", { style: mode === "result" ? "--last: 232px" : null }, review.risks.flatMap((r) => riskRow(r, mode))),
      mode === "result" ? stats() : null,
      unresolved.length
        ? el("div", { class: "foot small muted" }, ["Still open: " + unresolved.join(", ") + ". See the next steps below."])
        : null,
    ]);
    root.appendChild(card);
    requestAnimationFrame(reportSize);
  }

  function stopPolling() {
    clearInterval(pollTimer);
    pollTimer = null;
  }

  // The plan View follows the run until the review is finished.
  function startPolling() {
    if (pollTimer || view !== "plan" || !review || review.phase === "result") return;
    pollTimer = setInterval(() => {
      request("tools/call", { name: "get_review", arguments: { review_id: review.reviewId } }).then(
        (res) => {
          const next = res && res.structuredContent && res.structuredContent.review;
          if (!next) { if (++pollErrors > 5) stopPolling(); return; }
          pollErrors = 0;
          review = next;
          if (review.phase === "result") stopPolling();
          render();
        },
        () => { if (++pollErrors > 5) stopPolling(); },
      );
    }, 1500);
  }

  handlers["ui/notifications/tool-result"] = (params) => {
    const sc = params.structuredContent;
    if (sc && sc.review) {
      review = sc.review;
      view = sc.view === "result" ? "result" : "plan";
      render();
      startPolling();
    }
  };

  boot("regression-review", render);
`;

export function renderBoardHtml() {
	return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Regression review</title>
<style>${UI_BASE_CSS}${BOARD_CSS}</style>
</head>
<body>
<div id="root"></div>
<script>
(() => {
${UI_BRIDGE_JS}
${BOARD_JS}
})();
</script>
</body>
</html>`;
}
