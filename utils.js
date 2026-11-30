import { ExColor } from "./ExColor.js";

/**
 * C#-style string format. Does not support named arguments.
 * 
 * @param {string} str
 * @param {any[]} args
 * 
 * @link https://stackoverflow.com/a/8463429
 */
export function stringFormat(str, ...args) {
    return str.replace(/\{\{|\}\}|\{(\d+)\}/g, function (curlyBrack, index) {
        return ((curlyBrack == "{{") ? "{" : ((curlyBrack == "}}") ? "}" : args[index]));
    });
}

/**
 * Loads an image from the specified url.
 * 
 * @param {string} url 
 * @returns {Promise<HTMLImageElement>}
 */
export function loadImage(url) {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.addEventListener('load', () => resolve(img), { once: true });
        img.addEventListener('error', reject, { once: true });
        img.src = url;
    });
}

/**
 * Ensures that the given image is fully loaded.
 * 
 * @param {HTMLImageElement} img 
 * @returns {Promise<HTMLImageElement>}
 */
export function waitForImage(img) {
    return new Promise((resolve, reject) =>
    {
        img.addEventListener('load', () => resolve(img), { once: true });
        img.addEventListener('error', reject, { once: true });
        if (img.complete)
            resolve(img);
    });
}

/**
 * Loads a script from a URI.
 * 
 * @param {string} scriptUri 
 * 
 * @returns {Promise<void>}
 */
export function loadScript(scriptUri) {
    return new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.type = "text/javascript";
        script.async = true;

        script.addEventListener('load', () => {
            script.parentNode.removeChild(script);
            resolve();
        }, { once: true });
        
        script.addEventListener('error', (err) => {
            script.parentNode.removeChild(script);
            reject(err);
        }, { once: true });

        script.src = scriptUri;
        document.body.appendChild(script);
    });
}

/**
 * @param {string} groupName
 * @returns {HTMLInputElement}
 */
export function getCheckedRadioButtonInGroup(groupName) {
    // @ts-ignore
    return document.querySelector(`input[type="radio"][name="${groupName}"]:checked`).value;
}

/**
 * 
 * @param {string} groupName 
 * @param {string} value 
 * @returns {HTMLInputElement}
 */
export function getRadioButtonInGroup(groupName, value) {
    return document.querySelector(`input[type="radio"][name="${groupName}"][value="${value}"]`);
}

/**
 * @param {string} groupName
 * @returns {NodeListOf<HTMLInputElement>}
 */
export function getAllRadioButtonsInGroup(groupName) {
    return document.querySelectorAll(`input[type="radio"][name="${groupName}"]`)
}

/**
 * 
 * @param {HTMLInputElement} picker 
 * @param {HTMLInputElement} textbox 
 * @param {(textboxValue: string) => string?} textboxValueProcessor 
 * @param {(colorValue: string) => void} onSuccess 
 */
export function linkInputColorTextPicker(picker, textbox, textboxValueProcessor, onSuccess) {
    // Using .addEventListener was not seeming to work correctly, so I swapped to JQuery. 
    // It was probably an error on my part.
    // 'input' fires while the color dialog is open, so changes show live.
    $(picker).on('input', () => {
        const pickerValue = picker.value;
        const textValue = convertColorPickerValueToTextValue(pickerValue);

        textbox.value = textValue;
        textbox.setAttribute("lastValidValue", textValue);

        onSuccess(pickerValue);
    });

    $(textbox).on('keydown', (event) => {
        if (event.key === "Enter") {
            // Commit the value instead of submitting the form the textbox may be in (e.g. the character card).
            event.preventDefault();
            textbox.blur();
        }
    });

    $(textbox).on('focusout', () => {
        // Just focusing and leaving the textbox isn't a change.
        if (textbox.value === (textbox.getAttribute("lastValidValue") ?? "")) {
            return;
        }

        let textboxValue = textboxValueProcessor(textbox.value);
        if (textboxValue === null) {
            const lastValidValue = textbox.getAttribute("lastValidValue") ?? picker.value;
            textbox.value = lastValidValue;
            textbox.setAttribute("lastValidValue", lastValidValue);
            return;
        }

        let pickerValue = "#000000";
        if (textboxValue.length !== 0) 
            pickerValue = '#' + ExColor.hexShortToLong(textboxValue);

        textbox.value = textboxValue;
        textbox.setAttribute("lastValidValue", textboxValue);
        picker.value = pickerValue;

        onSuccess(textboxValue);
    });
}

