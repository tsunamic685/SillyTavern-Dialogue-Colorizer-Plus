import { COMMON_FONTS } from "../fonts/fallbacks.js";
import { loadCatalog } from "../fonts/google-fonts.js";
import { ExColor } from "../lib/ExColor.js";
import { getModelSettings } from "../settings/ai.js";
import { eventSource, event_types, getContext } from "../st/host.js";
import { getAvatarPalette } from "../st/palettes.js";
import { ensureContrast } from "../style/colors.js";
import { getCharacterInfo } from "../st/character-info.js";
import { getTextBackground, isUser, readTheme } from "../st/theme.js";
import { describeTheme } from "../style/theme-colors.js";
import { FontSource } from "../style/constants.js";
import { parseStyleReply, UnusableReplyError } from "./parse.js";
import { buildJsonSchema } from "./format.js";
import { addImage, createContent } from "./image.js";
import { getImageQuality, makeSendable } from "../st/images.js";
import { correctsColors, MODEL_LEVELS } from "./levels.js";
import { buildPrompt, fillMacros, getMacroValues } from "./prompt.js";
import { getText } from "./texts.js";

/**
 * @typedef {import("../st/STCharacter.js").STCharacter} STCharacter
 * @typedef {import("../style/schema.js").CharacterStyle} CharacterStyle
 * @typedef {import("./parse.js").StyleProposal} StyleProposal
 * @typedef {import("../settings/ai.js").AiSettings} AiSettings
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

/** Structured output is named in requests. */
const SCHEMA_NAME = "message_style";

/**
 * @typedef {object} ModelInfo What's known about a model before a request.
 * @property {string} key What settings of the model are saved under.
 * @property {"chat" | "text" | "other"} kind
 * @property {string} source The chat completion source or API type.
 * @property {string} model
 */

/**
 * @param {string} id As in {@link listModels}.
 * @returns {ModelInfo}
 */
export function getModelInfo(id) {
    const context = getContext();
    if (id) {
        const profile = context.extensionSettings.connectionManager?.profiles?.find((/** @type {any} */ candidate) => candidate.id === id);
        const kind = profile?.mode === "cc" ? "chat" : "text";
        return { key: id, kind, source: String(profile?.api ?? ""), model: String(profile?.model ?? "") };
    }
    const kind = { openai: "chat", textgenerationwebui: "text" }[context.mainApi] ?? "other";
    const source = kind === "chat" ? context.chatCompletionSettings?.chat_completion_source : (kind === "text" ? context.textCompletionSettings?.type : context.mainApi);
    const model = kind === "chat" ? context.getChatCompletionModel?.() : context.onlineStatus;
    // The current connection changes, so it's remembered for the model.
    return { key: `current|${source ?? ""}|${model ?? ""}`, kind: /** @type {"chat" | "text" | "other"} */ (kind), source: String(source ?? ""), model: String(model ?? "") };
}

/**
 * Models that search the web whatever is asked for.
 *
 * @param {ModelInfo} info
 */
export const alwaysSearches = ({ source, model }) => source === "perplexity" || /:online$/.test(model) || /(^|\/)sonar\b/.test(model);

/**
 * llama.cpp ignores schemas if there's a grammar, and SillyTavern always sends one, even if it's empty. Undefined values
 * are replaced by the preset's, but this one leaves out the key when the request is converted to JSON.
 */
const NOT_SENT = { toJSON: () => undefined };

/** Backends that can enforce a schema with text completion, without support of the model. */
const TEXT_SCHEMA_BACKENDS = ["llamacpp", "tabby"];

/** Names help small models more than numbers, like to find a cold color. Hue, saturation and lightness. */
const NAMED_COLORS = /** @type {Record<string, [number, number, number]>} */ ({
    red: [0, 0.75, 0.65], orange: [28, 0.85, 0.6], gold: [45, 0.8, 0.6], green: [125, 0.45, 0.6], teal: [175, 0.5, 0.55],
    "ice blue": [200, 0.7, 0.78], blue: [220, 0.75, 0.68], purple: [275, 0.6, 0.72], pink: [330, 0.75, 0.75], silver: [220, 0.12, 0.78],
});

/**
 * Colors that small models can choose from: of the avatar, and others by their name. All of them are readable.
 *
 * @param {STCharacter} stChar
 * @returns {Promise<{ name: string, hex: string }[]>}
 */
async function getReadablePalette(stChar) {
    const { background } = getTextBackground(stChar);
    const readable = (/** @type {ExColor} */ color) => `#${ensureContrast(color, background, 4.5).toHex()}`;
    const { primary, secondaries } = await getAvatarPalette(stChar);
    return [
        ...[primary, ...secondaries.slice(0, 2)].map(color => ({ name: "avatar", hex: readable(color) })),
        ...Object.entries(NAMED_COLORS).map(([name, [h, s, l]]) => ({ name, hex: readable(ExColor.fromHsl([h / 360, s, l])) })),
    ];
}

