//#region ST imports

import { eventSource, event_types, saveSettingsDebounced } from "../../../../script.js";

//#endregion ST imports

//#region Local imports

import { ExColor } from "./ExColor.js";
import { CharacterType, STCharacter } from "./STCharacter.js";
import { getImageVibrant, getValidSwatch } from "./color-utils.js";
import { createColorSourceDropdown, createColorTextPickerCombo } from "./element-creators.js";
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
 * @typedef {ReturnType<typeof createDefaultCharColorSettings>} CharColorSettings
 */
function createDefaultCharColorSettings() {
    return {
        colorizeSource: ColorizeSourceType.AVATAR_VIBRANT,
        staticColor: DEFAULT_STATIC_DIALOGUE_COLOR_HEX,
        /** @type {Record<string, string>} avatar file name -> hex */
        colorOverrides: {},
        /** @type {Record<string, string>} avatar file name -> hex (gradient end color) */
        secondaryColorOverrides: {},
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
        /** Hue rotation in degrees used by {@link GradientEndColorSource.HUE_SHIFT}. */
        hueShift: 40,
        staticEndColor: DEFAULT_GRADIENT_END_COLOR_HEX,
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
    if (!Object.values(GradientEndColorSource).includes(gradient.endColorSource)) {
        gradient.endColorSource = GradientEndColorSource.HUE_SHIFT;
    }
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
 * @property {ExColor?} secondary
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

        /** @type {ExColor?} */
        let secondary = null;
        /** @type {(keyof VibrantSwatches)[]} */
        const secondaryKeys = ["LightVibrant", "DarkVibrant", "Muted", "LightMuted", "DarkMuted", "Vibrant"];
        for (const key of secondaryKeys) {
            const swatch = swatches[key];
            if (!swatch || swatch === primarySwatch) {
                continue;
            }
            const candidate = ExColor.fromRgb(makeBetterContrast(swatch.getRgb()));
            if (candidate.toHex() !== primary.toHex()) {
                secondary = candidate;
                break;
            }
        }

        return { primary, secondary };
    }
    catch (error) {
        // Don't cache failures (e.g. avatar not loaded yet); try again on the next update.
        avatarPaletteCache.delete(stChar.uid);
        console.warn(`[XDC] Couldn't extract colors from the avatar of '${stChar.uid}', using the default color.`, error);
        return { primary: ExColor.fromRgb(DEFAULT_STATIC_DIALOGUE_COLOR_RGB), secondary: null };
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
 * Gets the second color used for the end of gradients.
 *
 * @param {STCharacter} stChar
 * @param {ExColor} dialogueColor
 * @returns {Promise<ExColor>}
 */
async function getCharacterGradientEndColor(stChar, dialogueColor) {
    const colorSettings = getSettingsForChar(stChar);
    const overrideColor = tryColorFromHex(colorSettings.secondaryColorOverrides?.[stChar.avatarName]);
    if (overrideColor) {
        return overrideColor;
    }

    const gradient = extSettings.gradient;
    switch (gradient.endColorSource) {
        case GradientEndColorSource.STATIC_COLOR: {
            const staticColor = tryColorFromHex(gradient.staticEndColor);
            if (staticColor) {
                return staticColor;
            }
            break;
        }
        case GradientEndColorSource.AVATAR_SECONDARY: {
            if (stChar.type !== CharacterType.SYSTEM) {
                const palette = await getAvatarPalette(stChar);
                if (palette.secondary) {
                    return palette.secondary;
                }
            }
            break;
        }
    }

    return shiftHue(dialogueColor, gradient.hueShift);
}

/**
 * @typedef {object} CharacterColors
 * @property {ExColor} dialogue
 * @property {ExColor} dialogueEnd
 * @property {ExColor} bubble
 * @property {ExColor} bubbleEnd
 */

/**
 *
 * @param {STCharacter} stChar
 * @returns {Promise<CharacterColors?>}
 */
async function getCharacterColors(stChar) {
    const dialogue = await getCharacterDialogueColor(stChar);
    if (!dialogue) {
        return null;
    }

    const dialogueEnd = await getCharacterGradientEndColor(stChar, dialogue);
    const lightness = extSettings.chatBubbleLightness;
    return {
        dialogue,
        dialogueEnd,
        bubble: withLightness(dialogue, lightness),
        bubbleEnd: withLightness(dialogueEnd, lightness),
    };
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
    const angle = `${gradient.angle}deg`;

    let styleHtml = `
        ${mesSelector} {
            --character-color: #${colors.dialogue.toHex()};
            --character-color-2: #${colors.dialogueEnd.toHex()};
            --character-bubble-color: #${colors.bubble.toHex()};
            --character-bubble-color-2: #${colors.bubbleEnd.toHex()};
            --character-gradient: linear-gradient(${angle}, var(--character-color), var(--character-color-2));
            --character-bubble-gradient: linear-gradient(${angle}, var(--character-bubble-color), var(--character-bubble-color-2));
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

        if (gradient.textEnabled) {
            // The extra stop back to the start color makes the panning animation loop smoothly.
            const textGradient = gradient.animate
                ? `linear-gradient(${angle}, var(--character-color), var(--character-color-2), var(--character-color))`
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
                ${gradient.bubblesEnabled ? "background-image: var(--character-bubble-gradient) !important;" : ""}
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
}

async function onPersonaSettingsUpdated() {
    saveSettingsDebounced();
    await updatePersonasStyleSheet();
}

async function onAnySettingsUpdated() {
    saveSettingsDebounced();
    await Promise.all([updateCharactersStyleSheet(), updatePersonasStyleSheet()]);
}

const updatePersonasStyleSheetDebounced = debounce(() => updatePersonasStyleSheet(), 250);
const updateCharactersStyleSheetDebounced = debounce(() => updateCharactersStyleSheet(), 250);

/**
 *
 * @param {STCharacter?} char
 */
function onCharacterChanged(char) {
    if (!char) {
        return;
    }
    const colorSettings = extSettings.charColorSettings;
    setInputColorPickerComboValue(document.getElementById("xdc-char_color_override"), colorSettings.colorOverrides[char.avatarName]);
    setInputColorPickerComboValue(document.getElementById("xdc-char_secondary_color_override"), colorSettings.secondaryColorOverrides[char.avatarName]);
}

/**
 *
 * @param {STCharacter?} persona
 */
function onPersonaChanged(persona) {
    if (!persona) {
        return;
    }
    const colorSettings = extSettings.personaColorSettings;
    setInputColorPickerComboValue(document.getElementById("xdc-persona_color_override"), colorSettings.colorOverrides[persona.avatarName]);
    setInputColorPickerComboValue(document.getElementById("xdc-persona_secondary_color_override"), colorSettings.secondaryColorOverrides[persona.avatarName]);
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
    const updateEndColorRowsVisibility = () => {
        const source = gradient.endColorSource;
        // Hue shift is also the fallback when an avatar has no distinct secondary color.
        elemHueShiftRow.classList.toggle("displayNone", source === GradientEndColorSource.STATIC_COLOR);
        elemStaticEndColorRow.classList.toggle("displayNone", source !== GradientEndColorSource.STATIC_COLOR);
    };
    elemEndColorSource.value = gradient.endColorSource;
    elemEndColorSource.addEventListener('change', () => {
        gradient.endColorSource = elemEndColorSource.value;
        updateEndColorRowsVisibility();
        onAnySettingsUpdated();
    });
    updateEndColorRowsVisibility();

    const staticEndColorPickerCombo = createColorTextPickerCombo(
        (textboxValue) => getTextValidHexOrDefault(textboxValue, null),
        (colorValue) => {
            gradient.staticEndColor = colorValue;
            onAnySettingsUpdated();
        }
    );
    staticEndColorPickerCombo.querySelector('input[type="text"]').id = "xdc-gradient_static_end_color";
    elemExtensionSettings.querySelector("#xdc-gradient_static_end_color_slot").replaceWith(staticEndColorPickerCombo);
    setInputColorPickerComboValue(staticEndColorPickerCombo, gradient.staticEndColor);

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

function initializeCharSpecificUI() {
    // Character
    const elemCharColorOverrides = createColorOverridesElem("xdc-char", getCharacterBeingEdited);

    const elemCharCardForm = document.getElementById("form_create");
    const elemAvatarNameBlock = elemCharCardForm.querySelector("div#avatar-and-name-block");
    elemAvatarNameBlock.insertAdjacentElement("afterend", elemCharColorOverrides);

    // Persona
    const elemPersonaColorOverrides = createColorOverridesElem("xdc-persona", getCurrentPersona);
    elemPersonaColorOverrides.querySelector("hr.sysHR")?.remove(); // eh

    const elemPersonaDescription = document.getElementById("persona_description");
    const elemDescParent = elemPersonaDescription.parentElement;
    elemDescParent.insertAdjacentElement("afterbegin", elemPersonaColorOverrides);

    /**
     * @param {string} idPrefix
     * @param {() => STCharacter?} stCharGetter
     */
    function createColorOverridesElem(idPrefix, stCharGetter) {
        const hr = document.createElement('hr');
        hr.className = "sysHR";

        const wrapper = document.createElement('div');
        wrapper.id = `${idPrefix}_color_overrides`;
        wrapper.className = "dc-flex-container";
        wrapper.appendChild(hr);
        wrapper.appendChild(createColorOverrideElem(
            `${idPrefix}_color_override`,
            "colorOverrides",
            "Dialogue Color",
            "The color to use for this character's dialogue (quoted text). Overrides the global setting."
        ));
        wrapper.appendChild(createColorOverrideElem(
            `${idPrefix}_secondary_color_override`,
            "secondaryColorOverrides",
            "Gradient End Color",
            "The second color to use for this character's gradients. Overrides the global gradient end color. Only used when gradients are enabled."
        ));
        return wrapper;

        /**
         * @param {string} id
         * @param {"colorOverrides" | "secondaryColorOverrides"} overridesKey
         * @param {string} labelText
         * @param {string} description
         */
        function createColorOverrideElem(id, overridesKey, labelText, description) {
            const inputColorPickerCombo = createColorTextPickerCombo(
                (textboxValue) => getTextValidHexOrDefault(textboxValue, ""),
                (colorValue) => {
                    const stChar = stCharGetter();
                    if (!stChar) {
                        console.warn("[XDC] No character/persona selected; color override not saved.");
                        return;
                    }

                    const overrides = getSettingsForChar(stChar)[overridesKey];
                    if (colorValue.length > 0)
                        overrides[stChar.avatarName] = colorValue;
                    else
                        delete overrides[stChar.avatarName];

                    if (stChar.type === CharacterType.PERSONA) {
                        onPersonaSettingsUpdated();
                    }
                    else {
                        onCharacterSettingsUpdated();
                    }
                }
            );
            const textInput = inputColorPickerCombo.querySelector('input[type="text"]');
            textInput.id = `${id}_input`;
            textInput.setAttribute("placeholder", "Default");

            const label = document.createElement('label');
            label.htmlFor = textInput.id;
            label.title = description;
            label.innerHTML = `${labelText}<span class="margin5 fa-solid fa-circle-info opacity50p"></span>`;

            const row = document.createElement('div');
            row.id = id;
            row.appendChild(label);
            row.appendChild(inputColorPickerCombo);
            return row;
        }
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
        updatePersonasStyleSheet();
        updateCharactersStyleSheet();
    });
});

//#endregion Initialization