/**
 * Sets the values of the text and color inputs of a combo picker.
 * 
 * @param {HTMLElement} elemComboWrapper 
 * @param {string?} hexValue 
 * @param {string=} fallbackPickerHex Color shown in the swatch when there's no value (the text stays empty).
 */
export function setInputColorPickerComboValue(elemComboWrapper, hexValue, fallbackPickerHex = "#000000") {
    const textInput = /** @type {HTMLInputElement} */ (elemComboWrapper.querySelector(`input[type="text"]`));
    const colorInput =/** @type {HTMLInputElement} */ (elemComboWrapper.querySelector(`input[type="color"]`));
    
    const isValid = ExColor.isValidHexString(hexValue);
    const textValue = isValid ? ExColor.getHexWithHash(hexValue) : "";
    // Color inputs only accept the long '#rrggbb' form; a short '#rgb' value would be silently rejected.
    const pickerValue = isValid ? '#' + ExColor.hexShortToLong(hexValue) : fallbackPickerHex;

    textInput.value = textValue;
    textInput.setAttribute("lastValidValue", textValue);
    colorInput.value = pickerValue;
}

/**
 * Assumes a value directly taken from a color picker value property.
 * 
 * @param {string} pickerHexValue 
 */
function convertColorPickerValueToTextValue(pickerHexValue) {
    if (pickerHexValue === undefined) 
        throw new TypeError("Picker hex string value is undefined.");

    if (ExColor.hexCanBeShort(pickerHexValue)) 
        pickerHexValue = '#' + ExColor.hexLongToShort(pickerHexValue);

    return pickerHexValue;
}

/**
 * Assumes a value directly taken from a textbox value property. 
 * 
 * Returns `null` on invalid hex values.  
 * Returns `#000000` on empty string.
 * 
 * @param {string?} textHexValue 
 */
function convertColorTextValueToPickerValue(textHexValue) {
    if (textHexValue === undefined || textHexValue === null) 
        return null;

    textHexValue = textHexValue.trim();
    if (textHexValue.length === 0) 
        return "#000000";
    if (!ExColor.isValidHexString(textHexValue)) 
        return null;

    textHexValue = '#' + ExColor.hexShortToLong(textHexValue);
    return textHexValue;
}
/**
 * Parses a CSS `rgb()`/`rgba()` (or hex) color string.
 *
 * @param {string?} cssColor
 * @returns {{ rgb: [number, number, number], alpha: number }?} `null` if it can't be parsed.
 */
export function parseCssColor(cssColor) {
    const value = (cssColor ?? "").trim();
    if (ExColor.isValidHexString(value)) {
        const [r, g, b] = ExColor.hex2rgb(value);
        return { rgb: [r, g, b], alpha: 1 };
    }
    if (!/^rgba?\(/i.test(value)) {
        return null;
    }
    const channels = value.match(/[\d.]+%?/g)?.map(part => part.endsWith("%") ? Number(part.slice(0, -1)) / 100 : Number(part));
    if (!channels || channels.length < 3 || channels.some(Number.isNaN)) {
        return null;
    }
    const [r, g, b, alpha = 1] = channels;
    return { rgb: [r, g, b], alpha };
}

/**
 * Gets the approximate chat background color of the current SillyTavern theme.
 *
 * @returns {[number, number, number]} RGB, defaulting to a dark gray if the theme color can't be read.
 */
export function getThemeChatBackgroundRgb() {
    const style = getComputedStyle(document.body);
    for (const candidate of [style.getPropertyValue("--SmartThemeBlurTintColor"), style.backgroundColor]) {
        const parsed = parseCssColor(candidate);
        if (parsed && parsed.alpha > 0) {
            return parsed.rgb;
        }
    }
    return [23, 23, 23];
}
