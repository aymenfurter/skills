// Model display names for the Views.

// Follows the names the model picker shows: "claude-opus-5.5" is
// "Claude Opus 5.5", "gpt-6.2-sol" is "GPT-6.2 Sol", "gpt-5.3-codex" is
// "GPT-5.3-Codex" and "mai-code-2" is "MAI Code 2".
export function modelLabel(id) {
	if (typeof id !== "string" || !id) return "";
	if (/^o\d+(-|$)/.test(id)) return id;
	const parts = id.split("-");
	const word = (w) => (/^\d/.test(w) ? w : w[0].toUpperCase() + w.slice(1));
	if (parts[0] === "gpt") {
		const head = parts[1] ? `GPT-${parts[1]}` : "GPT";
		const rest = parts.slice(2);
		if (rest[0] === "codex") {
			return [`${head}-Codex`, ...rest.slice(1).map(word)].join(" ");
		}
		return [head, ...rest.map(word)].join(" ");
	}
	if (parts[0] === "mai") return ["MAI", ...parts.slice(1).map(word)].join(" ");
	return parts.map(word).join(" ");
}

const MODEL_JS = `
  ${modelLabel.toString()}
`;

export function modelViewJs() {
	return MODEL_JS;
}
