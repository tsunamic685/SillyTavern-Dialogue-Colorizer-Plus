/** Similar Google fonts for common installed fonts. Many of these have the same letter widths. */
const SIMILAR_FONTS = /** @type {Record<string, string>} */ ({
    "arial": "Arimo", "helvetica": "Arimo", "helvetica neue": "Arimo", "liberation sans": "Arimo",
    "times new roman": "Tinos", "times": "Tinos", "liberation serif": "Tinos",
    "courier new": "Cousine", "courier": "Cousine", "liberation mono": "Cousine",
    "calibri": "Carlito", "cambria": "Caladea", "georgia": "Gelasio", "candara": "Carlito", "constantia": "Gelasio", "corbel": "Carlito",
    "comic sans ms": "Comic Neue", "chalkboard": "Comic Neue", "impact": "Anton", "arial black": "Archivo Black",
    "verdana": "Noto Sans", "dejavu sans": "Noto Sans", "tahoma": "Noto Sans", "segoe ui": "Open Sans", "trebuchet ms": "Fira Sans",
    "san francisco": "Inter", "sf pro": "Inter", "century gothic": "Questrial", "futura": "Jost", "gill sans": "Cabin", "gill sans mt": "Cabin",
    "palatino": "EB Garamond", "palatino linotype": "EB Garamond", "book antiqua": "EB Garamond", "garamond": "EB Garamond",
    "baskerville": "Libre Baskerville", "didot": "Playfair Display", "bodoni mt": "Bodoni Moda", "rockwell": "Rokkitt",
    "consolas": "Inconsolata", "menlo": "Cousine", "monaco": "Cousine", "lucida console": "Cousine", "dejavu sans mono": "Cousine",
    "brush script mt": "Yesteryear", "segoe script": "Caveat", "segoe print": "Patrick Hand", "lucida handwriting": "Kalam",
    "papyrus": "Macondo", "old english text mt": "UnifrakturMaguntia",
});

export const DEFAULT_FALLBACK = "Noto Sans";

/**
 * @param {string} family An installed font.
 * @returns {string} A Google font to use where it isn't installed.
 */
export function guessFallback(family) {
    const name = family.trim().toLowerCase();
    if (Object.hasOwn(SIMILAR_FONTS, name)) {
        return SIMILAR_FONTS[name];
    }
    if (/mono|code|console|typewriter/.test(name)) {
        return "Cousine";
    }
    if (/script|hand|brush|callig/.test(name)) {
        return "Caveat";
    }
    if (/serif|roman|garamond|book/.test(name) && !/sans/.test(name)) {
        return "Tinos";
    }
    return DEFAULT_FALLBACK;
}

/** Common fonts to look for on devices that don't let pages list fonts. */
export const COMMON_FONTS = [
    "American Typewriter", "Andale Mono", "Arial", "Arial Black", "Avenir", "Baskerville", "Bodoni MT", "Book Antiqua", "Bradley Hand",
    "Brush Script MT", "Calibri", "Cambria", "Candara", "Cantarell", "Century Gothic", "Chalkboard", "Comic Sans MS", "Consolas",
    "Constantia", "Copperplate", "Corbel", "Courier New", "DejaVu Sans", "DejaVu Sans Mono", "DejaVu Serif", "Didot",
    "Franklin Gothic Medium", "Futura", "Garamond", "Georgia", "Gill Sans", "Gill Sans MT", "Helvetica", "Helvetica Neue", "Impact",
    "Ink Free", "Liberation Mono", "Liberation Sans", "Liberation Serif", "Lucida Console", "Lucida Handwriting", "Marker Felt", "Menlo",
    "Monaco", "Noto Mono", "Noto Sans", "Noto Serif", "Old English Text MT", "Optima", "Palatino", "Palatino Linotype", "Papyrus",
    "Rockwell", "Segoe Print", "Segoe Script", "Segoe UI", "Snell Roundhand", "Tahoma", "Times New Roman", "Trebuchet MS", "Ubuntu",
    "Ubuntu Mono", "Verdana", "Zapfino",
];
