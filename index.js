//#region ST imports

import { eventSource, event_types, saveSettingsDebounced } from "../../../../script.js";
import { getContext } from "../../../extensions.js";
import { power_user } from "../../../power-user.js";

//#endregion ST imports

//#region Local imports

import { ExColor } from "./ExColor.js";
import { CharacterType, STCharacter } from "./STCharacter.js";
import { getImageVibrant, getValidSwatch } from "./color-utils.js";
import { createColorSourceDropdown, createColorTextPickerCombo } from "./element-creators.js";
import { DIALOGUE_COLOR_STOP, createGradientEditor, evenlySpacedStops, sanitizeStops } from "./gradient-editor.js";
import { DEFAULT_AI_PROMPT, getCharacterInfo, requestColorSuggestion } from "./ai-suggest.js";
import { registerSlashCommands } from "./slash-commands.js";
import { initializeSettings } from "./settings-utils.js";
import {
    expEventSource,
    exp_event_type,
    getAllPersonas,
    getCharacterBeingEdited,
    getCurrentCharacter,
    getCurrentGroupCharacters,
    getCurrentPersona,
    getMessageAuthor,
    isInCharacterChat,
    isInGroupChat } from "./st-utils.js";
import { getThemeChatBackgroundRgb, setInputColorPickerComboValue } from "./utils.js";

//#endregion Local imports

/** @typedef {import("./gradient-editor.js").GradientStop} GradientStop */

const DEFAULT_STATIC_DIALOGUE_COLOR_HEX = "#e18a24";
/** @type {[number, number, number]} */
const DEFAULT_STATIC_DIALOGUE_COLOR_RGB = [225, 138, 36];
const DEFAULT_GRADIENT_END_COLOR_HEX = "#b45ce1";

/**
 * @typedef {ValueOf<typeof ColorizeSourceType>} ColorizeSourceType
 * @readonly
 */
export const ColorizeSourceType = {
    AVATAR_VIBRANT: "avatar_vibrant",
    //AVATAR_DOMINANT: "avatar_dominant",
    CHAR_COLOR_OVERRIDE: "char_color_override",
    STATIC_COLOR: "static_color",
    DISABLED: "disabled"
};

/**
 * Bit flags; combine with `|`.
 *
 * @typedef {ValueOf<typeof ColorizeTargetType>} ColorizeTargetType
 * @readonly
 */
export const ColorizeTargetType = {
    QUOTED_TEXT: 1 << 0,
    BUBBLES: 1 << 1,
    NAMES: 1 << 2,
    NARRATION: 1 << 3,
    QUOTED_TEXT_AND_BUBBLES: (1 << 0) | (1 << 1),
};

/**
 * Where automatic gradient colors come from.
 *
 * @typedef {ValueOf<typeof GradientEndColorSource>} GradientEndColorSource
 * @readonly
 */
export const GradientEndColorSource = {
    /** Rotate the hue of the main dialogue color. */
    HUE_SHIFT: "hue_shift",
    /** Use other distinct colors from the avatar (falls back to hue shift). */
    AVATAR_SECONDARY: "avatar_secondary",
    /** Use the custom gradient made in the gradient editor. (Value kept for compatibility with saved settings.) */
    CUSTOM: "static_color",
};

/**
 * Per-character gradient setting. "Default" isn't stored; it means "follow the global setting".
 *
 * @typedef {ValueOf<typeof GradientMode>} GradientMode
 * @readonly
 */
export const GradientMode = {
    DEFAULT: "default",
    OFF: "off",
    TEXT: "text",
    BUBBLES: "bubbles",
    BOTH: "both",
};

/**
 * @typedef {ValueOf<typeof GradientType>} GradientType
 * @readonly
 */
export const GradientType = {
    LINEAR: "linear",
    RADIAL: "radial",
    CONIC: "conic",
};

/**
 * @typedef {ValueOf<typeof AnimationStyle>} AnimationStyle
 * @readonly
 */
export const AnimationStyle = {
    /** Per-character only: follow the global setting. */
    DEFAULT: "default",
    NONE: "none",
    /** Slide the gradient back and forth (needs a gradient). */
    PAN: "pan",
    /** Scroll the gradient continuously in one direction (needs a gradient). */
    FLOW: "flow",
    /** A light band sweeps across the text. */
    SHIMMER: "shimmer",
    /** Cycle through all hues. */
    HUE: "hue",
    /** Gently pulse a glow in the character's color. */
    PULSE: "pulse",
};

/** Preset animation frame rates; 0 = uncapped (the display's refresh rate). */
const ANIMATION_FPS_PRESETS = [10, 15, 20, 30, 60, 0];
const MIN_CUSTOM_ANIMATION_FPS = 5;
const MAX_CUSTOM_ANIMATION_FPS = 240;

const MIN_AUTO_GRADIENT_COLORS = 2;
const MAX_AUTO_GRADIENT_COLORS = 6;

/**
 * @typedef {ReturnType<typeof createDefaultCharColorSettings>} CharColorSettings
 */
function createDefaultCharColorSettings() {
    return {
        colorizeSource: ColorizeSourceType.AVATAR_VIBRANT,
        staticColor: DEFAULT_STATIC_DIALOGUE_COLOR_HEX,
        /** @type {Record<string, string>} avatar file name -> hex */
        colorOverrides: {},
        /** @type {Record<string, GradientStop[]>} avatar file name -> gradient stops */
        gradientStopOverrides: {},
        /** @type {Record<string, GradientMode>} avatar file name -> gradient mode */
        gradientModeOverrides: {},
        /** @type {Record<string, AnimationStyle>} avatar file name -> animation style */
        animationOverrides: {},
    };
}

/** @returns {GradientStop[]} */
function createDefaultCustomStops() {
    return evenlySpacedStops([DIALOGUE_COLOR_STOP, DEFAULT_GRADIENT_END_COLOR_HEX]);
}

/**
 * Note: each settings group gets its *own* object. Sharing one object between characters and personas
 * caused changes to one to silently apply to the other until the page was reloaded.
 */
const defaultExtSettings = {
    charColorSettings: createDefaultCharColorSettings(),
    personaColorSettings: createDefaultCharColorSettings(),
    colorizeTargets: ColorizeTargetType.QUOTED_TEXT,
    chatBubbleLightness: 0.15,
    /** How much of the character color is mixed into narration (italic) text, in %. */
    narrationStrength: 50,
    effects: {
        /** Glow radius in px; 0 = off. */
        glow: 0,
        /** Make quoted text bold. */
        bold: false,
    },
    readability: {
        /** Automatically lighten/darken text colors that are hard to read on the theme background. */
        enabled: false,
        /** Minimum WCAG contrast ratio (4.5 = WCAG AA for normal text). */
        minContrast: 4.5,
    },
    gradient: {
        /** Apply gradients to colored text (quoted text and/or names). */
        textEnabled: false,
        /** Apply gradients to chat bubbles. */
        bubblesEnabled: false,
        /** @type {GradientType} */
        type: GradientType.LINEAR,
        /** Linear: direction. Conic: start angle. In degrees. */
        angle: 90,
        /** @type {GradientEndColorSource} */
        endColorSource: GradientEndColorSource.HUE_SHIFT,
        /** Hue rotation in degrees between each color, used by {@link GradientEndColorSource.HUE_SHIFT}. */
        hueShift: 40,
        /** Total colors in automatic gradients (hue shift / avatar), including the dialogue color. */
        stopCount: 2,
        /** @type {GradientStop[]} Used by {@link GradientEndColorSource.CUSTOM}. */
        customStops: createDefaultCustomStops(),
    },
    animation: {
        /** @type {AnimationStyle} */
        style: AnimationStyle.NONE,
        /** Seconds per cycle. */
        speed: 4,
        /**
         * Frame rate cap; one of {@link ANIMATION_FPS_PRESETS} unless `customFps` is set. Every frame of an animation makes
         * the browser redraw all of SillyTavern's blurred surfaces (especially Firefox), so GPU usage is roughly
         * proportional to this.
         */
        fps: 15,
        /** Whether `fps` was entered by the user instead of picked from the presets. */
        customFps: false,
        /** Also animate gradient chat bubbles (Pan and Flow only). */
        bubbles: false,
    },
    ai: {
        /** Custom prompt template; empty means use {@link DEFAULT_AI_PROMPT}. */
        prompt: "",
        /** Max tokens for the AI's reply. */
        responseLength: 300,
    },
};

const extName = "SillyTavern-Dialogue-Colorizer-Plus";
// Resolve the folder from this module's own URL so the extension still works if it was installed under a different folder name.
const extFolderPath = new URL(".", import.meta.url).href.replace(/\/$/, "");
const extSettings = initializeSettings(extName, defaultExtSettings);
normalizeSettings();

/** @type {HTMLStyleElement} */
let charactersStyleSheet;
/** @type {HTMLStyleElement} */
let personasStyleSheet;

//#region Settings

/** @param {number} fps */
function normalizeCustomFps(fps) {
    return Math.round(clamp(fps, MIN_CUSTOM_ANIMATION_FPS, MAX_CUSTOM_ANIMATION_FPS, defaultExtSettings.animation.fps));
}

/**
 * Coerces settings that may have been saved with the wrong type by older versions, and migrates old formats.
 */
