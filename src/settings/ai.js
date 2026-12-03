import { CONCERNS } from "../ai/concerns.js";
import { DEFAULT_LEVEL, MODEL_LEVELS, READABLE_MODES, STRUCTURED_MODES } from "../ai/levels.js";
import { AI_PARTS, AI_STRENGTHS } from "../ai/parts.js";
import { TEXTS } from "../ai/texts.js";

/**
 * @typedef {import("../ai/texts.js").OwnText} OwnText
 * @typedef {{ level: string, readable: string }} ModelSettings
 * @typedef {ReturnType<typeof createDefaultAi>} AiSettings
 */

export function createDefaultAi() {
    return {
        /** Max tokens for the AI's reply, including its thinking. Models often think for thousands; only what's used is paid. */
        maxTokens: 8000,
        /** The id of a connection profile; empty means the current connection. */
        model: "",
        /** @type {Record<string, ModelSettings>} What the user said about models, by their key. */
        models: {},
        /** What the AI may change; keys of {@link AI_PARTS}. */
        parts: Object.keys(AI_PARTS),
        /** How much the AI is asked to change; a key of {@link AI_STRENGTHS}, or the id of one of the user's own. */
        strength: "auto",
        /** @type {OwnText[]} */
        ownStrengths: [],
        /** @type {Record<string, boolean>} What the AI is asked to avoid, by key or id. */
        concerns: Object.fromEntries(Object.entries(CONCERNS).map(([key, { on }]) => [key, on])),
        /** @type {OwnText[]} */
        ownConcerns: [],
        /** @type {import("../ai/texts.js").EditedTexts} */
        texts: Object.fromEntries(Object.keys(MODEL_LEVELS).map(level => [level, {}])),
        /** Let the AI search the web for style requests. Independent of chats. */
        webSearch: false,
        /** Send the character's description, not only its name. */
        sendCard: true,
        /** Send an image of the preview, or the user's own. */
        sendImage: false,
        /** Whether to use structured output where it's supported; a key of {@link STRUCTURED_MODES}. */
        structured: "auto",
        /** Show what will be sent before every request. */
        previewFirst: false,
    };
}

/** @param {any} value */
const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

/**
 * @param {any} raw
 * @returns {OwnText[]}
 */
function sanitizeOwnTexts(raw) {
    const seen = new Set();
    return (Array.isArray(raw) ? raw : []).filter(own => {
        const valid = isObject(own) && typeof own.id === "string" && /^own-[\w-]+$/.test(own.id) && !seen.has(own.id);
        seen.add(own?.id);
        return valid;
    }).map(({ id, label, text }) => ({ id, label: typeof label === "string" && label.trim() ? label : "Unnamed", text: typeof text === "string" ? text : "" }));
}

/**
 * @param {any} raw
 * @returns {AiSettings}
 */
export function sanitizeAi(raw) {
    const defaults = createDefaultAi();
    const ai = isObject(raw) ? raw : {};
    const boolean = (/** @type {"webSearch" | "sendCard" | "sendImage" | "previewFirst"} */ key) => typeof ai[key] === "boolean" ? ai[key] : defaults[key];
    const parts = Object.keys(AI_PARTS).filter(part => Array.isArray(ai.parts) && ai.parts.includes(part));
    const ownStrengths = sanitizeOwnTexts(ai.ownStrengths);
    const ownConcerns = sanitizeOwnTexts(ai.ownConcerns);
    const maxTokens = Number(ai.maxTokens ?? defaults.maxTokens);

    const texts = Object.fromEntries(Object.keys(MODEL_LEVELS).map(level => [level, Object.fromEntries(
        Object.entries(isObject(ai.texts?.[level]) ? ai.texts[level] : {})
            .filter(([key, text]) => Object.hasOwn(TEXTS, key) && typeof text === "string" && text !== TEXTS[key].defaults[level]))]));
    // Before alpha.7 there was only one prompt. The ones before alpha.6 asked for another format.
    if (typeof ai.prompt === "string" && ai.prompt.includes("{{format}}")) {
        texts.capable.main ??= ai.prompt;
    }

    return {
        maxTokens: Number.isFinite(maxTokens) ? Math.round(Math.min(32000, Math.max(200, maxTokens))) : defaults.maxTokens,
        model: typeof ai.model === "string" ? ai.model : defaults.model,
        models: Object.fromEntries(Object.entries(isObject(ai.models) ? ai.models : {}).filter(([, model]) => isObject(model)).map(([key, model]) => [key, {
            level: Object.hasOwn(MODEL_LEVELS, model.level) ? model.level : DEFAULT_LEVEL,
            readable: Object.hasOwn(READABLE_MODES, model.readable) ? model.readable : "auto",
        }])),
        parts: parts.length > 0 ? parts : defaults.parts,
        strength: typeof ai.strength === "string" && (Object.hasOwn(AI_STRENGTHS, ai.strength) || ownStrengths.some(({ id }) => id === ai.strength)) ? ai.strength : defaults.strength,
        ownStrengths,
        concerns: Object.fromEntries([
            ...Object.entries(defaults.concerns).map(([key, on]) => [key, typeof ai.concerns?.[key] === "boolean" ? ai.concerns[key] : on]),
            ...ownConcerns.map(({ id }) => [id, ai.concerns?.[id] !== false]),
        ]),
        ownConcerns,
        texts,
        webSearch: boolean("webSearch"),
        sendCard: boolean("sendCard"),
        sendImage: boolean("sendImage"),
        structured: Object.hasOwn(STRUCTURED_MODES, ai.structured ?? "") ? ai.structured : defaults.structured,
        previewFirst: boolean("previewFirst"),
    };
}

/**
 * @param {AiSettings} ai
 * @param {string} key
 * @returns {ModelSettings}
 */
export const getModelSettings = (ai, key) => Object.hasOwn(ai.models, key) ? ai.models[key] : { level: DEFAULT_LEVEL, readable: "auto" };
