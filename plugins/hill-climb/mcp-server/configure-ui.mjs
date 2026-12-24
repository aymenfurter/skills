import {
	AUTO_START_MS,
	DEFAULT_CANDIDATES,
	DEFAULT_JUDGES,
	defaultReviewKind,
	MAX_CANDIDATES,
	MIN_CANDIDATES,
	TASK_TYPES,
} from "./configure.mjs";
import { modelViewJs } from "./models.mjs";
import { UI_BASE_CSS, UI_BRIDGE_JS } from "./ui-kit.mjs";

export const CONFIGURE_RESOURCE_URI = "ui://hill-climb/configure";

const TASK_LABELS = {
	ui: "UI",
	code: "Code",
	writing: "Writing",
	design: "Design",
	drawio: "draw.io",
	slides: "Slides",
	icons: "Icons",
	analysis: "Analysis",
	general: "General",
};
const REVIEW_LABELS = { image: "Image", text: "Text", chart: "Chart" };

const CONFIGURE_CSS = `
  .set {
    display: flex; align-items: center; gap: 12px; min-width: 0;
    padding: 10px 12px; border-top: 1px solid var(--bd2);
  }
  .set:first-child { border-top: 0; }
  .set label, .set .name { font-weight: 600; }
  select {
    height: 28px; padding: 0 28px 0 10px; border-radius: var(--r-sm);
    border: 1px solid var(--bd); background-color: var(--bg3); color: var(--fg);
    font: inherit; appearance: none; -webkit-appearance: none; flex: none;
    background-image: linear-gradient(45deg, transparent 50%, var(--fg2) 50%), linear-gradient(135deg, var(--fg2) 50%, transparent 50%);
    background-position: calc(100% - 13px) 12px, calc(100% - 9px) 12px;
    background-size: 4px 4px; background-repeat: no-repeat;
  }
  select:disabled, .step button:disabled { opacity: 0.5; }
  .step { display: inline-flex; align-items: center; border: 1px solid var(--bd); border-radius: var(--r-sm); height: 28px; flex: none; }
  .step button { width: 26px; height: 26px; border: 0; background: transparent; color: var(--fg2); border-radius: var(--r-sm); }
  .step button:hover:not(:disabled) { background: var(--bg3); color: var(--fg); }
  .step output { min-width: 30px; text-align: center; font-weight: 600; }
  .switch { margin: 0; width: 16px; height: 16px; flex: none; accent-color: var(--ring); }
  .judges { padding: 0 12px 8px; display: grid; gap: 2px; }
  .judges label { display: flex; align-items: center; gap: 8px; padding: 3px 0; font-weight: 400; }
  .judges input { margin: 0; accent-color: var(--ring); }
  .disclose .chev { width: 12px; height: 12px; color: var(--fg2); transition: transform 120ms ease-out; }
  .disclose[aria-expanded="true"] .chev { transform: rotate(90deg); }
  .foot { display: flex; align-items: center; gap: 8px; padding: 8px 12px; border-top: 1px solid var(--bd2); background: var(--bg); }
  .ring { flex: none; transform: rotate(-90deg); }
  .ring circle { fill: none; stroke-width: 2.5; }
  .ring .track { stroke: var(--bd2); }
  .ring .fill { stroke: var(--info); stroke-linecap: round; transition: stroke-dashoffset 1s linear; }
  .done { padding: 10px 12px; }
  .err { color: var(--danger); }
`;