function normalizeSettings() {
    // Older versions stored the dropdown value as a string ("1", "2", "3").
    const targets = Number(extSettings.colorizeTargets);
    extSettings.colorizeTargets = Number.isInteger(targets) ? targets : ColorizeTargetType.QUOTED_TEXT;

    extSettings.chatBubbleLightness = clamp(Number(extSettings.chatBubbleLightness), 0, 1, defaultExtSettings.chatBubbleLightness);
    extSettings.narrationStrength = clamp(Number(extSettings.narrationStrength), 0, 100, defaultExtSettings.narrationStrength);
    extSettings.effects.glow = clamp(Number(extSettings.effects.glow), 0, 20, 0);
    extSettings.readability.minContrast = clamp(Number(extSettings.readability.minContrast), 1, 21, defaultExtSettings.readability.minContrast);

    const gradient = extSettings.gradient;
    gradient.angle = clamp(Number(gradient.angle), 0, 360, defaultExtSettings.gradient.angle);
    gradient.hueShift = clamp(Number(gradient.hueShift), -180, 180, defaultExtSettings.gradient.hueShift);
    gradient.stopCount = Math.round(clamp(Number(gradient.stopCount), MIN_AUTO_GRADIENT_COLORS, MAX_AUTO_GRADIENT_COLORS, defaultExtSettings.gradient.stopCount));
    if (!Object.values(GradientEndColorSource).includes(gradient.endColorSource)) {
        gradient.endColorSource = GradientEndColorSource.HUE_SHIFT;
    }
    if (!Object.values(GradientType).includes(gradient.type)) {
        gradient.type = GradientType.LINEAR;
    }

    // Migrations from development versions: single/list end colors -> gradient stops, animate flag -> animation style.
    if (typeof gradient.staticEndColor === "string") {
        gradient.customStops = evenlySpacedStops([DIALOGUE_COLOR_STOP, gradient.staticEndColor]);
        delete gradient.staticEndColor;
    }
    if (Array.isArray(gradient.staticEndColors)) {
        gradient.customStops = evenlySpacedStops([DIALOGUE_COLOR_STOP, ...gradient.staticEndColors]);
        delete gradient.staticEndColors;
    }
    gradient.customStops = sanitizeStops(gradient.customStops);
    if (gradient.customStops.length < 2) {
        gradient.customStops = createDefaultCustomStops();
    }
    if ("animate" in gradient) {
        if (gradient.animate === true && extSettings.animation.style === AnimationStyle.NONE) {
            extSettings.animation.style = AnimationStyle.PAN;
        }
        delete gradient.animate;
    }

    const animation = extSettings.animation;
    if (!Object.values(AnimationStyle).includes(animation.style) || animation.style === AnimationStyle.DEFAULT) {
        animation.style = AnimationStyle.NONE;
    }
    animation.speed = clamp(Number(animation.speed), 1, 30, defaultExtSettings.animation.speed);
    animation.fps = Number(animation.fps);
    animation.customFps = animation.customFps === true;
    if (animation.customFps) {
        animation.fps = normalizeCustomFps(animation.fps);
    }
    else if (!ANIMATION_FPS_PRESETS.includes(animation.fps)) {
        animation.fps = defaultExtSettings.animation.fps;
    }

    for (const colorSettings of [extSettings.charColorSettings, extSettings.personaColorSettings]) {
        if (colorSettings.secondaryColorOverrides) {
            for (const [avatarName, hex] of Object.entries(colorSettings.secondaryColorOverrides)) {
                colorSettings.gradientStopOverrides[avatarName] ??= evenlySpacedStops([DIALOGUE_COLOR_STOP, hex]);
            }
            delete colorSettings.secondaryColorOverrides;
        }
        if (colorSettings.gradientColorOverrides) {
            for (const [avatarName, colors] of Object.entries(colorSettings.gradientColorOverrides)) {
                if (Array.isArray(colors) && colors.length > 0) {
                    colorSettings.gradientStopOverrides[avatarName] ??= evenlySpacedStops([DIALOGUE_COLOR_STOP, ...colors]);
                }
            }
            delete colorSettings.gradientColorOverrides;
        }
        for (const [avatarName, stops] of Object.entries(colorSettings.gradientStopOverrides)) {
            const sanitized = sanitizeStops(stops);
            if (sanitized.length >= 2) {
                colorSettings.gradientStopOverrides[avatarName] = sanitized;
            }
            else {
                delete colorSettings.gradientStopOverrides[avatarName];
            }
        }
    }

    extSettings.ai.responseLength = Math.round(clamp(Number(extSettings.ai.responseLength), 50, 2000, defaultExtSettings.ai.responseLength));
}

/**
 * @param {number} value
 * @param {number} min
 * @param {number} max
 * @param {number} fallback Used when `value` is `NaN`.
 */
function clamp(value, min, max, fallback) {
    if (Number.isNaN(value)) {
        return fallback;
    }
    return Math.min(max, Math.max(min, value));
}

/**
 *
 * @param {STCharacter | CharacterType} charType
 * @returns {CharColorSettings}
 */
function getSettingsForChar(charType) {
    if (charType instanceof STCharacter) {
        charType = charType.type;
    }

    switch (charType) {
        case CharacterType.CHARACTER:
            return extSettings.charColorSettings;
        case CharacterType.PERSONA:
            return extSettings.personaColorSettings;
        default:
            console.warn(`[XDC] Character type '${charType}' has no settings key, using defaults.`);
            return createDefaultCharColorSettings();
    }
}

//#endregion Settings

//#region Color calculation

/**
 *
 * @param {import("./ExColor.js").ColorArray} rgb
 * @returns {import("./ExColor.js").ColorArray}
 */
function makeBetterContrast(rgb) {
    const [h, s, l, a] = ExColor.rgb2hsl(rgb);

    // TODO: Very arbitrary and probably doesn't really make sense.
    // Change this?
    const nHue = h;
    const nSat = Math.min(1, s > 0.5 ? s - 0.1 : s + 0.3);
    const nLum = l > 0.7 ? l : 0.7;

    return ExColor.hsl2rgb([nHue, nSat, nLum, a]);
}

/**
 * @param {ExColor} color
 * @param {number} degrees
 * @returns {ExColor}
 */
function shiftHue(color, degrees) {
    const hsl = color.toHsl();
    hsl.h = (((hsl.h + degrees / 360) % 1) + 1) % 1;
    return ExColor.fromHsl(hsl);
}

/**
 * @param {ExColor} color
 * @param {number} lightness 0-1
 * @returns {ExColor}
 */
function withLightness(color, lightness) {
    const hsl = color.toHsl();
    hsl.l = lightness;
    return ExColor.fromHsl(hsl);
}

/**
 * Lightens or darkens `color` (keeping its hue) until it reaches `minRatio` contrast against `backgroundRgb`,
 * or as close as possible.
 *
 * @param {ExColor} color
 * @param {[number, number, number]} backgroundRgb
 * @param {number} minRatio
 * @returns {ExColor}
 */
function ensureContrast(color, backgroundRgb, minRatio) {
    const contrastOf = (/** @type {ExColor} */ c) => {
        const { r, g, b } = c.toRgb();
        return ExColor.contrastRatio([r, g, b], backgroundRgb);
    };
    if (contrastOf(color) >= minRatio) {
        return color;
    }

    // Go towards whichever of white/black can give more contrast against this background.
    const bgLuminance = ExColor.relativeLuminance(backgroundRgb);
    const lighten = (1.05 / (bgLuminance + 0.05)) >= ((bgLuminance + 0.05) / 0.05);
    const hsl = color.toHsl();
    let adjusted = color;
    for (let i = 0; i < 50 && contrastOf(adjusted) < minRatio; i++) {
        hsl.l = Math.min(1, Math.max(0, hsl.l + (lighten ? 0.02 : -0.02)));
        adjusted = ExColor.fromHsl({ ...hsl });
        if (hsl.l === 0 || hsl.l === 1) {
            break;
        }
    }
    return adjusted;
}

/**
 * @param {string?} hex
 * @returns {ExColor?}
 */
function tryColorFromHex(hex) {
    return ExColor.isValidHexString(hex) ? ExColor.fromHex(hex) : null;
}

/**
 * @typedef {object} AvatarPalette
 * @property {ExColor} primary
 * @property {ExColor[]} secondaries Other distinct colors from the avatar, most suitable first.
 */

/** @type {Map<string, Promise<AvatarPalette>>} */
const avatarPaletteCache = new Map();

/**
 * Gets (and caches) the colors extracted from a character's avatar.
 * The *promise* is cached so concurrent stylesheet updates don't analyze the same avatar several times.
 *
 * @param {STCharacter} stChar
 * @returns {Promise<AvatarPalette>}
 */
function getAvatarPalette(stChar) {
    let palette = avatarPaletteCache.get(stChar.uid);
    if (!palette) {
        palette = computeAvatarPalette(stChar);
        avatarPaletteCache.set(stChar.uid, palette);
    }
    return palette;
}

/**
 * @param {STCharacter} stChar
 * @returns {Promise<AvatarPalette>}
 */
async function computeAvatarPalette(stChar) {
    try {
        const vibrant = await getImageVibrant(stChar.getAvatarImageThumbnail());
        const swatches = vibrant.swatches();

        const primarySwatch = getValidSwatch(swatches, "Vibrant", "Muted");
        const primaryRgb = primarySwatch ? makeBetterContrast(primarySwatch.getRgb()) : DEFAULT_STATIC_DIALOGUE_COLOR_RGB;
        const primary = ExColor.fromRgb(primaryRgb);

        /** @type {ExColor[]} */
        const secondaries = [];
        const seenHexes = new Set([primary.toHex()]);
        /** @type {(keyof VibrantSwatches)[]} */
        const secondaryKeys = ["LightVibrant", "DarkVibrant", "Muted", "LightMuted", "DarkMuted", "Vibrant"];
        for (const key of secondaryKeys) {
            const swatch = swatches[key];
            if (!swatch || swatch === primarySwatch) {
                continue;
            }
            const candidate = ExColor.fromRgb(makeBetterContrast(swatch.getRgb()));
            if (!seenHexes.has(candidate.toHex())) {
                seenHexes.add(candidate.toHex());
                secondaries.push(candidate);
            }
        }

        return { primary, secondaries };
    }
    catch (error) {
        // Don't cache failures (e.g. avatar not loaded yet); try again on the next update.
        avatarPaletteCache.delete(stChar.uid);
        console.warn(`[XDC] Couldn't extract colors from the avatar of '${stChar.uid}', using the default color.`, error);
        return { primary: ExColor.fromRgb(DEFAULT_STATIC_DIALOGUE_COLOR_RGB), secondaries: [] };
    }
}

/**
 * Gets the character's dialogue color before any readability adjustment.
 *
 * @param {STCharacter} stChar
 * @returns {Promise<ExColor?>}
 */
async function getCharacterDialogueColor(stChar) {
    const colorSettings = getSettingsForChar(stChar);
    const colorizeSource = Object.hasOwn(colorSettings.colorOverrides, stChar.avatarName)
        ? ColorizeSourceType.CHAR_COLOR_OVERRIDE
        : colorSettings.colorizeSource;

    switch (colorizeSource) {
        case ColorizeSourceType.AVATAR_VIBRANT:
            return (await getAvatarPalette(stChar)).primary;
        case ColorizeSourceType.STATIC_COLOR:
            return tryColorFromHex(colorSettings.staticColor);
        case ColorizeSourceType.CHAR_COLOR_OVERRIDE:
            return tryColorFromHex(colorSettings.colorOverrides[stChar.avatarName]);
        case ColorizeSourceType.DISABLED:
        default:
            return null;
    }
}

/**
 * @param {STCharacter} stChar
 * @returns {GradientStop[]?} The character's own gradient, or `null` if it uses the global one.
 */
function getCharacterGradientOverride(stChar) {
    const stops = getSettingsForChar(stChar).gradientStopOverrides?.[stChar.avatarName];
    return Array.isArray(stops) && stops.length >= 2 ? stops : null;
}

/**
 * Gets the gradient stops for a character (unresolved: stops may refer to the dialogue color).
 *
 * @param {STCharacter} stChar
 * @param {ExColor} dialogueColor
 * @returns {Promise<GradientStop[]>} At least two stops.
 */