/**
 * Everything about a request, before it's sent. What the preview shows is exactly this.
 *
 * @typedef {object} PreparedRequest
 * @property {STCharacter} stChar
 * @property {CharacterStyle} style
 * @property {AiSettings} settings
 * @property {ModelInfo} model
 * @property {string} level
 * @property {string} system
 * @property {string} prompt
 * @property {Record<string, any>?} schema Null without structured output.
 * @property {import("./image.js").PreparedImage?} image
 * @property {boolean} correct Whether hard-to-read colors are corrected.
 * @property {(family: string) => { source: string, family: string }?} findFont
 * @property {Record<string, string>} macros
 */

/**
 * @param {STCharacter} stChar
 * @param {object} options
 * @param {CharacterStyle} options.style What it starts from.
 * @param {AiSettings} options.settings
 * @param {string} options.request What the user asked for (may be empty).
 * @param {import("./image.js").RequestImage?=} options.image Only sent with chat completion.
 * @param {import("../st/font-loader.js").FontLoader} options.fontLoader
 * @returns {Promise<PreparedRequest>}
 */
export async function prepareRequest(stChar, { style, settings, request, image = null, fontLoader }) {
    if (settings.model && !listModels().some(({ id }) => id === settings.model)) {
        throw new Error("The chosen connection profile doesn't exist anymore. Choose another model.");
    }
    const model = getModelInfo(settings.model);
    const modelSettings = getModelSettings(settings, model.key);
    /** @type {import("./image.js").PreparedImage?} */
    const sentImage = image && model.kind === "chat"
        ? { ...image, ...await makeSendable(image.url, model.source), detail: getImageQuality(settings.model) }
        : null;
    const { fonts, findFont } = await getFonts(fontLoader);
    const info = getCharacterInfo(stChar);
    const ownName = (/** @type {string} */ text) => fillNames(String(text ?? ""), stChar, info.name);
    const options = {
        edited: settings.texts, level: modelSettings.level, sendCard: settings.sendCard, style, parts: settings.parts,
        info: { name: info.name, description: ownName(info.description), personality: ownName(info.personality), scenario: ownName(info.scenario) },
        strength: settings.strength, ownStrengths: settings.ownStrengths, concerns: settings.concerns, ownConcerns: settings.ownConcerns,
        request, image: sentImage?.kind ?? null, theme: describeTheme(readTheme(), isUser(stChar)), palette: await getReadablePalette(stChar), fonts,
    };
    const { system, prompt } = buildPrompt(options);
    const canUseSchema = model.kind === "chat" || (model.kind === "text" && settings.model !== "" && TEXT_SCHEMA_BACKENDS.includes(model.source));
    const { structured, simple } = MODEL_LEVELS[modelSettings.level];
    const wantsSchema = settings.structured === "auto" ? structured : settings.structured === "on";
    // SillyTavern fills its own macros when sending with the current connection. Doing it here makes both the same.
    const finish = (/** @type {string} */ text) => String(getContext().substituteParams?.(text) ?? text);
    return {
        stChar, style, settings, model, level: modelSettings.level, findFont,
        system: finish(system), prompt: finish(prompt),
        schema: wantsSchema && canUseSchema ? buildJsonSchema(settings.parts, fonts, simple) : null,
        image: sentImage,
        correct: correctsColors(modelSettings),
        macros: getMacroValues(options),
    };
}

/**
 * @param {PreparedRequest} prepared
 * @returns {string} The name of the model, as the user knows it.
 */
export function describeModel({ settings, model }) {
    const name = listModels().find(({ id }) => id === settings.model)?.name ?? "";
    return `${name}${!settings.model && model.model ? ` (${model.model})` : ""}`;
}

/**
 * The names in a card are of the character it belongs to, not of whoever is in the current chat.
 *
 * @param {string} text
 * @param {STCharacter} stChar
 * @param {string} name
 */
function fillNames(text, stChar, name) {
    const userName = isUser(stChar) ? name : String(getContext().name1 ?? "");
    return text.replace(/\{\{char\}\}/gi, isUser(stChar) ? "the character" : name).replace(/\{\{user\}\}/gi, userName || "the user");
}

/**
 * @typedef {object} SentRequest
 * @property {any} request What was handed to SillyTavern's server, or to SillyTavern if that isn't known.
 * @property {boolean} complete Whether it's all that was handed to the server.
 */

/**
 * A copy of a request, as it is after it's converted to JSON.
 *
 * @param {any} request
 */
