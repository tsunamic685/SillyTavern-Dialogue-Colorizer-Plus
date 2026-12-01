/** How long to wait for style sheets that a theme imports. */
const IMPORT_TIMEOUT = 3000;

/**
 * Families can be quoted, depending on the browser.
 *
 * @param {string} family
 */
const unquote = (family) => family.trim().replace(/^(["'])(.*)\1$/, "$2");

/**
 * Collects the families that readable style sheets declare.
 *
 * @param {CSSStyleSheet} sheet
 * @param {Set<string>} families
 */
function collectFamilies(sheet, families) {
    let rules;
    try {
        rules = sheet.cssRules;
    }
    catch {
        // From another site.
        return;
    }
    for (const rule of rules) {
        if (rule instanceof CSSFontFaceRule) {
            families.add(unquote(rule.style.getPropertyValue("font-family")));
        }
        else if (rule instanceof CSSImportRule && rule.styleSheet) {
            collectFamilies(rule.styleSheet, families);
        }
    }
}

/** Finds out about the fonts of the current theme, including ones imported by its custom CSS. */
export class ThemeFonts {
    /** @type {(() => void)[]} */
    #listeners = [];

    /** Families loaded by this extension. @type {() => Iterable<string>} */
    #getOwnFamilies;

    /** @param {() => Iterable<string>} getOwnFamilies */
    constructor(getOwnFamilies) {
        this.#getOwnFamilies = getOwnFamilies;
        this.#observe();
        this.#update();
    }

    /** SillyTavern's element for the custom CSS of themes. @returns {HTMLStyleElement?} */
    get #customStyle() {
        return /** @type {HTMLStyleElement?} */ (document.getElementById("custom-style"));
    }

    /** @param {() => void} listener Called when the theme's fonts may have changed. */
    onChanged(listener) {
        this.#listeners.push(listener);
    }

    /**
     * The fonts that the theme imports: those that are known to the page, but don't come from SillyTavern,
     * other extensions or this one.
     *
     * @returns {string[]}
     */
    list() {
        // Going through all style sheets isn't cheap, and this is called often.
        const key = `${document.fonts.size}|${document.styleSheets.length}|${[...this.#getOwnFamilies()].join()}`;
        if (key !== this.#listKey) {
            this.#listKey = key;
            this.#families = this.#findFamilies();
        }
        return this.#families;
    }

    #listKey = "";
    /** @type {string[]} */
    #families = [];

    #findFamilies() {
        const known = new Set(this.#getOwnFamilies());
        for (const sheet of document.styleSheets) {
            if (sheet.ownerNode !== this.#customStyle) {
                collectFamilies(sheet, known);
            }
        }
        // Fonts can be declared but fail to load, like from a dead link. They're only tried once they're used.
        const families = [...document.fonts].filter(font => font.status !== "error").map(font => unquote(font.family)).filter(family => !family.startsWith("xdc-preview "));
        // A theme may import a family that is also known from elsewhere.
        const custom = new Set();
        if (this.#customStyle?.sheet) {
            collectFamilies(this.#customStyle.sheet, custom);
        }
        return [...new Set(families.filter(family => !known.has(family) || custom.has(family)))].sort();
    }

    /** Waits until style sheets imported by the theme have been loaded, so their fonts are known. */
    async whenReady() {
        const style = this.#customStyle;
        const isLoading = style?.sheet && [...style.sheet.cssRules].some(rule => rule instanceof CSSImportRule && !rule.styleSheet);
        if (style && isLoading) {
            await new Promise(resolve => {
                style.addEventListener("load", resolve, { once: true });
                style.addEventListener("error", resolve, { once: true });
                setTimeout(resolve, IMPORT_TIMEOUT);
            });
        }
    }

    #observe() {
        /** @type {Element?} */
        let observed = null;
        const content = new MutationObserver(() => this.#update());
        const attach = () => {
            const style = this.#customStyle;
            if (style && style !== observed) {
                observed = style;
                content.observe(style, { childList: true, characterData: true, subtree: true });
                // Also fires after everything it imports has been loaded.
                style.addEventListener("load", () => {
                    this.#lastCss = "";
                    this.#update();
                });
                this.#update();
            }
        };
        attach();
        new MutationObserver(attach).observe(document.head, { childList: true });
        document.fonts.addEventListener("loadingerror", () => {
            this.#listKey = "";
            this.#listeners.forEach(listener => listener());
        });
        // Themes also change variables on the root element.
        new MutationObserver(() => this.#update()).observe(document.documentElement, { attributeFilter: ["style"] });
    }

    #lastFont = "";
    #lastCss = "";

    #update() {
        const chat = document.getElementById("chat");
        if (!chat) {
            return;
        }
        // Messages can have a font of their own in themes, but that of this extension must not be picked up.
        const unstyled = document.querySelector("#chat .mes .mes_block");
        const font = getComputedStyle(unstyled ?? chat).fontFamily;
        const css = this.#customStyle?.textContent ?? "";
        if (font !== this.#lastFont) {
            this.#lastFont = font;
            // Not only the chat: the preview in the editor uses it too.
            document.body.style.setProperty("--xdc-theme-font", font);
        }
        else if (css === this.#lastCss) {
            return;
        }
        this.#lastCss = css;
        this.#listKey = "";
        this.#listeners.forEach(listener => listener());
    }

    /** Call when messages were added, as the first one shows what font messages have. */
    refresh() {
        this.#update();
    }
}