async function getCharacterGradientStops(stChar, dialogueColor) {
    const override = getCharacterGradientOverride(stChar);
    if (override) {
        return override;
    }

    const gradient = extSettings.gradient;
    const autoColorCount = gradient.stopCount - 1;
    switch (gradient.endColorSource) {
        case GradientEndColorSource.CUSTOM:
            return gradient.customStops;
        case GradientEndColorSource.AVATAR_SECONDARY: {
            if (stChar.type !== CharacterType.SYSTEM) {
                const palette = await getAvatarPalette(stChar);
                if (palette.secondaries.length > 0) {
                    const colors = palette.secondaries.slice(0, autoColorCount).map(color => `#${color.toHex()}`);
                    return evenlySpacedStops([DIALOGUE_COLOR_STOP, ...colors]);
                }
            }
            break;
        }
    }

    const shifted = Array.from({ length: autoColorCount }, (_, i) => `#${shiftHue(dialogueColor, gradient.hueShift * (i + 1)).toHex()}`);
    return evenlySpacedStops([DIALOGUE_COLOR_STOP, ...shifted]);
}

/**
 * Gets where gradients apply for a character, taking its per-character override into account.
 *
 * @param {STCharacter} stChar
 * @returns {{ text: boolean, bubbles: boolean }}
 */
function getCharacterGradientTargets(stChar) {
    const mode = getSettingsForChar(stChar).gradientModeOverrides?.[stChar.avatarName];
    switch (mode) {
        case GradientMode.OFF:
            return { text: false, bubbles: false };
        case GradientMode.TEXT:
            return { text: true, bubbles: false };
        case GradientMode.BUBBLES:
            return { text: false, bubbles: true };
        case GradientMode.BOTH:
            return { text: true, bubbles: true };
        default:
            return { text: !!extSettings.gradient.textEnabled, bubbles: !!extSettings.gradient.bubblesEnabled };
    }
}

/**
 * @param {STCharacter} stChar
 * @returns {AnimationStyle}
 */
function getCharacterAnimation(stChar) {
    const override = getSettingsForChar(stChar).animationOverrides?.[stChar.avatarName];
    if (override && override !== AnimationStyle.DEFAULT && Object.values(AnimationStyle).includes(override)) {
        return override;
    }
    return extSettings.animation.style;
}

/**
 * @typedef {object} ResolvedStop
 * @property {ExColor} color
 * @property {number} position
 * @property {number} opacity
 */

/**
 * @typedef {object} CharacterColors
 * @property {ExColor} dialogue Text color.
 * @property {ResolvedStop[]} stops Text gradient.
 * @property {ExColor} bubble Bubble color.
 * @property {ResolvedStop[]} bubbleStops Bubble gradient.
 * @property {{ text: boolean, bubbles: boolean }} gradientTargets Where gradients apply.
 * @property {AnimationStyle} animation
 */

/**
 *
 * @param {STCharacter} stChar
 * @returns {Promise<CharacterColors?>}
 */
async function getCharacterColors(stChar) {
    const baseDialogue = await getCharacterDialogueColor(stChar);
    if (!baseDialogue) {
        return null;
    }

    const stops = await getCharacterGradientStops(stChar, baseDialogue);
    /** @type {ResolvedStop[]} */
    const baseStops = stops.map(stop => ({
        color: stop.color === DIALOGUE_COLOR_STOP ? baseDialogue : ExColor.fromHex(stop.color),
        position: stop.position,
        opacity: stop.opacity,
    }));

    // Readability only adjusts text colors; bubbles get their own lightness.
    const readability = extSettings.readability;
    const background = readability.enabled ? getThemeChatBackgroundRgb() : null;
    const readable = (/** @type {ExColor} */ color) => background ? ensureContrast(color, background, readability.minContrast) : color;

    const lightness = extSettings.chatBubbleLightness;
    return {
        dialogue: readable(baseDialogue),
        stops: baseStops.map(stop => ({ ...stop, color: readable(stop.color) })),
        bubble: withLightness(baseDialogue, lightness),
        bubbleStops: baseStops.map(stop => ({ ...stop, color: withLightness(stop.color, lightness) })),
        gradientTargets: getCharacterGradientTargets(stChar),
        animation: getCharacterAnimation(stChar),
    };
}

/**
 * @param {ResolvedStop} stop
 */
function stopColorCss(stop) {
    if (stop.opacity >= 100) {
        return `#${stop.color.toHex()}`;
    }
    const { r, g, b } = stop.color.toRgb();
    return `rgba(${r}, ${g}, ${b}, ${stop.opacity / 100})`;
}

/**
 * @param {ResolvedStop[]} stops Sorted by position.
 * @param {object=} options
 * @param {boolean=} options.mirror Squash the gradient into the first half and mirror it into the second,
 * so it tiles seamlessly for panning/flowing animations.
 * @param {GradientType=} options.type Defaults to the global gradient type.
 * @param {number=} options.angle Defaults to the global gradient angle.
 * @returns {string} A CSS gradient.
 */
function toCssGradient(stops, { mirror = false, type = extSettings.gradient.type, angle = extSettings.gradient.angle } = {}) {
    let list = stops;
    if (mirror) {
        list = [
            ...stops.map(stop => ({ ...stop, position: stop.position / 2 })),
            ...[...stops].reverse().map(stop => ({ ...stop, position: 100 - stop.position / 2 })),
        ];
    }
    const parts = list.map(stop => `${stopColorCss(stop)} ${Math.round(stop.position * 10) / 10}%`).join(", ");
    switch (type) {
        case GradientType.RADIAL:
            return `radial-gradient(ellipse at center, ${parts})`;
        case GradientType.CONIC:
            return `conic-gradient(from ${angle}deg at 50% 50%, ${parts})`;
        default:
            return `linear-gradient(${angle}deg, ${parts})`;
    }
}

//#endregion Color calculation

//#region Style sheets

/**
 * Message elements, plus the preview elements in the settings panel so previews use the exact same styles.
 * Previews use their own classes because SillyTavern queries `.mes` elements globally.
 */
const MES_SELECTOR = ":is(.mes, .xdc-preview-mes)";
const MES_TEXT_SELECTOR = ":is(.mes_text, .xdc-preview-text)";
const NAME_SELECTOR = ":is(.name_text, .xdc-preview-name)";
const BUBBLE_SELECTOR = ":is(.bubblechat .mes, .xdc-preview-mes.xdc-preview-bubble)";

/** Bubbles animate slower than text, by this factor. */
const BUBBLE_DURATION_FACTOR = 2;

/**
 * The number of frames in one animation cycle, or 0 if the frame rate isn't capped.
 * Always a multiple of 5, so the moving part of the shimmer (the first 60% of its cycle) also is a whole number of frames.
 */
function getAnimationSteps() {
    const { speed, fps } = extSettings.animation;
    return fps > 0 ? Math.max(5, Math.round(speed * fps / 5) * 5) : 0;
}

/** Longest list of eased steps to generate. */
const MAX_EASED_STEPS = 1200;

/**
 * Like `steps(steps)`, but with ease-in-out.
 *
 * @param {number} steps
 */
function easedSteps(steps) {
    // Only reached by long animations at high frame rates. They move so little per frame that skipping some isn't visible.
    const count = Math.ceil(steps / Math.ceil(steps / MAX_EASED_STEPS));
    const round = (/** @type {number} */ value) => Number(value.toFixed(4));
    const parts = Array.from({ length: count }, (_, i) => {
        const t = i / (count - 1);
        return `${round(t * t * (3 - 2 * t))} ${round(i / count * 100)}% ${round((i + 1) / count * 100)}%`;
    });
    return `linear(${parts.join(", ")})`;
}

/**
 * Variables shared by all characters. Eased steps can be long, so they're not repeated for every character.
 */
function getSharedStyleString() {
    const steps = getAnimationSteps();
    if (steps === 0 || !CSS.supports("animation-timing-function", "linear(0, 1)")) {
        return "";
    }
    return `
        :root {
            --xdc-eased-steps: ${easedSteps(steps)};
            --xdc-eased-steps-bubbles: ${easedSteps(steps * BUBBLE_DURATION_FACTOR)};
        }
    `;
}

/**
 * Builds the `animation` value for a style, limited to the configured frame rate.
 *
 * All animations use the same frame length regardless of their duration, and start at the same time
 * ({@link alignAnimationStart}), so they all change on the same frames.
 *
 * @param {AnimationStyle} style
 * @param {object=} options
 * @param {boolean=} options.bubbles
 * @returns {string}
 */
function getAnimationCss(style, { bubbles = false } = {}) {
    const factor = bubbles ? BUBBLE_DURATION_FACTOR : 1;
    const duration = `${extSettings.animation.speed * factor}s`;
    const steps = getAnimationSteps() * factor;
    const linear = steps > 0 ? `steps(${steps})` : "linear";
    const eased = steps > 0 ? `var(${bubbles ? "--xdc-eased-steps-bubbles" : "--xdc-eased-steps"}, ease-in-out)` : "ease-in-out";
    switch (style) {
        case AnimationStyle.PAN:
            return `xdc-gradient-pan ${duration} ${eased} infinite alternate`;
        case AnimationStyle.FLOW:
            return `xdc-gradient-flow ${duration} ${linear} infinite`;
        case AnimationStyle.SHIMMER:
            // Timing functions apply between keyframes, and the shimmer only moves during the first 60%.
            return `xdc-shimmer ${duration} ${steps > 0 ? `steps(${Math.round(steps * 0.6)})` : "linear"} infinite`;
        case AnimationStyle.HUE:
            return `xdc-hue-cycle ${duration} ${linear} infinite`;
        case AnimationStyle.PULSE:
            return `xdc-pulse ${duration} ${eased} infinite alternate`;
        default:
            return "none";
    }
}

/**
 * Aligns an animation to the document's timeline. Otherwise messages added at different times would change on different
 * frames, and together still make the browser redraw at the full frame rate.
 * Also keeps animations from restarting when a message is re-rendered, like while streaming.
 *
 * @param {AnimationEvent} event
 */
function alignAnimationStart(event) {
    if (!event.animationName.startsWith("xdc-") || !(event.target instanceof Element)) {
        return;
    }
    for (const animation of event.target.getAnimations()) {
        if (animation instanceof CSSAnimation && animation.animationName === event.animationName) {
            animation.startTime = 0;
        }
    }
}

/**
 * @param {STCharacter} stChar
 * @returns {Promise<string>}
 */
