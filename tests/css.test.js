import test from "node:test";
import assert from "node:assert/strict";
import { addAtRule, addRule, getRules, parseCss, removeDeclaration, removeRule, excludeFromCss, setDeclaration, setSelector } from "../src/theme/css-model.js";
import { describeSelector, describeThemeColor, formatShadows, getPropertyInfo, listKeyframes, listOutsideSites, parseLength, parseShadows } from "../src/theme/css-values.js";

const CSS = `@import url(https://fonts.example.com/css2?family=Some+Font&display=swap);
/* A comment { with braces } */
:root {
--avatar-base-width:70px;
}
@keyframes glow
{
0% {text-shadow: 0 0 2px var(--SmartThemeBodyColor);}
100% {text-shadow: none;}
}
.mes_text q { text-shadow: 0 0 1px var(--SmartThemeQuoteColor), 0 0 6px var(--SmartThemeQuoteColor) }
.mes_block{
border-style: solid;
  border-width: 2px;
content: "a;b}c";
background-color:rgba(0,0,0,0.5) !important;

}
#broken
{
0 auto 0 auto !important;
}
`;

test("CSS is read rule by rule, with what isn't understood kept", () => {
    const items = parseCss(CSS);
    assert.deepEqual(items.map(item => item.kind === "rule" ? item.selector : `@${item.name}`), ["@import", ":root", "@keyframes", ".mes_text q", ".mes_block", "#broken"]);
    const rules = getRules(items);
    assert.deepEqual(rules[1].declarations.map(d => [d.property, d.value]), [["text-shadow", "0 0 1px var(--SmartThemeQuoteColor), 0 0 6px var(--SmartThemeQuoteColor)"]]);
    const block = rules[2].declarations;
    assert.deepEqual(block.map(d => d.property), ["border-style", "border-width", "content", "background-color"]);
    assert.equal(block[2].value, "\"a;b}c\"");
    assert.deepEqual([block[3].value, block[3].important], ["rgba(0,0,0,0.5)", true]);
    // A line without a property is kept, and marked.
    assert.deepEqual(rules[3].declarations.map(d => d.property), [""]);
    assert.deepEqual(listKeyframes(items), ["glow"]);
    // Unfinished CSS doesn't throw.
    for (const broken of [".a { color: red", "}}}", "@media x {", ".a { b: url(\"x;y", "/* open"]) {
        assert.doesNotThrow(() => parseCss(broken), broken);
    }
});

test("edits change only their own text", () => {
    const changed = setDeclaration(CSS, 2, "border-width", "3px");
    assert.equal(changed, CSS.replace("border-width: 2px;", "border-width: 3px;"));
    assert.equal(setDeclaration(changed, 2, "border-width", "2px"), CSS);
    // !important is kept unless changed.
    assert.ok(setDeclaration(CSS, 2, "background-color", "red").includes("background-color:red !important;"));
    assert.ok(setDeclaration(CSS, 2, "background-color", "red", { important: false }).includes("background-color:red;"));

    // New ones go at the end, with a `;` added where it's missing.
    const added = setDeclaration(CSS, 1, "color", "white");
    assert.ok(added.includes("0 0 6px var(--SmartThemeQuoteColor);\n    color: white;\n}"));
    assert.equal(getRules(parseCss(added))[1].declarations.length, 2);
    // Everything else stays.
    assert.equal(added.replace(/;\n    color: white;\n/, " "), CSS);

    const removed = removeDeclaration(CSS, 2, 2);
    assert.ok(!removed.includes("content"));
    assert.equal(getRules(parseCss(removed))[2].declarations.length, 3);
    assert.ok(removed.includes("border-width: 2px;\nbackground-color"));

    assert.ok(setSelector(CSS, 1, ".mes_text em").includes(".mes_text em { text-shadow"));
    const withoutRule = removeRule(CSS, 3);
    assert.ok(!withoutRule.includes("#broken") && withoutRule.includes(".mes_block{"));

    const { text, ruleIndex } = addRule(CSS, ".name_text", [["color", "red"]]);
    assert.equal(getRules(parseCss(text))[ruleIndex].selector, ".name_text");
    assert.ok(text.startsWith(CSS.trimEnd()));
    assert.deepEqual(addRule("", "body").text, "body {\n}\n");

    // Imports go first, as they're ignored anywhere else, and aren't added twice.
    const imported = addAtRule(".a{}", "@import url(https://x.example/a.css);");
    assert.ok(imported.startsWith("@import"));
    assert.equal(addAtRule(imported, "@import url(https://x.example/a.css);"), imported);
    assert.ok(addAtRule(CSS, "@keyframes other { to { opacity: 0; } }").endsWith("@keyframes other { to { opacity: 0; } }\n"));
});

