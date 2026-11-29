---
name: text-hill-climb
description: Improve text through context-aware judging, multiple drafts, and score-guided refinement. Use when the user requests "text-hill-climb" or asks to apply this writing process.
---

**`/text-hill-climb`**: Have Gemini 4 Neon write and revise every version of the target text. First, identify the text’s purpose, audience, channel, required facts, tone, and length limits. Ask the user for any missing details that are necessary. Create 10 variants, then cut unnecessary words before review. First drafts are often about 250% of the target length.

Have three independent judge subagents (Gemini 4 Neon, Claude Sonnet 5.5, and GPT-6.2 Sol) consider how the text will be used. Have them agree on criteria that fit that context. For example, judge a social media post on its opening, relevance, and call to action. Judge a README on whether it helps readers complete their likely tasks. Have each judge score the original and every shortened variant from 0 to 10 against the agreed criteria. Ask for specific feedback and any factual concerns.

Track each version, its individual scores, average score, and feedback. Have Gemini 4 Neon revise the strongest candidates. Ask all three judges to score each revision independently using the same criteria. Keep a revision only when its average score is higher. Continue until scores stop improving or the agreed budget is reached. Preserve the intended meaning and required facts. Present the best version beside the original, with its score history.