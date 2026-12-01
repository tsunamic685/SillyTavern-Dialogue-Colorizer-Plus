import { ColorSource, DEFAULT_COLOR_HEX, GradientSource } from "../style/constants.js";
import { ANIMATIONS, createLayer } from "../style/layers.js";
import { sanitizeStyle, isDefaultStyle } from "../style/schema.js";
import { DIALOGUE_COLOR_STOP, evenlySpacedStops, normalizeHex, sanitizeStops } from "../style/stops.js";

/** Settings key of version 1. Only ever read, so going back to version 1 keeps working. */
export const V1_SETTINGS_KEY = "SillyTavern-Dialogue-Colorizer-Plus";

/** Version 1's bit flags for what to color. */
const V1Target = { QUOTED_TEXT: 1, BUBBLES: 2, NAMES: 4, NARRATION: 8 };

/** The per-character settings of version 1, including formats from its development versions. */
const V1_OVERRIDE_KEYS = [
    "colorOverrides", "gradientStopOverrides", "gradientModeOverrides", "animationOverrides",
    "secondaryColorOverrides", "gradientColorOverrides",
];

/** @param {any} value */
const asObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value) ? value : {};

/**
 * @param {any} colorSettings
 * @param {string} key
 * @param {string} avatarName
 */
function getOverride(colorSettings, key, avatarName) {
    const overrides = asObject(colorSettings[key]);
    return Object.hasOwn(overrides, avatarName) ? overrides[avatarName] : undefined;
}

/**
 * @param {any} colorSettings
 * @param {string} avatarName
 * @returns {import("../style/stops.js").GradientStop[]?}
 */
function getOverrideStops(colorSettings, avatarName) {
    const stops = sanitizeStops(getOverride(colorSettings, "gradientStopOverrides", avatarName));
    if (stops.length >= 2) {
        return stops;
    }
    const colors = getOverride(colorSettings, "gradientColorOverrides", avatarName)
        ?? [getOverride(colorSettings, "secondaryColorOverrides", avatarName)];
    const valid = (Array.isArray(colors) ? colors : []).map(normalizeHex).filter(color => color !== null);
    return valid.length > 0 ? evenlySpacedStops([DIALOGUE_COLOR_STOP, ...valid]) : null;
}

/**
 * The global look of version 1, as a style.
 *
 * @param {any} v1
 */
function getGlobalStyle(v1) {
    const gradient = asObject(v1.gradient);
    const animation = asObject(v1.animation);
    // Older versions stored this as a string.
    const parsedTargets = Number(v1.colorizeTargets ?? V1Target.QUOTED_TEXT);
    const targets = Number.isInteger(parsedTargets) ? parsedTargets : V1Target.QUOTED_TEXT;

    let stops = gradient.customStops;
    if (Array.isArray(gradient.staticEndColors)) {
        stops = evenlySpacedStops([DIALOGUE_COLOR_STOP, ...gradient.staticEndColors]);
    }
    else if (typeof gradient.staticEndColor === "string") {
        stops = evenlySpacedStops([DIALOGUE_COLOR_STOP, gradient.staticEndColor]);
    }

    const source = { avatar_secondary: GradientSource.AVATAR, static_color: GradientSource.CUSTOM }[gradient.endColorSource] ?? GradientSource.HUE;
    const animationStyle = gradient.animate === true && (animation.style ?? "none") === "none"
        ? "pan"
        : animation.style;

    return sanitizeStyle({
        targets: {
            dialogue: (targets & V1Target.QUOTED_TEXT) !== 0,
            names: (targets & V1Target.NAMES) !== 0,
            narration: (targets & V1Target.NARRATION) !== 0,
            bubbles: (targets & V1Target.BUBBLES) !== 0,
        },
        narrationStrength: v1.narrationStrength,
        bubbleLightness: v1.chatBubbleLightness,
        gradient: {
            text: !!gradient.textEnabled,
            bubbles: !!gradient.bubblesEnabled,
            source,
            type: gradient.type,
            angle: gradient.angle,
            hueShift: gradient.hueShift,
            count: gradient.stopCount,
            stops,
        },
        animation: { style: animationStyle, speed: animation.speed, bubbles: animation.bubbles },
        // Sanitizing turns the old animation and effects into layers.
        effects: v1.effects,
    });
}

