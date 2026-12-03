import { createDefaultAi, sanitizeAi } from "./ai.js";
import { DEFAULT_KEPT_REVISIONS, MAX_KEPT_REVISIONS } from "./revisions.js";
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
        revisions: {
            /** How many automatic revisions each character keeps; 0 saves none. */
            keep: DEFAULT_KEPT_REVISIONS,
        },
        themes: {
            /** Show characters' themes in their chats. Off is the way out if a theme makes the interface unusable. */
            enabled: true,
        },
        ai: createDefaultAi(),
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
    const { animation, readability, fonts, revisions, themes, ai } = raw ?? {};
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
        revisions: {
            keep: Math.round(toNumber(revisions?.keep, 0, MAX_KEPT_REVISIONS, defaults.revisions.keep)),
        },
        themes: {
            enabled: typeof themes?.enabled === "boolean" ? themes.enabled : defaults.themes.enabled,
        },
        ai: sanitizeAi(ai),
    };
}
