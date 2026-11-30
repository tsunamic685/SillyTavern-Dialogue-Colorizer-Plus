import { ExColor } from "./ExColor.js";
import { ColorizeSourceType } from "./index.js";
import { linkInputColorTextPicker, setInputColorPickerComboValue } from "./utils.js";

/** @typedef {{value: any, text: string, description: string}} DropdownOptionObject */

/**
 * 
 * @param {string} templateId 
 * @param {boolean?} deep 
 * @returns {DocumentFragment}
 */
export function createTemplateClone(templateId, deep) {
    const tpl = /** @type {HTMLTemplateElement} */ (document.getElementById(templateId));
    return /** @type {DocumentFragment} */ (tpl.content.cloneNode(deep));
}

/**
 * @param {(textboxValue: string) => string?} textboxValueProcessor 
 * @param {(colorHex: string) => void} onColorChanged 
 * @returns 
 */
export function createColorTextPickerCombo(textboxValueProcessor, onColorChanged) {
    const textInput = document.createElement('input');
    textInput.className = "text_pole textarea_compact";
    textInput.type = "text";

    const pickerInput = document.createElement('input');
    pickerInput.className = "dc-color-picker";
    pickerInput.type = "color";

    const pickerWrapper = document.createElement('div');
    pickerWrapper.className = "dc-color-picker-wrapper";
    pickerWrapper.appendChild(pickerInput);

    const wrapper = document.createElement('div');
    wrapper.className = "dc-color-input-combo";
    wrapper.appendChild(pickerWrapper);
    wrapper.appendChild(textInput);

    linkInputColorTextPicker(pickerInput, textInput, textboxValueProcessor, onColorChanged);
    return wrapper;
}

/**
 * 
 * @param {string} id The ID to set on the created elements.
 * @param {DropdownOptionObject[]} optionObjects 
 * @param {string=} labelText The string for the label.
 * @param {string=} description The help text for the label and contents.
 * @param {((event: Event) => void)=} onChangedCallback The 'onchange' callback to add to the dropdown.
 * @returns {HTMLDivElement} The div containing the label and dropdown.
 */
export function createDropdownWithLabel(id, optionObjects, labelText, description, onChangedCallback) {
    const dropdownLabel = document.createElement('label');
    dropdownLabel.htmlFor = id;
    dropdownLabel.innerHTML = labelText;
    if (description) {
        dropdownLabel.title = description;
        dropdownLabel.innerHTML += `<span class="margin5 fa-solid fa-circle-info opacity50p"></span>`;
    }

    const dropdown = document.createElement('select');
    dropdown.id = id;
    dropdown.name = id;
    optionObjects.forEach((optionObj) => {
        const elemOption = document.createElement('option');
        elemOption.value = optionObj.value;
        elemOption.title = optionObj.description;
        elemOption.innerHTML = optionObj.text;
        dropdown.appendChild(elemOption);
    })

    if (onChangedCallback) {
        dropdown.addEventListener('change', onChangedCallback);
    }

    const wrapper = document.createElement('div');
    wrapper.appendChild(dropdownLabel);
    wrapper.appendChild(dropdown);
    return wrapper;
}

/**
 * 
 * @param {string} id The ID to set on the created elements.
 * @param {((event: Event) => void)=} onChangedCallback The 'onchange' callback to add to the dropdown.
 * @returns {HTMLDivElement} The div containing the label and dropdown.
 */
export function createColorSourceDropdown(id, onChangedCallback) {
    const options = [
        {
            value: ColorizeSourceType.AVATAR_VIBRANT, 
            text: "Avatar Vibrant", 
            description: "Use a vibrant color dynamically calculated from the character's avatar."
        },
        {
            value: ColorizeSourceType.STATIC_COLOR, 
            text: "Static Color", 
            description: "Use a specified static color."
        },
        {
            value: ColorizeSourceType.CHAR_COLOR_OVERRIDE, 
            text: "Per-Character Only", 
            description: "Use the default quote color except for characters with a specified override color."},
    ];

    return createDropdownWithLabel(id, options, "Color Source", "The source to use for dialogue color.", onChangedCallback);
}