const CONFIGURE_JS = `
  const AUTO_START_MS = __AUTO_START_MS__;
  const TASK_TYPES = __TASK_TYPES__;
  const TASK_LABELS = __TASK_LABELS__;
  const REVIEW_LABELS = __REVIEW_LABELS__;
  const DEFAULT_JUDGES = __DEFAULT_JUDGES__;
  const JUDGE_CHOICES = __JUDGE_CHOICES__;
  const CANDIDATES = __CANDIDATES__;
  const RING_C = 2 * Math.PI * 6;

  // phase: waiting -> counting -> (held) -> starting -> done | cancelled
  let phase = "waiting";
  let setupArgs = null;
  let setupId = null;
  let settings = null;
  let result = null;
  let deadline = 0;
  let tick = null;
  let judgesOpen = false;
  let note = null;
  let focusAfterRender = null;

  const REVIEW_FOR = __REVIEW_FOR__;
  function reviewFor(taskType) {
    return REVIEW_FOR[taskType] || "text";
  }

  function defaultsFor(args) {
    const taskType = TASK_TYPES.includes(args.detected_task_kind) ? args.detected_task_kind : "general";
    const rounds = Number.isInteger(args.default_rounds) ? Math.max(1, Math.min(10, args.default_rounds)) : 3;
    const target = Number(args.default_target_score);
    const targetScore = args.default_target_score != null && Number.isFinite(target)
      ? Math.max(5, Math.min(10, Math.round(target * 2) / 2)) : 9;
    return {
      task_type: taskType, review_kind: reviewFor(taskType), rounds, judges: DEFAULT_JUDGES.slice(), target_score: targetScore,
      best_of_n: args.target_exists !== true, candidates: CANDIDATES.def,
    };
  }

  function announce(text) {
    const live = document.getElementById("live");
    live.textContent = "";
    setTimeout(() => { live.textContent = text; }, 30);
  }

  function stopTimer() {
    if (tick) clearInterval(tick);
    tick = null;
  }

  function secondsLeft() {
    return Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
  }

  function startCountdown(remainingMs) {
    deadline = Date.now() + remainingMs;
    phase = "counting";
    stopTimer();
    tick = setInterval(() => {
      if (phase !== "counting") return stopTimer();
      if (secondsLeft() === 0) {
        stopTimer();
        phase = "starting";
        // The server starts the defaults at the same moment; read the outcome.
        setTimeout(syncStatus, 400);
        return render();
      }
      updateFooter();
    }, 250);
    render();
  }

  // Updates the countdown in place. A full render replaces the controls and
  // closes an open dropdown.
  function updateFooter() {
    const text = document.getElementById("foot-text");
    if (text) text.textContent = footerText();
    const fill = document.getElementById("ring-fill");
    if (fill) fill.setAttribute("stroke-dashoffset", ringOffset().toFixed(2));
  }

  // Stops the countdown when the user starts to change a setting.
  function pause() {
    if (phase !== "counting") return;
    phase = "held";
    stopTimer();
    updateFooter();
    callTool("configure_hold", { setup_id: setupId }).catch((err) => {
      note = err && err.message === "This setup already started."
        ? "The setup already started with the defaults."
        : "Could not pause the countdown. The defaults may start.";
      render();
    });
  }

  function finish(outcome, chosen) {
    stopTimer();
    result = { source: outcome === "user" ? "user" : "defaults", settings: chosen };
    phase = outcome === "cancelled" ? "cancelled" : "done";
    render();
  }

  function applyStatus(status) {
    if (!status) return;
    if (status.state === "done") return finish(status.outcome, status.settings);
    if (status.state === "counting") return startCountdown(status.remaining_ms);
    if (status.state === "held") { phase = "held"; stopTimer(); render(); }
  }

  function syncStatus() {
    if (!setupId) return;
    callTool("configure_ready", { setup_id: setupId })
      .then((res) => applyStatus(res && res.structuredContent && res.structuredContent.setup))
      .catch(() => {
        note = "Could not reach the hill climb server.";
        render();
      });
  }

  function callTool(name, args) {
    return request("tools/call", { name, arguments: args }).then((res) => {
      if (res && res.isError) {
        const text = res.content && res.content[0] && res.content[0].text;
        throw new Error(text || "The tool call failed.");
      }
      return res;
    });
  }

  function edit(mutate, focusKey) {
    if (phase !== "counting" && phase !== "held") return;
    mutate(settings);
    focusAfterRender = focusKey;
    pause();
    render();
  }

  function startNow() {
    if (phase !== "counting" && phase !== "held") return;
    stopTimer();
    phase = "starting";
    note = null;
    render();
    const chosen = JSON.parse(JSON.stringify(settings));
    callTool("configure_submit", { setup_id: setupId, settings: chosen }).then(
      (res) => finish("user", (res && res.structuredContent && res.structuredContent.settings) || chosen),
      (err) => {
        if (err && err.message === "This setup already started.") return syncStatus();
        note = "Could not start with your settings.";
        phase = "held";
        render();
      },
    );
  }

  function cancel() {
    if (phase !== "counting" && phase !== "held") return;
    stopTimer();
    phase = "starting";
    render();
    callTool("configure_cancel", { setup_id: setupId }).then(
      () => finish("cancelled", null),
      () => {
        note = "Could not cancel. The setup already started.";
        syncStatus();
      },
    );
  }

  const CHEVRON = "M6.22 3.22a.75.75 0 0 1 1.06 0l4.25 4.25a.75.75 0 0 1 0 1.06l-4.25 4.25a.75.75 0 0 1-1.06-1.06L9.94 8 6.22 4.28a.75.75 0 0 1 0-1.06Z";

  function settingRow(id, name, hint, control) {
    return el("div", { class: "set" }, [
      el("div", { class: "grow" }, [
        id ? el("label", { for: id }, [name]) : el("div", { class: "name", id: "lbl-" + name }, [name]),
        el("div", { class: "muted small" }, [hint]),
      ]),
      control,
    ]);
  }

  function select(id, value, options, onChange, locked) {
    return el("select", { id, disabled: locked, onPointerdown: pause, onKeydown: pause, onChange: (e) => onChange(e.target.value) },
      options.map(([v, label]) => el("option", { value: v, selected: v === value }, [label])));
  }

  function stepper(key, name, value, fmt, min, max, step, locked) {
    const set = (v) => {
      edit((s) => { s[key] = Math.round(v * 2) / 2; }, key + (v > value ? "+" : "-"));
      announce(name + " " + fmt(settings[key]));
    };
    return el("div", { class: "step", role: "group", "aria-label": name }, [
      el("button", { type: "button", "data-focus": key + "-", "aria-label": "Decrease " + name.toLowerCase(), disabled: locked || value <= min, onClick: () => set(value - step) }, ["−"]),
      el("output", null, [fmt(value)]),
      el("button", { type: "button", "data-focus": key + "+", "aria-label": "Increase " + name.toLowerCase(), disabled: locked || value >= max, onClick: () => set(value + step) }, ["+"]),
    ]);
  }

  function bestOfNSwitch(s, locked) {
    return el("input", {
      type: "checkbox", class: "switch", id: "best-of-n", role: "switch", "data-focus": "best-of-n",
      checked: s.best_of_n, disabled: locked,
      onChange: (e) => edit((x) => { x.best_of_n = e.target.checked; }, "best-of-n"),
    });
  }

  function bestOfNHint(s) {
    if (s.best_of_n) return "Makes several different first drafts and keeps the best one";
    return setupArgs && setupArgs.target_exists === true ? "Off: the climb starts from the existing work" : "Off: the climb starts from one first draft";
  }

  function judgesControl(s, locked) {
    const n = s.judges.length;
    return el("button", {
      type: "button", class: "btn sm disclose", "data-focus": "judges",
      "aria-expanded": judgesOpen ? "true" : "false", "aria-controls": "judge-list",
      "aria-describedby": "lbl-Judges",
      disabled: locked,
      onClick: () => { judgesOpen = !judgesOpen; focusAfterRender = "judges"; render(); },
    }, [
      n + (n === 1 ? " model" : " models"),
      el("svg", { class: "chev", viewBox: "0 0 16 16", "aria-hidden": "true" }, [el("path", { d: CHEVRON, fill: "currentColor" })]),
    ]);
  }

  function judgeList(s, locked) {
    return el("fieldset", { class: "judges", id: "judge-list", style: "border:0;margin:0" }, [
      el("legend", { class: "sr-only" }, ["Judge models"]),
      ...JUDGE_CHOICES.map((model) => {
        const checked = s.judges.includes(model);
        const last = checked && s.judges.length === 1;
        const full = !checked && s.judges.length >= 5;
        return el("label", null, [
          el("input", {
            type: "checkbox", checked, "data-focus": "judge-" + model,
            disabled: locked || last || full,
            onChange: () => edit((x) => {
              x.judges = checked ? x.judges.filter((j) => j !== model) : JUDGE_CHOICES.filter((j) => j === model || x.judges.includes(j));
            }, "judge-" + model),
          }),
          el("span", { class: "ellipsis", title: model }, [modelLabel(model)]),
        ]);
      }),
    ]);
  }

  function ringOffset() {
    const left = phase === "counting" ? Math.max(0, deadline - Date.now() - 1000) : 0;
    const frac = phase === "counting" ? left / AUTO_START_MS : phase === "held" ? 1 : 0;
    return RING_C * (1 - frac);
  }

  function ring() {
    return el("svg", { class: "ring", width: "16", height: "16", viewBox: "0 0 16 16", "aria-hidden": "true" }, [
      el("circle", { class: "track", cx: "8", cy: "8", r: "6" }),
      el("circle", { class: "fill", id: "ring-fill", cx: "8", cy: "8", r: "6", "stroke-dasharray": RING_C.toFixed(2), "stroke-dashoffset": ringOffset().toFixed(2) }),
    ]);
  }

  function footerText() {
    if (phase === "waiting") return "Getting ready…";
    if (phase === "counting") return "Starts in " + secondsLeft() + " s";
    if (phase === "held") return "Waiting for you";
    return "Starting…";
  }

  function summary(s) {
    return [
      TASK_LABELS[s.task_type] || s.task_type,
      REVIEW_LABELS[s.review_kind] || s.review_kind,
      s.best_of_n ? "best of " + s.candidates : null,
      s.rounds + (s.rounds === 1 ? " round" : " rounds"),
      s.judges.length + (s.judges.length === 1 ? " judge" : " judges"),
      "target " + fmtScore(s.target_score),
    ].filter(Boolean).join(" · ");
  }

  function renderDone(root) {
    const cancelled = phase === "cancelled";
    const s = result && result.settings;
    const text = cancelled
      ? "Cancelled"
      : (result && result.source === "user" ? "Started with your settings" : "Started with the defaults") + (s ? " · " + summary(s) : "");
    root.appendChild(el("div", { class: "card", role: "status" }, [
      el("div", { class: "row done" }, [
        cancelled ? el("span", { class: "chk", "aria-hidden": "true" }) : el("span", { class: "chk ok", "aria-hidden": "true" }),
        el("span", { class: "sb" }, ["Hill climb setup"]),
        el("span", { class: "muted grow ellipsis", title: text }, [text]),
      ]),
    ]));
  }

  function render() {
    const root = document.getElementById("root");
    root.replaceChildren();
    if (phase === "done" || phase === "cancelled") {
      renderDone(root);
      requestAnimationFrame(reportSize);
      return;
    }
    const s = settings || defaultsFor({});
    const locked = phase === "waiting" || phase === "starting";
    const perRound = 1 + s.judges.length;
    const card = el("section", { class: "card", "aria-label": "Hill climb setup" }, [
      settingRow("task-type", "Task type", "Detected from your request",
        select("task-type", s.task_type, TASK_TYPES.map((t) => [t, TASK_LABELS[t] || t]), (v) => edit((x) => { x.task_type = v; x.review_kind = reviewFor(v); }, "task-type"), locked)),
      settingRow("review-kind", "Shown as", "What the judges review each round",
        select("review-kind", s.review_kind, Object.entries(REVIEW_LABELS), (v) => edit((x) => { x.review_kind = v; }, "review-kind"), locked || s.task_type === "drawio")),
      settingRow("best-of-n", "Best-of-N start", bestOfNHint(s), bestOfNSwitch(s, locked)),
      s.best_of_n
        ? settingRow(null, "Candidates", "Each judge scores all candidates in one call",
            stepper("candidates", "Candidates", s.candidates, String, CANDIDATES.min, CANDIDATES.max, 1, locked))
        : null,
      settingRow(null, "Rounds", "Each round uses about " + perRound + " premium requests",
        stepper("rounds", "Rounds", s.rounds, String, 1, 10, 1, locked)),
      settingRow(null, "Target score", "Stops early at this median score",
        stepper("target_score", "Target score", s.target_score, fmtScore, 5, 10, 0.5, locked)),
      settingRow(null, "Judges", "The median score is used", judgesControl(s, locked)),
      judgesOpen ? judgeList(s, locked) : null,
      note ? el("div", { class: "set small err", role: "alert" }, [note]) : null,
      el("div", { class: "foot" }, [
        ring(),
        el("span", { class: "muted num", id: "foot-text" }, [footerText()]),
        el("span", { class: "grow" }),
        el("button", { type: "button", class: "btn inv", "data-focus": "cancel", disabled: locked, onClick: cancel }, ["Cancel"]),
        el("button", { type: "button", class: "btn pri", "data-focus": "start", disabled: locked, onClick: startNow }, ["Start now"]),
      ]),
    ]);
    root.appendChild(card);
    if (focusAfterRender) {
      const target = root.querySelector('[data-focus="' + CSS.escape(focusAfterRender) + '"]') || root.querySelector("#" + CSS.escape(focusAfterRender));
      const fallback = root.querySelector('[data-focus^="' + CSS.escape(focusAfterRender.replace(/[+-]$/, "")) + '"]:not(:disabled)');
      if (target && !target.disabled) target.focus();
      else if (fallback) fallback.focus();
      focusAfterRender = null;
    }
    requestAnimationFrame(reportSize);
  }

  handlers["ui/notifications/tool-input"] = (params) => {
    if (setupArgs) return;
    setupArgs = params.arguments || {};
    if (!settings) settings = defaultsFor(setupArgs);
    render();
  };

  handlers["ui/notifications/tool-result"] = (params) => {
    if (setupId || phase === "done" || phase === "cancelled") return;
    const setup = params.structuredContent && params.structuredContent.setup;
    if (!setup || !setup.setup_id) {
      phase = "cancelled";
      note = null;
      render();
      return;
    }
    setupId = setup.setup_id;
    if (setup.defaults) settings = setup.defaults;
    render();
    syncStatus();
  };

  handlers["ui/notifications/tool-cancelled"] = () => {
    stopTimer();
    phase = "cancelled";
    render();
  };

  boot("hill-climb-setup", render);
`;