const asSent = (request) => JSON.parse(JSON.stringify(request));

/**
 * @param {PreparedRequest} prepared
 * @param {string} prompt
 * @param {Record<string, any>?} schema
 * @param {AbortSignal} signal
 * @param {(sent: SentRequest) => void} onSent
 * @returns {Promise<string>}
 */
async function send({ settings, model, system, image }, prompt, schema, signal, onSent) {
    const context = getContext();
    const { webSearch, maxTokens } = settings;
    const jsonSchema = schema && { name: SCHEMA_NAME, description: "The style of a character's messages", value: schema, strict: false, returnInvalid: true };

    if (settings.model) {
        const messages = [{ role: "system", content: system }, { role: "user", content: createContent(prompt, image) }];
        const override = model.kind === "chat"
            ? { enable_web_search: webSearch, ...(jsonSchema ? { json_schema: jsonSchema } : {}) }
            : (schema ? { json_schema: schema, grammar: NOT_SENT } : {});
        onSent({ request: asSent({ profile: model, messages, max_tokens: maxTokens, ...override }), complete: false });
        const response = await context.ConnectionManagerRequestService.sendRequest(settings.model, messages, maxTokens,
            { stream: false, signal, extractData: true, includePreset: true, includeInstruct: true }, override);
        const content = typeof response === "string" ? response : response?.content;
        return content !== null && typeof content === "object" ? JSON.stringify(content) : String(content ?? "");
    }

    const stop = () => context.stopGeneration?.();
    signal.addEventListener("abort", stop, { once: true });
    /** The request of the current connection, which has the settings for chats. @param {any} data */
    const onChatReady = (data) => {
        if (data?.type === "quiet") {
            data.enable_web_search = webSearch;
            // Raw prompts can only be text.
            if (image && !addImage(data.messages, image)) {
                console.warn("[XDC] The image couldn't be added to the request.");
            }
            onSent({ request: asSent(data), complete: true });
        }
    };
    /** @param {any} data */
    const onTextReady = (data) => onSent({ request: asSent(data), complete: true });
    eventSource.on(event_types.CHAT_COMPLETION_SETTINGS_READY, onChatReady);
    if (event_types.TEXT_COMPLETION_SETTINGS_READY) {
        eventSource.on(event_types.TEXT_COMPLETION_SETTINGS_READY, onTextReady);
    }
    try {
        return await context.generateRaw({
            prompt, systemPrompt: system, responseLength: maxTokens, trimNames: false, ...(jsonSchema ? { jsonSchema } : {}),
        });
    }
    finally {
        signal.removeEventListener("abort", stop);
        eventSource.removeListener(event_types.CHAT_COMPLETION_SETTINGS_READY, onChatReady);
        if (event_types.TEXT_COMPLETION_SETTINGS_READY) {
            eventSource.removeListener(event_types.TEXT_COMPLETION_SETTINGS_READY, onTextReady);
        }
    }
}

/**
 * Asks an AI to design or revise a style.
 *
 * @param {PreparedRequest} prepared
 * @param {AbortSignal=} signal
 * @returns {Promise<StyleProposal & { sent: SentRequest[] }>}
 */
export async function sendRequest(prepared, signal = new AbortController().signal) {
    const { stChar, style, settings, level } = prepared;
    let { schema } = prepared;
    /** @type {SentRequest[]} */
    const sent = [];
    /** @type {UnusableReplyError?} */
    let problem = null;
    // Models don't always follow the format, small ones in particular.
    for (let attempt = 0; attempt < 2; attempt++) {
        const note = problem ? `\n\n${fillMacros(getText(settings.texts, level, "retry"), macro => macro === "problem" ? problem?.message : prepared.macros[macro])}` : "";
        let reply;
        try {
            reply = await send(prepared, prepared.prompt + note, schema, signal, request => sent.push(request));
        }
        catch (error) {
            signal.throwIfAborted();
            if (!schema) {
                throw error;
            }
            // Not every model and provider can do it. It isn't known before.
            console.warn("[XDC] The request failed with structured output, trying without.", error);
            schema = null;
            attempt--;
            continue;
        }
        signal.throwIfAborted();
        try {
            const proposal = parseStyleReply(reply, { base: style, parts: settings.parts, findFont: prepared.findFont, on: getTextBackground(stChar), correct: prepared.correct });
            return { ...proposal, sent };
        }
        catch (error) {
            if (!(error instanceof UnusableReplyError)) {
                throw error;
            }
            console.warn("[XDC] Unusable AI reply.", error.message, reply);
            problem = error;
            // SillyTavern replaces replies it can't read with an empty object.
            schema = reply.trim() === "{}" ? null : schema;
        }
    }
    throw problem ?? new Error("The AI didn't reply.");
}
