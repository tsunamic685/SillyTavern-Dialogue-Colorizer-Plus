/**
 * Message elements, plus the preview elements so previews use the exact same styles.
 * Previews use their own classes because SillyTavern queries `.mes` elements globally.
 */
export const MES_SELECTOR = ":is(.mes, .xdc-preview-mes)";
export const MES_TEXT_SELECTOR = ":is(.mes_text, .xdc-preview-text)";
export const NAME_SELECTOR = ":is(.name_text, .xdc-preview-name)";
export const BUBBLE_SELECTOR = ":is(.bubblechat .mes, .xdc-preview-mes.xdc-preview-bubble)";
