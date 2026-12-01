import { canAddLayer, createLayer, MAX_LAYERS } from "../style/layers.js";
import { DIALOGUE_COLOR_STOP } from "../style/stops.js";
import { createButton, createCheckbox, createColorInput, createRange, createRow, createSelect, h, uniqueId } from "./controls.js";

/**
 * @typedef {import("../style/layers.js").Layer} Layer
 * @typedef {import("../style/layers.js").LayerDefinition} LayerDefinition
 * @typedef {import("./controls.js").Control} Control
 */

/** Custom colors start from this when the color was the character's. */
const FALLBACK_COLOR = "#ffffff";

/**
 * A list of stacked layers that can be added, removed, reordered, turned off and changed.
 *
 * @param {object} options
 * @param {string} options.noun What a layer is called, e.g. "effect".
 * @param {Record<string, LayerDefinition>} options.definitions
 * @param {() => Layer[]} options.get
 * @param {(update: (layers: Layer[]) => void) => void} options.change Changes the layers in place.
 * @param {string=} options.dialogueLabel What the character's own color is called.
 * @param {(key: string) => boolean=} options.isParamHidden Parameters that currently don't apply.
 * @param {(layer: Layer) => string?} options.getWarning Why a layer currently does nothing, or `null`.
 * @returns {Control}
 */
export function createLayerList({ noun, definitions, get, change, getWarning, dialogueLabel = "Dialogue color", isParamHidden = () => false }) {
    const list = h("div", { class: "dc-layers" });
    const empty = h("small", { class: "dc-hint" }, `No ${noun}s yet. Add as many as you like (up to ${MAX_LAYERS}); they're stacked in this order.`);
    const addSelect = h("select", { class: "text_pole dc-layer-add", "aria-label": `Add ${noun}` });
    const element = h("div", { class: "dc-group-body" }, list, empty, addSelect);

    /** @type {Control[]} */
    let controls = [];
    /** The layers the controls were made for. Null until first shown. @type {string?} */
    let shownTypes = null;

    addSelect.addEventListener("change", () => {
        const type = addSelect.value;
        if (type) {
            change(layers => layers.push(createLayer(definitions, type)));
            list.querySelector(".dc-layer:last-child")?.scrollIntoView({ block: "nearest" });
        }
    });

    function sync() {
        const layers = get();
        // Controls are only rebuilt when they have to be, so sliders aren't replaced while they're dragged.
        const types = JSON.stringify(layers.map(layer => layer.type));
        if (types !== shownTypes) {
            shownTypes = types;
            controls = [];
            list.replaceChildren(...layers.map((layer, i) => createLayerElement(layer.type, i, layers.length)));
        }
        controls.forEach(control => control.sync());
        empty.classList.toggle("displayNone", layers.length > 0);

        const addable = Object.keys(definitions).filter(type => canAddLayer(definitions, layers, type));
        addSelect.replaceChildren(
            h("option", { value: "" }, layers.length >= MAX_LAYERS ? `At most ${MAX_LAYERS} ${noun}s` : `Add ${noun}…`),
            ...addable.map(type => h("option", { value: type, title: definitions[type].description }, describe(type))));
        addSelect.value = "";
        addSelect.disabled = addable.length === 0;
    }

    /** @param {string} type */
    function describe(type) {
        const { label, description, heavy } = definitions[type];
        return `${label}: ${description}${heavy ? " Uses more GPU." : ""}`;
    }

    /**
     * @param {string} type
     * @param {number} index
     * @param {number} count
     */
    function createLayerElement(type, index, count) {
        const definition = definitions[type];
        /** @param {Control} control */
        const add = (control) => {
            controls.push(control);
            return control.element;
        };
        const setValue = (/** @type {string} */ key, /** @type {any} */ value) => change(layers => layers[index][key] = value);
        /** @param {number} offset */
        const move = (offset) => change(layers => layers.splice(index + offset, 0, ...layers.splice(index, 1)));

        const up = createButton("fa-chevron-up", "", `Move ${definition.label} up`, () => index > 0 && move(-1));
        const down = createButton("fa-chevron-down", "", `Move ${definition.label} down`, () => index < count - 1 && move(1));
        up.classList.toggle("disabled", index === 0);
        down.classList.toggle("disabled", index === count - 1);
        const remove = createButton("fa-trash-can", "", `Remove ${definition.label}`, () => change(layers => layers.splice(index, 1)));

        const warning = h("small", { class: "dc-hint dc-hint-warn" });
        const params = Object.entries(definition.params).map(([key, param]) => {
            const element = createParam(param, () => get()[index]?.[key] ?? param.default, value => setValue(key, value), add, dialogueLabel, definition.label);
            add({ element, sync: () => element.classList.toggle("displayNone", isParamHidden(key)) });
            return { element, advanced: !!param.advanced };
        });
        const advanced = params.filter(param => param.advanced).map(param => param.element);
        const layerElement = h("div", { class: "dc-layer" },
            h("div", { class: "dc-layer-header" },
                add(createCheckbox({ label: definition.label, title: definition.description, get: () => get()[index]?.enabled ?? true, set: value => setValue("enabled", value) })),
                definition.heavy ? h("span", { class: "dc-badge dc-badge-muted", title: "Uses more GPU than other effects." }, "GPU") : null,
                h("div", { class: "dc-button-row dc-layer-buttons" }, up, down, remove)),
            warning,
            ...params.filter(param => !param.advanced).map(param => param.element),
            advanced.length > 0
                ? h("details", { class: "dc-layer-more" }, h("summary", {}, "More options"), h("div", { class: "dc-group-body" }, ...advanced))
                : null);
        add({
            element: layerElement,
            sync: () => {
                const layer = get()[index];
                layerElement.classList.toggle("dc-layer-off", !layer.enabled);
                const text = layer.enabled ? getWarning(layer) : null;
                warning.textContent = text ?? "";
                warning.classList.toggle("displayNone", !text);
            },
        });
        return layerElement;
    }

    return { element, sync };
}

/**
 * @param {import("../style/layers.js").LayerParam} param
 * @param {() => any} get
 * @param {(value: any) => void} set
 * @param {(control: Control) => HTMLElement} add
 * @param {string} dialogueLabel
 * @param {string} layerLabel
 * @returns {HTMLElement}
 */
function createParam(param, get, set, add, dialogueLabel, layerLabel) {
    switch (param.kind) {
        case "number":
            return add(createRange({ ...param, get, set, format: value => `${value}${param.unit}` }));
        case "option":
            return add(createSelect({ ...param, get, set }));
        case "boolean":
            return add(createCheckbox({ ...param, get, set }));
        default: {
            const id = uniqueId();
            const select = h("select", { id, class: "text_pole" },
                h("option", { value: DIALOGUE_COLOR_STOP }, dialogueLabel), h("option", { value: "custom" }, "Custom"));
            const input = createColorInput({ label: `${layerLabel} color`, onChange: set });
            select.addEventListener("change", () => set(
                select.value === DIALOGUE_COLOR_STOP ? DIALOGUE_COLOR_STOP : (param.default === DIALOGUE_COLOR_STOP ? FALLBACK_COLOR : param.default)));
            return add({
                element: createRow(param.label, "", id, h("div", { class: "dc-layer-color" }, select, input.element)),
                sync: () => {
                    const isDialogue = get() === DIALOGUE_COLOR_STOP;
                    select.value = isDialogue ? DIALOGUE_COLOR_STOP : "custom";
                    input.element.classList.toggle("displayNone", isDialogue);
                    if (!isDialogue) {
                        input.set(get());
                    }
                },
            });
        }
    }
}
