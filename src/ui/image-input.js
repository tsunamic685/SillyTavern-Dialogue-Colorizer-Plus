import { getImageSize } from "../ai/image.js";
import { getModelInfo } from "../ai/request.js";
import { canSeeImages, getImageQuality } from "../st/images.js";
import { toDataUrl } from "../st/snapshot.js";
import { createButton, createCheckbox, h } from "./controls.js";

/**
 * Whether to send an image to the AI, and which one.
 *
 * @param {object} options
 * @param {import("../settings/store.js").SettingsStore} options.store
 * @param {(message: string, type: "error") => void} options.notify
 * @param {() => void} options.onChange
 */
export function createImageInput({ store, notify, onChange }) {
    /** The user's own image, until the editor closes. @type {{ url: string, name: string }?} */
    let own = null;
    const settings = () => store.core.ai;

    const toggle = createCheckbox({
        label: "Send an image", title: "For models that can see images.",
        get: () => settings().sendImage,
        set: (value) => {
            settings().sendImage = value;
            store.saveCore();
            onChange();
        },
    });
    const picture = h("img", { class: "dc-image-own", alt: "" });
    const description = h("span", {});
    const file = h("input", { type: "file", accept: "image/*", class: "displayNone", "aria-label": "Your own image" });
    file.addEventListener("change", () => {
        use(file.files?.[0]);
        // So the same one can be chosen again.
        file.value = "";
    });
    const choose = createButton("fa-image", "Use your own", "Send an image of yours instead, for example of handwriting. You can also drop or paste it here.", () => file.click());
    const clear = createButton("fa-xmark", "Use the preview", "Send the preview again.", () => {
        own = null;
        onChange();
    });
    const notes = h("div", { class: "dc-image-notes" });
    const box = h("div", { class: "dc-image", tabIndex: 0, "aria-label": "Image for the AI" },
        picture, h("div", { class: "dc-image-text" }, description, h("div", { class: "dc-button-row" }, choose, clear, file), notes));

    /** @param {File | undefined | null} image */
    async function use(image) {
        if (!image) {
            return;
        }
        try {
            const url = await toDataUrl(image);
            const test = new Image();
            test.src = url;
            await test.decode();
            own = { url, name: image.name };
            onChange();
        }
        catch (error) {
            console.warn("[XDC] Not a usable image.", error);
            notify(`${image.name || "That"} isn't an image that the browser can open.`, "error");
        }
    }
    const getImage = (/** @type {DataTransfer?} */ data) => [...data?.files ?? []].find(({ type }) => type.startsWith("image/"));
    box.addEventListener("dragover", (event) => {
        event.preventDefault();
        box.classList.add("dc-image-drop");
    });
    box.addEventListener("dragleave", () => box.classList.remove("dc-image-drop"));
    box.addEventListener("drop", (event) => {
        // SillyTavern would import it.
        event.preventDefault();
        event.stopPropagation();
        box.classList.remove("dc-image-drop");
        use(getImage(event.dataTransfer));
    });
    box.addEventListener("paste", (event) => {
        const image = getImage(event.clipboardData);
        if (image) {
            event.preventDefault();
            event.stopPropagation();
            use(image);
        }
    });

    function sync() {
        toggle.sync();
        const { sendImage, model } = settings();
        const { kind } = getModelInfo(model);
        box.classList.toggle("displayNone", !sendImage);
        picture.classList.toggle("displayNone", !own);
        clear.classList.toggle("displayNone", !own);
        if (own && picture.getAttribute("src") !== own.url) {
            picture.src = own.url;
        }
        description.textContent = own
            ? `${own.name || "Your image"} (${Math.round(getImageSize(own.url) / 1024)} KB)`
            : "The preview above, as it looks when you ask. Nothing of the chat is in it.";
        const quality = getImageQuality(model);
        notes.replaceChildren(...(kind !== "chat"
            ? ["Not sent: images need a chat completion connection."]
            : [
                `Image quality: ${quality} (Inline Image Quality in SillyTavern).${quality === "low" ? " Small details like text may be hard to see." : ""} Images cost extra tokens.`,
                ...(canSeeImages(model) === false ? ["SillyTavern doesn't know this model as one that can see images. It may ignore it or refuse the request."] : []),
            ]).map((text, i) => h("small", { class: i > 0 || kind !== "chat" ? "dc-hint dc-hint-warn" : "dc-hint" }, text)));
    }

    return {
        element: h("div", { class: "dc-group-body" }, toggle.element, box),
        sync,
        /** @returns {string?} A data URL. */
        getOwn: () => own?.url ?? null,
    };
}
