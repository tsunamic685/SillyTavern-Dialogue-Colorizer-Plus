/**
 * Reads CSS just enough to edit it by hand-made controls, and edits only the text that changes. Anything that isn't
 * understood stays exactly as it was, comments and mistakes included, so code written by people or an AI survives.
 *
 * @typedef {object} Declaration
 * @property {number} start Of the declaration, without the `;`.
 * @property {number} end After the declaration, without the `;`.
 * @property {number} separatorEnd After the `;` that ends it, if there is one.
 * @property {string} property Empty if it isn't a declaration, like a line without a `:`.
 * @property {string} value Without `!important`.
 * @property {number} valueStart
 * @property {number} valueEnd After the value and its `!important`.
 * @property {boolean} important
 *
 * @typedef {object} StyleRule
 * @property {"rule"} kind
 * @property {number} start
 * @property {number} end After the `}`.
 * @property {string} selector
 * @property {number} selectorStart
 * @property {number} selectorEnd
 * @property {number} bodyStart After the `{`.
 * @property {number} bodyEnd At the `}`.
 * @property {Declaration[]} declarations
 * @property {boolean} nested Has rules inside it, which only the code view edits.
 *
 * @typedef {object} OtherBlock At-rules like `@import` and `@keyframes`, and text that isn't a complete rule.
 * @property {"at" | "junk"} kind
 * @property {number} start
 * @property {number} end
 * @property {string} name The at-rule's name, like `keyframes`; empty for junk.
 * @property {string} prelude What's between the name and the block or `;`.
 *
 * @typedef {StyleRule | OtherBlock} CssItem
 */

/**
 * @param {string} text
 * @param {number} i At a `/*`.
 * @returns {number} After the comment.
 */
function skipComment(text, i) {
    const end = text.indexOf("*/", i + 2);
    return end === -1 ? text.length : end + 2;
}

/**
 * @param {string} text
 * @param {number} i At a quote.
 * @returns {number} After the string.
 */
function skipString(text, i) {
    const quote = text[i];
    for (let j = i + 1; j < text.length; j++) {
        if (text[j] === "\\") {
            j++;
        }
        else if (text[j] === quote || text[j] === "\n") {
            return j + 1;
        }
    }
    return text.length;
}

/**
 * Finds the first of some characters outside of comments, strings, brackets and parentheses.
 *
 * @param {string} text
 * @param {number} from
 * @param {number} to
 * @param {string} chars
 * @returns {number} Its index, or `to` if there's none.
 */
function findTopLevel(text, from, to, chars) {
    let depth = 0;
    for (let i = from; i < to; i++) {
        const char = text[i];
        if (char === "/" && text[i + 1] === "*") {
            i = skipComment(text, i) - 1;
        }
        else if (char === "\"" || char === "'") {
            i = skipString(text, i) - 1;
        }
        else if (char === "(" || char === "[") {
            depth++;
        }
        else if ((char === ")" || char === "]") && depth > 0) {
            depth--;
        }
        else if (depth === 0 && chars.includes(char)) {
            return i;
        }
    }
    return to;
}

/**
 * @param {string} text
 * @param {number} i At a `{`.
 * @returns {number} At the `}` that closes it, or the end of the text.
 */
function findBlockEnd(text, i) {
    let depth = 0;
    for (let j = i; j < text.length; j++) {
        const char = text[j];
        if (char === "/" && text[j + 1] === "*") {
            j = skipComment(text, j) - 1;
        }
        else if (char === "\"" || char === "'") {
            j = skipString(text, j) - 1;
        }
        else if (char === "{") {
            depth++;
        }
        else if (char === "}" && --depth === 0) {
            return j;
        }
    }
    return text.length;
}

/** @param {string} text */
const withoutComments = (text) => text.replace(/\/\*[\s\S]*?(\*\/|$)/g, " ");

/**
 * @param {string} text
 * @param {number} from
 * @param {number} to
 * @returns {[number, number]} Without whitespace and comments at either end.
 */
function trimRange(text, from, to) {
    let start = from;
    let end = to;
    for (;;) {
        while (start < end && /\s/.test(text[start])) {
            start++;
        }
        if (text.startsWith("/*", start)) {
            start = Math.min(end, skipComment(text, start));
            continue;
        }
        break;
    }
    for (;;) {
        while (end > start && /\s/.test(text[end - 1])) {
            end--;
        }
        if (end - start >= 4 && text.startsWith("*/", end - 2)) {
            const open = text.lastIndexOf("/*", end - 3);
            if (open >= start) {
                end = open;
                continue;
            }
        }
        break;
    }
    return [start, end];
}

/**
 * @param {string} text
 * @param {number} bodyStart
 * @param {number} bodyEnd
 * @returns {Declaration[]}
 */
