import { AI_PARTS, AI_STRENGTHS } from "../ai/parts.js";
import { FPS_PRESETS, MAX_CUSTOM_FPS, MIN_CUSTOM_FPS } from "../style/constants.js";
import { toNumber } from "../style/schema.js";

/**
 * Settings of the extension itself. Nothing here belongs to one character.
 *
 * @typedef {ReturnType<typeof createDefaultCore>} CoreSettings
 */
export function createDefaultCore() {
    return {
        enabled: true,
        animation: {
            /**
             * Frame rate cap; one of {@link FPS_PRESETS} unless `customFps` is set. Every frame of an animation makes
             * the browser redraw all of SillyTavern's blurred surfaces (especially Firefox), so GPU usage is roughly
             * proportional to this.
             */
            fps: 15,
            /** Whether `fps` was entered by the user instead of picked from the presets. */
            customFps: false,
        },
        readability: {
            /** Lighten/darken text colors that are hard to read on the theme background. */
            enabled: false,
            /** Minimum WCAG contrast ratio (4.5 = WCAG AA for normal text). */
            minContrast: 4.5,
        },
        fonts: {
            /**
             * Load fonts from Google, which can then see the user's IP address. Off unless the user turns it on.
             * Without it, characters with a Google font use the theme's font.
             */
            google: false,
        },
        ai: {
            /** Custom prompt template; empty means the default prompt. */
            prompt: "",
            /** Max tokens for the AI's reply, including its thinking. */
            maxTokens: 2000,
            /** The id of a connection profile; empty means the current connection. */
            model: "",
            /** What the AI may change; keys of {@link AI_PARTS}. */
            parts: Object.keys(AI_PARTS),
            /** How much the AI is asked to change; a key of {@link AI_STRENGTHS}. */
            strength: "auto",
        },
    };
}

/** @param {any} fps */
export function normalizeCustomFps(fps) {
    return Math.round(toNumber(fps, MIN_CUSTOM_FPS, MAX_CUSTOM_FPS, createDefaultCore().animation.fps));
}

/**
 * @param {any} raw
 * @returns {CoreSettings}
 */
export function sanitizeCore(raw) {
    const defaults = createDefaultCore();
    const { animation, readability, fonts, ai } = raw ?? {};
    const parts = Object.keys(AI_PARTS).filter(part => Array.isArray(ai?.parts) && ai.parts.includes(part));
    const customFps = animation?.customFps === true;
    const fps = Number(animation?.fps ?? defaults.animation.fps);
    return {
        enabled: typeof raw?.enabled === "boolean" ? raw.enabled : defaults.enabled,
        animation: {
            fps: customFps ? normalizeCustomFps(fps) : (FPS_PRESETS.includes(fps) ? fps : defaults.animation.fps),
            customFps,
        },
        readability: {
            enabled: readability?.enabled === true,
            minContrast: toNumber(readability?.minContrast, 1, 21, defaults.readability.minContrast),
        },
        fonts: {
            google: typeof fonts?.google === "boolean" ? fonts.google : defaults.fonts.google,
        },
        ai: {
            // Prompts from before the AI could design whole styles don't ask for the right format.
            prompt: typeof ai?.prompt === "string" && ai.prompt.includes("{{format}}") ? ai.prompt : defaults.ai.prompt,
            maxTokens: Math.round(toNumber(ai?.maxTokens, 200, 32000, defaults.ai.maxTokens)),
            model: typeof ai?.model === "string" ? ai.model : defaults.ai.model,
            parts: parts.length > 0 ? parts : defaults.ai.parts,
            strength: Object.hasOwn(AI_STRENGTHS, ai?.strength ?? "") ? ai.strength : defaults.ai.strength,
        },
    };
}
