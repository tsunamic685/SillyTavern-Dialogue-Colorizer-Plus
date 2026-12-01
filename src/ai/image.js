/**
 * @typedef {object} RequestImage An image that's sent with a request.
 * @property {"preview" | "own"} kind
 * @property {string} url A data URL.
 * @property {string[]} missingFonts Fonts that couldn't be drawn.
 *
 * @typedef {RequestImage & { detail: string, scaled: boolean }} PreparedImage
 */

/** What providers support. Others are converted. */
const SAFE_TYPES = ["image/jpeg", "image/png", "image/webp"];
/** Like SillyTavern does for images in chats: these sources reject large images. */
const LIMITED_SOURCES = ["openrouter", "makersuite", "google", "mistralai", "vertexai"];
const MAX_LIMITED_SIZE = 2 * 1024 * 1024;
export const MAX_LIMITED_SIDE = 2048;

/** @param {string} url A data URL. */
export const getImageType = (url) => url.match(/^data:([\w.+/-]+)/)?.[1] ?? "";

/** @param {string} url A data URL. */
export const getImageSize = (url) => Math.round((url.length - url.indexOf(",") - 1) * 0.75);

/**
 * @param {string} url A data URL.
 * @param {string} source
 * @returns {{ convert: boolean, scale: boolean }} What has to be done before it's sent.
 */
export function checkImage(url, source) {
    const scale = LIMITED_SOURCES.includes(source) && getImageSize(url) > MAX_LIMITED_SIZE;
    return { scale, convert: !scale && !SAFE_TYPES.includes(getImageType(url)) };
}

/**
 * @param {string} text
 * @param {{ url: string, detail: string }?} image
 * @returns {string | any[]} The content of a message.
 */
export function createContent(text, image) {
    return image
        ? [{ type: "text", text }, { type: "image_url", image_url: { url: image.url, detail: image.detail } }]
        : text;
}

/**
 * Adds an image to the last message of the user.
 *
 * @param {any} messages Changed in place.
 * @param {{ url: string, detail: string }} image
 * @returns {boolean} Whether there was such a message.
 */
export function addImage(messages, image) {
    const message = Array.isArray(messages) ? messages.findLast(({ role }) => role === "user") : null;
    if (typeof message?.content !== "string") {
        return false;
    }
    message.content = createContent(message.content, image);
    return true;
}

/**
 * For showing a request: images would be millions of letters.
 *
 * @param {any} request
 * @returns {{ text: string, images: string[] }}
 */
export function describeRequest(request) {
    /** @type {Set<string>} */
    const images = new Set();
    const text = JSON.stringify(request, (_key, value) => {
        if (typeof value !== "string" || !/^data:image\/[\w.+-]+;base64,/.test(value)) {
            return value;
        }
        images.add(value);
        return `${value.slice(0, value.indexOf(",") + 1)}… (image below, ${Math.round(getImageSize(value) / 1024)} KB)`;
    }, 2);
    return { text, images: [...images] };
}
