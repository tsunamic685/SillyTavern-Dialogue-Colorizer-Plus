import { FONT_CATEGORIES, loadCatalog } from "../fonts/google-fonts.js";
import { h } from "./controls.js";

const CHUNK = 30;
/** How long a row has to be in view before its preview is loaded, so scrolling past doesn't load hundreds. */
const PREVIEW_DELAY = 150;

/**
 * A searchable list of Google fonts, each shown in its own letters.
 *
 * @param {object} options
 * @param {string} options.label
 * @param {import("../st/font-loader.js").FontLoader} options.fontLoader
 * @param {() => string} options.get
 * @param {(family: string) => void} options.set
 * @returns {import("./controls.js").Control}
 */
export function createFontPicker({ label, fontLoader, get, set }) {
    const search = h("input", { type: "search", class: "text_pole", placeholder: "Search fonts…", "aria-label": `${label}: search` });
    const category = h("select", { class: "text_pole", "aria-label": `${label}: category` },
        h("option", { value: "" }, "All categories"),
        ...Object.entries(FONT_CATEGORIES).map(([value, text]) => h("option", { value }, text)));
    const list = h("div", { class: "dc-font-list", role: "listbox", "aria-label": label, tabIndex: -1 });
    const count = h("small", { class: "dc-hint" });
    const element = h("div", { class: "dc-group-body" }, h("div", { class: "dc-font-filter" }, search, category), list, count);

    /** @type {import("../fonts/google-fonts.js").GoogleFont[]} */
    let matches = [];
    let shown = 0;
    /** @type {WeakMap<Element, ReturnType<typeof setTimeout>>} */
    const timers = new WeakMap();
    /** @type {WeakMap<Element, import("../fonts/google-fonts.js").GoogleFont>} */
    const fonts = new WeakMap();

    const observer = new IntersectionObserver((entries) => {
        for (const { target, isIntersecting } of entries) {
            clearTimeout(timers.get(target));
            const font = fonts.get(target);
            if (isIntersecting && font) {
                timers.set(target, setTimeout(async () => {
                    observer.unobserve(target);
                    const name = await fontLoader.loadPreview(font);
                    if (name) {
                        /** @type {HTMLElement} */ (target).style.fontFamily = `"${name}"`;
                    }
                }, PREVIEW_DELAY));
            }
        }
    }, { root: list });

    function showMore() {
        const chunk = matches.slice(shown, shown + CHUNK);
        shown += chunk.length;
        list.append(...chunk.map(font => {
            const name = h("span", { class: "dc-font-name" }, font.family);
            const row = h("button", { type: "button", class: "dc-font", role: "option", "data-family": font.family },
                name, h("small", {}, FONT_CATEGORIES[font.category]));
            row.addEventListener("click", () => set(font.family));
            fonts.set(name, font);
            observer.observe(name);
            return row;
        }));
        markSelected();
    }

    function markSelected() {
        const family = get();
        for (const row of list.children) {
            row.setAttribute("aria-selected", String(/** @type {HTMLElement} */ (row).dataset.family === family));
        }
    }

    async function filter() {
        const all = [...(await loadCatalog()).values()];
        const query = search.value.trim().toLowerCase();
        matches = all.filter(font => (!category.value || font.category === category.value) && font.family.toLowerCase().includes(query));
        // The selected font is always easy to find.
        const selected = matches.findIndex(font => font.family === get());
        if (selected > 0) {
            matches.unshift(...matches.splice(selected, 1));
        }
        observer.disconnect();
        list.replaceChildren();
        list.scrollTop = 0;
        shown = 0;
        showMore();
        count.textContent = `${matches.length} fonts, most popular first.`;
    }

    list.addEventListener("scroll", () => {
        if (shown < matches.length && list.scrollTop + list.clientHeight > list.scrollHeight - 200) {
            showMore();
        }
    });
    list.addEventListener("keydown", (event) => {
        const offset = { ArrowUp: -1, ArrowDown: 1 }[event.key];
        const rows = [...list.children];
        if (offset) {
            event.preventDefault();
            /** @type {HTMLElement?} */ (rows[rows.indexOf(/** @type {Element} */ (document.activeElement)) + offset])?.focus();
        }
    });
    search.addEventListener("input", filter);
    search.addEventListener("keydown", (event) => {
        if (event.key === "Enter") {
            event.preventDefault();
        }
    });
    category.addEventListener("change", filter);

    // Nothing is loaded before the picker is actually shown.
    const start = new IntersectionObserver((entries) => {
        if (entries.some(entry => entry.isIntersecting)) {
            start.disconnect();
            filter();
        }
    });
    start.observe(element);

    return { element, sync: markSelected };
}
