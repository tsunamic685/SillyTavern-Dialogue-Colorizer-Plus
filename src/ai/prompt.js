import { CONCERNS } from "./concerns.js";
import { createExample, describeFonts, toAiFormat } from "./format.js";
import { MODEL_LEVELS } from "./levels.js";
import { getText } from "./texts.js";

/**
 * Fills `{{macros}}`. Unknown ones are left as they are.
 *
 * @param {string} template
 * @param {(name: string) => string | undefined} getValue
 * @returns {string}
 */
export function fillMacros(template, getValue) {
    return template.replace(/\{\{(\w+)\}\}/g, (match, name) => getValue(name.toLowerCase()) ?? match);
}

/**
 * @typedef {object} PromptOptions
 * @property {import("./texts.js").EditedTexts} edited
 * @property {string} level
 * @property {{ name: string, description: string, personality: string, scenario: string }} info
 * @property {boolean} sendCard Whether more than the name is sent.
 * @property {import("../style/schema.js").CharacterStyle} style
 * @property {string[]} parts
 * @property {string} strength A key of `AI_STRENGTHS`, or the id of one of the user's own.
 * @property {import("./texts.js").OwnText[]} ownStrengths
 * @property {Record<string, boolean>} concerns Which ones are on, by key or id.
 * @property {import("./texts.js").OwnText[]} ownConcerns
 * @property {string} request What the user asked for (may be empty).
 * @property {"preview" | "own" | null=} image What an attached image is.
 * @property {string} theme
 * @property {{ name: string, hex: string }[]} palette
 * @property {import("./format.js").AvailableFonts} fonts
 */

/**
 * What every macro currently stands for.
 *
 * @param {PromptOptions} options
 * @returns {Record<string, string>}
 */
export function getMacroValues(options) {
    const { edited, level, info, sendCard, style, parts, strength, ownStrengths, concerns, ownConcerns, request, image, theme, palette, fonts } = options;
    const text = (/** @type {string} */ key) => getText(edited, level, key);
    const { cardLength } = MODEL_LEVELS[level];
    const field = (/** @type {string} */ value) => {
        const trimmed = sendCard ? String(value ?? "").trim() : "";
        return cardLength > 0 && trimmed.length > cardLength ? `${trimmed.slice(0, cardLength)}…` : trimmed;
    };
    const name = String(info.name ?? "").trim() || "(unnamed)";
    const card = { description: field(info.description), personality: field(info.personality), scenario: field(info.scenario) };

    const ownStrength = ownStrengths.find(({ id }) => id === strength);
    const strengthText = ownStrength ? ownStrength.text : text(`strength.${strength}`);
    /** @type {Record<string, string>} */
    const values = {
        ...card,
        name,
        card: [`Name: ${name}`, ...Object.entries(card).filter(([, value]) => value).map(([key, value]) => `${key[0].toUpperCase()}${key.slice(1)}: ${value}`)].join("\n"),
        theme,
        palette: palette.map(({ name: color, hex }) => `${color} ${hex}`).join(", "),
        style: JSON.stringify(toAiFormat(style, parts)),
        // An image of the user is a request by itself.
        request: [request.trim() || (image === "own" ? "" : text("request")), image ? text(`image.${image}`) : "", strengthText].filter(Boolean).join(" "),
        concerns: [
            ...Object.keys(CONCERNS).filter(key => concerns[key]).map(key => text(`concern.${key}`)),
            ...ownConcerns.filter(({ id }) => concerns[id]).map(own => own.text),
        ].filter(Boolean).join(" "),
        fonts: describeFonts(fonts),
        example: createExample(parts, "#RRGGBB"),
    };
    // The text of cards isn't filled: what looks like a macro in it isn't meant for this.
    values.format = fillMacros(["format.intro", ...parts.map(part => `format.${part}`)].map(text).filter(Boolean).join("\n"),
        macro => Object.hasOwn(values, macro) ? values[macro] : undefined);
    return values;
}

/**
 * @param {PromptOptions} options
 * @returns {{ system: string, prompt: string }}
 */
export function buildPrompt(options) {
    const values = getMacroValues(options);
    const fill = (/** @type {string} */ key) => {
        // In one go, so what looks like a macro in a card isn't filled.
        const filled = fillMacros(getText(options.edited, options.level, key), macro => Object.hasOwn(values, macro) ? values[macro] : undefined);
        // Nothing is left behind where macros were empty.
        return filled.replace(/\n{3,}/g, "\n\n").trim();
    };
    return { system: fill("system"), prompt: fill("main") };
}