async function getCharStyleString(stChar) {
    /** @type {CharacterColors?} */
    let colors;
    try {
        colors = await getCharacterColors(stChar);
    }
    catch (error) {
        console.error(`[XDC] Failed to get colors for '${stChar.uid}'.`, error);
        return "";
    }
    if (!colors) {
        return "";
    }

    // Avatar file names can contain characters that would break out of the attribute selector.
    const uidAttr = `[xdc-author_uid="${CSS.escape(stChar.uid)}"]`;
    const mesSelector = `${MES_SELECTOR}${uidAttr}`;
    const targets = extSettings.colorizeTargets;
    const { animation: animationSettings, effects } = extSettings;
    const { gradientTargets, animation } = colors;

    const colorVariables = colors.stops.slice(1)
        .map((stop, i) => `--character-color-${i + 2}: #${stop.color.toHex()};`)
        .join("\n");
    const bubbleColorVariables = colors.bubbleStops.slice(1)
        .map((stop, i) => `--character-bubble-color-${i + 2}: #${stop.color.toHex()};`)
        .join("\n");
    const glow = effects.glow > 0
        ? `drop-shadow(0 0 ${effects.glow}px var(--character-color))`
        : "drop-shadow(0 0 0 transparent)";

    let styleHtml = `
        ${mesSelector} {
            --character-color: #${colors.dialogue.toHex()};
            ${colorVariables}
            --character-bubble-color: #${colors.bubble.toHex()};
            ${bubbleColorVariables}
            --character-gradient: ${toCssGradient(colors.stops)};
            --character-bubble-gradient: ${toCssGradient(colors.bubbleStops)};
            --xdc-glow: ${glow};
        }
    `;

    /** @type {string[]} */
    const textSelectors = [];
    if (targets & ColorizeTargetType.QUOTED_TEXT) {
        textSelectors.push(`${mesSelector} ${MES_TEXT_SELECTOR} q`);
    }
    if (targets & ColorizeTargetType.NAMES) {
        textSelectors.push(`${mesSelector} ${NAME_SELECTOR}`);
    }

    if (textSelectors.length > 0) {
        const textSelector = textSelectors.join(",\n");
        const descendantSelector = textSelectors.map(sel => `${sel} *`).join(",\n");
        styleHtml += `
            ${textSelector} {
                color: var(--character-color);
                ${effects.glow > 0 ? "filter: var(--xdc-glow);" : ""}
            }
        `;

        if (effects.bold && (targets & ColorizeTargetType.QUOTED_TEXT)) {
            styleHtml += `
                ${mesSelector} ${MES_TEXT_SELECTOR} q {
                    font-weight: bold;
                }
            `;
        }

        const isGradientAnimation = animation === AnimationStyle.PAN || animation === AnimationStyle.FLOW;
        const animatesGradient = gradientTargets.text && isGradientAnimation;
        const usesShimmer = animation === AnimationStyle.SHIMMER;

        // Text is painted with a clipped background when it has a gradient or a shimmer.
        if (gradientTargets.text || usesShimmer) {
            const base = gradientTargets.text
                ? toCssGradient(colors.stops, { mirror: animatesGradient })
                : "linear-gradient(var(--character-color), var(--character-color))";
            const backgroundImage = usesShimmer
                ? `linear-gradient(110deg, transparent 40%, rgba(255, 255, 255, 0.75) 50%, transparent 60%), ${base}`
                : base;
            const backgroundSize = usesShimmer
                ? "250% 100%, 100% 100%"
                : (animatesGradient ? "200% 100%" : "100% 100%");

            styleHtml += `
                ${textSelector} {
                    background-image: ${backgroundImage};
                    background-size: ${backgroundSize};
                    background-repeat: repeat;
                    -webkit-background-clip: text;
                    background-clip: text;
                    -webkit-text-fill-color: transparent;
                    /* Shadows are drawn above the clipped background and would muddy the gradient. */
                    text-shadow: none;
                }
                ${descendantSelector} {
                    -webkit-text-fill-color: transparent;
                    text-shadow: none;
                }
            `;
        }

        if (animation !== AnimationStyle.NONE && (animatesGradient || !isGradientAnimation)) {
            styleHtml += `
                @media (prefers-reduced-motion: no-preference) {
                    ${textSelector} {
                        animation: ${getAnimationCss(animation)};
                    }
                }
            `;
        }
    }

    if (targets & ColorizeTargetType.NARRATION) {
        // Narration keeps the theme's italics color, tinted towards the character color.
        styleHtml += `
            ${mesSelector} ${MES_TEXT_SELECTOR} :is(em, i):not(q *) {
                color: color-mix(in srgb, var(--character-color) ${extSettings.narrationStrength}%, var(--SmartThemeEmColor, rgb(145, 145, 145)));
            }
        `;
    }

    if (targets & ColorizeTargetType.BUBBLES) {
        const bubbleSelector = `${BUBBLE_SELECTOR}${uidAttr}`;
        const animateBubbles = gradientTargets.bubbles && animationSettings.bubbles
            && (animation === AnimationStyle.PAN || animation === AnimationStyle.FLOW);
        const bubbleGradient = animateBubbles
            ? toCssGradient(colors.bubbleStops, { mirror: true })
            : "var(--character-bubble-gradient)";

        styleHtml += `
            ${bubbleSelector} {
                background-color: var(--character-bubble-color) !important;
                border-color: var(--character-bubble-color) !important;
                ${gradientTargets.bubbles ? `background-image: ${bubbleGradient} !important;` : ""}
                ${animateBubbles ? "background-size: 200% 100%;" : ""}
            }
        `;
        if (animateBubbles) {
            styleHtml += `
                @media (prefers-reduced-motion: no-preference) {
                    ${bubbleSelector} {
                        animation: ${getAnimationCss(animation, { bubbles: true })};
                    }
                }
            `;
        }
    }

    return styleHtml;
}

/**
 * Builds the CSS for every character in `charList`. Characters that fail are skipped instead of
 * breaking the whole style sheet.
 *
 * @param {(STCharacter?)[]} charList
 * @returns {Promise<string>}
 */
async function buildStyleSheetHtml(charList) {
    // Deduplicate (e.g. the character being edited is also in the chat).
    const unique = [...new Map(charList.filter(Boolean).map(char => [char.uid, char])).values()];
    const stylesHtml = await Promise.all(unique.map(char => getCharStyleString(char)));
    return getSharedStyleString() + stylesHtml.join("");
}

/**
 * @returns {STCharacter[]} The characters in the current chat (empty if not in a chat).
 */
function getCurrentChatCharacters() {
    if (isInGroupChat()) {
        return getCurrentGroupCharacters() ?? [];
    }
    if (isInCharacterChat()) {
        return [getCurrentCharacter()].filter(Boolean);
    }
    return [];
}

let charactersStyleSheetVersion = 0;
async function updateCharactersStyleSheet() {
    // Updates are async; make sure a slow, older update can't overwrite a newer one.
    const version = ++charactersStyleSheetVersion;

    // Also style the character open on the character card, so its preview there is accurate.
    const characterList = [...getCurrentChatCharacters(), getCharacterBeingEdited()];

    const styleHtml = await buildStyleSheetHtml(characterList);
    if (version === charactersStyleSheetVersion) {
        charactersStyleSheet.textContent = styleHtml;
    }
}

// Handled differently from the chars style sheet so we don't have to do any dirty/complex tricks when a chat has messages
// from a persona the user isn't currently using (otherwise the message color would revert to the default).
let personasStyleSheetVersion = 0;
async function updatePersonasStyleSheet() {
    const version = ++personasStyleSheetVersion;
    const styleHtml = await buildStyleSheetHtml(getAllPersonas());
    if (version === personasStyleSheetVersion) {
        personasStyleSheet.textContent = styleHtml;
    }
}

//#endregion Style sheets

/**
 *
 * @param {string} textboxValue
 * @param {any} defaultValue
 * @returns {string | null}
 */
function getTextValidHexOrDefault(textboxValue, defaultValue) {
    const trimmed = textboxValue.trim();
    if (!ExColor.isValidHexString(trimmed))
        return defaultValue;

    return ExColor.getHexWithHash(trimmed);
}

/**
 *
 * @param {HTMLElement} message
 */
function addAuthorUidAttrToMessage(message) {
    const authorChatUidAttr = "xdc-author_uid";
    let messageAuthorChar;
    try {
        messageAuthorChar = getMessageAuthor(message);
    }
    catch (error) {
        console.warn("[XDC] Error while getting message author.", error);
    }

    if (!messageAuthorChar) {
        // Expected for system/narrator messages and messages from deleted characters/personas.
        console.debug("[XDC] Couldn't get message author character to add attribute.", message);
        return;
    }

    message.setAttribute(authorChatUidAttr, messageAuthorChar.uid);
}

/**
 * Returns a function that runs `fn` once, `delay` ms after it was last called.
 *
 * @param {() => void} fn
 * @param {number} delay
 */
function debounce(fn, delay) {
    let timeout;
    return () => {
        clearTimeout(timeout);
        timeout = setTimeout(fn, delay);
    };
}

/**
 * Returns a function that runs `fn` at most once every `delay` ms, after the call.
 *
 * @param {() => void} fn
 * @param {number} delay
 */
function throttle(fn, delay) {
    let timeout;
    return () => {
        timeout ??= setTimeout(() => {
            timeout = undefined;
            fn();
        }, delay);
    };
}

/**
 * @param {string} message
 * @param {"error" | "warning" | "success" | "info"} type
 */
function notify(message, type) {
    if (typeof toastr !== "undefined") {
        toastr[type](message, "Dialogue Colorizer");
    }
    else {
        console.log(`[XDC] ${message}`);
    }
}

//#region Event Handlers

async function onCharacterSettingsUpdated() {
    saveSettingsDebounced();
    updateSettingsVisibility();
    await updateCharactersStyleSheet();
    charOverridesPanel?.updatePreview();
}

async function onPersonaSettingsUpdated() {
    saveSettingsDebounced();
    updateSettingsVisibility();
    await updatePersonasStyleSheet();
    personaOverridesPanel?.updatePreview();
}

async function onAnySettingsUpdated() {
    saveSettingsDebounced();
    updateSettingsVisibility();
    await Promise.all([updateCharactersStyleSheet(), updatePersonasStyleSheet()]);
    // The panels show what "Default" currently means, which may have just changed.
    charOverridesPanel?.updatePreview();
    personaOverridesPanel?.updatePreview();
    updateSettingsPreview();
}

/** For live updates while dragging sliders: runs at most every 50ms, and always once more for the last change. */
const onAnySettingsUpdatedThrottled = throttle(() => onAnySettingsUpdated(), 50);

const updatePersonasStyleSheetDebounced = debounce(() => updatePersonasStyleSheet(), 250);
const updateCharactersStyleSheetDebounced = debounce(() => updateCharactersStyleSheet(), 250);

/**
 * Changes a character's or persona's own settings, then refreshes styles and (optionally) the open panels.
 *
 * @param {STCharacter} stChar
 * @param {(colorSettings: CharColorSettings, avatarName: string) => void} update
 * @param {boolean=} refreshPanels Set when the change didn't come from the panel itself (e.g. slash commands).
 */
function updateCharSettings(stChar, update, refreshPanels = false) {
    update(getSettingsForChar(stChar), stChar.avatarName);
    const done = stChar.type === CharacterType.PERSONA ? onPersonaSettingsUpdated() : onCharacterSettingsUpdated();
    if (refreshPanels) {
        done.then(() => {
            for (const panel of [charOverridesPanel, personaOverridesPanel]) {
                if (panel?.getShownUid() === stChar.uid) {
                    panel.refresh(stChar);
                }
            }
            updateSettingsPreview();
        });
    }
}

