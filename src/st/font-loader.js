import { getStyleSheetUrl, loadCatalog } from "../fonts/google-fonts.js";
import { FontSource } from "../style/constants.js";
import { ThemeFonts } from "./theme-fonts.js";

/** @typedef {import("../style/schema.js").FontStyle} FontStyle */

const TEST_TEXT = "mmmmmmmmmmlliWQ@&0129 wiggly";
const TEST_BASES = ["monospace", "serif", "sans-serif"];

/** Loads fonts that are used, and finds out which fonts are available without loading them. */
export class FontLoader {
    #isGoogleAllowed;
    /** @type {Map<string, HTMLLinkElement?>} Null while the list of fonts is being loaded. */
    #loaded = new Map();
    /** @type {Map<string, Promise<string?>>} */
    #previews = new Map();
    /** @type {Map<string, boolean>} */
    #installed = new Map();
    /** @type {CanvasRenderingContext2D?} */
    #canvas = null;

    /** @param {() => boolean} isGoogleAllowed */
    constructor(isGoogleAllowed) {
        this.#isGoogleAllowed = isGoogleAllowed;
        this.theme = new ThemeFonts(() => this.#loaded.keys());
        this.theme.onChanged(() => this.#installed.clear());
    }

    get isGoogleAllowed() {
        return this.#isGoogleAllowed();
    }

    /**
     * Loads what a font needs on this device. Fallbacks are only loaded where the font itself is missing.
     *
     * @param {FontStyle} font
     */
    async ensure(font) {
        if (font.source === FontSource.GOOGLE) {
            await this.#loadGoogle(font.family);
        }
        else if (font.source === FontSource.LOCAL && font.family && this.isGoogleAllowed) {
            await this.theme.whenReady();
            if (!this.isAvailable(font.family)) {
                await this.#loadGoogle(font.fallback);
            }
        }
    }

    /** Removes everything from Google if it isn't allowed anymore. */
    removeDisallowed() {
        if (!this.isGoogleAllowed) {
            this.#loaded.forEach(link => link?.remove());
            this.#loaded.clear();
        }
    }

    /** @param {string} family */
    async #loadGoogle(family) {
        if (!family || !this.isGoogleAllowed || this.#loaded.has(family)) {
            return;
        }
        this.#loaded.set(family, null);
        const font = (await loadCatalog()).get(family);
        if (!font) {
            console.warn(`[XDC] '${family}' isn't a known Google font.`);
            return;
        }
        if (!this.isGoogleAllowed) {
            // Turned off while the list was being loaded.
            this.#loaded.delete(family);
            return;
        }
        const link = document.createElement("link");
        link.rel = "stylesheet";
        link.href = getStyleSheetUrl(font);
        link.dataset.xdcFont = family;
        link.addEventListener("error", () => {
            // Text uses the theme's font meanwhile. Try again the next time styles are updated.
            console.warn(`[XDC] Couldn't load the Google font '${family}'.`);
            this.#loaded.delete(family);
            link.remove();
        });
        this.#loaded.set(family, link);
        document.head.appendChild(link);
    }

    /**
     * Loads only the letters of a font's own name. Under another name, as the rest of its letters would be missing
     * wherever else the font is used.
     *
     * @param {import("../fonts/google-fonts.js").GoogleFont} font
     * @returns {Promise<string?>} The name to use, or `null` if it couldn't be loaded.
     */
    loadPreview(font) {
        if (!this.isGoogleAllowed) {
            return Promise.resolve(null);
        }
        let preview = this.#previews.get(font.family);
        if (!preview) {
            preview = this.#loadPreview(font).catch(() => {
                this.#previews.delete(font.family);
                return null;
            });
            this.#previews.set(font.family, preview);
        }
        return preview;
    }

    /** @param {import("../fonts/google-fonts.js").GoogleFont} font */
    async #loadPreview(font) {
        const response = await fetch(getStyleSheetUrl(font, font.family));
        const url = (await response.text()).match(/url\((https:\/\/fonts\.gstatic\.com\/[^)"']+)\)/)?.[1];
        if (!response.ok || !url) {
            return null;
        }
        const name = `xdc-preview ${font.family}`;
        document.fonts.add(await new FontFace(name, `url(${url})`).load());
        return name;
    }

    /**
     * Whether a font can be used on this device without loading it from Google.
     *
     * @param {string} family
     * @returns {"theme" | "installed" | null}
     */
    isAvailable(family) {
        if (this.theme.list().includes(family)) {
            return "theme";
        }
        return this.isInstalled(family) ? "installed" : null;
    }

    /**
     * Whether a font is installed on this device: text then has a different width than without it.
     *
     * @param {string} family
     */
    isInstalled(family) {
        let installed = this.#installed.get(family);
        if (installed === undefined) {
            this.#canvas ??= document.createElement("canvas").getContext("2d");
            const canvas = this.#canvas;
            const measure = (/** @type {string} */ stack) => {
                if (!canvas) {
                    return 0;
                }
                canvas.font = `72px ${stack}`;
                return canvas.measureText(TEST_TEXT).width;
            };
            installed = TEST_BASES.some(base => measure(`"${family}", ${base}`) !== measure(base));
            this.#installed.set(family, installed);
        }
        return installed;
    }

    /** Whether the browser can list all installed fonts, after asking the user. */
    get canListInstalled() {
        return "queryLocalFonts" in window;
    }

    /** @returns {Promise<string[]>} */
    async listInstalled() {
        const fonts = await /** @type {any} */ (window).queryLocalFonts();
        return [...new Set(fonts.map((/** @type {{ family: string }} */ font) => font.family))].sort();
    }
}
