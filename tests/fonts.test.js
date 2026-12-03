import test from "node:test";
import assert from "node:assert/strict";
import { buildFontCss, getFontStack } from "../src/fonts/font-css.js";
import { DEFAULT_FALLBACK, guessFallback } from "../src/fonts/fallbacks.js";
import * as fallbacks from "../src/fonts/fallbacks.js";
import { FONT_CATEGORIES, getStyleSheetUrl, loadCatalog } from "../src/fonts/google-fonts.js";
import { createDefaultStyle, isDefaultStyle, sanitizeStyle, toFontFamily } from "../src/style/schema.js";

const fontOf = (font) => sanitizeStyle({ font }).font;

test("the list of Google fonts is valid", async () => {
    const catalog = await loadCatalog();
    assert.ok(catalog.size > 1500);
    for (const [family, font] of catalog) {
        assert.equal(toFontFamily(family), family);
        assert.ok(Object.hasOwn(FONT_CATEGORIES, font.category), family);
    }
});

test("every fallback is a Google font", async () => {
    const catalog = await loadCatalog();
    for (const family of [...fallbacks.COMMON_FONTS, "", "Some Mono", "My Handwriting", "Fancy Serif", "toString"]) {
        assert.ok(catalog.has(guessFallback(family)), `${family}: ${guessFallback(family)}`);
    }
    const source = (await import("node:fs")).readFileSync(new URL("../src/fonts/fallbacks.js", import.meta.url), "utf8");
    for (const [, target] of source.matchAll(/": "([^"]+)"/g)) {
        assert.ok(catalog.has(target), target);
    }
});

test("style sheet URLs only ask for styles that exist", () => {
    const font = { family: "Open Sans", category: "s", bold: true, italic: true, boldItalic: true };
    assert.equal(getStyleSheetUrl(font), "https://fonts.googleapis.com/css2?family=Open+Sans:ital,wght@0,400;0,700;1,400;1,700&display=swap");
    assert.equal(getStyleSheetUrl({ ...font, bold: false, italic: false, boldItalic: false }), "https://fonts.googleapis.com/css2?family=Open+Sans:wght@400&display=swap");
    assert.equal(getStyleSheetUrl(font, "A&B"), "https://fonts.googleapis.com/css2?family=Open+Sans&text=A%26B");
});

test("installed fonts always have a fallback, Google fonts don't need one", () => {
    assert.equal(fontOf({ source: "local", family: "Comic Sans MS" }).fallback, "Comic Neue");
    assert.equal(fontOf({ source: "local", family: "Unknown" }).fallback, DEFAULT_FALLBACK);
    assert.equal(fontOf({ source: "local", family: "Arial", fallback: "Caveat" }).fallback, "Caveat");
    assert.equal(fontOf({ source: "google", family: "Caveat" }).fallback, "");
    assert.equal(getFontStack(fontOf({ source: "local", family: "Arial" })), '"Arial", "Arimo", var(--xdc-theme-font, var(--mainFontFamily, sans-serif))');
    assert.equal(getFontStack(fontOf({ source: "google", family: "Caveat" })), '"Caveat", var(--xdc-theme-font, var(--mainFontFamily, sans-serif))');
    assert.equal(getFontStack(fontOf({ source: "google" })), null);
    assert.ok(isDefaultStyle(sanitizeStyle({ ...createDefaultStyle(), font: undefined })));
});

test("font names can't break out of CSS", () => {
    for (const bad of ['a"; } body { color: red', "a\\", "a;b", "url(x)", "a\nb", "<b>", "", "  ", 5, null, "x".repeat(81), "{}", "a/*"]) {
        assert.equal(toFontFamily(bad), "", String(bad));
    }
    for (const good of ["Caveat", "Noto Sans JP", "Segoe UI", "游ゴシック", "M+ 1p", " Arial "]) {
        assert.equal(toFontFamily(good), good.trim());
    }
});

test("fonts are used where they're wanted", () => {
    const css = (targets, size = 100) => buildFontCss("a", fontOf({ source: "google", family: "Caveat", size, targets }));
    assert.match(css({}), / q \{ font-family: "Caveat"/);
    assert.ok(!css({}).includes("font-size"));
    assert.match(css({}, 120), /font-size: 120%/);
    assert.match(css({ names: true }), /name_text/);
    // Sizes are relative, so they must not be applied to both the text and the dialogue inside it.
    assert.equal(css({ dialogue: true, other: true }, 120).match(/font-size/g).length, 1);
    assert.match(css({ dialogue: false, other: true }, 120), / q \{ font-family: var\(--xdc-theme-font, var\(--mainFontFamily, sans-serif\)\) !important; font-size: calc\(100% \/ 1.2\)/);
    assert.equal(css({ dialogue: false }), "");
    assert.equal(buildFontCss("a", createDefaultStyle().font), "");
});