/**
 *
 * @param {STCharacter?} char
 */
function onCharacterChanged(char) {
    charOverridesPanel?.refresh(char);
    // The edited character is included in the style sheet so its preview is accurate.
    updateCharactersStyleSheetDebounced();
}

/**
 *
 * @param {STCharacter?} persona
 */
function onPersonaChanged(persona) {
    personaOverridesPanel?.refresh(persona);
    updateSettingsPreview();
}

//#endregion Event Handlers

//#region Settings preview

/** @type {HTMLElement?} */
let settingsPreviewContainer = null;
/** A representative dialogue color for the global gradient editor's "Dialogue Color" stops. */
let representativeDialogueHex = DEFAULT_STATIC_DIALOGUE_COLOR_HEX;
/** @type {import("./gradient-editor.js").GradientEditor?} */
let globalGradientEditor = null;

/**
 * Creates a sample message styled by the real style sheets (the same rules as chat messages).
 *
 * @param {STCharacter} stChar
 * @param {string} name
 * @param {string} dialogue
 * @param {string} narration
 */
function createPreviewMessage(stChar, name, dialogue, narration) {
    const message = document.createElement('div');
    message.className = "xdc-preview-mes";
    message.classList.toggle("xdc-preview-bubble", !!(extSettings.colorizeTargets & ColorizeTargetType.BUBBLES));
    message.setAttribute("xdc-author_uid", stChar.uid);

    const nameElem = document.createElement('div');
    nameElem.className = "xdc-preview-name";
    nameElem.textContent = name;

    const text = document.createElement('div');
    text.className = "xdc-preview-text";
    const quote = document.createElement('q');
    quote.textContent = dialogue;
    const em = document.createElement('em');
    em.textContent = narration;
    text.append(quote, " ", em);

    message.append(nameElem, text);
    return message;
}

const PREVIEW_LINES = [
    ["“Did you hear that? Something's moving out there.”", "They glance toward the door."],
    ["“It's probably just the wind. Probably.”", "A floorboard creaks."],
    ["“Stay behind me, and keep the lantern low.”", "Their voice drops to a whisper."],
];

/**
 * Rebuilds the sample messages in the settings panel for the current chat's characters and persona.
 */
function updateSettingsPreview() {
    if (!settingsPreviewContainer) {
        return;
    }

    const persona = getCurrentPersona();
    const entries = [...getCurrentChatCharacters().slice(0, 3), persona].filter(Boolean);
    if (entries.length === 0) {
        const note = document.createElement('small');
        note.className = "dc-hint";
        note.textContent = "Open a chat to preview its characters here.";
        settingsPreviewContainer.replaceChildren(note);
        return;
    }

    settingsPreviewContainer.replaceChildren(...entries.map((stChar, i) => {
        const [dialogue, narration] = PREVIEW_LINES[i % PREVIEW_LINES.length];
        return createPreviewMessage(stChar, getCharacterInfo(stChar).name || stChar.avatarName, dialogue, narration);
    }));

    // Show a real dialogue color in the global gradient editor.
    getCharacterDialogueColor(entries[0])
        .then(color => {
            if (color) {
                representativeDialogueHex = `#${color.toHex()}`;
                globalGradientEditor?.setDialogueColor(representativeDialogueHex);
            }
        })
        .catch(() => { /* Preview only. */ });
}

//#endregion Settings preview

//#region Initialization

function initializeStyleSheets() {
    charactersStyleSheet = createAndAppendStyleSheet("xdc-chars_style_sheet");
    personasStyleSheet = createAndAppendStyleSheet("xdc-personas_style_sheet");

    function createAndAppendStyleSheet(id) {
        const styleSheet = document.createElement('style');
        styleSheet.id = id;
        return document.body.appendChild(styleSheet);
    }
}

/**
 * Creates the color source dropdown and static color picker for a character type.
 *
 * @param {HTMLElement} container
 * @param {string} idPrefix
 * @param {string} labelText
 * @param {CharColorSettings} colorSettings
 * @param {() => void} onUpdated
 */
function initializeCharTypeSettingsUI(container, idPrefix, labelText, colorSettings, onUpdated) {
    const colorSourceDropdown = createColorSourceDropdown(`${idPrefix}_colorize_source`, labelText, (changedEvent) => {
        colorSettings.colorizeSource = /** @type {HTMLSelectElement} */ (changedEvent.target).value;
        updateVisibility();
        onUpdated();
        updateSettingsPreview();
    });
    container.querySelector(`#${idPrefix}_colorize_source_slot`).replaceWith(colorSourceDropdown);
    colorSourceDropdown.querySelector('select').value = colorSettings.colorizeSource;

    const staticColorPickerCombo = createColorTextPickerCombo(
        (textboxValue) => getTextValidHexOrDefault(textboxValue, null),
        (colorValue) => {
            colorSettings.staticColor = colorValue;
            onUpdated();
        }
    );
    const staticColorInput = staticColorPickerCombo.querySelector('input[type="text"]');
    staticColorInput.id = `${idPrefix}_static_color`;
    setInputColorPickerComboValue(staticColorPickerCombo, colorSettings.staticColor);

    const staticColorLabel = document.createElement('label');
    staticColorLabel.htmlFor = staticColorInput.id;
    staticColorLabel.textContent = "Color";
    const staticColorRow = document.createElement('div');
    staticColorRow.className = "dc-row";
    staticColorRow.append(staticColorLabel, staticColorPickerCombo);
    container.querySelector(`#${idPrefix}_static_color_slot`).replaceWith(staticColorRow);

    updateVisibility();

    function updateVisibility() {
        staticColorRow.classList.toggle("displayNone", colorSettings.colorizeSource !== ColorizeSourceType.STATIC_COLOR);
    }
}

/** Colorable parts, for status texts. */
const GRADIENT_TARGET_NAMES = { text: "Text", bubbles: "Bubbles" };

/**
 * @param {{ text: boolean, bubbles: boolean }} targets
 * @returns {string} E.g. "Off" or "Text & Bubbles".
 */
function describeGradientTargets(targets) {
    const names = Object.keys(GRADIENT_TARGET_NAMES).filter(key => targets[key]).map(key => GRADIENT_TARGET_NAMES[key]);
    return names.join(" & ") || "Off";
}

/** @returns {{ text: boolean, bubbles: boolean }} */
function getGlobalGradientTargets() {
    return { text: !!extSettings.gradient.textEnabled, bubbles: !!extSettings.gradient.bubblesEnabled };
}

/**
 * Whether any character or persona overrides a setting, in which case the global options it builds on are still relevant.
 *
 * @param {"gradientModeOverrides" | "animationOverrides"} key
 * @param {(value: string) => boolean} predicate
 */
function someOverride(key, predicate) {
    return [extSettings.charColorSettings, extSettings.personaColorSettings]
        .some(colorSettings => Object.values(colorSettings[key] ?? {}).some(predicate));
}

/**
 * Shows only the settings that currently do something, and updates the summaries of collapsed sections.
 */
function updateSettingsVisibility() {
    const root = document.getElementById("xdc-extension-settings");
    if (!root) {
        return;
    }
    /**
     * @param {string} id
     * @param {boolean} visible
     */
    const show = (id, visible) => root.querySelector(`#xdc-${id}`).classList.toggle("displayNone", !visible);
    /**
     * @param {string} id
     * @param {string} text
     */
    const status = (id, text) => root.querySelector(`#xdc-${id}_status`).textContent = text;

    const { gradient, animation, effects, readability, colorizeTargets } = extSettings;
    const colorsBubbles = (colorizeTargets & ColorizeTargetType.BUBBLES) !== 0;

    show("narration_strength_row", (colorizeTargets & ColorizeTargetType.NARRATION) !== 0);
    show("chat_bubble_color_lightness_row", colorsBubbles);
    show("bubble_style_hint", colorsBubbles && !document.body.classList.contains("bubblechat"));

    // Characters can use gradients/animations even if they're off globally.
    const gradientTargets = getGlobalGradientTargets();
    const usesGradients = gradientTargets.text || gradientTargets.bubbles
        || someOverride("gradientModeOverrides", mode => mode !== GradientMode.OFF);
    const usesBubbleGradients = gradientTargets.bubbles
        || someOverride("gradientModeOverrides", mode => mode === GradientMode.BUBBLES || mode === GradientMode.BOTH);
    const isCustom = gradient.endColorSource === GradientEndColorSource.CUSTOM;
    show("gradient_options", usesGradients);
    show("gradient_bubbles_hint", gradientTargets.bubbles && !colorsBubbles);
    show("gradient_hue_shift_row", !isCustom);
    show("gradient_avatar_hint", gradient.endColorSource === GradientEndColorSource.AVATAR_SECONDARY);
    show("gradient_stop_count_row", !isCustom);
    show("gradient_custom_row", isCustom);
    show("gradient_angle_row", gradient.type !== GradientType.RADIAL);
    status("gradient", describeGradientTargets(gradientTargets));

    const movesGradient = (/** @type {string} */ style) => style === AnimationStyle.PAN || style === AnimationStyle.FLOW;
    const usesAnimation = animation.style !== AnimationStyle.NONE
        || someOverride("animationOverrides", style => style !== AnimationStyle.NONE);
    const animatesBubbles = colorsBubbles && usesBubbleGradients
        && (movesGradient(animation.style) || someOverride("animationOverrides", movesGradient));
    show("animation_gradient_hint", movesGradient(animation.style) && !gradientTargets.text && !(gradientTargets.bubbles && animation.bubbles));
    show("animation_options", usesAnimation);
    show("animation_custom_fps_row", animation.customFps);
    show("animation_bubbles_row", animatesBubbles);
    status("effects", [
        animation.style !== AnimationStyle.NONE ? ANIMATION_STYLE_NAMES[animation.style] : "",
        effects.glow > 0 ? "Glow" : "",
        effects.bold ? "Bold" : "",
    ].filter(Boolean).join(", ") || "Off");

    show("readability_min_contrast_row", readability.enabled);
    status("readability", readability.enabled ? `${readability.minContrast.toFixed(1)}:1` : "Off");

    status("ai", extSettings.ai.prompt ? "Custom prompt" : "");
}

