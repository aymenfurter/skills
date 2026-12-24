import { modelViewJs } from "./models.mjs";
import { UI_BASE_CSS, UI_BRIDGE_JS } from "./ui-kit.mjs";

export const LADDER_RESOURCE_URI = "ui://hill-climb/ladder";

const LADDER_CSS = `
  .hd { padding: 10px 12px; }
  .segs { display: inline-flex; gap: 2px; flex: none; }
  .segs i { width: 14px; height: 6px; border-radius: 2px; background: var(--bd); }
  .segs.many i { width: 7px; }
  .segs i.d { background: var(--ok); }
  .segs i.a { background: var(--info); }
  .rw {
    width: 100%; display: flex; align-items: center; gap: 8px; min-width: 0;
    padding: 8px 12px; border: 0; border-top: 1px solid var(--bd2);
    background: transparent; text-align: left; cursor: default;
  }
  .rw:hover { background: var(--bg3); }
  .chev { width: 12px; height: 12px; flex: none; color: var(--fg2); transition: transform 120ms ease-out; }
  .rw[aria-expanded="true"] .chev { transform: rotate(90deg); }
  .spark { flex: none; display: block; }
  .score { width: 28px; text-align: right; }
  .detail { padding: 4px 12px 12px 48px; display: grid; gap: 10px; }
  .cands { padding: 0 0 4px 28px; }
  .cands .rw { padding-left: 12px; }
  .cands .detail { padding-left: 32px; }
  .detail p { margin: 0; }
  .preview { border: 1px solid var(--bd2); border-radius: var(--r-sm); background: var(--bg); overflow: hidden; }
  .preview-cap { display: flex; gap: 8px; align-items: center; padding: 4px 8px; border-bottom: 1px solid var(--bd2); }
  .preview img { display: block; max-width: 100%; max-height: 360px; margin: 0 auto; object-fit: contain; }
  .preview pre {
    margin: 0; padding: 8px; max-height: 240px; overflow: auto;
    font: 12px/18px var(--mono); white-space: pre; tab-size: 2;
  }
  .preview .state { padding: 8px; }
  .preview svg.chart { display: block; width: 100%; height: 120px; }
  details.judge { border-top: 1px solid var(--bd2); }
  details.judge:first-of-type { border-top: 0; }
  details.judge > summary {
    list-style: none; display: flex; align-items: center; gap: 8px; padding: 4px 0; cursor: default;
  }
  details.judge > summary::-webkit-details-marker { display: none; }
  details.judge[open] > summary .chev { transform: rotate(90deg); }
  .judge-body { padding: 0 0 8px 20px; display: grid; gap: 6px; }
  .judge-body ul { margin: 0; padding-left: 16px; }
  .h { font-size: 12px; font-weight: 600; color: var(--fg2); }
  .foot { padding: 6px 12px; border-top: 1px solid var(--bd2); }
  .err { color: var(--danger); }
`;