function parseDeclarations(text, bodyStart, bodyEnd) {
    /** @type {Declaration[]} */
    const declarations = [];
    let i = bodyStart;
    while (i < bodyEnd) {
        const semicolon = findTopLevel(text, i, bodyEnd, ";");
        const [start, end] = trimRange(text, i, semicolon);
        if (end > start) {
            const colon = findTopLevel(text, start, end, ":");
            const separatorEnd = semicolon < bodyEnd ? semicolon + 1 : end;
            if (colon === end) {
                declarations.push({ start, end, separatorEnd, property: "", value: "", valueStart: end, valueEnd: end, important: false });
            }
            else {
                const property = withoutComments(text.slice(start, colon)).trim();
                const [valueStart, valueEnd] = trimRange(text, colon + 1, end);
                let value = text.slice(valueStart, valueEnd);
                const important = /!\s*important\s*$/i.test(withoutComments(value));
                if (important) {
                    value = value.replace(/\s*!\s*important\s*$/i, "");
                }
                // A property name is one word; anything else is a mistake that's kept as it is.
                declarations.push({
                    start, end, separatorEnd, property: /^(--)?[a-zA-Z_-][\w-]*$/.test(property) ? property : "",
                    value: value.trim(), valueStart, valueEnd, important,
                });
            }
        }
        i = semicolon + 1;
    }
    return declarations;
}

/**
 * @param {string} text
 * @returns {CssItem[]} The top-level items, in order.
 */
export function parseCss(text) {
    /** @type {CssItem[]} */
    const items = [];
    let i = 0;
    while (i < text.length) {
        const [start] = trimRange(text, i, text.length);
        if (start >= text.length) {
            break;
        }
        if (text[start] === "@") {
            const stop = findTopLevel(text, start, text.length, ";{}");
            const name = /^@([\w-]+)/.exec(text.slice(start))?.[1] ?? "";
            const prelude = withoutComments(text.slice(start + 1 + name.length, stop)).trim();
            const end = text[stop] === "{" ? Math.min(text.length, findBlockEnd(text, stop) + 1) : Math.min(text.length, stop + 1);
            items.push({ kind: "at", start, end, name: name.toLowerCase(), prelude });
            i = end;
            continue;
        }
        const brace = findTopLevel(text, start, text.length, "{;}");
        if (text[brace] !== "{") {
            // Not a rule, like a stray `}` or a declaration outside of any rule.
            const end = Math.min(text.length, brace + 1);
            items.push({ kind: "junk", start, end, name: "", prelude: "" });
            i = end;
            continue;
        }
        const bodyEnd = findBlockEnd(text, brace);
        if (bodyEnd >= text.length) {
            items.push({ kind: "junk", start, end: text.length, name: "", prelude: "" });
            break;
        }
        const [selectorStart, selectorEnd] = trimRange(text, start, brace);
        const nested = findTopLevel(text, brace + 1, bodyEnd, "{") < bodyEnd;
        items.push({
            kind: "rule", start, end: bodyEnd + 1, selector: withoutComments(text.slice(selectorStart, selectorEnd)).replace(/\s+/g, " ").trim(),
            selectorStart, selectorEnd, bodyStart: brace + 1, bodyEnd, nested,
            declarations: nested ? [] : parseDeclarations(text, brace + 1, bodyEnd),
        });
        i = bodyEnd + 1;
    }
    return items;
}

/**
 * @param {CssItem[]} items
 * @returns {StyleRule[]}
 */
export const getRules = (items) => /** @type {StyleRule[]} */ (items.filter(item => item.kind === "rule"));

/**
 * @param {string} a
 * @param {string} b
 */
const sameProperty = (a, b) => a.startsWith("--") ? a === b : a.toLowerCase() === b.toLowerCase();

/**
 * @param {string} text
 * @param {number} start
 * @param {number} end
 * @param {string} replacement
 */
const splice = (text, start, end, replacement) => text.slice(0, start) + replacement + text.slice(end);

/**
 * @param {string} text
 * @param {StyleRule} rule
 * @returns {string} The indentation of the rule's declarations.
 */
function getIndent(text, rule) {
    const first = rule.declarations[0];
    if (first) {
        const lineStart = text.lastIndexOf("\n", first.start - 1) + 1;
        const indent = text.slice(lineStart, first.start);
        if (/^[ \t]*$/.test(indent)) {
            return indent;
        }
    }
    return "    ";
}

/**
 * @param {string} text
 * @param {number} ruleIndex Among the style rules.
 */
function getRule(text, ruleIndex) {
    const rule = getRules(parseCss(text))[ruleIndex];
    if (!rule) {
        throw new Error(`There's no rule ${ruleIndex}.`);
    }
    return rule;
}