function initializeSettingsUI() {
    const root = document.getElementById("xdc-extension-settings");
    /** @param {string} selector */
    const $q = (selector) => /** @type {HTMLElement} */ (root.querySelector(selector));

    settingsPreviewContainer = $q("#xdc-preview_messages");

    // Color targets (bit flags as checkboxes)
    /** @type {NodeListOf<HTMLInputElement>} */
    const targetCheckboxes = root.querySelectorAll('input[data-xdc-target]');
    for (const checkbox of targetCheckboxes) {
        checkbox.checked = (extSettings.colorizeTargets & Number(checkbox.dataset.xdcTarget)) !== 0;
        checkbox.addEventListener('change', () => {
            let targets = 0;
            for (const cb of targetCheckboxes) {
                if (cb.checked) {
                    targets |= Number(cb.dataset.xdcTarget);
                }
            }
            extSettings.colorizeTargets = targets;
            onAnySettingsUpdated();
        });
    }

    bindRange("#xdc-narration_strength", () => extSettings.narrationStrength, (v) => extSettings.narrationStrength = v, (v) => `${v}%`);
    bindRange("#xdc-chat_bubble_color_lightness", () => extSettings.chatBubbleLightness, (v) => extSettings.chatBubbleLightness = v, (v) => `${Math.round(v * 100)}%`);

    // Effects
    const { effects, readability, gradient, animation } = extSettings;
    bindRange("#xdc-effects_glow", () => effects.glow, (v) => effects.glow = v, (v) => v === 0 ? "Off" : `${v}px`);
    bindCheckbox("#xdc-effects_bold", () => effects.bold, (v) => effects.bold = v);

    // Readability
    bindCheckbox("#xdc-readability_enabled", () => readability.enabled, (v) => readability.enabled = v);
    bindRange("#xdc-readability_min_contrast", () => readability.minContrast, (v) => readability.minContrast = v, (v) => `${v.toFixed(1)}:1`);

    // Gradients
    bindCheckbox("#xdc-gradient_text", () => gradient.textEnabled, (v) => gradient.textEnabled = v);
    bindCheckbox("#xdc-gradient_bubbles", () => gradient.bubblesEnabled, (v) => gradient.bubblesEnabled = v);
    bindSelect("#xdc-gradient_type", () => gradient.type, (v) => gradient.type = v);
    bindRange("#xdc-gradient_angle", () => gradient.angle, (v) => gradient.angle = v, (v) => `${v}°`);
    bindSelect("#xdc-gradient_end_color_source", () => gradient.endColorSource, (v) => gradient.endColorSource = v);
    bindRange("#xdc-gradient_hue_shift", () => gradient.hueShift, (v) => gradient.hueShift = v, (v) => `${v > 0 ? "+" : ""}${v}°`);
    bindRange("#xdc-gradient_stop_count", () => gradient.stopCount, (v) => gradient.stopCount = v, (v) => String(v));

    globalGradientEditor = createGradientEditor({
        id: "xdc-gradient_custom_editor",
        dialogueColorHex: representativeDialogueHex,
        onChange: (stops) => {
            gradient.customStops = stops;
            onAnySettingsUpdated();
        },
    });
    $q("#xdc-gradient_custom_editor_slot").replaceWith(globalGradientEditor.element);
    globalGradientEditor.setStops(gradient.customStops);
    // Animation
    fillSelect(/** @type {HTMLSelectElement} */ ($q("#xdc-animation_style")), ANIMATION_STYLE_OPTIONS);
    bindSelect("#xdc-animation_style", () => animation.style, (v) => animation.style = v);
    bindRange("#xdc-animation_speed", () => animation.speed, (v) => animation.speed = v, (v) => `${v}s`);
    const customFpsInput = /** @type {HTMLInputElement} */ ($q("#xdc-animation_custom_fps"));
    customFpsInput.min = String(MIN_CUSTOM_ANIMATION_FPS);
    customFpsInput.max = String(MAX_CUSTOM_ANIMATION_FPS);
    customFpsInput.value = String(animation.fps);
    customFpsInput.addEventListener('change', () => {
        // Anything invalid goes back to the last valid value.
        if (customFpsInput.value !== "") {
            animation.fps = normalizeCustomFps(Number(customFpsInput.value));
        }
        customFpsInput.value = String(animation.fps);
        onAnySettingsUpdated();
    });
    bindSelect("#xdc-animation_fps", () => animation.customFps ? "custom" : String(animation.fps), (v) => {
        animation.customFps = v === "custom";
        if (!animation.customFps) {
            animation.fps = Number(v);
            return;
        }
        // Start from the preset that was selected; unlimited has no number, so use the highest preset.
        animation.fps = normalizeCustomFps(animation.fps || Math.max(...ANIMATION_FPS_PRESETS));
        customFpsInput.value = String(animation.fps);
    });
    bindCheckbox("#xdc-animation_bubbles", () => animation.bubbles, (v) => animation.bubbles = v);

    // AI suggestions
    const elemAiPrompt = /** @type {HTMLTextAreaElement} */ ($q("#xdc-ai_prompt"));
    elemAiPrompt.value = extSettings.ai.prompt || DEFAULT_AI_PROMPT;
    elemAiPrompt.addEventListener('change', () => {
        const value = elemAiPrompt.value.trim();
        // Store "" for the default so future improvements to the default prompt still reach users who never edited it.
        extSettings.ai.prompt = (value === DEFAULT_AI_PROMPT.trim() || value === "") ? "" : elemAiPrompt.value;
        if (value === "") {
            elemAiPrompt.value = DEFAULT_AI_PROMPT;
        }
        updateSettingsVisibility();
        saveSettingsDebounced();
    });
    $q("#xdc-ai_prompt_restore").addEventListener('click', () => {
        extSettings.ai.prompt = "";
        elemAiPrompt.value = DEFAULT_AI_PROMPT;
        updateSettingsVisibility();
        saveSettingsDebounced();
    });

    // Per character type
    initializeCharTypeSettingsUI($q("#xdc-char_dialogue_settings"), "xdc-char", "Characters", extSettings.charColorSettings, onCharacterSettingsUpdated);
    initializeCharTypeSettingsUI($q("#xdc-persona_dialogue_settings"), "xdc-persona", "You", extSettings.personaColorSettings, onPersonaSettingsUpdated);

    // The bubble hint depends on the chat style, which can be changed in SillyTavern's own settings.
    new MutationObserver(updateSettingsVisibility).observe(document.body, { attributeFilter: ["class"] });

    updateSettingsVisibility();
    updateSettingsPreview();

    /**
     * @param {string} selector
     * @param {() => boolean} getter
     * @param {(value: boolean) => void} setter
     */
    function bindCheckbox(selector, getter, setter) {
        const checkbox = /** @type {HTMLInputElement} */ ($q(selector));
        checkbox.checked = !!getter();
        checkbox.addEventListener('change', () => {
            setter(checkbox.checked);
            onAnySettingsUpdated();
        });
    }

    /**
     * @param {string} selector
     * @param {() => string} getter
     * @param {(value: string) => void} setter
     */
    function bindSelect(selector, getter, setter) {
        const select = /** @type {HTMLSelectElement} */ ($q(selector));
        select.value = getter();
        select.addEventListener('change', () => {
            setter(select.value);
            onAnySettingsUpdated();
        });
    }

    /**
     * Binds a range slider and the value label next to it (`<id>_value`).
     *
     * @param {string} selector
     * @param {() => number} getter
     * @param {(value: number) => void} setter
     * @param {(value: number) => string} format
     */
    function bindRange(selector, getter, setter, format) {
        const rangeInput = /** @type {HTMLInputElement} */ ($q(selector));
        const valueDisplay = $q(`${selector}_value`);
        rangeInput.value = String(getter());
        valueDisplay.textContent = format(getter());

        rangeInput.addEventListener('input', () => {
            const value = Number(rangeInput.value);
            setter(value);
            valueDisplay.textContent = format(value);
            onAnySettingsUpdatedThrottled();
        });
    }
}

/** @type {CharOverridesPanel?} */
let charOverridesPanel = null;
/** @type {CharOverridesPanel?} */
let personaOverridesPanel = null;

function initializeCharSpecificUI() {
    // Character
    charOverridesPanel = createCharOverridesPanel("xdc-char", getCharacterBeingEdited);

    const elemCharCardForm = document.getElementById("form_create");
    const elemAvatarNameBlock = elemCharCardForm.querySelector("div#avatar-and-name-block");
    elemAvatarNameBlock.insertAdjacentElement("afterend", charOverridesPanel.element);

    // Persona
    personaOverridesPanel = createCharOverridesPanel("xdc-persona", getCurrentPersona);
    personaOverridesPanel.element.querySelector("hr.sysHR")?.remove(); // eh

    const elemPersonaDescription = document.getElementById("persona_description");
    const elemDescParent = elemPersonaDescription.parentElement;
    elemDescParent.insertAdjacentElement("afterbegin", personaOverridesPanel.element);
}

/**
 * @typedef {object} CharOverridesPanel
 * @property {HTMLElement} element
 * @property {(stChar: STCharacter?) => void} refresh Show the given character's settings (call when the selection changes).
 * @property {() => Promise<void>} updatePreview Redraw the preview for the selected character.
 * @property {() => string?} getShownUid The uid of the character whose settings are shown.
 */

/**
 * @param {HTMLSelectElement} select
 * @param {[string, string][]} options value/text pairs
 */
function fillSelect(select, options) {
    for (const [value, text] of options) {
        const option = document.createElement('option');
        option.value = value;
        option.textContent = text;
        select.appendChild(option);
    }
}

const ANIMATION_STYLE_OPTIONS = /** @type {[string, string][]} */ ([
    [AnimationStyle.NONE, "None"],
    [AnimationStyle.PAN, "Pan (slide back and forth)"],
    [AnimationStyle.FLOW, "Flow (scroll continuously)"],
    [AnimationStyle.SHIMMER, "Shimmer"],
    [AnimationStyle.HUE, "Hue Cycle"],
    [AnimationStyle.PULSE, "Pulse (glow)"],
]);

/** Short names, without the explanations in parentheses. */
const ANIMATION_STYLE_NAMES = Object.fromEntries(
    ANIMATION_STYLE_OPTIONS.map(([style, text]) => [style, text.replace(/ \(.*\)$/, "")])
);

/** The settings a character or persona can have its own value for. */
const OVERRIDE_KEYS = /** @type {const} */ (["colorOverrides", "gradientStopOverrides", "gradientModeOverrides", "animationOverrides"]);

/**
 * Creates the collapsible "Dialogue Colors" panel shown on the character card and in the persona panel.
 *
 * @param {string} idPrefix
 * @param {() => STCharacter?} stCharGetter Gets the character/persona currently shown in that panel.
 * @returns {CharOverridesPanel}
 */
