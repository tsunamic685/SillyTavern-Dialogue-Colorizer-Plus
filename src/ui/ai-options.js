import { STRUCTURED_MODES } from "../ai/levels.js";
import { createCheckbox, createSelect, h } from "./controls.js";

/** @typedef {import("./controls.js").Control} Control */

/**
 * The options of AI requests that don't belong to a model. Shown in the editor and in the extension settings.
 *
 * @param {import("../settings/store.js").SettingsStore} store
 * @returns {Control[]}
 */
export function createAiOptions(store) {
    const option = (/** @type {"webSearch" | "sendCard" | "previewFirst"} */ key, /** @type {string} */ label, /** @type {string} */ title) => createCheckbox({
        label, title, get: () => store.core.ai[key],
        set: (value) => {
            store.core.ai[key] = value;
            store.saveCore();
        },
    });
    const webSearch = option("webSearch", "Web search", "Let the AI search the web for style requests, if it can. Doesn't change the setting for chats.");
    const note = h("small", { class: "dc-hint" }, "Websites the AI reads can influence the result.");
    return [
        webSearch,
        { element: note, sync: () => note.classList.toggle("displayNone", !store.core.ai.webSearch) },
        option("sendCard", "Send the character's description", "Without it, only the name, the style, the theme and your request are sent."),
        createSelect({
            label: "Structured output", title: "Makes models keep to the format, where the model and provider support it. Costs more tokens with some providers.",
            options: /** @type {[string, string][]} */ (Object.entries(STRUCTURED_MODES)), get: () => store.core.ai.structured,
            set: (value) => {
                store.core.ai.structured = value;
                store.saveCore();
            },
        }),
        option("previewFirst", "Preview every request", "Shows what will be sent before it's sent."),
    ];
}