/**
 * Sets a property in a rule: the nth declaration of it, or a new one at the end.
 *
 * @param {string} text
 * @param {number} ruleIndex Among the style rules.
 * @param {string} property
 * @param {string} value
 * @param {{ important?: boolean, nth?: number }=} options `nth` counts declarations of that property; the last one by
 * default, as that's the one that applies.
 * @returns {string}
 */
export function setDeclaration(text, ruleIndex, property, value, { important, nth } = {}) {
    const rule = getRule(text, ruleIndex);
    const matching = rule.declarations.filter(declaration => sameProperty(declaration.property, property));
    const existing = nth === undefined ? matching.at(-1) : matching[nth];
    const flag = (/** @type {boolean} */ on) => on ? " !important" : "";
    if (existing) {
        return splice(text, existing.valueStart, existing.valueEnd, `${value}${flag(important ?? existing.important)}`);
    }
    // After the last declaration, with a `;` before it if that's missing. What follows, like comments, stays.
    const last = rule.declarations.at(-1);
    const at = last ? last.separatorEnd : rule.bodyStart;
    const needsSemicolon = !!last && text[last.separatorEnd - 1] !== ";";
    const declaration = `\n${getIndent(text, rule)}${property}: ${value}${flag(!!important)};`;
    let rest = text.slice(at, rule.bodyEnd);
    // Only space before the `}`: it goes on a line of its own.
    if (/^\s*$/.test(rest) && !rest.includes("\n")) {
        rest = "\n";
    }
    else if (/^\s*$/.test(rest)) {
        rest = `\n${/\n([ \t]*)$/.exec(rest)?.[1] ?? ""}`;
    }
    return text.slice(0, at) + (needsSemicolon ? ";" : "") + declaration + rest + text.slice(rule.bodyEnd);
}

/**
 * @param {string} text
 * @param {number} ruleIndex
 * @param {number} declarationIndex Among all of the rule's declarations.
 * @returns {string}
 */
export function removeDeclaration(text, ruleIndex, declarationIndex) {
    const rule = getRule(text, ruleIndex);
    const declaration = rule.declarations[declarationIndex];
    if (!declaration) {
        return text;
    }
    let start = declaration.start;
    let end = declaration.separatorEnd;
    // The whole line, if nothing else is on it.
    const lineStart = text.lastIndexOf("\n", start - 1) + 1;
    const lineEndIndex = text.indexOf("\n", end);
    const lineEnd = lineEndIndex === -1 ? text.length : lineEndIndex;
    if (/^[ \t]*$/.test(text.slice(lineStart, start)) && /^[ \t]*$/.test(text.slice(end, lineEnd)) && lineStart > rule.bodyStart) {
        start = lineStart - 1;
        end = lineEnd;
    }
    return splice(text, start, end, "");
}

/**
 * @param {string} text
 * @param {number} ruleIndex
 * @param {string} selector
 * @returns {string}
 */
export function setSelector(text, ruleIndex, selector) {
    const rule = getRule(text, ruleIndex);
    return splice(text, rule.selectorStart, rule.selectorEnd, selector.trim());
}

/**
 * @param {string} text
 * @param {string} selector
 * @param {[string, string][]=} declarations
 * @returns {{ text: string, ruleIndex: number }}
 */
export function addRule(text, selector, declarations = []) {
    const body = declarations.map(([property, value]) => `\n    ${property}: ${value};`).join("");
    const before = closeOpenBlocks(text).replace(/\s*$/, "");
    const result = `${before}${before ? "\n\n" : ""}${selector.trim()} {${body}\n}\n`;
    return { text: result, ruleIndex: getRules(parseCss(result)).length - 1 };
}

/**
 * @param {string} text
 * @param {number} ruleIndex
 * @returns {string}
 */
export function removeRule(text, ruleIndex) {
    const rule = getRule(text, ruleIndex);
    const lineStart = text.lastIndexOf("\n", rule.start - 1) + 1;
    const start = /^[ \t]*$/.test(text.slice(lineStart, rule.start)) ? lineStart : rule.start;
    const after = /^[ \t]*\n?/.exec(text.slice(rule.end))?.[0].length ?? 0;
    return splice(text, start, rule.end + after, "").replace(/\n{3,}/g, "\n\n");
}

/**
 * Adds an at-rule, like `@keyframes`, unless one with the same name and prelude is there. `@import` goes first, as
 * it's ignored anywhere else.
 *
 * @param {string} text
 * @param {string} block
 * @returns {string}
 */