function createCharOverridesPanel(idPrefix, stCharGetter) {
    const hr = document.createElement('hr');
    hr.className = "sysHR";

    const details = document.createElement('details');
    details.className = "dc-char-overrides";

    // The summary shows a sample styled by the real style sheets, including gradients and animations.
    const summary = document.createElement('summary');
    summary.title = "Overrides the global Dialogue Colorizer settings.";
    const summaryLabel = document.createElement('span');
    summaryLabel.textContent = "Dialogue Colors";
    const previewMes = document.createElement('span');
    previewMes.className = "xdc-preview-mes xdc-preview-inline";
    const previewText = document.createElement('span');
    previewText.className = "xdc-preview-text";
    const previewQuote = document.createElement('q');
    previewQuote.textContent = "“Sample dialogue.”";
    previewText.appendChild(previewQuote);
    previewMes.appendChild(previewText);
    const customBadge = document.createElement('span');
    customBadge.className = "dc-badge displayNone";
    customBadge.textContent = "Custom";
    customBadge.title = "This character has its own color settings.";
    summary.append(summaryLabel, previewMes, customBadge);

    // Dialogue color
    const dialogueColorCombo = createColorTextPickerCombo(
        // Empty means "use the default"; anything else invalid (null) goes back to the last valid color.
        (textboxValue) => getTextValidHexOrDefault(textboxValue, textboxValue.trim() === "" ? "" : null),
        (colorValue) => updateShownCharSettings((colorSettings, avatarName) => {
            if (colorValue.length > 0)
                colorSettings.colorOverrides[avatarName] = colorValue;
            else
                delete colorSettings.colorOverrides[avatarName];
            updateCustomState(stCharGetter());
        })
    );
    const dialogueColorInput = dialogueColorCombo.querySelector('input[type="text"]');
    dialogueColorInput.id = `${idPrefix}_color_override_input`;
    dialogueColorInput.setAttribute("placeholder", "Default");
    const clearColorButton = document.createElement('div');
    clearColorButton.className = "menu_button menu_button_icon dc-icon-button displayNone";
    clearColorButton.title = "Use the default color again.";
    clearColorButton.setAttribute("aria-label", clearColorButton.title);
    clearColorButton.innerHTML = `<i class="fa-solid fa-rotate-left"></i>`;
    clearColorButton.addEventListener('click', () => {
        updateShownCharSettings((colorSettings, avatarName) => delete colorSettings.colorOverrides[avatarName]);
        refresh(stCharGetter());
    });
    dialogueColorCombo.appendChild(clearColorButton);
    const dialogueColorRow = createLabeledRow(
        `${idPrefix}_color_override`,
        dialogueColorInput.id,
        "Color",
        "The color of this character's dialogue. Leave empty to use the default.",
        dialogueColorCombo
    );

    // Gradient mode
    const gradientModeSelect = document.createElement('select');
    gradientModeSelect.id = `${idPrefix}_gradient_mode`;
    fillSelect(gradientModeSelect, [
        [GradientMode.DEFAULT, "Default"],
        [GradientMode.OFF, "Off"],
        [GradientMode.TEXT, "Text"],
        [GradientMode.BUBBLES, "Bubbles"],
        [GradientMode.BOTH, "Text & Bubbles"],
    ]);
    gradientModeSelect.addEventListener('change', () => updateShownCharSettings((colorSettings, avatarName) => {
        if (gradientModeSelect.value === GradientMode.DEFAULT)
            delete colorSettings.gradientModeOverrides[avatarName];
        else
            colorSettings.gradientModeOverrides[avatarName] = gradientModeSelect.value;
    }));
    const gradientModeRow = createLabeledRow(
        `${idPrefix}_gradient_mode_row`,
        gradientModeSelect.id,
        "Gradient",
        "Where to use a gradient for this character.",
        gradientModeSelect
    );

    // Animation
    const animationSelect = document.createElement('select');
    animationSelect.id = `${idPrefix}_animation`;
    fillSelect(animationSelect, [[AnimationStyle.DEFAULT, "Default"], ...ANIMATION_STYLE_OPTIONS]);
    animationSelect.addEventListener('change', () => updateShownCharSettings((colorSettings, avatarName) => {
        if (animationSelect.value === AnimationStyle.DEFAULT)
            delete colorSettings.animationOverrides[avatarName];
        else
            colorSettings.animationOverrides[avatarName] = animationSelect.value;
    }));
    const animationRow = createLabeledRow(
        `${idPrefix}_animation_row`,
        animationSelect.id,
        "Animation",
        "How this character's colored text is animated. Pan and Flow need a gradient. Speed is set globally.",
        animationSelect
    );

    // Gradient editor
    const gradientStatus = document.createElement('small');
    gradientStatus.className = "dc-hint";
    const resetGradientButton = document.createElement('div');
    resetGradientButton.className = "menu_button menu_button_icon dc-icon-button";
    resetGradientButton.title = "Remove this character's own gradient and use the global gradient settings again.";
    resetGradientButton.innerHTML = `<i class="fa-solid fa-rotate-left"></i><span>Use global</span>`;
    resetGradientButton.addEventListener('click', () => {
        updateShownCharSettings((colorSettings, avatarName) => delete colorSettings.gradientStopOverrides[avatarName]);
        refresh(stCharGetter());
    });
    const gradientEditor = createGradientEditor({
        id: `${idPrefix}_gradient_editor`,
        onChange: (stops) => {
            updateShownCharSettings((colorSettings, avatarName) => colorSettings.gradientStopOverrides[avatarName] = stops);
            updateGradientStatus(true);
            updateCustomState(stCharGetter());
        },
    });
    const gradientHeader = document.createElement('div');
    gradientHeader.className = "dc-gradient-header";
    gradientHeader.append(gradientStatus, resetGradientButton);
    const gradientRow = document.createElement('div');
    gradientRow.id = `${idPrefix}_gradient_row`;
    gradientRow.className = "dc-flex-container";
    gradientRow.append(gradientHeader, gradientEditor.element);

    // AI suggestions
    const aiButton = document.createElement('div');
    aiButton.id = `${idPrefix}_ai_suggest`;
    aiButton.className = "menu_button menu_button_icon";
    aiButton.title = "Ask your connected AI to suggest colors based on this character's description. Nothing changes until you press Apply.";
    const aiButtonIdleHtml = `<i class="fa-solid fa-wand-magic-sparkles"></i><span>Suggest with AI</span>`;
    aiButton.innerHTML = aiButtonIdleHtml;
    const aiResult = document.createElement('div');
    aiResult.id = `${idPrefix}_ai_result`;
    aiResult.className = "dc-ai-result displayNone";
    aiButton.addEventListener('click', () => suggestWithAi());

    const resetAllButton = document.createElement('div');
    resetAllButton.id = `${idPrefix}_reset_all`;
    resetAllButton.className = "menu_button menu_button_icon displayNone";
    resetAllButton.title = "Remove this character's own color, gradient and animation, and use the global settings.";
    resetAllButton.innerHTML = `<i class="fa-solid fa-rotate-left"></i><span>Reset all</span>`;
    resetAllButton.addEventListener('click', () => {
        updateShownCharSettings((colorSettings, avatarName) => {
            for (const key of OVERRIDE_KEYS) {
                delete colorSettings[key][avatarName];
            }
        });
        refresh(stCharGetter());
    });

    const buttonRow = document.createElement('div');
    buttonRow.className = "dc-button-row";
    buttonRow.append(aiButton, resetAllButton);

    const content = document.createElement('div');
    content.className = "dc-flex-container dc-char-overrides-content";
    content.append(dialogueColorRow, gradientModeRow, gradientRow, animationRow, buttonRow, aiResult);
    details.append(summary, content);

    const wrapper = document.createElement('div');
    wrapper.id = `${idPrefix}_color_overrides`;
    wrapper.className = "dc-flex-container";
    wrapper.append(hr, details);

    let previewVersion = 0;
    let aiBusy = false;
    /** @type {string?} */
    let shownUid = null;

    /**
     * @param {(colorSettings: CharColorSettings, avatarName: string) => void} update
     * @param {STCharacter?=} stChar Defaults to the character currently shown in the panel.
     */
    function updateShownCharSettings(update, stChar = stCharGetter()) {
        if (!stChar) {
            notify("No character or persona is selected, so the change wasn't saved.", "warning");
            return;
        }
        updateCharSettings(stChar, update);
    }

    /** @param {boolean} isCustom */
    function updateGradientStatus(isCustom) {
        gradientStatus.textContent = isCustom
            ? "Own gradient"
            : "Global gradient. Edit to customize it here.";
        resetGradientButton.classList.toggle("displayNone", !isCustom);
    }

    /**
     * Shows what's customized for the character, and what "Default" currently means for it.
     *
     * @param {STCharacter?} stChar
     */
    function updateCustomState(stChar) {
        const colorSettings = stChar ? getSettingsForChar(stChar) : null;
        const hasOverride = (/** @type {string} */ key) => !!colorSettings && Object.hasOwn(colorSettings[key], stChar.avatarName);

        const isCustom = OVERRIDE_KEYS.some(hasOverride);
        customBadge.classList.toggle("displayNone", !isCustom);
        resetAllButton.classList.toggle("displayNone", !isCustom);
        clearColorButton.classList.toggle("displayNone", !hasOverride("colorOverrides"));

        gradientModeSelect.options[0].textContent = `Default (${describeGradientTargets(getGlobalGradientTargets())})`;
        animationSelect.options[0].textContent = `Default (${ANIMATION_STYLE_NAMES[extSettings.animation.style]})`;

        // The gradient's colors only matter while it's used somewhere.
        const gradientTargets = stChar ? getCharacterGradientTargets(stChar) : getGlobalGradientTargets();
        gradientRow.classList.toggle("displayNone", !gradientTargets.text && !gradientTargets.bubbles);
    }

    /** @param {STCharacter?} stChar */
    function refresh(stChar) {
        shownUid = stChar?.uid ?? null;
        aiResult.replaceChildren();
        aiResult.classList.add("displayNone");

        const colorSettings = stChar ? getSettingsForChar(stChar) : null;
        const avatarName = stChar?.avatarName;
        setInputColorPickerComboValue(dialogueColorCombo, colorSettings?.colorOverrides[avatarName]);
        updateCustomState(stChar);
        gradientModeSelect.value = colorSettings?.gradientModeOverrides[avatarName] ?? GradientMode.DEFAULT;
        animationSelect.value = colorSettings?.animationOverrides[avatarName] ?? AnimationStyle.DEFAULT;

        if (stChar) {
            previewMes.setAttribute("xdc-author_uid", stChar.uid);
        }
        else {
            previewMes.removeAttribute("xdc-author_uid");
        }

        const override = stChar ? getCharacterGradientOverride(stChar) : null;
        updateGradientStatus(!!override);
        if (override) {
            gradientEditor.setStops(override);
        }
        updatePreview();
    }

    async function updatePreview() {
        const version = ++previewVersion;
        const stChar = stCharGetter();
        updateCustomState(stChar);
        if (!stChar) {
            return;
        }
        try {
            const dialogueColor = await getCharacterDialogueColor(stChar)
                ?? ExColor.fromHex(DEFAULT_STATIC_DIALOGUE_COLOR_HEX);
            // Without its own gradient, show what the global settings produce for this character.
            const stops = getCharacterGradientOverride(stChar) ? null : await getCharacterGradientStops(stChar, dialogueColor);
            if (version !== previewVersion) {
                return;
            }
            gradientEditor.setDialogueColor(`#${dialogueColor.toHex()}`);
            if (!Object.hasOwn(getSettingsForChar(stChar).colorOverrides, stChar.avatarName)) {
                // Show the default color in the swatch instead of black.
                setInputColorPickerComboValue(dialogueColorCombo, null, `#${dialogueColor.toHex()}`);
            }
            if (stops) {
                gradientEditor.setStops(stops);
            }
        }
        catch (error) {
            console.warn("[XDC] Couldn't update color preview.", error);
        }
    }

    async function suggestWithAi() {
        const stChar = stCharGetter();
        if (!stChar) {
            notify("Select a character or persona first.", "warning");
            return;
        }
        if (aiBusy) {
            return;
        }

        aiBusy = true;
        aiButton.classList.add("disabled");
        aiButton.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i><span>Asking AI…</span>`;
        try {
            const suggestion = await suggestColors(stChar);
            // The user may have switched characters while waiting; only show it if it's still relevant.
            if (stCharGetter()?.uid === stChar.uid) {
                showSuggestion(stChar, suggestion);
            }
        }
        catch (error) {
            console.error("[XDC] AI color suggestion failed.", error);
            notify(`Couldn't get a color suggestion: ${error?.message ?? error}`, "error");
        }
        finally {
            aiBusy = false;
            aiButton.classList.remove("disabled");
            aiButton.innerHTML = aiButtonIdleHtml;
        }
    }

    /**
     * @param {STCharacter} stChar
     * @param {import("./ai-suggest.js").ColorSuggestion} suggestion
     */
    function showSuggestion(stChar, suggestion) {
        const allColors = [suggestion.dialogue, ...suggestion.gradient];

        const swatches = document.createElement('div');
        swatches.className = "dc-swatches";
        for (const hex of allColors) {
            const swatch = document.createElement('span');
            swatch.className = "dc-swatch";
            swatch.style.backgroundColor = hex;
            swatch.title = hex;
            swatches.appendChild(swatch);
        }
        const hexList = document.createElement('code');
        hexList.textContent = allColors.join(" → ");
        swatches.appendChild(hexList);

        const reason = document.createElement('small');
        reason.className = "dc-hint";
        reason.textContent = suggestion.reason;

        const applyButton = document.createElement('div');
        applyButton.className = "menu_button menu_button_icon";
        applyButton.title = "Use these colors as this character's Dialogue Color and gradient.";
        applyButton.innerHTML = `<i class="fa-solid fa-check"></i><span>Apply</span>`;
        applyButton.addEventListener('click', () => {
            applySuggestion(stChar, suggestion);
            if (stCharGetter()?.uid === stChar.uid) {
                refresh(stChar);
            }
        });

        const dismissButton = document.createElement('div');
        dismissButton.className = "menu_button menu_button_icon";
        dismissButton.innerHTML = `<i class="fa-solid fa-xmark"></i><span>Dismiss</span>`;
        dismissButton.addEventListener('click', () => {
            aiResult.replaceChildren();
            aiResult.classList.add("displayNone");
        });

        const buttons = document.createElement('div');
        buttons.className = "dc-button-row";
        buttons.append(applyButton, dismissButton);

        aiResult.replaceChildren(swatches, ...(suggestion.reason ? [reason] : []), buttons);
        aiResult.classList.remove("displayNone");
    }

    updateGradientStatus(false);
    return { element: wrapper, refresh, updatePreview, getShownUid: () => shownUid };

    /**
     * @param {string} id
     * @param {string} inputId
     * @param {string} labelText
     * @param {string} description
     * @param {HTMLElement} control
     */
    function createLabeledRow(id, inputId, labelText, description, control) {
        const label = document.createElement('label');
        label.htmlFor = inputId;
        label.title = description;
        label.textContent = labelText;

        const row = document.createElement('div');
        row.id = id;
        row.className = "dc-row";
        row.append(label, control);
        return row;
    }
}