export function renderConfigureHtml({ judgeChoices }) {
	const js = CONFIGURE_JS.replace("__AUTO_START_MS__", String(AUTO_START_MS))
		.replace("__TASK_TYPES__", JSON.stringify(TASK_TYPES))
		.replace(
			"__REVIEW_FOR__",
			JSON.stringify(
				Object.fromEntries(TASK_TYPES.map((t) => [t, defaultReviewKind(t)])),
			),
		)
		.replace("__TASK_LABELS__", JSON.stringify(TASK_LABELS))
		.replace("__REVIEW_LABELS__", JSON.stringify(REVIEW_LABELS))
		.replace("__DEFAULT_JUDGES__", JSON.stringify(DEFAULT_JUDGES))
		.replace("__JUDGE_CHOICES__", JSON.stringify(judgeChoices))
		.replace(
			"__CANDIDATES__",
			JSON.stringify({
				min: MIN_CANDIDATES,
				max: MAX_CANDIDATES,
				def: DEFAULT_CANDIDATES,
			}),
		);
	return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Hill climb setup</title>
<style>${UI_BASE_CSS}${CONFIGURE_CSS}</style>
</head>
<body>
<div id="root"></div>
<div id="live" class="sr-only" aria-live="polite"></div>
<script>
(() => {
${UI_BRIDGE_JS}
${modelViewJs()}
${js}
})();
</script>
</body>
</html>`;
}
