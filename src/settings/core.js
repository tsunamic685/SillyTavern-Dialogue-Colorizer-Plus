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
            /** Max tokens for the AI's reply. */
            responseLength: 300,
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
            prompt: typeof ai?.prompt === "string" ? ai.prompt : defaults.ai.prompt,
            responseLength: Math.round(toNumber(ai?.responseLength, 50, 2000, defaults.ai.responseLength)),
        },
    };
}