/**
 * @param {STCharacter} stChar
 * @returns {Promise<import("./ai-suggest.js").ColorSuggestion>}
 */
function suggestColors(stChar) {
    return requestColorSuggestion(stChar, {
        promptTemplate: extSettings.ai.prompt || DEFAULT_AI_PROMPT,
        gradientCount: extSettings.gradient.stopCount - 1,
        responseLength: extSettings.ai.responseLength,
    });
}

/**
 * Uses an AI suggestion as the character's dialogue color and gradient.
 *
 * @param {STCharacter} stChar
 * @param {{ dialogue: string, gradient: string[] }} suggestion
 * @param {boolean=} refreshPanels
 */
function applySuggestion(stChar, suggestion, refreshPanels = false) {
    updateCharSettings(stChar, (colorSettings, avatarName) => {
        colorSettings.colorOverrides[avatarName] = suggestion.dialogue;
        if (suggestion.gradient.length > 0) {
            colorSettings.gradientStopOverrides[avatarName] = evenlySpacedStops([DIALOGUE_COLOR_STOP, ...suggestion.gradient]);
        }
    }, refreshPanels);
}

//#region Slash commands

/**
 * Finds the character a slash command refers to.
 *
 * @param {string | undefined} forValue A character name, or "user"/"persona" for the current persona.
 * @returns {STCharacter}
 */
function resolveSlashCommandTarget(forValue) {
    const value = String(forValue ?? "").trim();
    if (!value) {
        if (isInGroupChat()) {
            throw new Error("In a group chat, say which character with for=Name.");
        }
        const current = getCurrentCharacter();
        if (!current) {
            throw new Error("No character is selected. Use for=Name, or for=user for your persona.");
        }
        return current;
    }

    const lower = value.toLowerCase();
    if (["user", "persona", "{{user}}"].includes(lower)) {
        const persona = getCurrentPersona();
        if (!persona) {
            throw new Error("Your current avatar isn't a saved persona.");
        }
        return persona;
    }

    const character = getContext().characters.find(char => char.name?.toLowerCase() === lower);
    if (character) {
        return STCharacter.fromAvatar(CharacterType.CHARACTER, character.avatar);
    }
    const personaAvatar = Object.keys(power_user.personas ?? {}).find(avatar => power_user.personas[avatar]?.toLowerCase() === lower);
    if (personaAvatar) {
        return STCharacter.fromAvatar(CharacterType.PERSONA, personaAvatar);
    }
    throw new Error(`Couldn't find a character or persona named '${value}'.`);
}

function initializeSlashCommands() {
    try {
        registerSlashCommands({
            resolveTarget: resolveSlashCommandTarget,
            gradientModes: Object.values(GradientMode),
            animationStyles: Object.values(AnimationStyle),
            async getDialogueColor(stChar) {
                const colors = await getCharacterColors(stChar);
                return colors ? `#${colors.dialogue.toHex()}` : "";
            },
            setDialogueColor(stChar, hex) {
                if (hex !== null && !ExColor.isValidHexString(hex)) {
                    throw new Error(`'${hex}' isn't a hex color like #ff4422.`);
                }
                updateCharSettings(stChar, (colorSettings, avatarName) => {
                    if (hex === null)
                        delete colorSettings.colorOverrides[avatarName];
                    else
                        colorSettings.colorOverrides[avatarName] = ExColor.getHexWithHash(hex);
                }, true);
            },
            setGradientColors(stChar, colors) {
                if (colors !== null) {
                    const invalid = colors.find(color => color.toLowerCase() !== DIALOGUE_COLOR_STOP && !ExColor.isValidHexString(color));
                    if (invalid) {
                        throw new Error(`'${invalid}' isn't a hex color like #ff4422 (or 'dialogue').`);
                    }
                    if (colors.length < 2) {
                        throw new Error("A gradient needs at least two colors. Use 'dialogue' for the dialogue color.");
                    }
                }
                updateCharSettings(stChar, (colorSettings, avatarName) => {
                    if (colors === null)
                        delete colorSettings.gradientStopOverrides[avatarName];
                    else
                        colorSettings.gradientStopOverrides[avatarName] = sanitizeStops(evenlySpacedStops(colors.map(c => c.toLowerCase())));
                }, true);
            },
            getGradientColors(stChar) {
                const stops = getCharacterGradientOverride(stChar);
                return stops ? stops.map(stop => stop.color).join(" ") : "";
            },
            setGradientMode(stChar, mode) {
                updateCharSettings(stChar, (colorSettings, avatarName) => {
                    if (mode === GradientMode.DEFAULT)
                        delete colorSettings.gradientModeOverrides[avatarName];
                    else
                        colorSettings.gradientModeOverrides[avatarName] = mode;
                }, true);
            },
            setAnimation(stChar, style) {
                updateCharSettings(stChar, (colorSettings, avatarName) => {
                    if (style === AnimationStyle.DEFAULT)
                        delete colorSettings.animationOverrides[avatarName];
                    else
                        colorSettings.animationOverrides[avatarName] = style;
                }, true);
            },
            suggest: suggestColors,
            applySuggestion: (stChar, suggestion) => applySuggestion(stChar, suggestion, true),
        });
    }
    catch (error) {
        console.error("[XDC] Failed to register slash commands.", error);
    }
}

//#endregion Slash commands

jQuery(async () => {
    const settingsHtml = await $.get(`${extFolderPath}/dialogue-colorizer.html`);

    const elemStExtensionSettings2 = document.getElementById("extensions_settings2");
    $(elemStExtensionSettings2).append(settingsHtml);

    document.addEventListener("animationstart", alignAnimationStart);
    initializeStyleSheets();
    initializeSettingsUI();
    initializeCharSpecificUI();
    initializeSlashCommands();

    eventSource.on(event_types.CHAT_CHANGED, () => {
        updateCharactersStyleSheet();
        updateSettingsPreview();
    });
    // Members can be added to/removed from a group without the chat changing.
    if (event_types.GROUP_UPDATED) {
        eventSource.on(event_types.GROUP_UPDATED, updateCharactersStyleSheetDebounced);
    }
    expEventSource.on(exp_event_type.MESSAGE_ADDED, addAuthorUidAttrToMessage);

    expEventSource.on(exp_event_type.CHAR_CARD_CHANGED, onCharacterChanged);
    expEventSource.on(exp_event_type.PERSONA_CHANGED, onPersonaChanged);
    // New personas would otherwise stay uncolored until the page was reloaded.
    expEventSource.on(exp_event_type.PERSONA_ADDED, updatePersonasStyleSheetDebounced);

    // Tag any messages that were rendered before the extension finished loading.
    document.querySelectorAll("#chat > .mes").forEach(mes => addAuthorUidAttrToMessage(/** @type {HTMLElement} */ (mes)));

    eventSource.once(event_types.APP_READY, () => {
        onPersonaChanged(getCurrentPersona()); // Initialize color inputs with starting values.
        onCharacterChanged(getCharacterBeingEdited());
        updatePersonasStyleSheet();
        updateCharactersStyleSheet();
        updateSettingsPreview();
    });
});

//#endregion Initialization
