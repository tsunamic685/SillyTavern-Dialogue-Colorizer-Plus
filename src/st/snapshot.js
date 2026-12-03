/** Drawn larger than on the screen, so small text can be recognized. */
const SCALE = 2;
const PADDING = 12;
const SVG_NS = "http://www.w3.org/2000/svg";
const LOAD_TIMEOUT = 5000;

/**
 * @param {Blob} blob
 * @returns {Promise<string>}
 */
export function toDataUrl(blob) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(blob);
    });
}

/** @param {string} family */
const normalizeFamily = (family) => family.trim().replace(/^(["'])(.*)\1$/, "$2").toLowerCase();

/**
 * Copies how an element looks at this moment into the styles of its copy, as the page's style sheets don't apply to images.
 *
 * @param {Element} source
 * @param {HTMLElement} copy
 */
function copyStyles(source, copy) {
    const computed = getComputedStyle(source);
    let css = "";
    for (const name of computed) {
        // Values are already resolved, and a copied animation would start over.
        if (!name.startsWith("--") && !/^(animation|transition)/.test(name)) {
            css += `${name}:${computed.getPropertyValue(name)};`;
        }
    }
    copy.setAttribute("style", `${css}animation:none;transition:none;`);
    for (const attribute of [...copy.attributes]) {
        if (attribute.name !== "style") {
            copy.removeAttribute(attribute.name);
        }
    }
    for (let i = 0; i < source.children.length; i++) {
        copyStyles(source.children[i], /** @type {HTMLElement} */ (copy.children[i]));
    }
}

/**
 * @param {Element} element
 * @returns {Set<string>} The normalized names of all fonts it asks for.
 */
function getFamilies(element) {
    return new Set([element, ...element.querySelectorAll("*")].flatMap(child => getComputedStyle(child).fontFamily.split(",").map(normalizeFamily)));
}

/**
 * @param {CSSStyleSheet} sheet
 * @param {string} base
 * @returns {{ rule: CSSFontFaceRule, base: string }[]}
 */
function collectFontFaces(sheet, base) {
    let rules;
    try {
        rules = [...sheet.cssRules];
    }
    catch {
        return [];
    }
    return rules.flatMap(rule => {
        if (rule instanceof CSSFontFaceRule) {
            return [{ rule, base }];
        }
        return rule instanceof CSSImportRule && rule.styleSheet ? collectFontFaces(rule.styleSheet, rule.styleSheet.href ?? base) : [];
    });
}

/**
 * Whether a font face has any of the letters.
 *
 * @param {string} range A `unicode-range`.
 * @param {number[]} codes
 */
function coversAny(range, codes) {
    if (!range) {
        return true;
    }
    return range.split(",").some(part => {
        const match = part.trim().match(/^U\+([0-9A-F?]+)(?:-([0-9A-F]+))?$/i);
        if (!match) {
            return true;
        }
        const start = parseInt(match[1].replace(/\?/g, "0"), 16);
        const end = parseInt(match[2] ?? match[1].replace(/\?/g, "F"), 16);
        return codes.some(code => code >= start && code <= end);
    });
}

/**
 * Images can't load fonts, so they have to be part of it. Only ones that the page already uses are.
 *
 * @param {Element} element
 * @returns {Promise<{ css: string, missing: string[] }>}
 */
async function embedFonts(element) {
    const families = getFamilies(element);
    const codes = [...new Set(element.textContent ?? "")].map(letter => letter.codePointAt(0) ?? 0);
    const faces = [...document.styleSheets].flatMap(sheet => collectFontFaces(sheet, sheet.href ?? document.baseURI));
    // The style sheets of other sites can't be read from the page, but loaded again: those of Google Fonts allow it.
    const links = [...document.querySelectorAll("link[data-xdc-font]")].map(link => /** @type {HTMLLinkElement} */ (link));
    for (const link of links.filter(({ dataset }) => families.has(normalizeFamily(dataset.xdcFont ?? "")))) {
        const sheet = new CSSStyleSheet();
        try {
            sheet.replaceSync(await (await fetch(link.href, { cache: "force-cache" })).text());
            faces.push(...collectFontFaces(sheet, link.href));
        }
        catch {
            // Reported below, as nothing is embedded for it.
        }
    }

    /** @type {Set<string>} */
    const missing = new Set(links.map(({ dataset }) => dataset.xdcFont ?? "").filter(family => families.has(normalizeFamily(family))));
    const embedded = await Promise.all(faces.map(async ({ rule, base }) => {
        const family = rule.style.getPropertyValue("font-family");
        const name = normalizeFamily(family);
        if (!families.has(name) || !coversAny(rule.style.getPropertyValue("unicode-range"), codes)) {
            return "";
        }
        const url = rule.style.getPropertyValue("src").match(/url\((["']?)(.+?)\1\)/)?.[2];
        if (!url) {
            return "";
        }
        try {
            const response = await fetch(new URL(url, base), { cache: "force-cache", signal: AbortSignal.timeout(LOAD_TIMEOUT) });
            if (!response.ok) {
                throw new Error(String(response.status));
            }
            const data = await toDataUrl(await response.blob());
            missing.forEach(other => normalizeFamily(other) === name && missing.delete(other));
            const descriptors = ["font-weight", "font-style", "font-stretch", "unicode-range"]
                .map(key => [key, rule.style.getPropertyValue(key)]).filter(([, value]) => value).map(([key, value]) => `${key}:${value};`).join("");
            return `@font-face{font-family:${family};src:url("${data}");${descriptors}}`;
        }
        catch {
            missing.add(family.replace(/["']/g, ""));
            return "";
        }
    }));
    return { css: embedded.join(""), missing: [...missing] };
}

/**
 * @param {string} url
 * @returns {Promise<HTMLImageElement>}
 */
async function loadImage(url) {
    const image = new Image();
    image.src = url;
    await image.decode();
    return image;
}

/**
 * Draws an element as it looks at this moment. Browsers can't do that themselves.
 *
 * @param {HTMLElement} element Without images in it.
 * @param {readonly [number, number, number]} background What it's drawn on.
 * @param {boolean} hasBox Whether to draw its own background and border.
 * @returns {Promise<{ url: string, missingFonts: string[] }>} A PNG as a data URL, and fonts that couldn't be drawn.
 */
export async function drawElement(element, background, hasBox) {
    await document.fonts.ready;
    const { width, height } = element.getBoundingClientRect();
    if (width === 0 || height === 0) {
        throw new Error("The preview isn't visible.");
    }
    const copy = /** @type {HTMLElement} */ (element.cloneNode(true));
    copyStyles(element, copy);
    Object.assign(copy.style, { margin: "0", boxSizing: "border-box", width: `${width}px`, height: `${height}px`, flex: "none", position: "static" });
    if (!hasBox) {
        Object.assign(copy.style, { background: "none", borderColor: "transparent", boxShadow: "none" });
    }
    copy.setAttribute("xmlns", "http://www.w3.org/1999/xhtml");
    const fonts = await embedFonts(element);

    const size = { width: Math.ceil(width + PADDING * 2), height: Math.ceil(height + PADDING * 2) };
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("width", String(size.width * SCALE));
    svg.setAttribute("height", String(size.height * SCALE));
    svg.setAttribute("viewBox", `0 0 ${size.width} ${size.height}`);
    const style = document.createElementNS(SVG_NS, "style");
    // The page's quotation marks are part of the text, but browsers add their own again.
    style.textContent = `${fonts.css}*::before,*::after{content:none!important}`;
    const content = document.createElementNS(SVG_NS, "foreignObject");
    for (const [key, value] of Object.entries({ x: PADDING, y: PADDING, width: size.width - PADDING, height: size.height - PADDING })) {
        content.setAttribute(key, String(value));
    }
    // Glows reach beyond it.
    content.setAttribute("style", "overflow:visible");
    content.append(copy);
    svg.append(style, content);

    // Not a blob: some browsers don't allow reading those back.
    const image = await loadImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(svg))}`);
    const canvas = document.createElement("canvas");
    canvas.width = size.width * SCALE;
    canvas.height = size.height * SCALE;
    const context = canvas.getContext("2d");
    if (!context) {
        throw new Error("The browser can't draw images.");
    }
    context.fillStyle = `rgb(${background.join(" ")})`;
    context.fillRect(0, 0, canvas.width, canvas.height);
    // The first time, fonts may not be decoded yet.
    await new Promise(resolve => setTimeout(resolve, fonts.css ? 100 : 0));
    context.drawImage(image, 0, 0);
    return { url: canvas.toDataURL("image/png"), missingFonts: fonts.missing };
}
