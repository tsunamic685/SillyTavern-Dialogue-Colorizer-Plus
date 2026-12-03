import { PROTECTED_CLASS } from "../st/theme-layer.js";
import { MODEL_LEVELS } from "../ai/levels.js";
import { getText, MACROS, setText, TEXTS } from "../ai/texts.js";
import { Popup, POPUP_TYPE } from "../st/host.js";
import { createButton, h, uniqueId } from "./controls.js";

/** Remembered while the page is open. */
let lastLevel = "capable";
let lastKey = "main";

/**
 * Opens an editor for every text that's sent to the AI.
 *
 * @param {import("../settings/store.js").SettingsStore} store
 * @param {object=} options
 * @param {string=} options.level What to show first.
 * @param {Record<string, string>=} options.macros What macros currently stand for, if that's known.
 */
export async function openPromptEditor(store, { level, macros } = {}) {
    const ai = store.core.ai;
    if (level) {
        lastLevel = level;
    }
    const ids = { level: uniqueId(), text: uniqueId(), area: uniqueId() };
    const levelSelect = h("select", { id: ids.level, class: "text_pole" }, ...Object.entries(MODEL_LEVELS).map(([key, { label }]) => h("option", { value: key }, label)));
    const textSelect = h("select", { id: ids.text, class: "text_pole" });
    const area = h("textarea", { id: ids.area, class: "text_pole textarea_compact dc-prompt-area", rows: 12, spellcheck: false });
    const label = h("input", { type: "text", class: "text_pole", "aria-label": "Name", placeholder: "Name" });
    const status = h("span", { class: "dc-hint" });
    const note = h("small", { class: "dc-hint dc-hint-warn" });

    /** @param {string} key */
    const findOwn = (key) => ai.ownStrengths.find(({ id }) => id === key) ?? ai.ownConcerns.find(({ id }) => id === key);
    const save = () => store.saveCore();

    function fillTexts() {
        /** @type {Map<string, HTMLElement>} */
        const groups = new Map();
        const addTo = (/** @type {string} */ group, /** @type {string} */ value, /** @type {string} */ text) => {
            if (!groups.has(group)) {
                groups.set(group, h("optgroup", { label: group }));
            }
            groups.get(group)?.append(h("option", { value }, text));
        };
        for (const [key, { label: name, group }] of Object.entries(TEXTS)) {
            addTo(group, key, key in ai.texts[lastLevel] ? `${name} (edited)` : name);
        }
        ai.ownStrengths.forEach(({ id, label: name }) => addTo("How much", id, `${name} (your own)`));
        ai.ownConcerns.forEach(({ id, label: name }) => addTo("Ask it to avoid", id, `${name} (your own)`));
        textSelect.replaceChildren(...groups.values());
        if (!TEXTS[lastKey] && !findOwn(lastKey)) {
            lastKey = "main";
        }
        textSelect.value = lastKey;
    }

    function updateStatus() {
        const own = findOwn(lastKey);
        const isEdited = !own && lastKey in ai.texts[lastLevel];
        status.textContent = own ? "Your own, the same for every level." : (isEdited ? "Edited." : "Default.");
        reset.classList.toggle("displayNone", !!own);
        reset.classList.toggle("disabled", !isEdited);
        remove.classList.toggle("displayNone", !own);
        label.classList.toggle("displayNone", !own);
        note.classList.toggle("displayNone", !(lastKey === "main" && !area.value.includes("{{format}}")));
    }

    function show() {
        levelSelect.value = lastLevel;
        fillTexts();
        const own = findOwn(lastKey);
        area.value = own ? own.text : getText(ai.texts, lastLevel, lastKey);
        label.value = own?.label ?? "";
        updateStatus();
    }

    const reset = createButton("fa-rotate-left", "Reset this text", "Use the default again.", () => {
        setText(ai.texts, lastLevel, lastKey, null);
        save();
        show();
    });
    const remove = createButton("fa-trash-can", "Remove", "Remove this one.", () => {
        if (ai.strength === lastKey) {
            ai.strength = "auto";
        }
        ai.ownStrengths = ai.ownStrengths.filter(({ id }) => id !== lastKey);
        ai.ownConcerns = ai.ownConcerns.filter(({ id }) => id !== lastKey);
        delete ai.concerns[lastKey];
        save();
        show();
    });
    const addOwn = (/** @type {"ownStrengths" | "ownConcerns"} */ list, /** @type {string} */ name) => {
        const id = `own-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
        ai[list].push({ id, label: name, text: "" });
        if (list === "ownConcerns") {
            ai.concerns[id] = true;
        }
        lastKey = id;
        save();
        show();
        label.select();
    };

    levelSelect.addEventListener("change", () => {
        lastLevel = levelSelect.value;
        show();
    });
    textSelect.addEventListener("change", () => {
        lastKey = textSelect.value;
        show();
    });
    area.addEventListener("input", () => {
        const own = findOwn(lastKey);
        if (own) {
            own.text = area.value;
        }
        else {
            setText(ai.texts, lastLevel, lastKey, area.value);
        }
        updateStatus();
        save();
    });
    area.addEventListener("change", fillTexts);
    label.addEventListener("input", () => {
        const own = findOwn(lastKey);
        if (own) {
            own.label = label.value.trim() || "Unnamed";
            save();
        }
    });
    label.addEventListener("change", fillTexts);

    note.textContent = "Without {{format}}, the AI isn't told how to reply, so its reply may not be understood.";
    const macroList = h("details", { class: "dc-layer-more" }, h("summary", {}, "Macros"),
        h("div", { class: "dc-group-body" }, ...Object.entries(MACROS).map(([name, description]) => h("div", {},
            h("code", {}, `{{${name}}}`), ` ${description}`,
            ...(macros?.[name] ? [h("pre", { class: "dc-macro-value" }, macros[name].length > 600 ? `${macros[name].slice(0, 600)}…` : macros[name])] : [])))));

    const content = h("div", { class: "dc-editor" },
        h("h3", { class: "dc-editor-title" }, "Prompts"),
        h("div", { class: "dc-row" }, h("label", { for: ids.level }, "For models that are"), levelSelect),
        h("div", { class: "dc-row" }, h("label", { for: ids.text }, "Text"), textSelect),
        label, area, note,
        h("div", { class: "dc-button-row dc-prompt-actions" }, status, reset, remove,
            createButton("fa-plus", "Own “How much”", "Add a choice for how much to change.", () => addOwn("ownStrengths", "My strength")),
            createButton("fa-plus", "Own “Avoid”", "Add something the AI is asked to avoid.", () => addOwn("ownConcerns", "My concern"))),
        macroList);
    show();
    const popup = new Popup(content, POPUP_TYPE.TEXT, "", { okButton: "Done", wide: true, allowVerticalScrolling: true, leftAlign: true });
    popup.dlg.classList.add("dc-editor-popup", "dc-prompt-popup", PROTECTED_CLASS);
    await popup.show();
}