/**
 * @param {any} globalStyle
 * @param {any} v1Animation
 * @param {any} colorSettings
 * @param {string} avatarName
 */
function getCharacterStyle(globalStyle, v1Animation, colorSettings, avatarName) {
    const style = structuredClone(globalStyle);

    const hasOverrideColor = getOverride(colorSettings, "colorOverrides", avatarName) !== undefined;
    const overrideColor = normalizeHex(getOverride(colorSettings, "colorOverrides", avatarName));
    if (hasOverrideColor) {
        // Version 1 left characters with an invalid color uncolored.
        style.color = { source: overrideColor ? ColorSource.CUSTOM : ColorSource.NONE, custom: overrideColor ?? DEFAULT_COLOR_HEX };
    }
    else {
        const staticColor = normalizeHex(colorSettings.staticColor);
        const source = { avatar_vibrant: ColorSource.AVATAR, static_color: ColorSource.CUSTOM }[colorSettings.colorizeSource ?? "avatar_vibrant"]
            ?? ColorSource.NONE;
        style.color = { source, custom: staticColor ?? DEFAULT_COLOR_HEX };
    }

    const stops = getOverrideStops(colorSettings, avatarName);
    if (stops) {
        style.gradient.source = GradientSource.CUSTOM;
        style.gradient.stops = stops;
    }

    const mode = getOverride(colorSettings, "gradientModeOverrides", avatarName);
    if (["off", "text", "bubbles", "both"].includes(mode)) {
        style.gradient.text = mode === "text" || mode === "both";
        style.gradient.bubbles = mode === "bubbles" || mode === "both";
    }

    const animation = getOverride(colorSettings, "animationOverrides", avatarName);
    if (animation === "none") {
        style.animations = [];
    }
    else if (typeof animation === "string" && Object.hasOwn(ANIMATIONS, animation)) {
        const { speed, bubbles } = asObject(v1Animation);
        style.animations = [createLayer(ANIMATIONS, animation, { speed, bubbles })];
    }
    return sanitizeStyle(style);
}

/**
 * Converts version 1 settings. Characters and personas that had any setting of their own get a complete style: the
 * global look of version 1 plus their overrides. Everyone else starts with the default style.
 *
 * @param {any} v1Settings Not modified.
 * @returns {{ core: any, styles: { character: Record<string, any>, persona: Record<string, any> } }}
 */
export function migrateV1(v1Settings) {
    const v1 = asObject(v1Settings);
    const globalStyle = getGlobalStyle(v1);

    const convert = (/** @type {any} */ value) => {
        const colorSettings = asObject(value);
        const avatarNames = new Set(V1_OVERRIDE_KEYS.flatMap(key => Object.keys(asObject(colorSettings[key]))));
        /** @type {Record<string, any>} */
        const styles = {};
        for (const avatarName of avatarNames) {
            const style = getCharacterStyle(globalStyle, v1.animation, colorSettings, avatarName);
            if (!isDefaultStyle(style)) {
                styles[avatarName] = style;
            }
        }
        return styles;
    };

    const { animation, readability, ai } = v1;
    return {
        core: {
            animation: { fps: animation?.fps, customFps: animation?.customFps },
            readability: { enabled: readability?.enabled, minContrast: readability?.minContrast },
            ai: { prompt: ai?.prompt, responseLength: ai?.responseLength },
        },
        styles: { character: convert(v1.charColorSettings), persona: convert(v1.personaColorSettings) },
    };
}
