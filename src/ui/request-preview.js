import { PROTECTED_CLASS } from "../st/theme-layer.js";
import { describeRequest, getImageSize, MAX_LIMITED_SIDE } from "../ai/image.js";
import { MODEL_LEVELS } from "../ai/levels.js";
import { alwaysSearches, describeModel } from "../ai/request.js";
import { getContext, Popup, POPUP_RESULT, POPUP_TYPE } from "../st/host.js";
import { createButton, h, uniqueId } from "./controls.js";

/** @typedef {import("../ai/request.js").PreparedRequest} PreparedRequest */

/**
 * @param {string} text
 * @returns {Promise<number?>} With the tokenizer of the current connection.
 */
async function countTokens(text) {
    try {
        return await getContext().getTokenCountAsync(text);
    }
    catch {
        return null;
    }
}

/** @param {import("../ai/image.js").PreparedImage} image */
function createImage({ kind, url, detail, scaled, missingFonts }) {
    return h("details", { class: "dc-layer-more", open: true }, h("summary", {}, "Image"), h("div", { class: "dc-group-body" },
        h("img", { class: "dc-sent-image", src: url, alt: kind === "own" ? "Your own image" : "The preview" }),
        h("small", { class: "dc-hint" }, `${kind === "own" ? "Your own image" : "The preview"}, ${Math.round(getImageSize(url) / 1024)} KB, quality: ${detail}.`,
            scaled ? ` Scaled to at most ${MAX_LIMITED_SIDE} pixels, as SillyTavern does with images over 2 MB for this source.` : ""),
        ...(missingFonts.length > 0 ? [h("small", { class: "dc-hint dc-hint-warn" }, `Couldn't be drawn with its font: ${missingFonts.join(", ")}.`)] : [])));
}

/**
 * What a request doesn't say itself.
 *
 * @param {PreparedRequest} prepared
 * @returns {string[]}
 */
function describe(prepared) {
    const { settings, model, level, schema } = prepared;
    const usesSearch = model.kind === "chat" && settings.webSearch;
    return [
        `${describeModel(prepared)}, ${MODEL_LEVELS[level].label}`,
        alwaysSearches(model) ? "searches the web whatever is asked for" : `web search ${usesSearch ? "on" : "off"}`,
        schema ? "structured output, if it's supported" : "no structured output",
        `up to ${settings.maxTokens} tokens for the reply`,
    ];
}

/**
 * Shows what will be sent. The texts can be changed for this request.
 *
 * @param {PreparedRequest} prepared Changed in place.
 * @param {import("../settings/store.js").SettingsStore} store
 * @returns {Promise<boolean>} Whether to send it.
 */
export async function previewRequest(prepared, store) {
    const ids = { system: uniqueId(), prompt: uniqueId() };
    const system = h("textarea", { id: ids.system, class: "text_pole textarea_compact dc-prompt-area", rows: 2, value: prepared.system, spellcheck: false });
    const prompt = h("textarea", { id: ids.prompt, class: "text_pole textarea_compact dc-prompt-area", rows: 14, value: prepared.prompt, spellcheck: false });
    const schemaText = prepared.schema ? JSON.stringify(prepared.schema) : "";
    const tokens = h("b", {}, "…");

    let version = 0;
    const count = async () => {
        const current = ++version;
        const [text, schema] = await Promise.all([countTokens(`${system.value}\n${prompt.value}`), schemaText ? countTokens(schemaText) : 0]);
        if (current === version) {
            tokens.textContent = text === null ? "unknown" : `about ${text}${schema ? ` + ${schema} for the format of structured output` : ""}`;
        }
    };
    /** @type {ReturnType<typeof setTimeout>} */
    let timer;
    for (const area of [system, prompt]) {
        area.addEventListener("input", () => {
            clearTimeout(timer);
            timer = setTimeout(count, 400);
        });
    }
    count();

    const copy = createButton("fa-copy", "Copy", "Copy both texts.", async () => {
        await navigator.clipboard.writeText(`${system.value}\n\n${prompt.value}`);
        toastr.info("Copied.", "Dialogue Colorizer");
    });
    const always = h("input", { type: "checkbox", checked: store.core.ai.previewFirst });
    always.addEventListener("change", () => {
        store.core.ai.previewFirst = always.checked;
        store.saveCore();
    });

    const content = h("div", { class: "dc-editor" },
        h("h3", { class: "dc-editor-title" }, "What will be sent"),
        h("div", { class: "dc-hint" }, describe(prepared).join(" · ")),
        h("div", { class: "dc-hint" }, "Tokens: ", tokens, ` (counted for the current connection)${prepared.image ? ", and the image" : ""}`),
        h("label", { for: ids.system }, "System prompt"), system,
        h("label", { for: ids.prompt }, "Prompt"), prompt,
        h("small", { class: "dc-hint" }, "Changes here are for this request only."),
        ...(prepared.image ? [createImage(prepared.image)] : []),
        ...(schemaText ? [h("details", { class: "dc-layer-more" }, h("summary", {}, "Schema for structured output"), h("pre", { class: "dc-macro-value" }, JSON.stringify(prepared.schema, null, 1)))] : []),
        h("small", { class: "dc-hint" }, "SillyTavern adds the settings of the connection, and instruct templates for text completion. Its server and the provider can change or add more. See “What was sent” after a request."),
        h("div", { class: "dc-button-row dc-prompt-actions" }, copy, h("label", { class: "checkbox_label" }, always, h("span", {}, "Preview every request"))));
    const popup = new Popup(content, POPUP_TYPE.TEXT, "", {
        okButton: "Send", cancelButton: "Close", wide: true, allowVerticalScrolling: true, leftAlign: true, defaultResult: POPUP_RESULT.CANCELLED,
    });
    popup.dlg.classList.add("dc-editor-popup", "dc-preview-popup", PROTECTED_CLASS);
    const isSent = await popup.show() === POPUP_RESULT.AFFIRMATIVE;
    if (isSent) {
        prepared.system = system.value;
        prepared.prompt = prompt.value;
    }
    return isSent;
}

/**
 * Shows requests that were sent.
 *
 * @param {import("../ai/request.js").SentRequest[]} sent
 */
export async function showSentRequests(sent) {
    const content = h("div", { class: "dc-editor" },
        h("h3", { class: "dc-editor-title" }, "What was sent"),
        ...sent.flatMap(({ request, complete }, i) => [
            h("b", {}, sent.length > 1 ? `Request ${i + 1} of ${sent.length}` : "Request"),
            h("small", { class: "dc-hint" }, complete
                ? "As handed to SillyTavern's server, which converts it for the provider."
                : "As handed to SillyTavern, which adds the profile's preset and instruct template."),
            h("pre", { class: "dc-macro-value" }, describeRequest(request).text),
            ...describeRequest(request).images.map(src => h("img", { class: "dc-sent-image", src, alt: "Image that was sent" })),
        ]));
    const popup = new Popup(content, POPUP_TYPE.TEXT, "", { okButton: "Close", wide: true, allowVerticalScrolling: true, leftAlign: true });
    popup.dlg.classList.add("dc-editor-popup", PROTECTED_CLASS);
    await popup.show();
}
