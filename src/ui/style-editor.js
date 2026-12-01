import { ColorSource, FontSource, GradientSource, GradientType, MAX_GRADIENT_COLORS, MIN_GRADIENT_COLORS } from "../style/constants.js";
import { ANIMATIONS, BUBBLE_ANIMATIONS, BUBBLE_EFFECTS, EFFECTS } from "../style/layers.js";
import { createDefaultBubble, createDefaultStyle, toFontFamily, isDefaultStyle, stylesEqual } from "../style/schema.js";
import { createSeparateBubble, getBubblePalette, resolveDialogueColor, resolveGradientStops } from "../style/resolve.js";
import { evenlySpacedStops, DIALOGUE_COLOR_STOP } from "../style/stops.js";
import { ExColor } from "../lib/ExColor.js";
import { DEFAULT_COLOR_HEX } from "../style/constants.js";
import { Popup, POPUP_RESULT, POPUP_TYPE } from "../st/host.js";
import { getCharacterInfo } from "../st/character-info.js";
import { getAvatarPalette } from "../st/palettes.js";
import { STCharacter } from "../st/STCharacter.js";
import { colorFields, createButton, createCheckbox, createColorInput, createRange, createRow, createSelect, h, uniqueId } from "./controls.js";
import { COMMON_FONTS, guessFallback } from "../fonts/fallbacks.js";
import { createFontPicker } from "./font-picker.js";
import { createGradientEditor } from "./gradient-editor.js";
import { createLayerList } from "./layer-list.js";
import { createReference } from "./reference.js";

/**
 * @typedef {import("../style/schema.js").CharacterStyle} CharacterStyle
 * @typedef {import("../ai/suggest.js").ColorSuggestion} ColorSuggestion
 * @typedef {import("./controls.js").Control} Control
 */

/**
 * What the editor needs from the rest of the extension.
 *
 * @typedef {object} EditorServices
 * @property {import("../settings/store.js").SettingsStore} store
 * @property {import("../st/stylesheets.js").StyleSheets} styleSheets
 * @property {import("../st/font-loader.js").FontLoader} fontLoader
 * @property {(stChar: STCharacter) => Promise<ColorSuggestion>} suggestColors
 * @property {(message: string, type: "error" | "warning" | "success" | "info") => void} notify
 */

/** The tab to show next time, so switching between characters keeps your place. */
let lastTab = "color";
/** @type {StyleEditor?} */
let openEditor = null;

/**
 * Uses an AI suggestion as a style's dialogue color and gradient. Whether the gradient is used isn't changed.
 *
 * @param {CharacterStyle} style
 * @param {{ dialogue: string, gradient: string[] }} suggestion
 */
export function applySuggestion(style, suggestion) {
    style.color = { source: ColorSource.CUSTOM, custom: suggestion.dialogue };
    if (suggestion.gradient.length > 0) {
        style.gradient.source = GradientSource.CUSTOM;
        style.gradient.stops = evenlySpacedStops([DIALOGUE_COLOR_STOP, ...suggestion.gradient]);
    }
}

/**
 * Opens the editor for a character or persona. Changes apply as they're made.
 *
 * @param {STCharacter} stChar
 * @param {EditorServices} services
 */
export async function openStyleEditor(stChar, services) {
    if (openEditor) {
        return;
    }
    openEditor = new StyleEditor(stChar, services);
    try {
        await openEditor.show();
    }
    finally {
        openEditor = null;
    }
}

/** Shows the edited character's current avatar colors, e.g. after its avatar was replaced. */
export function refreshOpenEditor() {
    openEditor?.refresh();
}

/**
 * The controls that text and bubbles each have.
 *
 * @typedef {object} PartControls
 * @property {{ element: HTMLElement, set: (hex: string) => void }} colorInput
 * @property {string} colorInputId
 * @property {HTMLElement} avatarSwatch
 * @property {import("./gradient-editor.js").GradientEditor} gradientEditor
 */

class StyleEditor {
    #stChar;
    #services;
    /** @type {CharacterStyle} */
    #style;
    /** What it looked like when the editor opened. @type {CharacterStyle} */
    #initial;
    /** @type {Control[]} */
    #controls = [];
    /** @type {[HTMLElement, () => boolean][]} */
    #conditions = [];
    #refreshVersion = 0;
    #closed = false;

    /** Which part the tabs change, if bubbles are separate. @type {"text" | "bubbles"} */
    #part = "text";
    /** @type {{ text: PartControls, bubbles: PartControls }} */
    #parts;
    #badge = h("span", { class: "dc-badge" });
    #previewMessage;
    #undoButton;
    #resetButton;
    #reference;
    /** The color field that was used last. @type {Element?} */
    #colorField = null;
    #aiResult = h("div", { class: "dc-ai-result" });
    #aiBusy = false;