const LADDER_JS = `
  let run = null;
  const expanded = new Set();
  const revisions = new Map();
  let restoring = false;
  let restoreError = null;
  let pollTimer = null;
  let pollErrors = 0;

  const CHEVRON = "M6.22 3.22a.75.75 0 0 1 1.06 0l4.25 4.25a.75.75 0 0 1 0 1.06l-4.25 4.25a.75.75 0 0 1-1.06-1.06L9.94 8 6.22 4.28a.75.75 0 0 1 0-1.06Z";
  const chevron = () => el("svg", { class: "chev", viewBox: "0 0 16 16", "aria-hidden": "true" }, [
    el("path", { d: CHEVRON, fill: "currentColor" }),
  ]);

  function isRegression(r) {
    return typeof r.delta === "number" && r.delta < -0.15;
  }

  function sparkline(idx) {
    const w = 56, h = 16, pad = 3;
    const scores = run.rounds.map((r) => (typeof r.medianScore === "number" ? r.medianScore : 0));
    const slots = Math.max(run.maxRounds, scores.length, 2);
    const min = Math.min(...scores) - 0.5;
    const max = Math.max(...scores) + 0.5;
    const x = (i) => pad + (i * (w - pad * 2)) / (slots - 1);
    const y = (v) => h - pad - ((v - min) / (max - min || 1)) * (h - pad * 2);
    const upTo = scores.slice(0, idx + 1);
    const r = run.rounds[idx];
    const color = isRegression(r) ? "var(--warn)" : typeof r.delta === "number" && r.delta > 0.05 ? "var(--ok)" : "var(--fg2)";
    const nodes = [
      el("line", { x1: pad, x2: w - pad, y1: h - 1, y2: h - 1, stroke: "var(--bd2)", "stroke-width": "1" }),
    ];
    if (upTo.length > 1) {
      nodes.push(el("polyline", {
        points: upTo.map((v, i) => x(i).toFixed(1) + "," + y(v).toFixed(1)).join(" "),
        fill: "none", stroke: "var(--fg2)", "stroke-width": "1.25", "stroke-linejoin": "round", "stroke-linecap": "round",
        opacity: "0.6",
      }));
    }
    nodes.push(el("circle", { cx: x(idx).toFixed(1), cy: y(upTo[idx]).toFixed(1), r: "2.5", fill: color }));
    return el("svg", { class: "spark", width: w, height: h, viewBox: "0 0 " + w + " " + h, "aria-hidden": "true" }, nodes);
  }

  function deltaText(r) {
    if (typeof r.delta !== "number") return "";
    if (r.delta > 0) return ", up " + r.delta.toFixed(1);
    if (r.delta < 0) return ", down " + Math.abs(r.delta).toFixed(1);
    return ", no change";
  }

  function candidatesPending() {
    return run.candidateCount > 0 && !run.candidates && run.rounds.length === 0;
  }

  function headerMeta() {
    const n = run.rounds.length;
    const parts = [run.title];
    if (run.status === "running") {
      parts.push(candidatesPending()
        ? "Scoring " + run.candidateCount + " candidates"
        : n === 0 ? "Scoring round 1" : "Round " + n + " of " + run.maxRounds + " done · revising next");
    } else {
      parts.push(n + (n === 1 ? " round" : " rounds") + " · best " + fmtScore(run.bestScore));
    }
    if (run.rolledBackToRound) parts.push("restored round " + run.rolledBackToRound);
    return parts.join(" · ");
  }

  // Static progress: green = scored rounds, blue = the current step, grey = rounds still to do.
  function roundSegments(total, done) {
    const slots = Math.max(total, done + 1, 1);
    const segs = [];
    for (let i = 0; i < slots; i++) {
      segs.push(el("i", { class: i < done ? "d" : i === done ? "a" : null }));
    }
    return el("span", { class: "segs" + (slots > 5 ? " many" : ""), "aria-hidden": "true" }, segs);
  }

  function loadRevision(uri) {
    if (revisions.has(uri)) return;
    revisions.set(uri, { state: "loading" });
    request("resources/read", { uri }).then(
      (res) => {
        const c = res && Array.isArray(res.contents) ? res.contents[0] : null;
        revisions.set(uri, c ? { state: "ready", content: c } : { state: "error" });
        render();
      },
      () => {
        revisions.set(uri, { state: "error" });
        render();
      },
    );
  }

  function chart(points) {
    const w = 600, h = 120, pad = 8;
    const vals = points.map((p) => p.value);
    const min = Math.min(0, ...vals), max = Math.max(...vals, min + 1);
    const step = (w - pad * 2) / Math.max(points.length - 1, 1);
    const y = (v) => h - pad - ((v - min) / (max - min)) * (h - pad * 2);
    const line = points.map((p, i) => (pad + i * step).toFixed(1) + "," + y(p.value).toFixed(1)).join(" ");
    const label = points.map((p) => p.label + " " + p.value).join(", ");
    return el("svg", { class: "chart", viewBox: "0 0 " + w + " " + h, preserveAspectRatio: "none", role: "img", "aria-label": label }, [
      el("polyline", { points: line, fill: "none", stroke: "var(--info)", "stroke-width": "2", "vector-effect": "non-scaling-stroke" }),
    ]);
  }

  function revisionPreview(meta, name) {
    loadRevision(meta.uri);
    const entry = revisions.get(meta.uri);
    const kindLabel = meta.kind === "image" ? "Screenshot" : meta.kind === "chart" ? "Chart" : "Text";
    const cap = el("div", { class: "preview-cap small muted" }, [
      el("span", { class: "grow ellipsis" }, [meta.title || kindLabel]),
      el("span", null, [name + " revision"]),
    ]);
    let body;
    if (!entry || entry.state === "loading") {
      body = el("div", { class: "state small muted" }, ["Loading the revision…"]);
    } else if (entry.state === "error") {
      body = el("div", { class: "state small err" }, ["Could not load this revision."]);
    } else {
      const c = entry.content;
      if (meta.kind === "image" && typeof c.blob === "string") {
        const img = el("img", { alt: meta.title || name + " screenshot", src: "data:" + c.mimeType + ";base64," + c.blob });
        img.addEventListener("load", reportSize);
        body = img;
      } else if (meta.kind === "chart") {
        let points = [];
        try { points = JSON.parse(c.text).points || []; } catch {}
        body = chart(points);
      } else {
        body = el("pre", { tabindex: "0", "aria-label": name + " text" }, [c.text || ""]);
      }
    }
    return el("div", { class: "preview" }, [cap, body]);
  }

  function judgeList(r) {
    return el("div", null, r.judges.map((j) =>
      el("details", { class: "judge" }, [
        el("summary", null, [
          chevron(),
          el("span", { class: "grow ellipsis", title: j.model }, [modelLabel(j.model)]),
          el("span", { class: "num" }, [fmtScore(j.score)]),
        ]),
        el("div", { class: "judge-body" }, [
          j.summary ? el("p", { class: "muted" }, [j.summary]) : null,
          j.strengths.length ? el("div", null, [el("div", { class: "h" }, ["Strengths"]), el("ul", null, j.strengths.map((s) => el("li", null, [s])))]) : null,
          j.improvements.length ? el("div", null, [el("div", { class: "h" }, ["To improve"]), el("ul", null, j.improvements.map((s) => el("li", null, [s])))]) : null,
        ]),
      ]),
    ));
  }

  function roundRow(r, idx) {
    const isBest = run.bestRoundIndex === idx && run.rounds.length > 1;
    const open = expanded.has(r.round);
    const detailId = "round-" + r.round;
    const status = isRegression(r) ? "warn" : "ok";
    const row = el("button", {
      type: "button",
      class: "rw",
      "aria-expanded": open ? "true" : "false",
      "aria-controls": detailId,
      onClick: () => {
        if (open) expanded.delete(r.round); else expanded.add(r.round);
        render();
      },
    }, [
      chevron(),
      el("span", { class: "chk " + status, "aria-hidden": "true" }),
      el("span", null, ["Round " + r.round]),
      isBest ? el("span", { class: "lbl ok" }, ["Best"]) : null,
      isRegression(r) ? el("span", { class: "lbl warn" }, ["Regressed"]) : null,
      el("span", { class: "grow" }),
      sparkline(idx),
      el("span", { class: "sr-only" }, ["Score " + fmtScore(r.medianScore) + deltaText(r)]),
      el("span", { class: "num score" + (isBest ? " sb" : " muted"), "aria-hidden": "true" }, [fmtScore(r.medianScore)]),
    ]);
    if (!open) return [row];
    return [row, el("div", { class: "detail", id: detailId }, [
      r.summary ? el("p", { class: "muted" }, [r.summary]) : null,
      r.changes && r.changes.length ? el("div", null, [el("div", { class: "h" }, ["Changes"]), el("ul", null, r.changes.map((c) => el("li", null, [c])))]) : null,
      r.revision ? revisionPreview(r.revision, "Round " + r.round) : null,
      judgeList(r),
    ])];
  }

  function disclosure(key, detailId, children) {
    const open = expanded.has(key);
    return el("button", {
      type: "button", class: "rw",
      "aria-expanded": open ? "true" : "false", "aria-controls": detailId,
      onClick: () => {
        if (open) expanded.delete(key); else expanded.add(key);
        render();
      },
    }, [chevron(), ...children]);
  }

  function candidateRow(c) {
    const key = "c" + c.candidate;
    const picked = run.candidates.winner === c.candidate;
    const row = disclosure(key, "candidate-" + c.candidate, [
      el("span", { class: "grow ellipsis", title: c.label }, [c.label]),
      picked ? el("span", { class: "lbl ok" }, ["Picked"]) : null,
      el("span", { class: "num score" + (picked ? " sb" : " muted") }, [fmtScore(c.medianScore)]),
    ]);
    if (!expanded.has(key)) return [row];
    return [row, el("div", { class: "detail", id: "candidate-" + c.candidate }, [
      c.summary ? el("p", { class: "muted" }, [c.summary]) : null,
      c.revision ? revisionPreview(c.revision, "Candidate " + c.candidate) : null,
      judgeList(c),
    ])];
  }

  // Best-of-N sampling: N different first drafts, scored before round 1.
  function candidatesStage() {
    if (!run.candidateCount) return [];
    if (!run.candidates) {
      return [el("div", { class: "rw" }, [
        el("span", { class: "chev", "aria-hidden": "true" }),
        el("span", { class: "chk", "aria-hidden": "true" }),
        el("span", null, ["Best of " + run.candidateCount]),
        el("span", { class: "muted grow ellipsis" }, ["Scoring candidates…"]),
      ])];
    }
    const entries = run.candidates.entries;
    const winner = entries.find((c) => c.candidate === run.candidates.winner);
    const row = disclosure("stage", "best-of-n", [
      el("span", { class: "chk ok", "aria-hidden": "true" }),
      el("span", null, ["Best of " + entries.length]),
      el("span", { class: "muted grow ellipsis" }, [winner ? "Picked " + winner.label : ""]),
      el("span", { class: "num score muted" }, [winner ? fmtScore(winner.medianScore) : "–"]),
    ]);
    if (!expanded.has("stage")) return [row];
    return [row, el("div", { class: "cands", id: "best-of-n" }, entries.flatMap(candidateRow))];
  }

  function restoreBest() {
    restoring = true;
    restoreError = null;
    render();
    request("tools/call", { name: "rollback_to_best", arguments: { run_id: run.runId } }).then(
      (res) => {
        restoring = false;
        const next = res && res.structuredContent && res.structuredContent.run;
        if (res && res.isError) restoreError = "Could not restore the best round.";
        if (next) run = next;
        render();
      },
      () => {
        restoring = false;
        restoreError = "Could not restore the best round.";
        render();
      },
    );
  }

  function render() {
    const root = document.getElementById("root");
    root.replaceChildren();
    if (!run) {
      root.appendChild(el("div", { class: "card" }, [
        el("div", { class: "row hd" }, [
          roundSegments(1, 0),
          el("span", { class: "sb" }, ["Hill climb"]),
          el("span", { class: "muted" }, ["Waiting for scores…"]),
        ]),
      ]));
      return;
    }
    const done = run.status !== "running";
    const card = el("section", { class: "card", "aria-label": "Hill climb: " + run.title }, [
      el("div", { class: "row hd" }, [
        done
          ? el("span", { class: "chk " + (run.rolledBackToRound ? "warn" : "ok"), "aria-hidden": "true" })
          : roundSegments(
              run.maxRounds + (run.candidateCount ? 1 : 0),
              run.rounds.length + (run.candidates ? 1 : 0),
            ),
        el("span", { class: "sb" }, ["Hill climb"]),
        el("span", { class: "muted grow ellipsis", title: run.stopReason || "" }, [headerMeta()]),
        run.canRestore
          ? el("button", { type: "button", class: "btn sm", disabled: restoring, onClick: restoreBest }, [restoring ? "Restoring…" : "Restore best"])
          : null,
      ]),
      ...candidatesStage(),
      ...run.rounds.flatMap(roundRow),
      run.stopReason || restoreError
        ? el("div", { class: "foot small " + (restoreError ? "err" : "muted"), role: restoreError ? "alert" : null }, [restoreError || run.stopReason])
        : null,
    ]);
    root.appendChild(card);
    requestAnimationFrame(reportSize);
  }

  function stopPolling() {
    clearInterval(pollTimer);
    pollTimer = null;
  }

  // The card follows the run until it is finished.
  function startPolling() {
    if (pollTimer || !run || run.status !== "running") return;
    pollTimer = setInterval(() => {
      request("tools/call", { name: "get_run", arguments: { run_id: run.runId } }).then(
        (res) => {
          const next = res && res.structuredContent && res.structuredContent.run;
          if (!next || next.runId !== run.runId) { if (++pollErrors > 5) stopPolling(); return; }
          pollErrors = 0;
          const changed = JSON.stringify(next) !== JSON.stringify(run);
          run = next;
          if (run.status !== "running") stopPolling();
          if (changed) render();
        },
        () => { if (++pollErrors > 5) stopPolling(); },
      );
    }, 1500);
  }

  handlers["ui/notifications/tool-result"] = (params) => {
    const sc = params.structuredContent;
    if (sc && sc.run) {
      run = sc.run;
      render();
      startPolling();
    }
  };

  boot("hill-climb-rounds", render);
`;

export function renderLadderHtml() {
	return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Hill climb</title>
<style>${UI_BASE_CSS}${LADDER_CSS}</style>
</head>
<body>
<div id="root"></div>
<script>
(() => {
${UI_BRIDGE_JS}
${modelViewJs()}
${LADDER_JS}
})();
</script>
</body>
</html>`;
}
