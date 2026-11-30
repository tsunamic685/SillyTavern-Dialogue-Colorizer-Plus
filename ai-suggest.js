import { getContext } from "../../../extensions.js";
import { power_user } from "../../../power-user.js";
import { ExColor } from "./ExColor.js";
import { CharacterType, STCharacter } from "./STCharacter.js";

/** Longest a single card field can be in the prompt, so huge cards don't blow the context. */
const MAX_FIELD_LENGTH = 2000;
/** Most gradient colors kept from a reply (in addition to the dialogue color). */
const MAX_GRADIENT_COLORS = 5;

export const DEFAULT_AI_PROMPT = `You are choosing text colors for a character in a chat app. Pick colors that fit the character's personality, appearance and mood. Every color must be easy to read on the chat background ({{background}}).

Name: {{name}}
Description: {{description}}
Personality: {{personality}}
Scenario: {{scenario}}

Reply with only a JSON object in this format, with no other text:
{"dialogue": "#RRGGBB", "gradient": [{{example}}], "reason": "<one short sentence>"}

"dialogue" is the main color for the character's spoken lines. "gradient" lists {{count}} more color(s) that the main color blends into.`;

const SYSTEM_PROMPT = "You are a color designer. You only reply with a single JSON object.";

/**
 * @typedef {object} ColorSuggestion
 * @property {string} dialogue The suggested dialogue color, as `#rrggbb`.
 * @property {string[]} gradient The suggested gradient end colors, as `#rrggbb`.
 * @property {string} reason The AI's explanation (may be empty).
 */

/**
 * @typedef {object} CharacterInfo
 * @property {string} name
 * @property {string} description
 * @property {string} personality
 * @property {string} scenario
 */

/**
 * Gets the card text used to describe a character or persona to the AI.
 *
 * @param {STCharacter} stChar
 * @returns {CharacterInfo}
 */
export function getCharacterInfo(stChar) {
    if (stChar.type === CharacterType.PERSONA) {
        return {
            name: power_user.personas?.[stChar.avatarName] ?? "",
            description: power_user.persona_descriptions?.[stChar.avatarName]?.description ?? "",
            personality: "",
            scenario: "",
        };
    }

    const character = getContext().characters.find(char => char.avatar === stChar.avatarName);
    return {
        name: character?.name ?? "",
        description: character?.description ?? character?.data?.description ?? "",
        personality: character?.personality ?? character?.data?.personality ?? "",
        scenario: character?.scenario ?? character?.data?.scenario ?? "",
    };
}

/**
 * Describes the chat background so the AI can keep its colors readable, e.g. `"dark, about #1e1e1e"`.
 *
 * @returns {string}
 */
function describeChatBackground() {
    const candidates = [
        getComputedStyle(document.body).getPropertyValue("--SmartThemeBlurTintColor"),
        getComputedStyle(document.body).backgroundColor,
    ];

    for (const candidate of candidates) {
        const channels = candidate?.match(/[\d.]+/g)?.map(Number);
        if (!channels || channels.length < 3 || !candidate.trim().startsWith("rgb")) {
            continue;
        }
        const [r, g, b, a = 1] = channels;
        if (a === 0) {
            continue;
        }
        const hex = ExColor.rgb2hex([r, g, b]);
        const lightness = ExColor.rgb2hsl([r, g, b])[2];
        return `${lightness < 0.5 ? "dark" : "light"}, about #${hex}`;
    }

    return "dark";
}

/**
 * @param {string} text
 */
function truncate(text) {
    const trimmed = String(text ?? "").trim();
    if (trimmed.length <= MAX_FIELD_LENGTH) {
        return trimmed;
    }
    return trimmed.slice(0, MAX_FIELD_LENGTH) + "…";
}

/**
 * Fills `{{macros}}` in the prompt template. Unknown macros are left as-is.
 *
 * @param {string} template
 * @param {CharacterInfo} info
 * @param {number} gradientCount
 * @returns {string}
 */
export function buildSuggestionPrompt(template, info, gradientCount) {
    /** @type {Record<string, string>} */
    const values = {
        name: truncate(info.name) || "(unnamed)",
        description: truncate(info.description) || "(none)",
        personality: truncate(info.personality) || "(none)",
        scenario: truncate(info.scenario) || "(none)",
        background: describeChatBackground(),
        count: String(gradientCount),
        example: Array(gradientCount).fill('"#RRGGBB"').join(", "),
    };

    return template.replace(/\{\{(\w+)\}\}/g, (match, key) => values[key.toLowerCase()] ?? match);
}

/**
 * @param {any} value
 * @returns {string?} The value as `#rrggbb`, or `null` if it isn't a valid hex color.
 */
function normalizeHex(value) {
    if (typeof value !== "string") {
        return null;
    }
    const trimmed = value.trim();
    return ExColor.isValidHexString(trimmed) ? "#" + ExColor.hexShortToLong(trimmed).toLowerCase() : null;
}

/**
 * Extracts colors from the AI's reply. Prefers the requested JSON, but falls back to any hex codes
 * in the text (first = dialogue color, rest = gradient), since not every model follows the format.
 *
 * @param {string} responseText
 * @returns {ColorSuggestion}
 */
export function parseSuggestion(responseText) {
    const text = String(responseText ?? "").replace(/<think>[\s\S]*?<\/think>/gi, "");

    /** @type {string?} */
    let dialogue = null;
    /** @type {string[]} */
    let gradient = [];
    let reason = "";

    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
        try {
            const parsed = JSON.parse(jsonMatch[0]);
            dialogue = normalizeHex(parsed.dialogue ?? parsed.color ?? parsed.main);
            const gradientValue = Array.isArray(parsed.gradient) ? parsed.gradient : [parsed.gradient];
            gradient = gradientValue.map(normalizeHex).filter(Boolean);
            reason = typeof parsed.reason === "string" ? parsed.reason.trim() : "";
        }
        catch {
            // Not valid JSON; use the fallback below.
        }
    }

    if (!dialogue) {
        const hexCodes = [...text.matchAll(/#(?:[0-9a-f]{6}|[0-9a-f]{3})(?![0-9a-z])/gi)]
            .map(match => normalizeHex(match[0]))
            .filter(Boolean);
        dialogue = hexCodes[0] ?? null;
        gradient = hexCodes.slice(1);
    }

    if (!dialogue) {
        throw new Error("The AI's reply didn't contain any colors.");
    }

    return { dialogue, gradient: gradient.slice(0, MAX_GRADIENT_COLORS), reason };
}

/**
 * Asks the currently connected AI to suggest colors for a character or persona.
 *
 * @param {STCharacter} stChar
 * @param {object} options
 * @param {string} options.promptTemplate
 * @param {number} options.gradientCount How many gradient end colors to ask for.
 * @param {number} options.responseLength Max tokens for the reply.
 * @returns {Promise<ColorSuggestion>}
 */
export async function requestColorSuggestion(stChar, { promptTemplate, gradientCount, responseLength }) {
    const { generateRaw } = getContext();
    if (typeof generateRaw !== "function") {
        throw new Error("This version of SillyTavern doesn't support generating text from extensions. Please update SillyTavern.");
    }

    const prompt = buildSuggestionPrompt(promptTemplate, getCharacterInfo(stChar), gradientCount);

    // Newer SillyTavern versions take a single options object; older ones take positional arguments.
    const response = generateRaw.length === 0
        ? await generateRaw({ prompt, systemPrompt: SYSTEM_PROMPT, responseLength })
        : await generateRaw(prompt, undefined, false, false, SYSTEM_PROMPT, responseLength);

    return parseSuggestion(response);
}
