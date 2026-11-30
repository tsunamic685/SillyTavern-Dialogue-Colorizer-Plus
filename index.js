//#region ST imports

import { eventSource, event_types, saveSettingsDebounced } from "../../../../script.js";

//#endregion ST imports

//#region Local imports

import { ExColor } from "./ExColor.js";
import { CharacterType, STCharacter } from "./STCharacter.js";
import { getImageVibrant, getValidSwatch } from "./color-utils.js";
import { createColorListEditor, createColorSourceDropdown, createColorTextPickerCombo } from "./element-creators.js";
import { DEFAULT_AI_PROMPT, requestColorSuggestion } from "./ai-suggest.js";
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
import { setInputColorPickerComboValue } from "./utils.js";

//#endregion Local imports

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
    QUOTED_TEXT_AND_BUBBLES: (1 << 0) | (1 << 1),
};

/**
 * Where the second (end) color of gradients comes from.
 *
 * @typedef {ValueOf<typeof GradientEndColorSource>} GradientEndColorSource
 * @readonly
 */
export const GradientEndColorSource = {
    /** Rotate the hue of the main dialogue color. */
    HUE_SHIFT: "hue_shift",
    /** Use a second, different swatch from the avatar (falls back to hue shift). */
    AVATAR_SECONDARY: "avatar_secondary",
    /** Use a fixed color for everyone. */
    STATIC_COLOR: "static_color",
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

const MIN_GRADIENT_COLORS = 2;
const MAX_GRADIENT_COLORS = 6;

/**
 * @typedef {ReturnType<typeof createDefaultCharColorSettings>} CharColorSettings
 */
function createDefaultCharColorSettings() {
    return {
        colorizeSource: ColorizeSourceType.AVATAR_VIBRANT,
        staticColor: DEFAULT_STATIC_DIALOGUE_COLOR_HEX,
        /** @type {Record<string, string>} avatar file name -> hex */
        colorOverrides: {},
        /** @type {Record<string, string[]>} avatar file name -> hex list (gradient colors after the dialogue color) */
        gradientColorOverrides: {},
        /** @type {Record<string, GradientMode>} avatar file name -> gradient mode */
        gradientModeOverrides: {},
    };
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
    gradient: {
        /** Apply the gradient to colored text (quoted text and/or names). */
        textEnabled: false,
        /** Apply the gradient to chat bubbles. */
        bubblesEnabled: false,
        /** Slowly pan the text gradient back and forth. */
        animate: false,
        /** CSS linear-gradient angle in degrees. */
        angle: 90,
        /** @type {GradientEndColorSource} */
        endColorSource: GradientEndColorSource.HUE_SHIFT,
        /** Hue rotation in degrees between each color, used by {@link GradientEndColorSource.HUE_SHIFT}. */
        hueShift: 40,
        /** Total colors in automatic gradients (hue shift / avatar), including the dialogue color. */
        stopCount: 2,
        /** Colors after the dialogue color, used by {@link GradientEndColorSource.STATIC_COLOR}. */
        staticEndColors: [DEFAULT_GRADIENT_END_COLOR_HEX],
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

/**
 * Coerces settings that may have been saved with the wrong type by older versions.
 */
function normalizeSettings() {
    // Older versions stored the dropdown value as a string ("1", "2", "3").
    const targets = Number(extSettings.colorizeTargets);
    extSettings.colorizeTargets = Number.isInteger(targets) ? targets : ColorizeTargetType.QUOTED_TEXT;

    extSettings.chatBubbleLightness = clamp(Number(extSettings.chatBubbleLightness), 0, 1, defaultExtSettings.chatBubbleLightness);

    const gradient = extSettings.gradient;
    gradient.angle = clamp(Number(gradient.angle), 0, 360, defaultExtSettings.gradient.angle);
    gradient.hueShift = clamp(Number(gradient.hueShift), -180, 180, defaultExtSettings.gradient.hueShift);
    gradient.stopCount = Math.round(clamp(Number(gradient.stopCount), MIN_GRADIENT_COLORS, MAX_GRADIENT_COLORS, defaultExtSettings.gradient.stopCount));
    if (!Object.values(GradientEndColorSource).includes(gradient.endColorSource)) {
        gradient.endColorSource = GradientEndColorSource.HUE_SHIFT;
    }

    // Migrate the single end color settings from the 1.2.0 development version to color lists.
    if (typeof gradient.staticEndColor === "string") {
        if (ExColor.isValidHexString(gradient.staticEndColor)) {
            gradient.staticEndColors = [gradient.staticEndColor];
        }
        delete gradient.staticEndColor;
    }
    if (!Array.isArray(gradient.staticEndColors) || gradient.staticEndColors.length === 0) {
        gradient.staticEndColors = [DEFAULT_GRADIENT_END_COLOR_HEX];
    }
    for (const colorSettings of [extSettings.charColorSettings, extSettings.personaColorSettings]) {
        const oldOverrides = colorSettings.secondaryColorOverrides;
        if (oldOverrides) {
            for (const [avatarName, hex] of Object.entries(oldOverrides)) {
                if (ExColor.isValidHexString(hex) && !colorSettings.gradientColorOverrides[avatarName]) {
                    colorSettings.gradientColorOverrides[avatarName] = [hex];
                }
            }
            delete colorSettings.secondaryColorOverrides;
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

//#region Color calculation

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
 * Gets the gradient colors that follow the dialogue color. Always returns at least one color.
 * 
 * @param {STCharacter} stChar 
 * @param {ExColor} dialogueColor 
 * @returns {Promise<ExColor[]>}
 */
async function getCharacterGradientEndColors(stChar, dialogueColor) {
    const colorSettings = getSettingsForChar(stChar);
    const overrideColors = (colorSettings.gradientColorOverrides?.[stChar.avatarName] ?? [])
        .map(tryColorFromHex)
        .filter(Boolean);
    if (overrideColors.length > 0) {
        return overrideColors;
    }

    const gradient = extSettings.gradient;
    const autoColorCount = gradient.stopCount - 1;
    switch (gradient.endColorSource) {
        case GradientEndColorSource.STATIC_COLOR: {
            const staticColors = gradient.staticEndColors.map(tryColorFromHex).filter(Boolean);
            if (staticColors.length > 0) {
                return staticColors;
            }
            break;
        }
        case GradientEndColorSource.AVATAR_SECONDARY: {
            if (stChar.type !== CharacterType.SYSTEM) {
                const palette = await getAvatarPalette(stChar);
                if (palette.secondaries.length > 0) {
                    return palette.secondaries.slice(0, autoColorCount);
                }
            }
            break;
        }
    }

    return Array.from({ length: autoColorCount }, (_, i) => shiftHue(dialogueColor, gradient.hueShift * (i + 1)));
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
 * @typedef {object} CharacterColors
 * @property {ExColor[]} dialogue The dialogue color followed by the gradient colors.
 * @property {ExColor[]} bubble The same colors at the chat bubble lightness.
 * @property {{ text: boolean, bubbles: boolean }} gradientTargets Where gradients apply.
 */

/**
 * 
 * @param {STCharacter} stChar 
 * @returns {Promise<CharacterColors?>}
 */
async function getCharacterColors(stChar) {
    const dialogueColor = await getCharacterDialogueColor(stChar);
    if (!dialogueColor) {
        return null;
    }

    const dialogue = [dialogueColor, ...await getCharacterGradientEndColors(stChar, dialogueColor)];
    const lightness = extSettings.chatBubbleLightness;
    return {
        dialogue,
        bubble: dialogue.map(color => withLightness(color, lightness)),
        gradientTargets: getCharacterGradientTargets(stChar),
    };
}

/**
 * @param {ExColor[]} colors 
 * @param {boolean=} loop Repeat the first color at the end, so a panning animation loops smoothly.
 * @param {number=} angle Defaults to the global gradient angle.
 * @returns {string} A CSS `linear-gradient()`.
 */
function toCssGradient(colors, loop = false, angle = extSettings.gradient.angle) {
    const stops = colors.map(color => `#${color.toHex()}`);
    if (loop) {
        stops.push(stops[0]);
    }
    return `linear-gradient(${angle}deg, ${stops.join(", ")})`;
}

//#endregion Color calculation

//#region Style sheets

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
    const mesSelector = `.mes[xdc-author_uid="${CSS.escape(stChar.uid)}"]`;
    const targets = extSettings.colorizeTargets;
    const gradient = extSettings.gradient;
    const { gradientTargets } = colors;

    const colorVariables = colors.dialogue
        .map((color, i) => `--character-color${i === 0 ? "" : `-${i + 1}`}: #${color.toHex()};`)
        .join("\n");
    const bubbleColorVariables = colors.bubble
        .map((color, i) => `--character-bubble-color${i === 0 ? "" : `-${i + 1}`}: #${color.toHex()};`)
        .join("\n");

    let styleHtml = `
        ${mesSelector} {
            ${colorVariables}
            ${bubbleColorVariables}
            --character-gradient: ${toCssGradient(colors.dialogue)};
            --character-bubble-gradient: ${toCssGradient(colors.bubble)};
        }
    `;

    /** @type {string[]} */
    const textSelectors = [];
    if (targets & ColorizeTargetType.QUOTED_TEXT) {
        textSelectors.push(`${mesSelector} .mes_text q`);
    }
    if (targets & ColorizeTargetType.NAMES) {
        textSelectors.push(`${mesSelector} .name_text`);
    }

    if (textSelectors.length > 0) {
        const textSelector = textSelectors.join(",\n");
        styleHtml += `
            ${textSelector} {
                color: var(--character-color);
            }
        `;

        if (gradientTargets.text) {
            const textGradient = gradient.animate
                ? toCssGradient(colors.dialogue, true)
                : "var(--character-gradient)";
            const descendantSelector = textSelectors.map(sel => `${sel} *`).join(",\n");

            styleHtml += `
                ${textSelector} {
                    background-image: ${textGradient};
                    background-size: ${gradient.animate ? "200% 100%" : "100% 100%"};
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

            if (gradient.animate) {
                styleHtml += `
                    @media (prefers-reduced-motion: no-preference) {
                        ${textSelector} {
                            animation: xdc-gradient-pan 4s ease-in-out infinite alternate;
                        }
                    }
                `;
            }
        }
    }

    if (targets & ColorizeTargetType.BUBBLES) {
        styleHtml += `
            .bubblechat ${mesSelector} {
                background-color: var(--character-bubble-color) !important;
                border-color: var(--character-bubble-color) !important;
                ${gradientTargets.bubbles ? "background-image: var(--character-bubble-gradient) !important;" : ""}
            }
        `;
    }

    return styleHtml;
}

/**
 * Builds the CSS for every character in `charList`. Characters that fail are skipped instead of
 * breaking the whole style sheet.
 *
 * @param {STCharacter[]} charList
 * @returns {Promise<string>}
 */
async function buildStyleSheetHtml(charList) {
    const stylesHtml = await Promise.all(charList.filter(Boolean).map(char => getCharStyleString(char)));
    return stylesHtml.join("");
}

let charactersStyleSheetVersion = 0;
/**
 *
 * @param {STCharacter[]=} characterList
 */
async function updateCharactersStyleSheet(characterList) {
    // Updates are async; make sure a slow, older update can't overwrite a newer one.
    const version = ++charactersStyleSheetVersion;

    if (!characterList) {
        if (isInGroupChat()) {
            characterList = getCurrentGroupCharacters() ?? [];
        }
        else if (isInCharacterChat()) {
            characterList = [getCurrentCharacter()];
        }
        else {
            characterList = [];
        }
    }

    const styleHtml = await buildStyleSheetHtml(characterList);
    if (version === charactersStyleSheetVersion) {
        charactersStyleSheet.textContent = styleHtml;
    }
}

// Handled differently from the chars style sheet so we don't have to do any dirty/complex tricks when a chat has messages
// from a persona the user isn't currently using (otherwise the message color would revert to the default).
let personasStyleSheetVersion = 0;
/**
 *
 * @param {STCharacter[]=} personaList
 */
async function updatePersonasStyleSheet(personaList) {
    const version = ++personasStyleSheetVersion;
    personaList ??= getAllPersonas();

    const styleHtml = await buildStyleSheetHtml(personaList);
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

//#region Event Handlers

async function onCharacterSettingsUpdated() {
    saveSettingsDebounced();
    await updateCharactersStyleSheet();
    charOverridesPanel?.updatePreview();
}

async function onPersonaSettingsUpdated() {
    saveSettingsDebounced();
    await updatePersonasStyleSheet();
    personaOverridesPanel?.updatePreview();
}

async function onAnySettingsUpdated() {
    saveSettingsDebounced();
    await Promise.all([updateCharactersStyleSheet(), updatePersonasStyleSheet()]);
    charOverridesPanel?.updatePreview();
    personaOverridesPanel?.updatePreview();
}

const updatePersonasStyleSheetDebounced = debounce(() => updatePersonasStyleSheet(), 250);
const updateCharactersStyleSheetDebounced = debounce(() => updateCharactersStyleSheet(), 250);

/**
 * 
 * @param {STCharacter?} char 
 */
function onCharacterChanged(char) {
    charOverridesPanel?.refresh(char);
}

/**
 * 
 * @param {STCharacter?} persona 
 */
function onPersonaChanged(persona) {
    personaOverridesPanel?.refresh(persona);
}

//#endregion Event Handlers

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
 * Creates the 'Color Source' dropdown and 'Static Color' picker for a character type.
 *
 * @param {HTMLElement} container
 * @param {string} idPrefix
 * @param {CharColorSettings} colorSettings
 * @param {() => void} onUpdated
 */
function initializeCharTypeSettingsUI(container, idPrefix, colorSettings, onUpdated) {
    const colorSourceDropdown = createColorSourceDropdown(`${idPrefix}_colorize_source`, (changedEvent) => {
        colorSettings.colorizeSource = /** @type {HTMLSelectElement} */ (changedEvent.target).value;
        onUpdated();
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
    staticColorPickerCombo.querySelector('input[type="text"]').id = `${idPrefix}_static_color`;
    container.querySelector(`#${idPrefix}_static_color_slot`).replaceWith(staticColorPickerCombo);
    setInputColorPickerComboValue(staticColorPickerCombo, colorSettings.staticColor);
}

function initializeSettingsUI() {
    const elemExtensionSettings = document.getElementById("xdc-extension-settings");

    // Color targets (bit flags as checkboxes)
    /** @type {NodeListOf<HTMLInputElement>} */
    const targetCheckboxes = elemExtensionSettings.querySelectorAll('input[data-xdc-target]');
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

    // Chat bubble lightness
    bindRangeSetting(
        /** @type {HTMLInputElement} */ (elemExtensionSettings.querySelector("#xdc-chat_bubble_color_lightness")),
        /** @type {HTMLElement} */ (elemExtensionSettings.querySelector("#xdc-chat_bubble_color_lightness_value")),
        () => extSettings.chatBubbleLightness,
        (value) => extSettings.chatBubbleLightness = value,
        (value) => value.toFixed(2)
    );

    // Gradients
    const gradient = extSettings.gradient;
    bindCheckboxSetting("#xdc-gradient_text", () => gradient.textEnabled, (value) => gradient.textEnabled = value);
    bindCheckboxSetting("#xdc-gradient_bubbles", () => gradient.bubblesEnabled, (value) => gradient.bubblesEnabled = value);
    bindCheckboxSetting("#xdc-gradient_animate", () => gradient.animate, (value) => gradient.animate = value);

    bindRangeSetting(
        /** @type {HTMLInputElement} */ (elemExtensionSettings.querySelector("#xdc-gradient_angle")),
        /** @type {HTMLElement} */ (elemExtensionSettings.querySelector("#xdc-gradient_angle_value")),
        () => gradient.angle,
        (value) => gradient.angle = value,
        (value) => `${value}°`
    );
    bindRangeSetting(
        /** @type {HTMLInputElement} */ (elemExtensionSettings.querySelector("#xdc-gradient_hue_shift")),
        /** @type {HTMLElement} */ (elemExtensionSettings.querySelector("#xdc-gradient_hue_shift_value")),
        () => gradient.hueShift,
        (value) => gradient.hueShift = value,
        (value) => `${value > 0 ? "+" : ""}${value}°`
    );

    const elemEndColorSource = /** @type {HTMLSelectElement} */ (elemExtensionSettings.querySelector("#xdc-gradient_end_color_source"));
    const elemHueShiftRow = elemExtensionSettings.querySelector("#xdc-gradient_hue_shift_row");
    const elemStaticEndColorRow = elemExtensionSettings.querySelector("#xdc-gradient_static_end_color_row");
    const elemStopCountRow = elemExtensionSettings.querySelector("#xdc-gradient_stop_count_row");
    const updateEndColorRowsVisibility = () => {
        const source = gradient.endColorSource;
        // Hue shift is also the fallback when an avatar has no distinct secondary color.
        elemHueShiftRow.classList.toggle("displayNone", source === GradientEndColorSource.STATIC_COLOR);
        elemStopCountRow.classList.toggle("displayNone", source === GradientEndColorSource.STATIC_COLOR);
        elemStaticEndColorRow.classList.toggle("displayNone", source !== GradientEndColorSource.STATIC_COLOR);
    };
    elemEndColorSource.value = gradient.endColorSource;
    elemEndColorSource.addEventListener('change', () => {
        gradient.endColorSource = elemEndColorSource.value;
        updateEndColorRowsVisibility();
        onAnySettingsUpdated();
    });
    updateEndColorRowsVisibility();

    bindRangeSetting(
        /** @type {HTMLInputElement} */ (elemExtensionSettings.querySelector("#xdc-gradient_stop_count")),
        /** @type {HTMLElement} */ (elemExtensionSettings.querySelector("#xdc-gradient_stop_count_value")),
        () => gradient.stopCount,
        (value) => gradient.stopCount = value,
        (value) => String(value)
    );

    const staticEndColorsEditor = createColorListEditor({
        id: "xdc-gradient_static_end_colors",
        minColors: 1,
        maxColors: MAX_GRADIENT_COLORS - 1,
        onChange: (colors) => {
            gradient.staticEndColors = colors;
            onAnySettingsUpdated();
        },
    });
    elemExtensionSettings.querySelector("#xdc-gradient_static_end_colors_slot").replaceWith(staticEndColorsEditor.element);
    staticEndColorsEditor.setColors(gradient.staticEndColors);

    // AI suggestions
    const elemAiPrompt = /** @type {HTMLTextAreaElement} */ (elemExtensionSettings.querySelector("#xdc-ai_prompt"));
    elemAiPrompt.value = extSettings.ai.prompt || DEFAULT_AI_PROMPT;
    elemAiPrompt.addEventListener('change', () => {
        const value = elemAiPrompt.value.trim();
        // Store "" for the default so future improvements to the default prompt still reach users who never edited it.
        extSettings.ai.prompt = (value === DEFAULT_AI_PROMPT.trim() || value === "") ? "" : elemAiPrompt.value;
        if (value === "") {
            elemAiPrompt.value = DEFAULT_AI_PROMPT;
        }
        saveSettingsDebounced();
    });
    elemExtensionSettings.querySelector("#xdc-ai_prompt_restore").addEventListener('click', () => {
        extSettings.ai.prompt = "";
        elemAiPrompt.value = DEFAULT_AI_PROMPT;
        saveSettingsDebounced();
    });

    // Per character type
    initializeCharTypeSettingsUI(
        elemExtensionSettings.querySelector("#xdc-char_dialogue_settings"),
        "xdc-char",
        extSettings.charColorSettings,
        onCharacterSettingsUpdated
    );
    initializeCharTypeSettingsUI(
        elemExtensionSettings.querySelector("#xdc-persona_dialogue_settings"),
        "xdc-persona",
        extSettings.personaColorSettings,
        onPersonaSettingsUpdated
    );

    /**
     * @param {string} selector
     * @param {() => boolean} getter
     * @param {(value: boolean) => void} setter
     */
    function bindCheckboxSetting(selector, getter, setter) {
        const checkbox = /** @type {HTMLInputElement} */ (elemExtensionSettings.querySelector(selector));
        checkbox.checked = !!getter();
        checkbox.addEventListener('change', () => {
            setter(checkbox.checked);
            onAnySettingsUpdated();
        });
    }

    /**
     * @param {HTMLInputElement} rangeInput
     * @param {HTMLElement} valueDisplay
     * @param {() => number} getter
     * @param {(value: number) => void} setter
     * @param {(value: number) => string} format
     */
    function bindRangeSetting(rangeInput, valueDisplay, getter, setter, format) {
        rangeInput.value = String(getter());
        valueDisplay.textContent = format(getter());

        // Update the label live while dragging, but only rebuild styles once the value is committed.
        rangeInput.addEventListener('input', () => {
            valueDisplay.textContent = format(Number(rangeInput.value));
        });
        rangeInput.addEventListener('change', () => {
            const value = Number(rangeInput.value);
            if (Number.isNaN(value)) {
                rangeInput.value = String(getter());
                return;
            }
            setter(value);
            valueDisplay.textContent = format(value);
            onAnySettingsUpdated();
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

/**
 * @typedef {object} CharOverridesPanel
 * @property {HTMLElement} element
 * @property {(stChar: STCharacter?) => void} refresh Show the given character's settings (call when the selection changes).
 * @property {() => Promise<void>} updatePreview Redraw the preview for the selected character.
 */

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

    const summary = document.createElement('summary');
    summary.title = "Dialogue colors for this character. These override the global Dialogue Colorizer settings.";
    const summaryLabel = document.createElement('span');
    summaryLabel.textContent = "Dialogue Colors";
    const previewText = document.createElement('span');
    previewText.className = "dc-preview-text";
    previewText.textContent = "\u201CSample dialogue.\u201D";
    summary.append(summaryLabel, previewText);

    const gradientBar = document.createElement('div');
    gradientBar.className = "dc-gradient-bar";
    gradientBar.title = "All colors used for this character.";

    // Dialogue color
    const dialogueColorCombo = createColorTextPickerCombo(
        (textboxValue) => getTextValidHexOrDefault(textboxValue, ""),
        (colorValue) => updateSelectedCharSettings((colorSettings, avatarName) => {
            if (colorValue.length > 0)
                colorSettings.colorOverrides[avatarName] = colorValue;
            else
                delete colorSettings.colorOverrides[avatarName];
        })
    );
    const dialogueColorInput = dialogueColorCombo.querySelector('input[type="text"]');
    dialogueColorInput.id = `${idPrefix}_color_override_input`;
    dialogueColorInput.setAttribute("placeholder", "Default");
    const dialogueColorRow = createLabeledRow(
        `${idPrefix}_color_override`,
        dialogueColorInput.id,
        "Dialogue Color",
        "The color to use for this character's dialogue (quoted text). Overrides the global setting. Clear it to use the default.",
        dialogueColorCombo
    );

    // Gradient mode
    const gradientModeSelect = document.createElement('select');
    gradientModeSelect.id = `${idPrefix}_gradient_mode`;
    for (const [value, text] of [
        [GradientMode.DEFAULT, "Default (global setting)"],
        [GradientMode.OFF, "Off"],
        [GradientMode.TEXT, "Text"],
        [GradientMode.BUBBLES, "Chat Bubbles"],
        [GradientMode.BOTH, "Text & Chat Bubbles"],
    ]) {
        const option = document.createElement('option');
        option.value = value;
        option.textContent = text;
        gradientModeSelect.appendChild(option);
    }
    gradientModeSelect.addEventListener('change', () => updateSelectedCharSettings((colorSettings, avatarName) => {
        if (gradientModeSelect.value === GradientMode.DEFAULT)
            delete colorSettings.gradientModeOverrides[avatarName];
        else
            colorSettings.gradientModeOverrides[avatarName] = gradientModeSelect.value;
    }));
    const gradientModeRow = createLabeledRow(
        `${idPrefix}_gradient_mode_row`,
        gradientModeSelect.id,
        "Gradient",
        "Where to use a gradient for this character. 'Default' follows the global Gradients settings.",
        gradientModeSelect
    );

    // Gradient colors
    const gradientColorsEditor = createColorListEditor({
        id: `${idPrefix}_gradient_colors`,
        maxColors: MAX_GRADIENT_COLORS - 1,
        emptyText: "Using the global gradient colors.",
        onChange: (colors) => updateSelectedCharSettings((colorSettings, avatarName) => {
            if (colors.length > 0)
                colorSettings.gradientColorOverrides[avatarName] = colors;
            else
                delete colorSettings.gradientColorOverrides[avatarName];
        }),
    });
    const gradientColorsRow = createLabeledRow(
        `${idPrefix}_gradient_colors_row`,
        null,
        "Gradient Colors",
        "The colors the dialogue color blends into, in order. Leave empty to use the global gradient settings.",
        gradientColorsEditor.element
    );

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

    const aiRow = document.createElement('div');
    aiRow.className = "dc-flex-container";
    aiRow.append(aiButton, aiResult);

    const content = document.createElement('div');
    content.className = "dc-flex-container dc-char-overrides-content";
    content.append(gradientBar, dialogueColorRow, gradientModeRow, gradientColorsRow, aiRow);
    details.append(summary, content);

    const wrapper = document.createElement('div');
    wrapper.id = `${idPrefix}_color_overrides`;
    wrapper.className = "dc-flex-container";
    wrapper.append(hr, details);

    let previewVersion = 0;
    let aiBusy = false;

    /**
     * @param {(colorSettings: CharColorSettings, avatarName: string) => void} update 
     * @param {STCharacter?=} stChar Defaults to the character currently shown in the panel.
     */
    function updateSelectedCharSettings(update, stChar = stCharGetter()) {
        if (!stChar) {
            notify("No character or persona is selected, so the color wasn't saved.", "warning");
            return;
        }

        update(getSettingsForChar(stChar), stChar.avatarName);
        if (stChar.type === CharacterType.PERSONA) {
            onPersonaSettingsUpdated();
        }
        else {
            onCharacterSettingsUpdated();
        }
    }

    /** @param {STCharacter?} stChar */
    function refresh(stChar) {
        aiResult.replaceChildren();
        aiResult.classList.add("displayNone");

        const colorSettings = stChar ? getSettingsForChar(stChar) : null;
        const avatarName = stChar?.avatarName;
        setInputColorPickerComboValue(dialogueColorCombo, colorSettings?.colorOverrides[avatarName]);
        gradientModeSelect.value = colorSettings?.gradientModeOverrides[avatarName] ?? GradientMode.DEFAULT;
        gradientColorsEditor.setColors(colorSettings?.gradientColorOverrides[avatarName]);
        updatePreview();
    }

    async function updatePreview() {
        const version = ++previewVersion;
        const stChar = stCharGetter();
        /** @type {CharacterColors?} */
        let colors = null;
        try {
            colors = stChar ? await getCharacterColors(stChar) : null;
        }
        catch (error) {
            console.warn("[XDC] Couldn't update color preview.", error);
        }
        if (version !== previewVersion) {
            return;
        }

        previewText.classList.toggle("dc-preview-gradient", !!colors?.gradientTargets.text);
        previewText.style.color = colors ? `#${colors.dialogue[0].toHex()}` : "";
        previewText.style.backgroundImage = colors?.gradientTargets.text ? toCssGradient(colors.dialogue) : "";
        gradientBar.style.backgroundImage = colors ? toCssGradient(colors.dialogue, false, 90) : "";
        gradientBar.classList.toggle("displayNone", !colors);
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
            const suggestion = await requestColorSuggestion(stChar, {
                promptTemplate: extSettings.ai.prompt || DEFAULT_AI_PROMPT,
                gradientCount: extSettings.gradient.stopCount - 1,
                responseLength: extSettings.ai.responseLength,
            });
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
        reason.className = "dc-small-desc";
        reason.textContent = suggestion.reason;

        const applyButton = document.createElement('div');
        applyButton.className = "menu_button menu_button_icon";
        applyButton.title = "Use these colors as this character's Dialogue Color and Gradient Colors.";
        applyButton.innerHTML = `<i class="fa-solid fa-check"></i><span>Apply</span>`;
        applyButton.addEventListener('click', () => {
            updateSelectedCharSettings((colorSettings, avatarName) => {
                colorSettings.colorOverrides[avatarName] = suggestion.dialogue;
                if (suggestion.gradient.length > 0)
                    colorSettings.gradientColorOverrides[avatarName] = [...suggestion.gradient];
            }, stChar);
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

    return { element: wrapper, refresh, updatePreview };

    /**
     * @param {string} id 
     * @param {string?} inputId 
     * @param {string} labelText 
     * @param {string} description 
     * @param {HTMLElement} control 
     */
    function createLabeledRow(id, inputId, labelText, description, control) {
        const label = document.createElement(inputId ? 'label' : 'span');
        if (inputId) {
            /** @type {HTMLLabelElement} */ (label).htmlFor = inputId;
        }
        label.title = description;
        label.innerHTML = `${labelText}<span class="margin5 fa-solid fa-circle-info opacity50p"></span>`;

        const row = document.createElement('div');
        row.id = id;
        row.append(label, control);
        return row;
    }
}

jQuery(async () => {
    const settingsHtml = await $.get(`${extFolderPath}/dialogue-colorizer.html`);

    const elemStExtensionSettings2 = document.getElementById("extensions_settings2");
    $(elemStExtensionSettings2).append(settingsHtml);

    initializeStyleSheets();
    initializeSettingsUI();
    initializeCharSpecificUI();

    eventSource.on(event_types.CHAT_CHANGED, () => updateCharactersStyleSheet());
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
    });
});

//#endregion Initialization
