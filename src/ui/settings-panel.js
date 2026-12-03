import { normalizeCustomFps } from "../settings/core.js";
import { MAX_KEPT_REVISIONS } from "../settings/revisions.js";
import { FPS_PRESETS, MAX_CUSTOM_FPS, MIN_CUSTOM_FPS } from "../style/constants.js";
import { createAiOptions } from "./ai-options.js";
import { openPromptEditor } from "./prompt-editor.js";
import { createButton, createCheckbox, createRange, createRow, createSelect, h, uniqueId } from "./controls.js";

const FPS_NOTES = /** @type {Record<number, string>} */ ({ 0: "Unlimited (highest GPU usage)", 10: "10 FPS (lowest GPU usage)", 15: "15 FPS (default)" });

/**
 * Creates the panel in the Extensions drawer. It only has settings of the extension itself: how characters look is
 * changed in the editor.
 *
 * @param {import("../settings/store.js").SettingsStore} store
 */
export function createSettingsPanel(store) {
    const { core } = store;
    /** @type {(() => void)[]} */
    const updates = [];
    const changed = () => {
        store.saveCore();
    };
    // The editor can change settings too.
    store.onCoreChanged(() => updates.forEach(update => update()));
    /**
     * @template {HTMLElement} T
     * @param {T} element
     * @param {() => boolean} isVisible
     */
    const when = (element, isVisible) => {
        updates.push(() => element.classList.toggle("displayNone", !isVisible()));
        return element;
    };

    // Animation frame rate
    const fpsId = uniqueId();
    const customFps = h("input", { id: fpsId, type: "number", class: "text_pole", min: String(MIN_CUSTOM_FPS), max: String(MAX_CUSTOM_FPS), step: "1", value: String(core.animation.fps) });
    customFps.addEventListener("change", () => {
        // Anything invalid goes back to the last valid value.
        if (customFps.value !== "") {
            core.animation.fps = normalizeCustomFps(customFps.value);
        }
        customFps.value = String(core.animation.fps);
        changed();
    });
    const fpsSelect = createSelect({
        label: "Frame rate",
        title: "Lower uses less GPU. Every frame makes the browser redraw SillyTavern's blurred panels, so high frame rates can be demanding, especially in Firefox.",
        options: [...FPS_PRESETS.map(fps => /** @type {[string, string]} */ ([String(fps), FPS_NOTES[fps] ?? `${fps} FPS`])), ["custom", "Custom"]],
        get: () => core.animation.customFps ? "custom" : String(core.animation.fps),
        set: (value) => {
            core.animation.customFps = value === "custom";
            // Custom starts from the selected preset; unlimited has no number, so use the highest preset.
            core.animation.fps = core.animation.customFps
                ? normalizeCustomFps(core.animation.fps || Math.max(...FPS_PRESETS))
                : Number(value);
            customFps.value = String(core.animation.fps);
            changed();
        },
    });

    const googleFonts = createCheckbox({
        label: "Load Google Fonts", title: "Without it, characters with a Google font use your theme's font.",
        get: () => core.fonts.google, set: (v) => { core.fonts.google = v; changed(); },
    });
    updates.push(googleFonts.sync);

    const themes = createCheckbox({
        label: "Show characters' themes", title: "Off shows your global theme everywhere. Also /dc-themes off.",
        get: () => core.themes.enabled, set: (v) => { core.themes.enabled = v; changed(); },
    });
    updates.push(themes.sync);

    // AI
    const aiStatus = h("span", { class: "dc-status" });
    updates.push(() => aiStatus.textContent = Object.values(core.ai.texts).some(texts => Object.keys(texts).length > 0) ? "Edited prompts" : "");
    const aiOptions = createAiOptions(store);
    updates.push(...aiOptions.map(control => control.sync));

    const content = h("div", { class: "inline-drawer-content dc-settings" },
        h("small", { class: "dc-hint" }, "To change how a character or persona looks, press ", h("i", { class: "fa-solid fa-palette" }),
            " on its card (next to Add to Favorites) or in the persona panel."),
        h("div", { class: "dc-group" },
            createCheckbox({ label: "Color messages", get: () => core.enabled, set: (v) => { core.enabled = v; changed(); } }).element),
        h("div", { class: "dc-group" },
            h("h4", {}, "Animation"),
            fpsSelect.element,
            when(createRow("Custom FPS", "Frames per second.", fpsId, customFps), () => core.animation.customFps)),
        h("div", { class: "dc-group" },
            h("h4", {}, "Readability"),
            createCheckbox({
                label: "Adjust hard-to-read colors", title: "Lightens or darkens text colors that don't stand out from your theme's chat background.",
                get: () => core.readability.enabled, set: (v) => { core.readability.enabled = v; changed(); },
            }).element,
            when(createRange({
                label: "Min. contrast", title: "4.5:1 is the WCAG standard for normal text; 3:1 is a looser minimum.",
                min: 1.5, max: 10, step: 0.5, format: v => `${v.toFixed(1)}:1`,
                get: () => core.readability.minContrast, set: (v) => { core.readability.minContrast = v; changed(); },
            }).element, () => core.readability.enabled)),
        h("div", { class: "dc-group" },
            h("h4", {}, "Fonts"),
            googleFonts.element,
            h("small", { class: "dc-hint" }, "Off by default: when it's on, Google can see your IP address. Only fonts that are used, or previewed while choosing one, are loaded.")),
        h("div", { class: "dc-group" },
            h("h4", {}, "Themes"),
            themes.element,
            h("small", { class: "dc-hint" }, "A character's theme is made in its editor, and shows in its own chat. New global themes are made with ",
                h("i", { class: "fa-solid fa-palette" }), " next to UI Theme in User Settings.")),
        h("div", { class: "dc-group" },
            h("h4", {}, "Revisions"),
            createRange({
                label: "Automatic ones", title: "How many each character keeps. Saved before something replaces a whole style. Ones you saved or kept yourself aren't counted, and are never removed.",
                min: 0, max: MAX_KEPT_REVISIONS, step: 5, format: v => v === 0 ? "off" : String(v),
                get: () => core.revisions.keep, set: (v) => { core.revisions.keep = v; changed(); },
            }).element),
        h("details", { class: "dc-group" },
            h("summary", {}, h("h4", {}, "AI"), aiStatus),
            h("div", { class: "dc-group-body" },
                createRange({
                    label: "Reply length", title: "Max tokens for a reply, including the thinking of models that think. Raise it if replies are cut off.",
                    min: 500, max: 16000, step: 500, format: String,
                    get: () => core.ai.maxTokens, set: (v) => { core.ai.maxTokens = v; changed(); },
                }).element,
                ...aiOptions.map(control => control.element),
                h("div", { class: "dc-button-row" }, createButton("fa-pen-to-square", "Edit prompts", "Edit every text that's sent to the AI.", () => openPromptEditor(store))))),
        h("small", { class: "dc-hint" }, "Slash commands: ", h("code", {}, "/dc-color"), " ", h("code", {}, "/dc-gradient"), " ", h("code", {}, "/dc-suggest"), " ", h("code", {}, "/dc-themes")),
    );
    updates.forEach(update => update());

    return h("div", { id: "xdc-extension-settings", class: "xdc-extension-settings" },
        h("div", { class: "inline-drawer" },
            h("div", { class: "inline-drawer-toggle inline-drawer-header" },
                h("b", {}, "Dialogue Colorizer"),
                h("div", { class: "inline-drawer-icon fa-solid fa-circle-chevron-down down" })),
            content));
}
