import { normalizeHex } from "../style/stops.js";

/**
 * @template {keyof HTMLElementTagNameMap} K
 * @param {K} tag
 * @param {Record<string, any>=} props Element properties; `class`, `data-*`, `aria-*` and `role` become attributes.
 * @param {...(Node | string | null)} children
 * @returns {HTMLElementTagNameMap[K]}
 */
export function h(tag, props = {}, ...children) {
    const element = document.createElement(tag);
    for (const [key, value] of Object.entries(props)) {
        if (key === "class") {
            element.className = value;
        }
        else if (key === "role" || key === "for" || key === "list" || key.includes("-")) {
            element.setAttribute(key, value);
        }
        else {
            element[key] = value;
        }
    }
    element.append(...children.filter(child => child !== null));
    return element;
}

/**
 * @param {string} icon Font Awesome icon class.
 * @param {string} text Empty for icon-only buttons.
 * @param {string} title
 * @param {() => void} onClick
 */
export function createButton(icon, text, title, onClick) {
    const button = h("div", { class: "menu_button menu_button_icon", title, tabIndex: 0, role: "button" },
        h("i", { class: `fa-solid ${icon}` }), text ? h("span", {}, text) : null);
    if (!text) {
        button.classList.add("dc-icon-button");
        button.setAttribute("aria-label", title);
    }
    button.addEventListener("click", onClick);
    return button;
}

/**
 * A button that does something only while it's held down, by pointer or by Space or Enter.
 *
 * @param {string} icon Font Awesome icon class.
 * @param {string} text
 * @param {string} title
 * @param {(held: boolean) => void} onChange
 */
export function createHoldButton(icon, text, title, onChange) {
    const button = createButton(icon, text, title, () => { });
    let held = false;
    const set = (/** @type {boolean} */ value) => {
        if (held !== value) {
            held = value;
            button.classList.toggle("dc-held", held);
            onChange(held);
        }
    };
    button.addEventListener("pointerdown", (event) => {
        event.preventDefault();
        button.setPointerCapture(event.pointerId);
        set(true);
    });
    for (const type of ["pointerup", "pointercancel", "lostpointercapture", "blur"]) {
        button.addEventListener(type, () => set(false));
    }
    button.addEventListener("keydown", (event) => {
        if ((event.key === " " || event.key === "Enter") && !event.repeat) {
            event.preventDefault();
            set(true);
        }
    });
    button.addEventListener("keyup", (event) => {
        if (event.key === " " || event.key === "Enter") {
            set(false);
        }
    });
    // A long press on a phone would open a menu instead.
    button.addEventListener("contextmenu", event => event.preventDefault());
    return button;
}

/**
 * Marks a button that undoes mistakes, so it stays readable whatever the theme's colors are.
 *
 * @template {HTMLElement} T
 * @param {T} button
 * @returns {T}
 */
export function markSafe(button) {
    button.classList.add("dc-safe-button");
    return button;
}

let nextId = 0;
/** @returns {string} A unique element id. */
export function uniqueId() {
    return `xdc-ctl-${++nextId}`;
}

/**
 * A control bound to a value. `sync` updates what's shown after the value was changed elsewhere.
 *
 * @typedef {object} Control
 * @property {HTMLElement} element
 * @property {() => void} sync
 */

/**
 * @param {string} labelText
 * @param {string} title
 * @param {string} inputId
 * @param {...Node} content
 */
export function createRow(labelText, title, inputId, ...content) {
    return h("div", { class: "dc-row", title }, h("label", { for: inputId }, labelText), ...content);
}

/**
 * @param {object} options
 * @param {string} options.label
 * @param {string=} options.title
 * @param {number} options.min
 * @param {number} options.max
 * @param {number} options.step
 * @param {(value: number) => string} options.format
 * @param {() => number} options.get
 * @param {(value: number) => void} options.set
 * @returns {Control}
 */
export function createRange({ label, title = "", min, max, step, format, get, set }) {
    const id = uniqueId();
    const input = h("input", { id, type: "range", min: String(min), max: String(max), step: String(step) });
    const display = h("span", { class: "dc-range-value" });
    const sync = () => {
        input.value = String(get());
        display.textContent = format(get());
    };
    input.addEventListener("input", () => {
        set(Number(input.value));
        display.textContent = format(get());
    });
    sync();
    return { element: createRow(label, title, id, h("div", { class: "dc-range-row" }, input, display)), sync };
}

/**
 * @param {object} options
 * @param {string} options.label
 * @param {string=} options.title
 * @param {[string, string][]} options.options value/text pairs
 * @param {() => string} options.get
 * @param {(value: string) => void} options.set
 * @returns {Control}
 */
export function createSelect({ label, title = "", options, get, set }) {
    const id = uniqueId();
    const select = h("select", { id, class: "text_pole" }, ...options.map(([value, text]) => h("option", { value }, text)));
    const sync = () => { select.value = get(); };
    select.addEventListener("change", () => set(select.value));
    sync();
    return { element: createRow(label, title, id, select), sync };
}

/**
 * @param {object} options
 * @param {string} options.label
 * @param {string=} options.title
 * @param {() => boolean} options.get
 * @param {(value: boolean) => void} options.set
 * @param {boolean=} options.chip Show as a toggle chip.
 * @returns {Control}
 */
export function createCheckbox({ label, title = "", get, set, chip = false }) {
    const input = h("input", { type: "checkbox" });
    const sync = () => { input.checked = get(); };
    input.addEventListener("change", () => set(input.checked));
    sync();
    return { element: h("label", { class: chip ? "dc-chip" : "checkbox_label", title }, input, h("span", {}, label)), sync };
}

/**
 * What a color field does, by its element. So that colors can be put into one from elsewhere.
 *
 * @type {WeakMap<Element, { label: string, pick: (hex: string) => void }>}
 */
export const colorFields = new WeakMap();

/**
 * A color picker with a text box for the hex value.
 *
 * @param {object} options
 * @param {string} options.label For screen readers.
 * @param {string=} options.id Id of the text box.
 * @param {(hex: string) => void} options.onChange Receives `#rrggbb`.
 * @returns {{ element: HTMLElement, set: (hex: string) => void }} `set` doesn't call `onChange`.
 */
export function createColorInput({ label, id = uniqueId(), onChange }) {
    const picker = h("input", { type: "color", class: "dc-color-picker", "aria-label": `${label} picker` });
    const text = h("input", { id, type: "text", class: "text_pole textarea_compact", "aria-label": label, spellcheck: false });
    let current = "#000000";

    /** @param {string} hex */
    const set = (hex) => {
        current = normalizeHex(hex) ?? current;
        text.value = current;
        picker.value = current;
    };
    // 'input' fires while the color dialog is open, so changes show live.
    picker.addEventListener("input", () => {
        set(picker.value);
        onChange(current);
    });
    text.addEventListener("keydown", (event) => {
        if (event.key === "Enter") {
            event.preventDefault();
            text.blur();
        }
    });
    text.addEventListener("focusout", () => {
        const hex = normalizeHex(text.value);
        // Anything invalid goes back to the last valid color; just focusing and leaving isn't a change.
        const changed = hex !== null && hex !== current;
        set(hex ?? current);
        if (changed) {
            onChange(current);
        }
    });
    const element = h("div", { class: "dc-color-input-combo" }, h("div", { class: "dc-color-picker-wrapper" }, picker), text);
    colorFields.set(element, {
        label,
        pick: (hex) => {
            set(hex);
            onChange(current);
        },
    });
    return { element, set };
}
