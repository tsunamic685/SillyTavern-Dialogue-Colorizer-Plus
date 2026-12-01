import { checkImage, MAX_LIMITED_SIDE } from "../ai/image.js";
import { createThumbnail, getContext, openai } from "./host.js";

/**
 * @param {string} profileId Empty for the current connection.
 * @returns {string} SillyTavern's Inline Image Quality.
 */
export function getImageQuality(profileId) {
    const context = getContext();
    const profile = profileId && context.extensionSettings.connectionManager?.profiles?.find((/** @type {any} */ candidate) => candidate.id === profileId);
    const preset = profile?.preset ? context.getPresetManager?.("openai")?.getCompletionPresetByName?.(profile.preset) : null;
    return String(preset?.inline_image_quality ?? context.chatCompletionSettings?.inline_image_quality ?? "auto");
}

/**
 * @param {string} profileId Empty for the current connection.
 * @returns {boolean?} Whether SillyTavern knows the model as one that can see images; `null` if that can't be found out.
 */
export function canSeeImages(profileId) {
    // It only answers for the current connection, and always no if images are off in chats.
    const { mainApi, chatCompletionSettings } = getContext();
    if (profileId || mainApi !== "openai" || !chatCompletionSettings?.media_inlining || !openai.isImageInliningSupported) {
        return null;
    }
    return !!openai.isImageInliningSupported();
}

/**
 * Converts images that can't be sent as they are, like SillyTavern does in chats.
 *
 * @param {string} url A data URL.
 * @param {string} source
 * @returns {Promise<{ url: string, scaled: boolean }>}
 */
export async function makeSendable(url, source) {
    const { convert, scale } = checkImage(url, source);
    if (scale) {
        return { url: await createThumbnail(url, MAX_LIMITED_SIDE, MAX_LIMITED_SIDE), scaled: true };
    }
    return { url: convert ? await createThumbnail(url, null, null, "image/png") : url, scaled: false };
}