    /**
     * @param {STCharacter} stChar
     * @param {EditorServices} services
     */
    constructor(stChar, services) {
        this.#stChar = stChar;
        this.#services = services;
        this.#style = services.store.getStyle(stChar);
        this.#initial = structuredClone(this.#style);
        this.#aiResult.hidden = true;

        this.#parts = {
            text: this.#createPartControls(style => style, "Dialogue color"),
            bubbles: this.#createPartControls(style => style.bubble, "Bubble color"),
        };
        this.#previewMessage = this.#createPreview();
        this.#reference = createReference({
            stChar, getTarget: () => this.#getColorField()?.label ?? (this.#part === "bubbles" ? "Bubble color" : "Dialogue color"),
            onPick: hex => this.#pickColor(hex),
        });
        this.#undoButton = createButton("fa-rotate-left", "Undo changes", "Go back to how it was when you opened the editor.", () => this.#replace(this.#initial));
        this.#resetButton = createButton("fa-eraser", "Reset", "Reset everything to the default: the avatar's color on dialogue, and nothing else. Asks first.", () => this.#reset());
    }

    /**
     * @param {(style: CharacterStyle) => { color: CharacterStyle["color"], gradient: { source: string, stops: any } }} getPart
     * @param {string} label
     * @returns {PartControls}
     */
    #createPartControls(getPart, label) {
        const colorInputId = uniqueId();
        return {
            colorInputId,
            colorInput: createColorInput({ label, id: colorInputId, onChange: (hex) => this.#change(style => getPart(style).color.custom = hex) }),
            avatarSwatch: h("span", { class: "dc-swatch" }),
            gradientEditor: createGradientEditor({
                id: uniqueId(),
                dialogueLabel: label,
                onChange: (stops) => this.#change(style => {
                    // Editing automatic colors makes them this character's own.
                    Object.assign(getPart(style).gradient, { source: GradientSource.CUSTOM, stops });
                }),
            }),
        };
    }

    async show() {
        const { store, styleSheets } = this.#services;
        const stopListening = store.onStyleChanged(({ character, origin }) => {
            if (character.uid === this.#stChar.uid && origin !== this) {
                this.#style = store.getStyle(this.#stChar);
                this.refresh();
            }
        });
        styleSheets.editedCharacter = this.#stChar;
        styleSheets.schedule(this.#stChar.type, 0);

        try {
            const popup = new Popup(this.#createContent(), POPUP_TYPE.TEXT, "", {
                okButton: "Done", wide: true, large: false, allowVerticalScrolling: true, leftAlign: true,
            });
            popup.dlg.classList.add("dc-editor-popup");
            this.refresh();
            await popup.show();
        }
        finally {
            this.#closed = true;
            this.#reference.destroy();
            stopListening();
            styleSheets.editedCharacter = null;
        }
    }

    //#region State

    /** @param {(style: CharacterStyle) => void} update */
    #change(update) {
        if (this.#closed) {
            return;
        }
        update(this.#style);
        this.#services.store.setStyle(this.#stChar, this.#style, this);
        this.refresh();
    }

    /** @param {CharacterStyle} style */
    #replace(style) {
        this.#style = structuredClone(style);
        this.#change(() => { });
    }

    async #reset() {
        const name = getCharacterInfo(this.#stChar).name || this.#stChar.avatarName;
        const text = h("div", {},
            h("p", {}, "All work on ", h("b", {}, name), "'s style will be reset to the default: colors, gradients, animations and effects, of both text and bubbles."),
            h("p", {}, h("b", {}, "Changes made since you opened the editor can't be brought back."), " Until you close it, Undo changes still goes back to how it was when you opened it."));
        const popup = new Popup(h("div", {}, h("h3", {}, "Reset everything?"), text), POPUP_TYPE.CONFIRM, "", {
            okButton: "Reset everything", cancelButton: "Cancel", defaultResult: POPUP_RESULT.CANCELLED,
        });
        popup.dlg.classList.add("dc-reset-popup");
        if (await popup.show() === POPUP_RESULT.AFFIRMATIVE) {
            this.#part = "text";
            this.#replace(createDefaultStyle());
        }
    }

    refresh() {
        if (!this.#hasParts()) {
            this.#part = "text";
        }
        for (const control of this.#controls) {
            control.sync();
        }
        this.#updateVisibility();
        this.#reference.refresh();
        this.#parts.text.colorInput.set(this.#style.color.custom);
        this.#parts.bubbles.colorInput.set(this.#style.bubble.color.custom);

        const isDefault = isDefaultStyle(this.#style);
        this.#badge.textContent = isDefault ? "Default" : "Customized";
        this.#badge.classList.toggle("dc-badge-muted", isDefault);
        this.#resetButton.classList.toggle("disabled", isDefault);
        this.#undoButton.classList.toggle("disabled", stylesEqual(this.#style, this.#initial));
        this.#previewMessage.classList.toggle("xdc-preview-bubble", this.#style.targets.bubbles);
        this.#refreshAutomaticColors();
    }

    #updateVisibility() {
        for (const [element, isVisible] of this.#conditions) {
            element.classList.toggle("displayNone", !isVisible());
        }
    }

    /** Whether text and bubbles are customized separately. */
    #hasParts() {
        return this.#style.targets.bubbles && this.#style.bubble.separate;
    }

    /** Shows the colors that come from the avatar or are calculated. */
    async #refreshAutomaticColors() {
        const version = ++this.#refreshVersion;
        const style = structuredClone(this.#style);
        const getPalette = () => getAvatarPalette(this.#stChar);
        const bubblePalette = getBubblePalette(style, getPalette);

        const resolvePart = async (/** @type {CharacterStyle | import("../style/schema.js").BubbleStyle} */ part, /** @type {() => Promise<import("../style/resolve.js").AvatarPalette>} */ palette) => {
            const color = await resolveDialogueColor(part, palette) ?? ExColor.fromHex(DEFAULT_COLOR_HEX);
            return { color, primary: (await palette()).primary, stops: await resolveGradientStops(part, color, palette) };
        };
        const resolved = { text: await resolvePart(style, getPalette), bubbles: await resolvePart(style.bubble, bubblePalette) };
        if (version !== this.#refreshVersion) {
            return;
        }
        for (const part of /** @type {const} */ (["text", "bubbles"])) {
            const { color, primary, stops } = resolved[part];
            const { avatarSwatch, gradientEditor } = this.#parts[part];
            avatarSwatch.style.backgroundColor = `#${primary.toHex()}`;
            avatarSwatch.title = `#${primary.toHex()}`;
            gradientEditor.setDialogueColor(`#${color.toHex()}`);
            gradientEditor.setBanded((part === "text" ? style : style.bubble).gradient.banded);
            gradientEditor.setStops(stops);
        }
    }

    //#endregion State

    //#region Content

    /**
     * @template {Control} T
     * @param {T} control
     */
    #add(control) {
        this.#controls.push(control);
        return control.element;
    }

    /**
     * Only shows an element while a condition is true.
     *
     * @template {HTMLElement} T
     * @param {T} element
     * @param {() => boolean} isVisible
     */
    #when(element, isVisible) {
        this.#conditions.push([element, isVisible]);
        return element;
    }

    /** @param {...(Node | string)} content */
    #hint(...content) {
        return h("small", { class: "dc-hint" }, ...content);
    }

    /** @param {...(Node | string)} content */
    #warning(...content) {
        return h("small", { class: "dc-hint dc-hint-warn" }, ...content);
    }

    #createPreview() {
        // Styled by the real style sheets, using the same rules as chat messages.
        return h("div", { class: "xdc-preview-mes", "xdc-author_uid": this.#stChar.uid },
            h("div", { class: "xdc-preview-name" }, getCharacterInfo(this.#stChar).name || this.#stChar.avatarName),
            h("div", { class: "xdc-preview-text" },
                h("q", {}, "“Did you hear that? Something's moving out there.”"), " ",
                h("em", {}, "A floorboard creaks near the door."), " ",
                h("q", {}, "“Stay behind me, and keep the lantern low.”")));
    }

    #createContent() {
        const tabs = /** @type {[string, string, string, HTMLElement][]} */ ([
            ["color", "fa-droplet", "Color", this.#createColorTab()],
            ["font", "fa-font", "Font", this.#createFontTab()],
            ["gradient", "fa-fill-drip", "Gradient", this.#createGradientTab()],
            ["animation", "fa-film", "Animation", this.#createAnimationTab()],
            ["effects", "fa-star", "Effects", this.#createEffectsTab()],
            ["ai", "fa-wand-magic-sparkles", "AI", this.#createAiTab()],
        ]);
        const tabList = h("div", { class: "dc-tabs", role: "tablist" });
        /** @type {Map<string, HTMLElement>} */
        const buttons = new Map();
        const select = (/** @type {string} */ selected) => {
            lastTab = selected;
            for (const [id, , , panel] of tabs) {
                const button = /** @type {HTMLElement} */ (buttons.get(id));
                button.setAttribute("aria-selected", String(id === selected));
                button.tabIndex = id === selected ? 0 : -1;
                panel.hidden = id !== selected;
            }
            this.#updateVisibility();
            this.#reference.refresh();
        };
        for (const [id, icon, text, panel] of tabs) {
            const buttonId = uniqueId();
            panel.id = uniqueId();
            panel.setAttribute("role", "tabpanel");
            panel.setAttribute("aria-labelledby", buttonId);
            const button = h("button", { id: buttonId, type: "button", class: "dc-tab", role: "tab", "aria-controls": panel.id },
                h("i", { class: `fa-solid ${icon}` }), h("span", {}, text));
            button.addEventListener("click", () => select(id));
            buttons.set(id, button);
            tabList.append(button);
        }
        tabList.addEventListener("keydown", (event) => {
            const ids = tabs.map(([id]) => id);
            const offset = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
            if (offset) {
                event.preventDefault();
                const next = ids[(ids.indexOf(lastTab) + offset + ids.length) % ids.length];
                select(next);
                buttons.get(next)?.focus();
            }
        });
        select(buttons.has(lastTab) ? lastTab : "color");

        const avatar = this.#stChar.getAvatarImageThumbnail();
        avatar.className = "dc-editor-avatar";
        avatar.alt = "";
        const name = getCharacterInfo(this.#stChar).name || this.#stChar.avatarName;
        const editor = h("div", { class: "dc-editor" },
            h("div", { class: "dc-editor-header" },
                avatar, h("h3", { class: "dc-editor-title" }, name), this.#badge,
                h("div", { class: "dc-button-row dc-editor-actions" }, this.#createCopySelect(), this.#reference.button, this.#undoButton, this.#resetButton)),
            h("div", { class: "dc-preview" }, this.#previewMessage, this.#reference.panel),
            tabList,
            this.#when(this.#createPartSwitch(), () => this.#hasParts() && lastTab !== "ai" && lastTab !== "font"),
            ...tabs.map(([, , , panel]) => panel));
        editor.addEventListener("focusin", (event) => {
            const field = event.target instanceof Element && event.target.closest(".dc-color-input-combo");
            if (field) {
                this.#colorField = field;
                this.#reference.refresh();
            }
        });
        return editor;
    }

    #createPartSwitch() {
        const create = (/** @type {"text" | "bubbles"} */ part, /** @type {string} */ icon, /** @type {string} */ label) => {
            const button = h("button", { type: "button", class: "dc-part" }, h("i", { class: `fa-solid ${icon}` }), h("span", {}, label));
            button.addEventListener("click", () => {
                this.#part = part;
                this.refresh();
            });
            this.#controls.push({ element: button, sync: () => button.setAttribute("aria-pressed", String(this.#part === part)) });
            return button;
        };
        return h("div", { class: "dc-parts", role: "group", "aria-label": "Part to customize" },
            create("text", "fa-font", "Text"), create("bubbles", "fa-comment", "Bubbles"));
    }

    /**
     * The contents of a tab, for each part.
     *
     * @param {Node[]} text
     * @param {Node[]} bubbles
     */
    #partPanel(text, bubbles) {
        return this.#panel(
            this.#when(h("div", { class: "dc-group-body" }, ...text), () => this.#part === "text"),
            this.#when(h("div", { class: "dc-group-body" }, ...bubbles), () => this.#part === "bubbles"));
    }

    /** Without global settings, this is how a look is reused. */
    #createCopySelect() {
        const { store } = this.#services;
        const options = store.listStyled()
            .map(({ type, avatarName }) => STCharacter.tryFromAvatar(type, avatarName))
            .filter(char => char !== null && char.uid !== this.#stChar.uid)
            .map(char => ({ char, name: getCharacterInfo(char).name || char.avatarName }))
            .sort((a, b) => a.name.localeCompare(b.name));
        const select = h("select", { class: "text_pole dc-copy-select", title: "Copy the whole style of another character or persona.", "aria-label": "Copy style from" },
            h("option", { value: "" }, "Copy from…"),
            ...options.map(({ char, name }, i) => h("option", { value: String(i) }, char.type === "persona" ? `${name} (persona)` : name)));
        select.disabled = options.length === 0;
        select.addEventListener("change", () => {
            const option = options[Number(select.value)];
            if (select.value !== "" && option) {
                this.#replace(store.getStyle(option.char));
            }
            select.value = "";
        });
        return select;
    }

    /**
     * @param {(style: CharacterStyle) => any} get
     * @param {(style: CharacterStyle, value: any) => void} set
     */
    #bind(get, set) {
        return {
            get: () => get(this.#style),
            set: (/** @type {any} */ value) => this.#change(style => set(style, value)),
        };
    }

    /** @param {...Node} content */
    #panel(...content) {
        return h("div", { class: "dc-tab-panel" }, ...content);
    }

    #createColorTab() {
        const { text, bubbles } = this.#parts;
        const target = (/** @type {keyof CharacterStyle["targets"]} */ key, /** @type {string} */ label, /** @type {string} */ title) =>
            this.#add(createCheckbox({ label, title, chip: true, ...this.#bind(s => s.targets[key], (s, v) => s.targets[key] = v) }));
        const separateCheckbox = () => this.#add(createCheckbox({
            label: "Customize bubbles separately", title: "Bubbles get their own colors, gradient, animations and effects, independent of the text.",
            get: () => this.#style.bubble.separate, set: (value) => this.#setSeparate(value),
        }));
        const lightness = () => this.#add(createRange({
            label: "Bubble lightness", title: "0% is black, 100% is white.",
            min: 0, max: 1, step: 0.01, format: v => `${Math.round(v * 100)}%`, ...this.#bind(s => s.bubbleLightness, (s, v) => s.bubbleLightness = v),
        }));
        const bubbleStyleWarning = () => this.#when(this.#warning("Bubbles only show in chats with the ", h("b", {}, "Bubbles"), " chat style (User Settings → Chat Style)."),
            () => this.#style.targets.bubbles && !document.body.classList.contains("bubblechat"));
        const usesBubbleLightness = () => this.#style.bubble.color.source === ColorSource.AVATAR
            || (this.#style.bubble.gradient.enabled && this.#style.bubble.gradient.source === GradientSource.AVATAR);

        return this.#partPanel([
            this.#add(createSelect({
                label: "Color", title: "Where the dialogue color comes from.",
                options: [[ColorSource.AVATAR, "From avatar"], [ColorSource.CUSTOM, "Custom color"], [ColorSource.NONE, "Theme colors (off)"]],
                get: () => this.#style.color.source,
                set: (value) => this.#changeColorSource(value),
            })),
            this.#when(createRow("Avatar color", "The color picked from the avatar.", "", text.avatarSwatch), () => this.#style.color.source === ColorSource.AVATAR),
            this.#when(createRow("Custom color", "", text.colorInputId, text.colorInput.element), () => this.#style.color.source === ColorSource.CUSTOM),
            this.#when(this.#warning("This character isn't colored, so nothing else here has an effect."), () => this.#style.color.source === ColorSource.NONE && !this.#hasParts()),
            this.#when(this.#warning("The text isn't colored, so nothing else here has an effect. Bubbles still do."), () => this.#style.color.source === ColorSource.NONE && this.#hasParts()),
            h("div", { class: "dc-row" }, h("label", {}, "Apply to"), h("div", { class: "dc-chips" },
                target("dialogue", "Dialogue", "Text in quotation marks."),
                target("names", "Name", "The name above each message."),
                target("narration", "Narration", "Tints italic text outside quotes with a faded version of the character's color."),
                target("bubbles", "Bubbles", "Message backgrounds. Only works with the 'Bubbles' chat style."))),
            this.#when(this.#add(createRange({
                label: "Narration tint", title: "How much of the character's color is mixed into narration. 0% keeps your theme's italics color.",
                min: 0, max: 100, step: 5, format: v => `${v}%`, ...this.#bind(s => s.narrationStrength, (s, v) => s.narrationStrength = v),
            })), () => this.#style.targets.narration),
            this.#when(lightness(), () => this.#style.targets.bubbles && !this.#style.bubble.separate),
            this.#when(separateCheckbox(), () => this.#style.targets.bubbles),
            bubbleStyleWarning(),
        ], [
            this.#add(createSelect({
                label: "Color", title: "Where the bubble color comes from.",
                options: [[ColorSource.AVATAR, "From avatar"], [ColorSource.CUSTOM, "Custom color"]],
                ...this.#bind(s => s.bubble.color.source, (s, v) => s.bubble.color.source = v),
            })),
            this.#when(createRow("Avatar color", "The color picked from the avatar, with the bubble lightness.", "", bubbles.avatarSwatch), () => this.#style.bubble.color.source === ColorSource.AVATAR),
            this.#when(createRow("Custom color", "", bubbles.colorInputId, bubbles.colorInput.element), () => this.#style.bubble.color.source === ColorSource.CUSTOM),
            this.#when(lightness(), usesBubbleLightness),
            separateCheckbox(),
            bubbleStyleWarning(),
        ]);
    }

    /** @param {boolean} separate */
    #setSeparate(separate) {
        this.#part = separate ? "bubbles" : "text";
        this.#change(style => {
            // Starts out looking the same. Earlier separate settings are kept, though.
            const isUntouched = JSON.stringify({ ...style.bubble, separate: false }) === JSON.stringify(createDefaultBubble());
            if (separate && isUntouched) {
                style.bubble = createSeparateBubble(style);
            }
            style.bubble.separate = separate;
        });
    }

    /** The color field that was used last, if it's still shown. */
    #getColorField() {
        const field = this.#colorField;
        return field instanceof HTMLElement && field.offsetParent !== null ? colorFields.get(field) ?? null : null;
    }

    /** @param {string} hex */
    #pickColor(hex) {
        const field = this.#getColorField();
        if (field) {
            field.pick(hex);
            return;
        }
        this.#change(style => {
            const part = this.#part === "bubbles" ? style.bubble : style;
            part.color = { source: ColorSource.CUSTOM, custom: hex };
        });
    }

    /** @param {string} source */
    async #changeColorSource(source) {
        if (source === ColorSource.CUSTOM && this.#style.color.source === ColorSource.AVATAR && this.#style.color.custom === DEFAULT_COLOR_HEX) {
            // Start from the color it already has.
            const { primary } = await getAvatarPalette(this.#stChar);
            this.#change(style => style.color = { source, custom: `#${primary.toHex()}` });
            return;
        }
        this.#change(style => style.color.source = source);
    }

    #createFontTab() {
        const { fontLoader } = this.#services;
        const font = () => this.#style.font;
        const isLocal = () => font().source === FontSource.LOCAL;
        const isUsed = () => font().source !== FontSource.NONE;
        const target = (/** @type {keyof CharacterStyle["font"]["targets"]} */ key, /** @type {string} */ label, /** @type {string} */ title) =>
            this.#add(createCheckbox({ label, title, chip: true, ...this.#bind(s => s.font.targets[key], (s, v) => s.font.targets[key] = v) }));

        // Installed fonts
        const inputId = uniqueId();
        const listId = uniqueId();
        const dataList = h("datalist", { id: listId });
        const setSuggestions = (/** @type {string[]} */ families) => dataList.replaceChildren(...families.map(value => h("option", { value })));
        const input = h("input", { id: inputId, type: "text", class: "text_pole", placeholder: "Name of an installed font", spellcheck: false, autocomplete: "off" });
        input.setAttribute("list", listId);
        input.addEventListener("focus", () => {
            if (dataList.children.length === 0) {
                setSuggestions(COMMON_FONTS.filter(family => fontLoader.isInstalled(family)));
            }
        });
        input.addEventListener("change", () => {
            const family = toFontFamily(input.value);
            if (!family && input.value.trim()) {
                this.#services.notify("That isn't a font name.", "warning");
            }
            this.#setLocalFont(family);
        });
        input.addEventListener("keydown", (event) => {
            if (event.key === "Enter") {
                event.preventDefault();
                input.blur();
            }
        });
        this.#controls.push({ element: input, sync: () => {
            if (document.activeElement !== input) {
                input.value = font().family;
            }
        } });
        const listButton = createButton("fa-list", "List all", "Let the browser list all fonts on this device.", async () => {
            try {
                setSuggestions(await fontLoader.listInstalled());
                input.focus();
            }
            catch (error) {
                this.#services.notify(`The browser didn't list fonts: ${error?.message ?? error}`, "warning");
            }
        });
        const status = h("small", {});
        this.#controls.push({ element: status, sync: () => {
            const { family, fallback, source } = font();
            const available = source === FontSource.LOCAL && family ? fontLoader.isAvailable(family) : null;
            status.className = available ? "dc-hint" : "dc-hint dc-hint-warn";
            if (!family) {
                status.textContent = "Enter the name of a font that's installed on this device, or that your theme imports.";
            }
            else if (available) {
                const where = available === "theme" ? "✓ Imported by your theme. Other themes and devices" : "✓ Installed on this device. Devices without it";
                status.textContent = `${where} use ${fallback}, if they load Google Fonts.`;
            }
            else {
                status.textContent = `${family} isn't installed on this device or imported by your theme, so ${fontLoader.isGoogleAllowed ? fallback : "your theme's font"} is used instead.`;
            }
        } });

        // Fonts of the theme
        const themeFonts = h("div", { class: "dc-theme-fonts" });
        const themeFontsRow = h("div", { class: "dc-row" }, h("label", {}, "From your theme"), themeFonts);
        this.#controls.push({ element: themeFonts, sync: () => {
            const families = isLocal() ? fontLoader.theme.list().filter(family => toFontFamily(family) === family) : [];
            if (JSON.stringify(families) !== themeFonts.dataset.families) {
                themeFonts.dataset.families = JSON.stringify(families);
                themeFonts.replaceChildren(...families.map(family => {
                    const button = h("button", { type: "button", class: "dc-theme-font", "data-family": family }, family);
                    button.style.fontFamily = `"${family}"`;
                    button.addEventListener("click", () => this.#setLocalFont(family));
                    return button;
                }));
            }
            for (const button of themeFonts.children) {
                button.setAttribute("aria-pressed", String(/** @type {HTMLElement} */ (button).dataset.family === font().family));
            }
        } });

        return this.#panel(h("div", { class: "dc-group-body" },
            this.#add(createSelect({
                label: "Font", options: [[FontSource.NONE, "Theme's font (unchanged)"], [FontSource.LOCAL, "Installed or theme font"], [FontSource.GOOGLE, "Google font"]],
                get: () => font().source, set: value => this.#setFontSource(value),
            })),
            this.#when(h("div", { class: "dc-row" }, h("label", {}, "Use for"), h("div", { class: "dc-chips" },
                target("dialogue", "Dialogue", "Text in quotation marks."),
                target("names", "Name", "The name above each message."),
                target("other", "Other text", "Narration and everything else in a message."))), isUsed),
            this.#when(this.#add(createRange({
                label: "Size", title: "Fonts differ a lot in how large they look.", min: 50, max: 200, step: 5, format: v => `${v}%`,
                ...this.#bind(s => s.font.size, (s, v) => s.font.size = v),
            })), isUsed),
            this.#when(h("div", { class: "dc-group-body" },
                this.#when(themeFontsRow, () => themeFonts.children.length > 0),
                createRow("Font name", "A font that's installed on this device, or that your theme imports.", inputId,
                    h("div", { class: "dc-font-filter" }, input, dataList, fontLoader.canListInstalled ? listButton : "")),
                status,
                h("details", { class: "dc-group" },
                    h("summary", {}, h("h4", {}, "Fallback"), this.#fallbackStatus()),
                    h("div", { class: "dc-group-body" },
                        this.#hint("A Google font, used where the font is missing: on other devices, with other themes, and by people you share the style with."),
                        this.#createGoogleFonts("Fallback font", () => font().fallback, family => this.#change(style => style.font.fallback = family)))),
            ), isLocal),
            this.#when(this.#createGoogleFonts("Google font", () => font().family, family => this.#change(style => style.font.family = family)),
                () => font().source === FontSource.GOOGLE),
        ));
    }

    /**
     * A font picker, or if Google Fonts are off, a way to turn them on.
     *
     * @param {string} label
     * @param {() => string} get
     * @param {(family: string) => void} set
     */
    #createGoogleFonts(label, get, set) {
        const { fontLoader, store } = this.#services;
        const current = h("b", {});
        this.#controls.push({ element: current, sync: () => current.textContent = get() });
        const notice = h("div", { class: "dc-notice" },
            h("div", {}, h("i", { class: "fa-solid fa-shield-halved" }), " ", h("b", {}, "Google Fonts are off to protect your privacy.")),
            h("div", {}, "When they're on, your browser downloads fonts from Google, which can see your IP address. Only the fonts that characters use, and previews in this list, are downloaded. You can turn it off again in Extensions → Dialogue Colorizer."),
            this.#when(h("div", {}, "Chosen: ", current, ". It isn't loaded, so your theme's font is used instead."), () => !!get()),
            h("div", { class: "dc-button-row" }, createButton("fa-cloud-arrow-down", "Turn on Google Fonts", "Allows this for all characters.", () => {
                store.core.fonts.google = true;
                store.saveCore();
            })));
        return h("div", { class: "dc-group-body" },
            this.#when(notice, () => !fontLoader.isGoogleAllowed),
            this.#when(this.#add(createFontPicker({ label, fontLoader, get, set })), () => fontLoader.isGoogleAllowed));
    }

    #fallbackStatus() {
        const status = h("span", { class: "dc-status" });
        this.#controls.push({ element: status, sync: () => status.textContent = this.#style.font.fallback });
        return status;
    }

    /** @param {string} source */
    #setFontSource(source) {
        this.#change(style => {
            // The family of one source usually doesn't exist in the other.
            Object.assign(style.font, { source, family: "", fallback: source === FontSource.LOCAL ? guessFallback("") : "" });
        });
    }

    /** @param {string} family */
    #setLocalFont(family) {
        this.#change(({ font }) => {
            // A fallback that was chosen on purpose is kept.
            if (font.fallback === guessFallback(font.family)) {
                font.fallback = guessFallback(family);
            }
            font.family = family;
        });
    }

    #createGradientTab() {
        const textGradient = () => this.#style.gradient;
        const bubbleGradient = () => this.#style.bubble.gradient;
        const isTextUsed = () => textGradient().text || (textGradient().bubbles && !this.#hasParts());

        return this.#partPanel([
            h("div", { class: "dc-row" }, h("label", {}, "Use for"), h("div", { class: "dc-chips" },
                this.#add(createCheckbox({ label: "Text", title: "Colored dialogue and names.", chip: true, ...this.#bind(s => s.gradient.text, (s, v) => s.gradient.text = v) })),
                this.#when(this.#add(createCheckbox({ label: "Bubbles", title: "Message backgrounds.", chip: true, ...this.#bind(s => s.gradient.bubbles, (s, v) => s.gradient.bubbles = v) })),
                    () => !this.#hasParts()))),
            this.#when(this.#warning("Turn on ", h("b", {}, "Color → Bubbles"), " to see bubble gradients."), () => textGradient().bubbles && !this.#style.targets.bubbles),
            this.#when(this.#hint("Choose where to use a gradient to set it up."), () => !isTextUsed()),
            this.#when(this.#createGradientOptions(style => style.gradient, this.#parts.text, "the dialogue color"), isTextUsed),
        ], [
            h("div", { class: "dc-row" }, h("label", {}, "Use for"), h("div", { class: "dc-chips" },
                this.#add(createCheckbox({ label: "Bubbles", title: "Message backgrounds.", chip: true, ...this.#bind(s => s.bubble.gradient.enabled, (s, v) => s.bubble.gradient.enabled = v) })))),
            this.#when(this.#hint("Turn on the gradient to set it up."), () => !bubbleGradient().enabled),
            this.#when(this.#createGradientOptions(style => style.bubble.gradient, this.#parts.bubbles, "the bubble color"), () => bubbleGradient().enabled),
        ]);
    }

    /**
     * @param {(style: CharacterStyle) => Omit<CharacterStyle["gradient"], "text" | "bubbles">} getGradient
     * @param {PartControls} controls
     * @param {string} baseColor
     */
    #createGradientOptions(getGradient, controls, baseColor) {
        const gradient = () => getGradient(this.#style);
        const isAutomatic = () => gradient().source !== GradientSource.CUSTOM;
        return h("div", { class: "dc-group-body" },
            this.#add(createSelect({
                label: "Colors", options: [[GradientSource.HUE, "Shift the hue"], [GradientSource.AVATAR, "From avatar"], [GradientSource.CUSTOM, "Custom"]],
                ...this.#bind(s => getGradient(s).source, (s, v) => getGradient(s).source = v),
            })),
            this.#when(this.#add(createRange({
                label: "Hue shift", title: "How far to rotate the hue for each following color.",
                min: -180, max: 180, step: 5, format: v => `${v > 0 ? "+" : ""}${v}°`, ...this.#bind(s => getGradient(s).hueShift, (s, v) => getGradient(s).hueShift = v),
            })), isAutomatic),
            this.#when(this.#hint("Avatars without other distinct colors use this hue shift instead."), () => gradient().source === GradientSource.AVATAR),
            this.#when(this.#add(createRange({
                label: "Color count", title: `How many colors automatic gradients use, including ${baseColor}.`,
                min: MIN_GRADIENT_COLORS, max: MAX_GRADIENT_COLORS, step: 1, format: String, ...this.#bind(s => getGradient(s).count, (s, v) => getGradient(s).count = v),
            })), isAutomatic),
            controls.gradientEditor.element,
            this.#when(this.#hint("These colors are automatic. Editing them switches to a custom gradient."), isAutomatic),
            this.#add(createCheckbox({
                label: "Color bands (no transitions)", title: "Shows the colors as solid bands instead of blending them.",
                ...this.#bind(s => getGradient(s).banded, (s, v) => getGradient(s).banded = v),
            })),
            this.#add(createSelect({
                label: "Shape", options: [[GradientType.LINEAR, "Linear"], [GradientType.RADIAL, "Radial (from center)"], [GradientType.CONIC, "Conic (around center)"]],
                ...this.#bind(s => getGradient(s).type, (s, v) => getGradient(s).type = v),
            })),
            this.#when(this.#add(createRange({
                label: "Angle", title: "Linear: the direction (90° is left to right). Conic: where the first color starts.",
                min: 0, max: 360, step: 5, format: v => `${v}°`, ...this.#bind(s => getGradient(s).angle, (s, v) => getGradient(s).angle = v),
            })), () => gradient().type !== GradientType.RADIAL),
        );
    }

    #createAnimationTab() {
        const hint = () => this.#hint("Turned off if your system asks for reduced motion. The frame rate limit is in Extensions → Dialogue Colorizer.");
        return this.#partPanel([
            this.#add(createLayerList({
                noun: "animation", definitions: ANIMATIONS, get: () => this.#style.animations,
                change: update => this.#change(style => update(style.animations)),
                getWarning: layer => this.#getAnimationWarning(layer),
                isParamHidden: key => key === "bubbles" && this.#hasParts(),
            })),
            hint(),
        ], [
            this.#add(createLayerList({
                noun: "animation", definitions: BUBBLE_ANIMATIONS, dialogueLabel: "Bubble color", get: () => this.#style.bubble.animations,
                change: update => this.#change(style => update(style.bubble.animations)),
                getWarning: layer => BUBBLE_ANIMATIONS[layer.type].needsGradient && !this.#style.bubble.gradient.enabled
                    ? "This moves a gradient. Turn on Gradient → Bubbles to see it."
                    : null,
            })),
            hint(),
        ]);
    }

    /** @param {import("../style/layers.js").Layer} layer */
    #getAnimationWarning(layer) {
        const { gradient, targets } = this.#style;
        const needsGradient = ANIMATIONS[layer.type].needsGradient;
        const forBubbles = layer.bubbles && !this.#hasParts();
        if (needsGradient && !gradient.text && !(forBubbles && gradient.bubbles)) {
            return "This moves a gradient. Turn on Gradient → Text to see it.";
        }
        if (needsGradient && forBubbles && !(gradient.bubbles && targets.bubbles)) {
            return "To see it on bubbles, turn on Gradient → Bubbles and Color → Bubbles.";
        }
        return null;
    }

    #createEffectsTab() {
        return this.#partPanel([this.#add(createLayerList({
            noun: "effect", definitions: EFFECTS, get: () => this.#style.effects,
            change: update => this.#change(style => update(style.effects)),
            getWarning: () => null,
        }))], [this.#add(createLayerList({
            noun: "effect", definitions: BUBBLE_EFFECTS, dialogueLabel: "Bubble color", get: () => this.#style.bubble.effects,
            change: update => this.#change(style => update(style.bubble.effects)),
            getWarning: () => null,
        }))]);
    }

    #createAiTab() {
        const button = createButton("fa-wand-magic-sparkles", "Suggest colors",
            "Ask your connected AI to suggest colors. Nothing changes until you press Apply.", () => this.#suggest(button));
        return this.#panel(
            this.#hint("Sends the name, description, personality and scenario (or the persona description) to the API you're connected to. Nothing changes until you press ", h("b", {}, "Apply"), "."),
            h("div", { class: "dc-button-row" }, button),
            this.#aiResult,
        );
    }

    /** @param {HTMLElement} button */
    async #suggest(button) {
        if (this.#aiBusy) {
            return;
        }
        this.#aiBusy = true;
        const icon = /** @type {HTMLElement} */ (button.querySelector("i"));
        const text = /** @type {HTMLElement} */ (button.querySelector("span"));
        button.classList.add("disabled");
        icon.className = "fa-solid fa-spinner fa-spin";
        text.textContent = "Asking AI…";
        try {
            this.#showSuggestion(await this.#services.suggestColors(this.#stChar));
        }
        catch (error) {
            console.error("[XDC] AI color suggestion failed.", error);
            this.#services.notify(`Couldn't get a color suggestion: ${error?.message ?? error}`, "error");
        }
        finally {
            this.#aiBusy = false;
            button.classList.remove("disabled");
            icon.className = "fa-solid fa-wand-magic-sparkles";
            text.textContent = "Suggest colors";
        }
    }

    /** @param {ColorSuggestion} suggestion */
    #showSuggestion(suggestion) {
        const colors = [suggestion.dialogue, ...suggestion.gradient];
        const dismiss = () => {
            this.#aiResult.replaceChildren();
            this.#aiResult.hidden = true;
        };
        const swatches = colors.map(hex => {
            const swatch = h("span", { class: "dc-swatch", title: hex });
            swatch.style.backgroundColor = hex;
            return swatch;
        });
        this.#aiResult.replaceChildren(
            h("div", { class: "dc-swatches" }, ...swatches, h("code", {}, colors.join(" → "))),
            ...(suggestion.reason ? [this.#hint(suggestion.reason)] : []),
            h("div", { class: "dc-button-row" },
                createButton("fa-check", "Apply", "Use these as the color and gradient colors.", () => {
                    this.#change(style => applySuggestion(style, suggestion));
                    dismiss();
                }),
                createButton("fa-xmark", "Dismiss", "", dismiss)),
        );
        this.#aiResult.hidden = false;
    }

    //#endregion Content
}