export function addAtRule(text, block) {
    const [added] = parseCss(block);
    if (!added || added.kind !== "at") {
        throw new Error("Not an at-rule.");
    }
    const exists = parseCss(text).some(item => item.kind === "at" && item.name === added.name && item.prelude === added.prelude);
    if (exists) {
        return text;
    }
    if (added.name === "import") {
        const imports = parseCss(text).filter(item => item.kind === "at" && (item.name === "import" || item.name === "charset"));
        const at = imports.at(-1)?.end ?? 0;
        return `${text.slice(0, at)}${at > 0 ? "\n" : ""}${block.trim()}\n${text.slice(at).replace(/^\n/, "")}`;
    }
    const before = closeOpenBlocks(text).replace(/\s*$/, "");
    return `${before}${before ? "\n\n" : ""}${block.trim()}\n`;
}

/**
 * Closes a comment or blocks left open at the end, as browsers do, so what's added after them isn't taken into them.
 *
 * @param {string} text
 * @returns {string}
 */
export function closeOpenBlocks(text) {
    let depth = 0;
    for (let i = 0; i < text.length; i++) {
        const char = text[i];
        if (char === "/" && text[i + 1] === "*") {
            if (text.indexOf("*/", i + 2) === -1) {
                return `${text}*/${"\n}".repeat(depth)}`;
            }
            i = skipComment(text, i) - 1;
        }
        else if (char === "\"" || char === "'") {
            i = skipString(text, i) - 1;
        }
        else if (char === "{") {
            depth++;
        }
        else if (char === "}" && depth > 0) {
            depth--;
        }
    }
    return depth > 0 ? `${text.replace(/\s*$/, "")}${"\n}".repeat(depth)}\n` : text;
}

/** At-rules that hold style rules, whose rules are rewritten too. */
const GROUPING_AT_RULES = new Set(["media", "supports", "container", "layer", "document", "-moz-document", "starting-style"]);

/** Pseudo-elements that may be written with one colon. */
const LEGACY_PSEUDO_ELEMENT = /^:(before|after|first-line|first-letter)(?![\w-])/i;

/**
 * @param {string} selector One complex selector.
 * @returns {number} Where its pseudo-element starts, like `::before`; its length if it has none.
 */
function findPseudoElement(selector) {
    let depth = 0;
    for (let i = 0; i < selector.length; i++) {
        const char = selector[i];
        if (char === "\\") {
            i++;
        }
        else if (char === "\"" || char === "'") {
            i = skipString(selector, i) - 1;
        }
        else if (char === "(" || char === "[") {
            depth++;
        }
        else if ((char === ")" || char === "]") && depth > 0) {
            depth--;
        }
        else if (depth === 0 && char === ":" && (selector[i + 1] === ":" || LEGACY_PSEUDO_ELEMENT.test(selector.slice(i)))) {
            return i;
        }
    }
    return selector.length;
}

/**
 * @param {string} list A selector list.
 * @param {string} exclusion Added to the subject of each selector, like `:not(:where(.x))`.
 */
function excludeFromSelectors(list, exclusion) {
    const selectors = [];
    let depth = 0;
    let start = 0;
    for (let i = 0; i <= list.length; i++) {
        const char = list[i];
        if (char === "\\") {
            i++;
        }
        else if (char === "\"" || char === "'") {
            i = skipString(list, i) - 1;
        }
        else if (char === "(" || char === "[") {
            depth++;
        }
        else if ((char === ")" || char === "]") && depth > 0) {
            depth--;
        }
        else if (i === list.length || (char === "," && depth === 0)) {
            const selector = list.slice(start, i).trim();
            const at = findPseudoElement(selector);
            selectors.push(`${selector.slice(0, at)}${exclusion}${selector.slice(at)}`);
            start = i + 1;
        }
    }
    return selectors.join(", ");
}

/**
 * @param {string} text
 * @param {string} exclusion
 * @returns {string}
 */
function excludeIn(text, exclusion) {
    let result = "";
    let last = 0;
    for (const item of parseCss(text)) {
        if (item.kind === "rule") {
            const selector = withoutComments(text.slice(item.selectorStart, item.selectorEnd));
            result += text.slice(last, item.selectorStart) + excludeFromSelectors(selector, exclusion);
            last = item.selectorEnd;
        }
        else if (item.kind === "at" && GROUPING_AT_RULES.has(item.name) && text[item.end - 1] === "}") {
            const open = findTopLevel(text, item.start, item.end, "{");
            result += text.slice(last, open + 1) + excludeIn(text.slice(open + 1, item.end - 1), exclusion);
            last = item.end - 1;
        }
    }
    return result + text.slice(last);
}

/**
 * Keeps CSS from applying to some elements, like the extension's own popups, so a theme can't make them unusable.
 * Each selector only gets `:not(:where(…))`, which adds no specificity, so everything else applies exactly as
 * before, in the same order. Everything else, like imports and animations, stays as it is.
 *
 * @param {string} text
 * @param {string} boundary A selector of what's left out, with everything inside it.
 * @returns {string}
 */
export function excludeFromCss(text, boundary) {
    return excludeIn(text, `:not(:where(${boundary}, ${boundary} *))`);
}
