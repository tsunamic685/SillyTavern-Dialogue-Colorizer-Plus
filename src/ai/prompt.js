import { AI_STRENGTHS } from "./parts.js";
import { describeFormat, toAiFormat } from "./format.js";

/** Longest a single card field can be in the prompt, so huge cards don't blow the context. */
const MAX_FIELD_LENGTH = 2000;

export const STYLE_SYSTEM_PROMPT = "You are a designer who styles how the messages of a character look in a chat app. You only reply with a single JSON object.";

export const DEFAULT_STYLE_PROMPT = `Design how the messages of this character look. Fit the character's personality, appearance and mood, and make it go well with the chat's theme. Text must stay easy to read on what it's shown on, so never use a similar color for text. Effects shouldn't distract from reading.

Theme: {{theme}}

Name: {{name}}
Description: {{description}}
Personality: {{personality}}
Scenario: {{scenario}}

The current style:
{{style}}

Request: {{request}}

{{format}}`;

export const DEFAULT_REQUEST = "Design a style that fits this character.";

/** @param {string} text */
function truncate(text) {
    const trimmed = String(text ?? "").trim();
    return trimmed.length <= MAX_FIELD_LENGTH ? trimmed : `${trimmed.slice(0, MAX_FIELD_LENGTH)}…`;
}

/**
 * Fills the `{{macros}}` of a prompt template. Unknown macros are left as they are.
 *
 * @param {string} template
 * @param {object} options
 * @param {{ name: string, description: string, personality: string, scenario: string }} options.info
 * @param {import("../style/schema.js").CharacterStyle} options.style
 * @param {string[]} options.parts
 * @param {string} options.strength A key of {@link AI_STRENGTHS}.
 * @param {string} options.request What the user asked for (may be empty).
 * @param {string} options.theme A description of the theme.
 * @param {import("./format.js").AvailableFonts} options.fonts
 */
export function buildStylePrompt(template, { info, style, parts, strength, request, theme, fonts }) {
    /** @type {Record<string, string>} */
    const values = {
        name: truncate(info.name) || "(unnamed)",
        description: truncate(info.description) || "(none)",
        personality: truncate(info.personality) || "(none)",
        scenario: truncate(info.scenario) || "(none)",
        theme,
        style: JSON.stringify(toAiFormat(style, parts)),
        request: [truncate(request) || DEFAULT_REQUEST, AI_STRENGTHS[strength]?.instruction].filter(Boolean).join(" "),
        format: describeFormat(parts, fonts),
    };
    return template.replace(/\{\{(\w+)\}\}/g, (match, key) => Object.hasOwn(values, key.toLowerCase()) ? values[key.toLowerCase()] : match);
}