/**
 * @param {string} textboxValue
 * @returns {string?} The value as a hex string with a leading hash, or `null` if invalid.
 */
function getValidHexOrNull(textboxValue) {
    const trimmed = textboxValue.trim();
    return ExColor.isValidHexString(trimmed) ? ExColor.getHexWithHash(trimmed) : null;
}

/**
 * @typedef {object} ColorListEditor
 * @property {HTMLDivElement} element The editor's root element.
 * @property {(colors: string[] | undefined) => void} setColors Replaces the colors shown, without calling `onChange`.
 */

/**
 * Creates an editable list of colors (one picker + text box per color) with add/remove buttons.
 *
 * @param {object} options
 * @param {string} options.id The ID of the root element.
 * @param {(colors: string[]) => void} options.onChange Called with the full list whenever the user changes it.
 * @param {number=} options.minColors The remove button is disabled at this many colors.
 * @param {number=} options.maxColors The add button is hidden at this many colors.
 * @param {string=} options.emptyText Shown when the list is empty.
 * @returns {ColorListEditor}
 */
export function createColorListEditor({ id, onChange, minColors = 0, maxColors = 5, emptyText = "" }) {
    /** @type {string[]} */
    let colors = [];

    const element = document.createElement('div');
    element.id = id;
    element.className = "dc-color-list";

    const rows = document.createElement('div');
    rows.className = "dc-color-list-rows";

    const emptyNote = document.createElement('small');
    emptyNote.className = "dc-small-desc";
    emptyNote.textContent = emptyText;

    const addButton = document.createElement('div');
    addButton.className = "menu_button menu_button_icon dc-color-list-add";
    addButton.title = "Add a color to the end of the gradient.";
    addButton.innerHTML = `<i class="fa-solid fa-plus"></i><span>Add Color</span>`;
    addButton.addEventListener('click', () => {
        if (colors.length >= maxColors) {
            return;
        }
        // Start from the previous color rotated a bit, so the new stop is visible straight away.
        const last = colors.at(-1);
        let next = "#b45ce1";
        if (last && ExColor.isValidHexString(last)) {
            const hsl = ExColor.fromHex(last).toHsl();
            hsl.h = (hsl.h + 40 / 360) % 1;
            next = "#" + ExColor.fromHsl(hsl).toHex();
        }
        colors.push(next);
        render();
        emitChange();
    });

    element.append(rows, emptyNote, addButton);

    function emitChange() {
        onChange([...colors]);
    }

    function render() {
        rows.replaceChildren();
        colors.forEach((hex, index) => {
            const combo = createColorTextPickerCombo(getValidHexOrNull, (value) => {
                colors[index] = value;
                emitChange();
            });
            setInputColorPickerComboValue(combo, hex);
            combo.querySelector('input[type="text"]').setAttribute("aria-label", `Gradient color ${index + 1}`);

            const removeButton = document.createElement('div');
            removeButton.className = "menu_button menu_button_icon dc-color-list-remove";
            removeButton.title = "Remove this color.";
            removeButton.innerHTML = `<i class="fa-solid fa-xmark"></i>`;
            if (colors.length <= minColors) {
                removeButton.classList.add("disabled");
            }
            removeButton.addEventListener('click', () => {
                if (colors.length <= minColors) {
                    return;
                }
                colors.splice(index, 1);
                render();
                emitChange();
            });

            const row = document.createElement('div');
            row.className = "dc-color-list-row";
            row.append(combo, removeButton);
            rows.appendChild(row);
        });

        emptyNote.classList.toggle("displayNone", colors.length > 0 || !emptyText);
        addButton.classList.toggle("displayNone", colors.length >= maxColors);
    }

    render();
    return {
        element,
        setColors(newColors) {
            colors = (newColors ?? []).filter(color => ExColor.isValidHexString(color));
            render();
        },
    };
}
