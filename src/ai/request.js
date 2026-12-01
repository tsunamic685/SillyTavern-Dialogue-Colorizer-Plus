import { COMMON_FONTS } from "../fonts/fallbacks.js";
import { loadCatalog } from "../fonts/google-fonts.js";
import { getContext } from "../st/host.js";
import { getCharacterInfo } from "../st/character-info.js";
import { getTextBackground, isUser, readTheme } from "../st/theme.js";
import { describeTheme } from "../style/theme-colors.js";
import { FontSource } from "../style/constants.js";
import { parseStyleReply, UnusableReplyError } from "./parse.js";
import { buildStylePrompt, DEFAULT_STYLE_PROMPT, STYLE_SYSTEM_PROMPT } from "./prompt.js";

/**
 * @typedef {import("../st/STCharacter.js").STCharacter} STCharacter
 * @typedef {import("../style/schema.js").CharacterStyle} CharacterStyle
 * @typedef {import("./parse.js").StyleProposal} StyleProposal
 * @typedef {{ id: string, name: string }} Model
 */

/** How many Google fonts of each category are suggested. The AI can use others too. */
const SUGGESTED_FONTS = /** @type {Record<string, number>} */ ({ s: 8, r: 10, d: 16, h: 16, m: 4 });

/** @returns {Model[]} The current connection, and connection profiles that can be used without switching to them. */
export function listModels() {
    const context = getContext();
    const current = { id: "", name: "Current connection" };
    try {
        const profiles = context.ConnectionManagerRequestService?.getSupportedProfiles() ?? [];
        return [current, ...profiles.map((/** @type {any} */ profile) => ({
            id: profile.id,
            name: profile.model && !profile.name.includes(profile.model) ? `${profile.name} (${profile.model})` : profile.name,
        }))];
    }
    catch {
        // The connection manager is turned off.
        return [current];
    }
}

/**
 * @param {import("../st/font-loader.js").FontLoader} fontLoader
 * @returns {Promise<{ fonts: import("./format.js").AvailableFonts, findFont: (family: string) => { source: string, family: string }? }>}
 */
async function getFonts(fontLoader) {
    await fontLoader.theme.whenReady();
    const catalog = await loadCatalog();
    const local = [...new Set([...fontLoader.theme.list(), ...COMMON_FONTS.filter(family => fontLoader.isInstalled(family))])];
    const google = fontLoader.isGoogleAllowed
        ? Object.entries(SUGGESTED_FONTS).flatMap(([category, count]) => [...catalog.values()].filter(font => font.category === category).slice(0, count).map(font => font.family))
        : [];
    const byName = new Map([...catalog.keys()].map(family => [family.toLowerCase(), family]));
    return {
        fonts: { local, google },
        findFont: (family) => {
            const known = local.find(name => name.toLowerCase() === family.toLowerCase());
            if (known || fontLoader.isAvailable(family)) {
                return { source: FontSource.LOCAL, family: known ?? family };
            }
            // Google Fonts are never turned on for this.
            const googleFamily = byName.get(family.toLowerCase());
            return googleFamily && fontLoader.isGoogleAllowed ? { source: FontSource.GOOGLE, family: googleFamily } : null;
        },
    };
}

/**
 * @param {string} model
 * @param {string} prompt
 * @param {number} maxTokens
 * @param {AbortSignal} signal
 * @returns {Promise<string>}
 */
async function send(model, prompt, maxTokens, signal) {
    const context = getContext();
    if (model) {
        const response = await context.ConnectionManagerRequestService.sendRequest(model, [
            { role: "system", content: STYLE_SYSTEM_PROMPT },
            { role: "user", content: prompt },
        ], maxTokens, { stream: false, signal, extractData: true, includePreset: true, includeInstruct: true });
        return typeof response === "string" ? response : String(response?.content ?? "");
    }
    const stop = () => context.stopGeneration?.();
    signal.addEventListener("abort", stop, { once: true });
    try {
        return await context.generateRaw({ prompt, systemPrompt: STYLE_SYSTEM_PROMPT, responseLength: maxTokens, trimNames: false });
    }
    finally {
        signal.removeEventListener("abort", stop);
    }
}

/**
 * Asks an AI to design or revise a style.
 *
 * @param {STCharacter} stChar
 * @param {object} options
 * @param {CharacterStyle} options.style What it starts from.
 * @param {import("../settings/core.js").CoreSettings["ai"]} options.settings
 * @param {string} options.request What the user asked for (may be empty).
 * @param {import("../st/font-loader.js").FontLoader} options.fontLoader
 * @param {AbortSignal=} options.signal
 * @returns {Promise<StyleProposal>}
 */
export async function requestStyle(stChar, { style, settings, request, fontLoader, signal = new AbortController().signal }) {
    const { parts, strength, model, maxTokens } = settings;
    if (model && !listModels().some(({ id }) => id === model)) {
        throw new Error("The chosen connection profile doesn't exist anymore. Choose another model.");
    }
    const { fonts, findFont } = await getFonts(fontLoader);
    const prompt = buildStylePrompt(settings.prompt || DEFAULT_STYLE_PROMPT, {
        info: getCharacterInfo(stChar), style, parts, strength, request, theme: describeTheme(readTheme(), isUser(stChar)), fonts,
    });

    /** @type {UnusableReplyError?} */
    let problem = null;
    // Small models in particular don't always follow the format.
    for (let attempt = 0; attempt < 2; attempt++) {
        const retryNote = problem ? `\n\nYour last reply couldn't be used: ${problem.message} Reply with only the JSON object.` : "";
        const reply = await send(model, prompt + retryNote, maxTokens, signal);
        signal.throwIfAborted();
        try {
            return parseStyleReply(reply, { base: style, parts, findFont, on: getTextBackground(stChar) });
        }
        catch (error) {
            if (!(error instanceof UnusableReplyError)) {
                throw error;
            }
            console.warn("[XDC] Unusable AI reply.", error.message, reply);
            problem = error;
        }
    }
    throw problem ?? new Error("The AI didn't reply.");
}