test("values are shown as controls where they can be", () => {
    assert.deepEqual(parseLength("1.5em"), { number: 1.5, unit: "em" });
    assert.deepEqual(parseLength("0"), { number: 0, unit: "px" });
    assert.equal(parseLength("8px 8px"), null);
    assert.equal(parseLength("12"), null);

    const shadows = parseShadows("0 0 1px var(--SmartThemeQuoteColor), inset 2px 3px 4px 1px rgba(0, 0, 0, 0.5)");
    assert.equal(shadows?.length, 2);
    assert.equal(shadows?.[0].color, "var(--SmartThemeQuoteColor)");
    assert.deepEqual([shadows?.[1].inset, shadows?.[1].spread.number, shadows?.[1].color], [true, 1, "rgba(0, 0, 0, 0.5)"]);
    assert.equal(formatShadows(/** @type {any} */ (shadows), true), "0 0 1px var(--SmartThemeQuoteColor), inset 2px 3px 4px 1px rgba(0, 0, 0, 0.5)");
    assert.deepEqual(parseShadows("none"), []);
    assert.equal(formatShadows([], false), "none");
    // Lengths from variables can't be shown as numbers.
    assert.equal(parseShadows("0 0 var(--size) red"), null);

    assert.equal(describeThemeColor("var( --SmartThemeQuoteColor )"), "Quotes");
    assert.equal(describeThemeColor("red"), null);
    assert.equal(describeSelector(".mes_block"), "Message boxes");
    assert.equal(describeSelector(".avatar  img:hover"), "Avatars, when hovered");
    assert.equal(describeSelector(".something"), null);
    assert.equal(getPropertyInfo("Border-Color").kind, "color");
    assert.equal(getPropertyInfo("--my-glow-color").kind, "color");
    assert.equal(getPropertyInfo("--avatar-base-width").label, "Avatar width");
    assert.equal(getPropertyInfo("aspect-ratio").kind, "text");
    assert.deepEqual(listOutsideSites(CSS + ".x { background: url('https://img.example.org/a.png') }"), ["fonts.example.com", "img.example.org"]);
});

test("a theme's CSS can be kept off the extension's popups, without changing what wins elsewhere", () => {
    const not = ":not(:where(.p, .p *))";
    const css = CSS + "@media (max-width: 1000px) { .y { color: blue } @font-face { font-family: F; } }\n}\n.unclosed { color: red";
    const result = excludeFromCss(css, ".p");
    // Only selectors change: everything else, mistakes included, is kept exactly.
    assert.equal(result.replaceAll(not, ""), css);
    assert.ok(result.startsWith("@import url(https://fonts.example.com"));
    assert.ok(result.includes(`.mes_text q${not} { text-shadow`));
    assert.ok(result.includes(`@media (max-width: 1000px) { .y${not} { color: blue }`));
    // Pseudo-elements stay last, and commas inside brackets aren't separators.
    assert.equal(excludeFromCss(".a::before, .b:hover::-webkit-scrollbar, .c:after, [x=\"1,2::3\"] {}", ".p"),
        `.a${not}::before, .b:hover${not}::-webkit-scrollbar, .c${not}:after, [x="1,2::3"]${not} {}`);
    assert.equal(excludeFromCss("@import url(a.css);", ".p"), "@import url(a.css);");
});

test("adding keeps comments, and never adds into a block that isn't closed", () => {
    assert.equal(setDeclaration(".mes { color: red; /* note */ }", 0, "opacity", "0.5"), ".mes { color: red;\n    opacity: 0.5; /* note */ }");
    // An empty rule gets no stray `;`.
    assert.equal(setDeclaration(addRule("", ".mes").text, 0, "color", "red"), ".mes {\n    color: red;\n}\n");
    const added = addRule("a { color: red;", ".mes");
    assert.equal(getRules(parseCss(added.text))[added.ruleIndex]?.selector, ".mes");
    assert.equal(getRules(parseCss(added.text)).length, 2);
    const withKeyframes = addAtRule("a { x: y; /* open", "@keyframes k { to { opacity: 0; } }");
    assert.deepEqual(listKeyframes(parseCss(withKeyframes)), ["k"]);
});
