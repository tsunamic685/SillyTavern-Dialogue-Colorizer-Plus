/**
 * @typedef {object} GoogleFont
 * @property {string} family
 * @property {string} category One of the keys of {@link FONT_CATEGORIES}.
 * @property {boolean} bold
 * @property {boolean} italic
 * @property {boolean} boldItalic
 */

export const FONT_CATEGORIES = /** @type {Record<string, string>} */ ({
    s: "Sans serif", r: "Serif", d: "Display", h: "Handwriting", m: "Monospace",
});

/** @type {Promise<Map<string, GoogleFont>>?} */
let catalog = null;

/**
 * The bundled list of families, most popular first. Only loaded when it's needed.
 *
 * @returns {Promise<Map<string, GoogleFont>>}
 */
export function loadCatalog() {
    catalog ??= import("./google-fonts-data.js").then(module => parseCatalog(module.default));
    return catalog;
}

/**
 * @param {string} data
 * @returns {Map<string, GoogleFont>}
 */
export function parseCatalog(data) {
    return new Map(data.split("\n").map(line => {
        const [family, info] = line.split("|");
        const styles = Number(info.slice(1));
        return [family, { family, category: info[0], bold: (styles & 1) !== 0, italic: (styles & 2) !== 0, boldItalic: (styles & 4) !== 0 }];
    }));
}

/**
 * @param {GoogleFont} font
 * @param {string=} text Only get these letters, in the regular style.
 * @returns {string} The URL of the font's style sheet. Google refuses styles a font doesn't have.
 */
export function getStyleSheetUrl(font, text) {
    const family = font.family.replaceAll(" ", "+");
    if (text !== undefined) {
        return `https://fonts.googleapis.com/css2?family=${family}&text=${encodeURIComponent(text)}`;
    }
    const styles = ["0,400", ...(font.bold ? ["0,700"] : []), ...(font.italic ? ["1,400"] : []), ...(font.boldItalic ? ["1,700"] : [])];
    const axes = font.italic || font.boldItalic
        ? `ital,wght@${styles.join(";")}`
        : `wght@${styles.map(style => style.slice(2)).join(";")}`;
    return `https://fonts.googleapis.com/css2?family=${family}:${axes}&display=swap`;
}
