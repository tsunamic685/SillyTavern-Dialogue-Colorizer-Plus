import { askText } from "./ask.js";
import { clearHighlight } from "./element-picker.js";
import { ColorSource, FontSource, GradientSource, GradientType, MAX_GRADIENT_COLORS, MIN_GRADIENT_COLORS, OtherTextSource } from "../style/constants.js";
import { ANIMATIONS, BUBBLE_ANIMATIONS, BUBBLE_EFFECTS, EFFECTS } from "../style/layers.js";
import { createDefaultBubble, createDefaultStyle, toFontFamily, isDefaultStyle, stylesEqual } from "../style/schema.js";
import { createSeparateBubble, getBubblePalette, getOtherTextContrast, resolveDialogueColor, resolveGradientStops } from "../style/resolve.js";
import { ExColor } from "../lib/ExColor.js";
import { DEFAULT_COLOR_HEX } from "../style/constants.js";
import { power_user, Popup, POPUP_RESULT, POPUP_TYPE } from "../st/host.js";
import { getCharacterInfo } from "../st/character-info.js";
import { getAvatarPalette } from "../st/palettes.js";
import { CharacterType, STCharacter } from "../st/STCharacter.js";
import { colorFields, createButton, createCheckbox, createColorInput, createHoldButton, createRange, createRow, createSelect, h, uniqueId } from "./controls.js";
import { createDock } from "./dock.js";
import { PROTECTED_CLASS } from "../st/theme-layer.js";
import { COMMON_FONTS, guessFallback } from "../fonts/fallbacks.js";
import { CONCERNS } from "../ai/concerns.js";
import { MODEL_LEVELS, READABLE_MODES } from "../ai/levels.js";
import { makeReadable } from "../ai/parse.js";
import { AI_PARTS, AI_STRENGTHS } from "../ai/parts.js";
import { alwaysSearches, describeModel, getModelInfo, listModels, sendRequest } from "../ai/request.js";
import { getModelSettings } from "../settings/ai.js";
import { drawElement } from "../st/snapshot.js";
import { getTextBackground } from "../st/theme.js";
import { createAiOptions } from "./ai-options.js";
import { openPromptEditor } from "./prompt-editor.js";
import { previewRequest, showSentRequests } from "./request-preview.js";
import { AiSession } from "./ai-session.js";
import { createFontPicker } from "./font-picker.js";
import { createGradientEditor } from "./gradient-editor.js";
import { createLayerList } from "./layer-list.js";
import { createReference } from "./reference.js";
import { createImageInput } from "./image-input.js";
import { createRevisionList } from "./revision-list.js";
import { createThemeControls } from "./theme-controls.js";
import { exportThemeFile } from "../st/global-themes.js";
import { MAX_SAVED_THEMES, toSavedThemeName } from "../settings/store.js";
import { getCurrentCharacter } from "../st/events.js";
import { fromStTheme, sanitizeTheme, themesEqual } from "../theme/schema.js";

/** Below this contrast, other text on bubbles gets a notice. 3:1 is WCAG's looser minimum, so it's only for clear cases. */
const OTHER_TEXT_NOTICE_CONTRAST = 3;

/**
 * @typedef {import("../style/schema.js").CharacterStyle} CharacterStyle
 * @typedef {import("./controls.js").Control} Control
 */

/**
 * What the editor needs from the rest of the extension.
 *
 * @typedef {object} EditorServices
 * @property {import("../settings/store.js").SettingsStore} store
 * @property {import("../settings/revisions.js").RevisionStore} revisions
 * @property {import("../st/stylesheets.js").StyleSheets} styleSheets
 * @property {import("../st/font-loader.js").FontLoader} fontLoader
 * @property {import("../st/theme-layer.js").ThemeLayer} themeLayer
 * @property {(stChar: STCharacter, options: { style: CharacterStyle, request: string, image?: import("../ai/image.js").RequestImage? }) => Promise<import("../ai/request.js").PreparedRequest>} prepareAiRequest
 * @property {(message: string, type: "error" | "warning" | "success" | "info") => void} notify
 */

/** The tab to show next time, so switching between characters keeps your place. */
let lastTab = "color";
/** @type {StyleEditor?} */
let openEditor = null;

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
    /** Held to see how it was when the editor opened. */
    #compareButton;
    /** Where buttons that need the popup go. */
    #actions = h("div", { class: "dc-button-row dc-editor-actions" });
    #reference;
    /** The color field that was used last. @type {Element?} */
    #colorField = null;
    /** @type {AiSession} */
    #ai;
    #aiResult = h("div", { class: "dc-ai-result" });
    /** Shown on every tab while a style from the AI isn't saved. */
    #pendingBar = h("div", { class: "dc-pending" });
    #revisionList;
    /** @type {ReturnType<typeof createImageInput>} */
    #imageInput;
    /** A running request. @type {AbortController?} */
    #aiRequest = null;
    /** The theme being edited, saved or not; `null` if the character has none and none is being made. @type {import("../theme/schema.js").Theme?} */
    #theme = null;
    /** @type {import("../theme/schema.js").Theme?} */
    #savedTheme = null;
    /** The preview this editor shows on the page; `undefined` if none. @type {import("../theme/schema.js").Theme? | undefined} */
    #sentPreview = undefined;
    /** What the page showed when the editor opened: the character's theme, or `null` for the global one. @type {import("../theme/schema.js").Theme?} */
    #initialPageTheme = null;
    /** Whether the saved theme is shown on the page while the Theme tab is open, though it wouldn't be otherwise. */
    #previewOnPage = false;
    /** The saved theme when the editor opened. @type {import("../theme/schema.js").Theme?} */
    #initialTheme = null;
    #otherTextInputId = uniqueId();
    #otherTextInput = createColorInput({ label: "Other text color", id: this.#otherTextInputId, onChange: (hex) => this.#change(style => style.otherText.custom = hex) });
    /** How readable other text is on the bubbles, if it's on them and the theme's colors are used as they are. @type {number?} */
    #otherTextContrast = null;

    /**
     * @param {STCharacter} stChar
     * @param {EditorServices} services
     */
    constructor(stChar, services) {
        this.#stChar = stChar;
        this.#services = services;
        this.#style = services.store.getStyle(stChar);
        this.#initial = structuredClone(this.#style);
        this.#ai = new AiSession(this.#style);
        this.#savedTheme = services.store.getTheme(stChar);
        this.#initialTheme = structuredClone(this.#savedTheme);
        this.#initialPageTheme = services.themeLayer.getChatTheme();
        this.#theme = structuredClone(this.#savedTheme);

        this.#parts = {
            text: this.#createPartControls(style => style, "Dialogue color"),
            bubbles: this.#createPartControls(style => style.bubble, "Bubble color"),
        };
        this.#previewMessage = this.#createPreview();
        this.#reference = createReference({
            stChar, getTarget: () => this.#getColorField()?.label ?? (this.#part === "bubbles" ? "Bubble color" : "Dialogue color"),
            onPick: hex => this.#pickColor(hex),
        });
        this.#revisionList = createRevisionList({
            stChar, revisions: services.revisions, notify: services.notify,
            getStyle: () => this.#style,
            getSaved: () => this.#ai.applied,
            getBase: () => this.#ai.revision?.base ?? this.#style,
            getPreviewed: () => this.#ai.revision?.id ?? null,
            getTheme: () => this.#savedTheme,
            canHaveTheme: this.#canHaveTheme,
            onPreview: preview => this.#previewRevision(preview),
            onApply: () => this.#applyPending(),
        });
        this.#undoButton = createButton("fa-rotate-left", "Undo changes", "Go back to how it was when you opened the editor: the style and the theme.", async () => {
            if (await this.#saveRevision("undo")) {
                this.#discardAi();
                this.#replace(this.#initial);
                if (!themesEqual(this.#savedTheme, this.#initialTheme)) {
                    this.#storeTheme(structuredClone(this.#initialTheme));
                }
                else if (this.#isThemePending()) {
                    this.#theme = structuredClone(this.#savedTheme);
                    this.#showThemePreview();
                    this.refresh();
                }
            }
        });
        this.#resetButton = createButton("fa-eraser", "Reset", "Reset everything to the default: the avatar's color on dialogue, and nothing else. Asks first.", () => this.#reset());
        this.#compareButton = createHoldButton("fa-code-compare", "Compare", "Hold to see how it looked when you opened the editor.", held => this.#compare(held));
        for (const button of [this.#undoButton, this.#resetButton, this.#compareButton]) {
            button.classList.add("dc-safe-button");
        }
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
                this.#ai.apply(store.getStyle(this.#stChar));
                this.#discardAi();
            }
        });
        styleSheets.editedCharacter = this.#stChar;
        styleSheets.schedule(this.#stChar.type, 0);

        /** @type {import("./dock.js").Dock?} */
        let dock = null;
        const endProtection = this.#services.themeLayer.protect();
        try {
            const popup = new Popup(this.#createContent(), POPUP_TYPE.TEXT, "", {
                okButton: "Done", wide: true, large: false, allowVerticalScrolling: true, leftAlign: true,
                onClosing: () => this.#confirmClosing(),
            });
            popup.dlg.classList.add("dc-editor-popup", PROTECTED_CLASS);
            this.refresh();
            this.#revisionList.open();
            const shown = popup.show();
            dock = createDock(popup.dlg);
            this.#actions.prepend(dock.button);
            dock.restore();
            await shown;
        }
        finally {
            endProtection();
            clearHighlight();
            dock?.destroy();
            this.#compare(false);
            this.#closed = true;
            this.#services.themeLayer.setPreview(this, undefined);
            this.#aiRequest?.abort();
            this.#showPreview(null);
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
        const isPending = this.#ai.isPending;
        update(this.#style);
        this.#ai.tweak(this.#style);
        if (isPending) {
            // Not saved before it's applied.
            this.#showPreview(this.#style);
        }
        else {
            this.#ai.apply(this.#style);
            this.#services.store.setStyle(this.#stChar, this.#style, this);
        }
        this.refresh();
    }

    /**
     * While held, shows how it looked when the editor opened: the style, and the page's theme.
     *
     * @param {boolean} held
     */
    #compare(held) {
        const { themeLayer } = this.#services;
        if (held && !this.#closed) {
            this.#showPreview(this.#initial);
            themeLayer.compare(this.#initialPageTheme);
        }
        else {
            this.#showPreview(!this.#closed && this.#ai.isPending ? this.#style : null);
            themeLayer.compare(undefined);
        }
    }

    /**
     * A button that undoes mistakes, so it stays readable whatever the theme's colors are.
     *
     * @param {HTMLElement} button
     */
    #safe(button) {
        button.classList.add("dc-safe-button");
        return button;
    }

    /** @param {CharacterStyle?} style Shown without saving it; `null` shows the saved style again. */
    #showPreview(style) {
        const { styleSheets } = this.#services;
        styleSheets.preview = style && { uid: this.#stChar.uid, style: structuredClone(style) };
        styleSheets.schedule(this.#stChar.type);
    }

    /** Shows the previewed revision, or the AI's current version, or the saved style. */
    #showVersion() {
        this.#style = structuredClone(this.#ai.shown?.style ?? this.#ai.applied);
        this.#showPreview(this.#ai.isPending ? this.#style : null);
        this.refresh();
    }

    /** @param {{ id: string, label: string, style: CharacterStyle, theme?: import("../theme/schema.js").Theme? }?} preview `null` stops it. */
    #previewRevision(preview) {
        if (this.#closed || (!preview && !this.#ai.revision)) {
            return;
        }
        const base = this.#ai.revision?.base ?? structuredClone(this.#style);
        this.#ai.revision = preview && { ...preview, base };
        this.#showVersion();
        this.#showThemePreview();
    }

    /**
     * Saves the style as a revision before it's replaced.
     *
     * @param {string} cause One of `REVISION_CAUSES`.
     * @returns {Promise<boolean>} Whether to go on.
     */
    async #saveRevision(cause) {
        const { revisions } = this.#services;
        try {
            await revisions.addAutomatic(this.#stChar, structuredClone(this.#ai.applied), {
                cause, ...(this.#canHaveTheme ? { theme: this.#savedTheme } : {}),
            });
            this.#revisionList.reload();
            return true;
        }
        catch (error) {
            console.error("[XDC] The revision couldn't be saved.", error);
            const popup = new Popup(h("div", {}, h("h3", {}, "Go on without a revision?"),
                h("p", {}, `The current style couldn't be saved as a revision: ${error?.message ?? error}`)), POPUP_TYPE.CONFIRM, "", {
                okButton: "Go on", cancelButton: "Cancel", defaultResult: POPUP_RESULT.CANCELLED,
            });
            popup.dlg.classList.add("dc-revision-popup", PROTECTED_CLASS);
            return await popup.show() === POPUP_RESULT.AFFIRMATIVE;
        }
    }

    /** @returns {Promise<boolean>} Whether it was applied. */
    async #applyPending() {
        // A revision's theme is restored with it, if it recorded one.
        const theme = this.#ai.revision?.theme;
        const restoresTheme = theme !== undefined && !themesEqual(theme, this.#savedTheme);
        if (!this.#ai.isPending && !restoresTheme) {
            this.#previewRevision(null);
            return true;
        }
        if (restoresTheme && !await this.#confirmDiscardThemeChanges()) {
            return false;
        }
        if (!this.#ai.isPending) {
            if (!await this.#saveRevision("restore")) {
                return false;
            }
            this.#previewRevision(null);
            this.#storeTheme(theme ?? null);
            return true;
        }
        if (!await this.#saveRevision(this.#ai.revision ? "restore" : "ai")) {
            return false;
        }
        const style = structuredClone(this.#style);
        if (this.#ai.revision) {
            this.#ai.discard();
        }
        this.#ai.apply(style);
        this.#showPreview(null);
        this.#services.store.setStyle(this.#stChar, style, this);
        if (restoresTheme) {
            this.#storeTheme(theme ?? null);
        }
        this.refresh();
        return true;
    }

    /** Goes back to what was shown before: the AI's version if a revision is previewed, or the saved style. */
    #discardPending() {
        if (this.#ai.revision) {
            this.#previewRevision(null);
        }
        else {
            this.#discardAi();
        }
    }

    #discardAi() {
        this.#ai.discard();
        this.#style = structuredClone(this.#ai.applied);
        this.#showPreview(null);
        this.refresh();
    }

    /** @returns {Promise<boolean>} Whether the editor can be closed. */
    async #confirmClosing() {
        if (!this.#ai.isPending) {
            return this.#confirmThemeClosing();
        }
        const title = this.#ai.revision ? "Restore the revision?" : "Apply the AI's changes?";
        const popup = new Popup(h("div", {}, h("h3", {}, title), h("p", {}, this.#ai.revision ? "It's only previewed so far." : "They're only previewed so far.")), POPUP_TYPE.CONFIRM, "", {
            okButton: this.#ai.revision ? "Restore" : "Apply", cancelButton: "Discard",
        });
        popup.dlg.classList.add("dc-apply-popup", PROTECTED_CLASS);
        const result = await popup.show();
        if (result === POPUP_RESULT.AFFIRMATIVE) {
            return await this.#applyPending() && this.#confirmThemeClosing();
        }
        if (result === POPUP_RESULT.NEGATIVE) {
            this.#discardAi();
            return this.#confirmThemeClosing();
        }
        return false;
    }

    /** @returns {Promise<boolean>} Whether the editor can be closed. Only the save button saves a theme. */
    async #confirmThemeClosing() {
        if (!this.#isThemePending()) {
            return true;
        }
        const popup = new Popup(h("div", {}, h("h3", {}, "Save the theme?"), h("p", {}, "Its changes are only previewed so far.")), POPUP_TYPE.CONFIRM, "", {
            okButton: "Save", cancelButton: "Discard",
        });
        popup.dlg.classList.add("dc-apply-popup", PROTECTED_CLASS);
        const result = await popup.show();
        if (result === POPUP_RESULT.AFFIRMATIVE) {
            return this.#saveTheme();
        }
        if (result === POPUP_RESULT.NEGATIVE) {
            this.#theme = structuredClone(this.#savedTheme);
            return true;
        }
        return false;
    }

    /** @param {CharacterStyle} style */
    #replace(style) {
        this.#style = structuredClone(style);
        this.#change(() => { });
    }

    async #reset() {
        const name = getCharacterInfo(this.#stChar).name || this.#stChar.avatarName;
        const text = h("div", {},
            h("p", {}, "All work on ", h("b", {}, name), "'s style will be reset to the default: colors, gradients, animations and effects, of both text and bubbles",
                this.#savedTheme ? ", and their theme is removed." : (this.#theme ? ", and the theme you're making is discarded." : ".")),
            this.#services.revisions.isAutomatic
                ? h("p", {}, "It's saved as a revision first, so you can bring it back from the Revisions tab.")
                : h("p", {}, h("b", {}, "Automatic revisions are off, so this can't be brought back."), " Until you close the editor, Undo changes still goes back to how it was when you opened it."));
        const popup = new Popup(h("div", {}, h("h3", {}, "Reset everything?"), text), POPUP_TYPE.CONFIRM, "", {
            okButton: "Reset everything", cancelButton: "Cancel", defaultResult: POPUP_RESULT.CANCELLED,
        });
        popup.dlg.classList.add("dc-reset-popup", PROTECTED_CLASS);
        if (await popup.show() === POPUP_RESULT.AFFIRMATIVE && await this.#saveRevision("reset")) {
            this.#part = "text";
            this.#discardAi();
            this.#replace(createDefaultStyle());
            if (this.#savedTheme) {
                this.#storeTheme(null);
            }
            else if (this.#theme) {
                // Not saved yet, so there's nothing to remove: it stops being made.
                this.#theme = null;
                this.#showThemePreview();
                this.refresh();
            }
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
        this.#refreshAi();
        this.#revisionList.refresh();
        this.#parts.text.colorInput.set(this.#style.color.custom);
        this.#parts.bubbles.colorInput.set(this.#style.bubble.color.custom);
        this.#otherTextInput.set(this.#style.otherText.custom);

        const isDefault = isDefaultStyle(this.#style);
        this.#badge.textContent = isDefault ? "Default" : "Customized";
        this.#badge.classList.toggle("dc-badge-muted", isDefault);
        this.#resetButton.classList.toggle("disabled", isDefault);
        this.#undoButton.classList.toggle("disabled", stylesEqual(this.#style, this.#initial) && themesEqual(this.#theme, this.#initialTheme));
        this.#compareButton.classList.toggle("displayNone", stylesEqual(this.#style, this.#initial) && themesEqual(this.#theme, this.#initialTheme));
        this.#previewMessage.classList.toggle("xdc-preview-bubble", this.#style.targets.bubbles);
        this.#refreshAutomaticColors();
        this.#showThemePreview();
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
        const surface = await this.#services.styleSheets.getOtherTextSurface(this.#stChar);
        if (version !== this.#refreshVersion) {
            return;
        }
        this.#otherTextContrast = surface.onBubble && !style.otherText.readable ? getOtherTextContrast(style, surface.theme, surface.background) : null;
        this.#updateVisibility();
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
                h("q", {}, "“Did you hear that? Something's moving out there.”"), " she whispers. ",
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
            // Personas have no themes.
            ...(this.#canHaveTheme ? [/** @type {[string, string, string, HTMLElement]} */ (["theme", "fa-palette", "Theme", this.#createThemeTab()])] : []),
            ["ai", "fa-wand-magic-sparkles", "AI", this.#createAiTab()],
            ["revisions", "fa-clock-rotate-left", "Revisions", this.#panel(this.#revisionList.element)],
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
            this.#showThemePreview();
        };
        for (const [id, icon, text, panel] of tabs) {
            const buttonId = uniqueId();
            panel.id = uniqueId();
            panel.setAttribute("role", "tabpanel");
            panel.setAttribute("aria-labelledby", buttonId);
            const button = h("button", { id: buttonId, type: "button", class: "dc-tab", role: "tab", "aria-controls": panel.id, title: text },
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

        this.#actions.append(this.#createCopySelect(), this.#reference.button, this.#compareButton, this.#undoButton, this.#resetButton);
        const avatar = this.#stChar.getAvatarImageThumbnail();
        avatar.className = "dc-editor-avatar";
        avatar.alt = "";
        const name = getCharacterInfo(this.#stChar).name || this.#stChar.avatarName;
        const editor = h("div", { class: "dc-editor" },
            h("div", { class: "dc-editor-header" },
                avatar, h("h3", { class: "dc-editor-title" }, name), this.#badge,
                this.#actions),
            h("div", { class: "dc-preview" }, this.#previewMessage, this.#pendingBar, this.#reference.panel),
            tabList,
            this.#when(this.#createPartSwitch(), () => this.#hasParts() && !["ai", "font", "theme", "revisions"].includes(lastTab)),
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
        select.addEventListener("change", async () => {
            const option = options[Number(select.value)];
            const isChosen = select.value !== "" && option;
            select.value = "";
            if (isChosen && await this.#saveRevision("copy")) {
                this.#replace(store.getStyle(option.char));
            }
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
        const readabilityNotice = () => this.#createReadabilityNotice();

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
            readabilityNotice(),
            this.#add(createSelect({
                label: "Other text", title: "Plain text, and italics, quotes and underlines that aren't colored above. Also the name and buttons of a message, if the name isn't colored.",
                options: [[OtherTextSource.THEME, "Theme's colors"], [OtherTextSource.CUSTOM, "Custom color"]],
                ...this.#bind(s => s.otherText.source, (s, v) => s.otherText.source = v),
            })),
            this.#when(createRow("Color", "Plain text. Italics, quotes and underlines keep the theme's colors.", this.#otherTextInputId, this.#otherTextInput.element),
                () => this.#style.otherText.source === OtherTextSource.CUSTOM),
            this.#add(createCheckbox({
                label: "Keep other text readable", title: "Lightens or darkens it just enough to be readable on the bubbles, or on your theme's background without them. Uses the minimum contrast of the extension settings.",
                ...this.#bind(s => s.otherText.readable, (s, v) => s.otherText.readable = v),
            })),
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
            readabilityNotice(),
        ]);
    }

    //#region Theme

    get #canHaveTheme() {
        return this.#stChar.type === CharacterType.CHARACTER;
    }

    #isThemePending() {
        return !themesEqual(this.#theme, this.#savedTheme);
    }

    /**
     * @param {(theme: import("../theme/schema.js").Theme) => void} update
     * @param {import("../theme/schema.js").Theme?=} start What it's changed from; the edited theme by default.
     */
    #changeTheme(update, start = this.#theme) {
        if (this.#closed || !start) {
            return;
        }
        const theme = structuredClone(start);
        update(theme);
        this.#theme = sanitizeTheme(theme);
        this.#showThemePreview();
        this.refresh();
    }

    /**
     * The edited theme is shown on the whole page while it has unsaved changes, or while it's previewed on purpose.
     * Otherwise the page shows what it would without the editor: the character's theme only in its own chat.
     * A revision's theme is shown while it's previewed.
     */
    #showThemePreview() {
        // A revision without a theme shows the global theme: restoring it removes the character's.
        const revisionTheme = this.#ai.revision?.theme;
        const wanted = this.#theme && (this.#isThemePending() || (lastTab === "theme" && this.#previewOnPage));
        const shown = this.#closed ? undefined : (revisionTheme !== undefined ? revisionTheme : (wanted ? this.#theme : undefined));
        if (shown !== this.#sentPreview) {
            this.#sentPreview = shown;
            this.#services.themeLayer.setPreview(this, shown);
        }
    }

    /**
     * Saves a theme, or removes it, without asking.
     *
     * @param {import("../theme/schema.js").Theme?} theme
     */
    #storeTheme(theme) {
        this.#services.store.setTheme(this.#stChar, theme);
        this.#savedTheme = structuredClone(theme);
        this.#theme = structuredClone(theme);
        this.#showThemePreview();
        this.refresh();
    }

    /** @returns {Promise<boolean>} Whether it was saved. */
    async #saveTheme() {
        if (!this.#theme || !this.#isThemePending() || !await this.#saveRevision("theme")) {
            return false;
        }
        this.#storeTheme(this.#theme);
        return true;
    }

    async #removeTheme() {
        const name = getCharacterInfo(this.#stChar).name || this.#stChar.avatarName;
        const popup = new Popup(h("div", {}, h("h3", {}, "Remove the theme?"), h("p", {}, h("b", {}, name), "'s chat will use your global theme again.",
            this.#services.revisions.isAutomatic ? " It's saved as a revision first." : "")), POPUP_TYPE.CONFIRM, "", {
            okButton: "Remove", cancelButton: "Cancel", defaultResult: POPUP_RESULT.CANCELLED,
        });
        popup.dlg.classList.add("dc-reset-popup", PROTECTED_CLASS);
        if (await popup.show() === POPUP_RESULT.AFFIRMATIVE && await this.#saveRevision("theme")) {
            this.#storeTheme(null);
        }
    }

    /** @returns {boolean} Whether the character's saved theme shows on the page anyway, without a preview. */
    #isThemeShownAnyway() {
        return this.#savedTheme !== null && getCurrentCharacter()?.uid === this.#stChar.uid && this.#services.themeLayer.getChatTheme() !== null;
    }

    /** @returns {string} What the page shows, and why. */
    #describeThemeShown() {
        const name = getCharacterInfo(this.#stChar).name || this.#stChar.avatarName;
        if (!this.#theme) {
            return "";
        }
        if (this.#ai.revision?.theme !== undefined) {
            return this.#ai.revision.theme ? "The page shows the theme of the revision you're previewing."
                : "The page shows your global theme: the revision you're previewing has no theme.";
        }
        if (this.#isThemePending()) {
            return "The whole page previews your unsaved changes. Save keeps them; closing the editor asks first.";
        }
        if (this.#isThemeShownAnyway()) {
            return `The page shows this theme, as ${name}'s chat is open.`;
        }
        if (lastTab === "theme" && this.#previewOnPage) {
            return "Previewed on the whole page while this tab is open.";
        }
        if (!this.#services.store.core.themes.enabled) {
            return "Not shown on the page: character themes are turned off (/dc-themes on turns them on).";
        }
        return `Not shown on the page right now: it shows while ${name}'s own chat is open.`;
    }

    /** Asks for a name, and keeps the edited theme under it. */
    async #saveThemeCopy() {
        const { store, notify } = this.#services;
        const theme = this.#theme;
        if (!theme) {
            return;
        }
        const suggestion = getCharacterInfo(this.#stChar).name || this.#stChar.avatarName;
        const answer = await askText("Save a copy", "A name for it. It's kept in this extension, for any character, and isn't added to SillyTavern's UI themes.", suggestion);
        const name = toSavedThemeName(answer);
        if (!name) {
            return;
        }
        if (store.getSavedTheme(name)) {
            const popup = new Popup(h("div", {}, h("h3", {}, "Replace it?"), h("p", {}, "There's already a saved theme called ", h("b", {}, name), ".")), POPUP_TYPE.CONFIRM, "", {
                okButton: "Replace", cancelButton: "Cancel", defaultResult: POPUP_RESULT.CANCELLED,
            });
            popup.dlg.classList.add("dc-reset-popup", PROTECTED_CLASS);
            if (await popup.show() !== POPUP_RESULT.AFFIRMATIVE) {
                return;
            }
        }
        if (store.setSavedTheme(name, theme)) {
            notify(`Saved a copy as “${name}”.`, "success");
        }
        else {
            notify(`There's room for ${MAX_SAVED_THEMES} saved themes. Delete one first.`, "error");
        }
        this.refresh();
    }

    /** @param {string} name */
    async #deleteSavedTheme(name) {
        const popup = new Popup(h("div", {}, h("h3", {}, "Delete the saved theme?"), h("p", {}, h("b", {}, name), " is deleted for all characters. Characters using it keep their own copy.")), POPUP_TYPE.CONFIRM, "", {
            okButton: "Delete", cancelButton: "Cancel", defaultResult: POPUP_RESULT.CANCELLED,
        });
        popup.dlg.classList.add("dc-reset-popup", PROTECTED_CLASS);
        if (await popup.show() === POPUP_RESULT.AFFIRMATIVE) {
            this.#services.store.setSavedTheme(name, null);
            this.refresh();
        }
    }

    /** @returns {Promise<boolean>} Whether to go on: there are no unsaved theme changes, or they may be discarded. */
    async #confirmDiscardThemeChanges() {
        if (!this.#isThemePending()) {
            return true;
        }
        const popup = new Popup(h("div", {}, h("h3", {}, "Discard your theme changes?"), h("p", {}, "They aren't saved yet, so they'd be lost.")), POPUP_TYPE.CONFIRM, "", {
            okButton: "Discard", cancelButton: "Cancel", defaultResult: POPUP_RESULT.CANCELLED,
        });
        popup.dlg.classList.add("dc-reset-popup", PROTECTED_CLASS);
        return await popup.show() === POPUP_RESULT.AFFIRMATIVE;
    }

    /**
     * Makes a saved theme this character's theme, or removes it. Saved at once, like the other switches.
     *
     * @param {string} name
     * @param {boolean} on
     * @returns {Promise<boolean>} Whether it was done; not if cancelled.
     */
    async #toggleSavedTheme(name, on) {
        const theme = on ? this.#services.store.getSavedTheme(name) : null;
        if (!await this.#confirmDiscardThemeChanges() || (on && !theme) || !await this.#saveRevision("theme")) {
            return false;
        }
        this.#storeTheme(theme);
        return true;
    }

    #createSavedThemes() {
        const { store } = this.#services;
        const list = h("div", { class: "dc-saved-themes" });
        /** The switch of each saved theme, rebuilt only when the names change. @type {Map<string, HTMLInputElement>} */
        let switches = new Map();
        let shownNames = "";
        /** What the switches were last set for. @type {any[]} */
        let lastChecked = [];
        const sync = () => {
            const names = store.listSavedThemes();
            if (names.join("\n") !== shownNames) {
                shownNames = names.join("\n");
                switches = new Map();
                list.replaceChildren(...(names.length === 0
                    ? [this.#hint("None yet. Save a copy to keep a theme for later, or to use it for other characters.")]
                    : names.map(name => {
                        const input = h("input", { type: "checkbox", role: "switch" });
                        input.addEventListener("change", async () => {
                            const on = input.checked;
                            // Cancelled: back to how it was, as nothing changed for the switches to notice.
                            if (!await this.#toggleSavedTheme(name, on)) {
                                input.checked = !on;
                            }
                        });
                        switches.set(name, input);
                        return h("div", { class: "dc-saved-theme" },
                            h("label", { class: "dc-saved-theme-switch", title: `On: “${name}” is this character's theme. Off: their chat uses your global theme.` },
                                input, h("span", { class: "dc-saved-theme-name" }, name)),
                            this.#safe(createButton("fa-trash-can", "", `Delete “${name}”. Asks first.`, () => this.#deleteSavedTheme(name))));
                    })));
            }
            const checkedFor = [this.#savedTheme, store.savedThemesVersion, shownNames];
            if (checkedFor.some((value, i) => value !== lastChecked[i])) {
                lastChecked = checkedFor;
                for (const [name, input] of switches) {
                    input.checked = this.#savedTheme !== null && store.isSavedTheme(name, this.#savedTheme);
                }
            }
        };
        this.#controls.push({ element: list, sync });
        sync();
        return h("div", { class: "dc-theme-group" },
            h("h4", {}, "Saved themes"),
            this.#hint("Kept in this extension, for any character; they don't appear in SillyTavern's UI themes. Switching one on makes it this character's theme. It's on while their theme is exactly that one."),
            list,
            h("div", { class: "dc-button-row" },
                this.#when(createButton("fa-copy", "Save a copy…", "Keep this theme under a name, for later or for other characters.", () => this.#saveThemeCopy()), () => this.#theme !== null),
                this.#when(createButton("fa-file-export", "Export file…", "Save it as a SillyTavern theme file (.json), to share it or import it into SillyTavern yourself.", () => {
                    if (this.#theme) {
                        exportThemeFile(this.#theme, getCharacterInfo(this.#stChar).name || this.#stChar.avatarName);
                    }
                }), () => this.#theme !== null)));
    }

    #createThemeTab() {
        const { store } = this.#services;
        const name = getCharacterInfo(this.#stChar).name || this.#stChar.avatarName;
        const { element, controls } = createThemeControls({
            get: () => this.#theme ?? fromStTheme(power_user), change: update => this.#changeTheme(update), notify: this.#services.notify,
        });
        controls.forEach(control => this.#controls.push(control));
        const hasTheme = () => this.#theme !== null;

        const status = h("small", { class: "dc-hint dc-theme-status" });
        this.#controls.push({
            element: status, sync: () => {
                status.textContent = this.#describeThemeShown();
                status.classList.toggle("dc-hint-warn", this.#isThemePending());
            },
        });
        const previewButton = createButton("fa-eye", "Preview on page", "", () => {
            this.#previewOnPage = !this.#previewOnPage;
            this.#showThemePreview();
            this.refresh();
        });
        this.#controls.push({
            element: previewButton, sync: () => {
                const label = /** @type {HTMLElement} */ (previewButton.querySelector("span"));
                label.textContent = this.#previewOnPage ? "Stop preview" : "Preview on page";
                previewButton.title = this.#previewOnPage ? "Show the page as it would be without the editor." : "Show this theme on the whole page while this tab is open.";
                previewButton.setAttribute("aria-pressed", String(this.#previewOnPage));
            },
        });

        return this.#panel(h("div", { class: "dc-group-body" },
            this.#hint("A theme changes all of SillyTavern while ", h("b", {}, name), "'s own chat is open: colors, layout, effects and its own CSS. Group chats and other chats keep your global theme."),
            this.#when(h("div", { class: "dc-button-row" },
                this.#hint("No theme yet, so their chat uses your global theme."),
                createButton("fa-plus", "Make a theme", "Starts from your current global theme.", () => this.#changeTheme(() => { }, fromStTheme(power_user)))), () => !hasTheme()),
            this.#when(h("div", { class: "dc-theme-actions" },
                status,
                h("div", { class: "dc-button-row" },
                    this.#when(previewButton, () => !this.#isThemePending() && !this.#isThemeShownAnyway() && this.#ai.revision?.theme === undefined),
                    this.#when(createButton("fa-floppy-disk", "Save", "Save it as this character's theme.", () => this.#saveTheme()), () => this.#isThemePending()),
                    this.#when(this.#safe(createButton("fa-rotate-left", "Undo theme changes", "Go back to the saved theme.", () => {
                        this.#theme = structuredClone(this.#savedTheme);
                        this.#showThemePreview();
                        this.refresh();
                    })), () => this.#isThemePending()),
                    this.#when(this.#safe(createButton("fa-trash-can", "Remove theme", "Their chat uses your global theme again. Asks first.", () => this.#removeTheme())), () => this.#savedTheme !== null))),
            hasTheme),
            this.#when(element, hasTheme),
            this.#createSavedThemes()));
    }

    //#endregion Theme

    /** Shown while other text is hard to read on the bubbles. */
    #createReadabilityNotice() {
        const contrast = h("span");
        return this.#when(h("div", { class: "dc-ai-versions" },
            this.#warning("Other text is hard to read on these bubbles (", contrast, ")."),
            createButton("fa-wand-magic", "Make readable", "Lightens or darkens it just enough to be readable. Can be turned off under Color → Other text.",
                () => this.#change(style => style.otherText.readable = true))), () => {
            const ratio = this.#otherTextContrast;
            contrast.textContent = ratio === null ? "" : `${ratio.toFixed(1)}:1`;
            return ratio !== null && ratio < OTHER_TEXT_NOTICE_CONTRAST;
        });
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
        const { store, notify } = this.#services;
        const settings = () => store.core.ai;
        const part = (/** @type {string} */ key, /** @type {string} */ label) => this.#add(createCheckbox({
            label, chip: true, get: () => settings().parts.includes(key),
            set: (value) => {
                const parts = Object.keys(AI_PARTS).filter(other => other === key ? value : settings().parts.includes(other));
                if (parts.length === 0) {
                    notify("The AI has to be allowed to change something.", "warning");
                }
                else {
                    settings().parts = parts;
                }
                store.saveCore();
                this.refresh();
            },
        }));

        const modelId = uniqueId();
        const model = h("select", { id: modelId, class: "text_pole" });
        const fillModels = () => {
            const models = listModels();
            const isGone = !models.some(({ id }) => id === settings().model);
            model.replaceChildren(...models.map(({ id, name }) => h("option", { value: id }, name)),
                ...(isGone ? [h("option", { value: settings().model }, "(deleted profile)")] : []));
            model.value = settings().model;
        };
        model.addEventListener("change", () => {
            settings().model = model.value;
            store.saveCore();
            this.refresh();
        });
        fillModels();

        // What the user says about the model, remembered for each one.
        const modelInfo = () => getModelInfo(settings().model);
        const modelSettings = () => getModelSettings(settings(), modelInfo().key);
        const setModelSetting = (/** @type {"level" | "readable"} */ key, /** @type {string} */ value) => {
            settings().models[modelInfo().key] = { ...modelSettings(), [key]: value };
            store.saveCore();
        };
        const levelHint = h("small", { class: "dc-hint" });
        this.#controls.push({ element: levelHint, sync: () => levelHint.textContent = MODEL_LEVELS[modelSettings().level].description });

        // These lists change when the user adds their own.
        const concernChips = h("div", { class: "dc-chips" });
        /** @type {Control[]} */
        let concernControls = [];
        const strengthId = uniqueId();
        const strength = h("select", { id: strengthId, class: "text_pole" });
        strength.addEventListener("change", () => {
            settings().strength = strength.value;
            store.saveCore();
        });
        this.#controls.push({ element: concernChips, sync: () => {
            const { ownConcerns, ownStrengths } = settings();
            const own = JSON.stringify([ownConcerns, ownStrengths].map(list => list.map(({ id, label }) => [id, label])));
            if (own !== concernChips.dataset.own) {
                concernChips.dataset.own = own;
                const concerns = [...Object.entries(CONCERNS).map(([id, { label }]) => ({ id, label })), ...ownConcerns];
                concernControls = concerns.map(({ id, label }) => createCheckbox({
                    label, chip: true, get: () => !!settings().concerns[id],
                    set: (value) => {
                        settings().concerns[id] = value;
                        store.saveCore();
                    },
                }));
                concernChips.replaceChildren(...concernControls.map(({ element }) => element));
                strength.replaceChildren(...Object.entries(AI_STRENGTHS).map(([id, { label }]) => h("option", { value: id }, label)),
                    ...ownStrengths.map(({ id, label }) => h("option", { value: id }, label)));
            }
            concernControls.forEach(control => control.sync());
            strength.value = settings().strength;
        } });

        this.#imageInput = createImageInput({ store, notify, onChange: () => this.refresh() });
        const requestId = uniqueId();
        const request = h("textarea", {
            id: requestId, class: "text_pole textarea_compact dc-ai-request", rows: 2,
            placeholder: "Optional. For example: make it colder and spookier. Leave empty to let the AI design a style from the description.",
        });
        const ask = () => this.#askAi(request.value.trim());
        const send = createButton("fa-wand-magic-sparkles", "Ask AI", "Nothing is saved until you press Apply.", ask);
        const preview = createButton("fa-eye", "Preview", "Show exactly what will be sent.", () => this.#askAi(request.value.trim(), true));
        const prompts = createButton("fa-pen-to-square", "Prompts", "Edit every text that's sent to the AI.", () => this.#openPrompts());
        const cancel = createButton("fa-stop", "Cancel", "", () => this.#aiRequest?.abort());
        const busy = h("span", { class: "dc-hint" }, h("i", { class: "fa-solid fa-spinner fa-spin" }), " Asking AI…");
        request.addEventListener("keydown", (event) => {
            if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
                event.preventDefault();
                ask();
            }
        });
        const isIdle = () => this.#aiRequest === null;

        return this.#panel(h("div", { class: "dc-group-body" },
            createRow("Model", "The connection you're using, or one of your connection profiles. Your own connection isn't switched.", modelId, model),
            this.#add(createSelect({
                label: "It is", title: "How smart the model is. Remembered for each model.",
                options: Object.entries(MODEL_LEVELS).map(([key, { label }]) => /** @type {[string, string]} */ ([key, label])),
                get: () => modelSettings().level, set: (value) => setModelSetting("level", value),
            })),
            levelHint,
            this.#when(this.#hint("This model searches the web whatever is asked for."), () => alwaysSearches(modelInfo()) && !settings().webSearch),
            h("div", { class: "dc-row", title: "Anything else stays exactly as it is, whatever the AI does." }, h("label", {}, "May change"),
                h("div", { class: "dc-chips" }, ...Object.entries(AI_PARTS).map(([key, label]) => part(key, label)))),
            createRow("How much", "Only a wish: how closely it's followed depends on the model.", strengthId, strength),
            h("div", { class: "dc-row", title: "Only tells the AI. Nothing is enforced by this." }, h("label", {}, "Ask it to avoid"), concernChips),
            h("label", { for: requestId }, "Request"),
            request,
            this.#add(this.#imageInput),
            h("div", { class: "dc-button-row" },
                this.#when(send, isIdle), this.#when(preview, isIdle), this.#when(prompts, isIdle),
                this.#when(busy, () => !isIdle()), this.#when(cancel, () => !isIdle())),
            this.#when(this.#aiResult, () => this.#ai.versions.length > 0 && !this.#ai.revision),
            // Styles from the AI are previewed here.
            this.#createReadabilityNotice(),
            h("details", { class: "dc-layer-more" }, h("summary", {}, "More options"), h("div", { class: "dc-group-body" },
                this.#add(createSelect({
                    label: "Hard-to-read colors", title: "For this model: whether text colors from the AI are corrected if they're hard to read.",
                    options: /** @type {[string, string][]} */ (Object.entries(READABLE_MODES)),
                    get: () => modelSettings().readable, set: (value) => setModelSetting("readable", value),
                })),
                ...createAiOptions(store).map(control => this.#add(control)))),
            this.#hint("To make more models available here, save them as connection profiles."),
        ));
    }

    async #openPrompts() {
        const { store, prepareAiRequest } = this.#services;
        const { level } = getModelSettings(store.core.ai, getModelInfo(store.core.ai.model).key);
        /** @type {Record<string, string> | undefined} */
        let macros;
        try {
            macros = (await prepareAiRequest(this.#stChar, { style: this.#style, request: "" })).macros;
        }
        catch {
            // Texts can be edited without showing what macros stand for.
        }
        await openPromptEditor(store, { level, macros });
        this.refresh();
    }

    /**
     * @param {string} request
     * @param {boolean=} preview Show what will be sent first.
     */
    async #askAi(request, preview = this.#services.store.core.ai.previewFirst) {
        if (this.#aiRequest) {
            return;
        }
        const { store, notify, prepareAiRequest } = this.#services;
        const controller = new AbortController();
        this.#aiRequest = controller;
        this.refresh();
        const before = structuredClone(this.#style);
        let hasImage = false;
        try {
            const image = await this.#createImage();
            const prepared = await prepareAiRequest(this.#stChar, { style: before, request, image });
            if ((preview && !await previewRequest(prepared, store)) || controller.signal.aborted || this.#closed) {
                return;
            }
            hasImage = prepared.image !== null;
            const proposal = await sendRequest(prepared, controller.signal);
            if (!controller.signal.aborted && !this.#closed) {
                this.#ai.add({ ...proposal, request, base: before }, before);
                this.#showVersion();
                this.#keepAiResult(proposal, request, prepared);
            }
        }
        catch (error) {
            // Stopping can show up as any kind of error.
            if (!controller.signal.aborted) {
                console.error("[XDC] The AI request failed.", error);
                const reason = String(error?.cause?.message ?? error?.message ?? error);
                const image = `${/[.!?]$/.test(reason) ? "" : "."} It was asked with an image, which the model may not support.`;
                notify(`The AI couldn't change the style: ${reason}${hasImage ? image : ""}`, "error");
            }
        }
        finally {
            this.#aiRequest = null;
            if (!this.#closed) {
                this.refresh();
            }
        }
    }

    /** @returns {Promise<import("../ai/image.js").RequestImage?>} The image to send, if there's one. */
    async #createImage() {
        const { store, styleSheets } = this.#services;
        const { sendImage, model } = store.core.ai;
        if (!sendImage || getModelInfo(model).kind !== "chat") {
            return null;
        }
        const own = this.#imageInput.getOwn();
        if (own) {
            return { kind: "own", url: own, missingFonts: [] };
        }
        try {
            // Changes are usually shown a moment later.
            await styleSheets.flush(this.#stChar.type);
            // Only bubbles have a box in the chat too.
            return { kind: "preview", ...await drawElement(this.#previewMessage, getTextBackground(this.#stChar).background, this.#style.targets.bubbles) };
        }
        catch (error) {
            throw new Error(`The preview couldn't be drawn (${error?.message ?? error}). Use your own image, or turn off "Send an image".`);
        }
    }

    /**
     * The AI's versions would be lost when the editor closes.
     *
     * @param {import("../ai/parse.js").StyleProposal} proposal
     * @param {string} request
     * @param {import("../ai/request.js").PreparedRequest} prepared
     */
    async #keepAiResult({ style, name }, request, prepared) {
        try {
            await this.#services.revisions.addAutomatic(this.#stChar, style, { cause: "result", name, request, model: describeModel(prepared) });
            this.#revisionList.reload();
        }
        catch (error) {
            console.error("[XDC] The AI's style couldn't be saved as a revision.", error);
            this.#services.notify(`The AI's style couldn't be saved as a revision: ${error?.message ?? error}`, "warning");
        }
    }

    /** Makes the colors of the shown version readable that the AI chose. */
    #fixReadability() {
        const { current } = this.#ai;
        if (!current) {
            return;
        }
        const style = structuredClone(this.#style);
        current.adjusted = [...current.adjusted, ...makeReadable(style, current.base ?? this.#ai.applied, getTextBackground(this.#stChar))];
        current.unreadable = [];
        this.#change(target => Object.assign(target, style));
    }

    #refreshAi() {
        const { current, versions, index, isPending, revision } = this.#ai;
        this.#pendingBar.hidden = !isPending;
        const createApply = () => createButton("fa-check", revision ? "Restore" : "Apply", "Save this style.", () => this.#applyPending());
        const createDiscard = () => createButton("fa-xmark", "Discard", revision ? "Stop the preview." : "Go back to the saved style.", () => this.#discardPending());
        this.#pendingBar.replaceChildren(
            h("span", {}, h("i", { class: `fa-solid ${revision ? "fa-clock-rotate-left" : "fa-wand-magic-sparkles"}` }),
                revision ? ` Revision preview, not saved: ${revision.label}` : " AI preview, not saved."),
            h("div", { class: "dc-button-row" }, createApply(), createDiscard()));
        if (!current) {
            this.#aiResult.replaceChildren();
            return;
        }

        const step = (/** @type {number} */ offset, /** @type {string} */ icon, /** @type {string} */ title) => {
            const button = createButton(icon, "", title, () => {
                this.#ai.step(offset);
                this.#showVersion();
            });
            button.classList.toggle("disabled", !versions[index + offset]);
            return button;
        };
        const tryAgain = () => {
            const { request } = current;
            this.#ai.step(-1);
            this.#showVersion();
            this.#askAi(request);
        };
        this.#aiResult.replaceChildren(
            h("div", { class: "dc-ai-versions" },
                step(-1, "fa-chevron-left", "Earlier version"),
                h("b", {}, index === 0 ? "Before the AI" : `Version ${index} of ${versions.length - 1}`),
                step(1, "fa-chevron-right", "Later version"),
                h("span", { class: "dc-hint" }, isPending ? "not saved" : "saved")),
            ...(current.name ? [h("b", {}, current.name)] : []),
            ...(current.request ? [this.#hint(h("b", {}, "Request: "), current.request)] : []),
            ...(current.reason ? [h("div", {}, current.reason)] : []),
            ...(current.adjusted.length > 0 ? [this.#hint(`Made readable on the background: ${current.adjusted.join(", ")}.`)] : []),
            ...(current.unreadable.length > 0 ? [h("div", { class: "dc-ai-versions" }, this.#hint(`Hard to read on your theme: ${current.unreadable.join(", ")}.`),
                createButton("fa-wand-magic", "Fix", "Make them readable.", () => this.#fixReadability()))] : []),
            ...(current.ignored.length > 0 ? [this.#warning(`Ignored: ${current.ignored.join(", ")}.`)] : []),
            h("div", { class: "dc-button-row" },
                ...(isPending ? [createApply(), createDiscard()] : []),
                ...(index > 0 && !this.#aiRequest ? [createButton("fa-rotate-right", "Try again", "Ask for another version, with the same request and starting point.", tryAgain)] : []),
                ...(current.sent.length > 0 ? [createButton("fa-paper-plane", "What was sent", "Show the request this version comes from.", () => showSentRequests(current.sent))] : [])),
        );
    }

    //#endregion Content
}
