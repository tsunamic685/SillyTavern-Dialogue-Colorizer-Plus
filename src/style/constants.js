/** Where a character's dialogue color comes from. */
export const ColorSource = Object.freeze({
    AVATAR: "avatar",
    CUSTOM: "custom",
    /** Leave the theme's own colors alone. */
    NONE: "none",
});

/** What color the rest of a message's text has: plain text, and italics, quotes and underlines the style doesn't color. */
export const OtherTextSource = Object.freeze({
    /** The theme's colors. */
    THEME: "theme",
    /** One color for plain text; the rest keeps the theme's colors. */
    CUSTOM: "custom",
});

/** Where a character's gradient colors come from. */
export const GradientSource = Object.freeze({
    /** Rotate the hue of the dialogue color. */
    HUE: "hue",
    /** Other distinct avatar colors (falls back to hue shift). */
    AVATAR: "avatar",
    /** The stops made in the gradient editor. */
    CUSTOM: "custom",
});

export const GradientType = Object.freeze({
    LINEAR: "linear",
    RADIAL: "radial",
    CONIC: "conic",
});

/** Where a character's font comes from. */
export const FontSource = Object.freeze({
    /** The theme's font. */
    NONE: "none",
    GOOGLE: "google",
    /** Installed on the device, or imported by the theme. May be missing elsewhere, so it has a Google font as a fallback. */
    LOCAL: "local",
});

export const DEFAULT_COLOR_HEX = "#e18a24";
export const DEFAULT_BUBBLE_HEX = "#3d2a18";
/** SillyTavern's default text color. */
export const DEFAULT_OTHER_TEXT_HEX = "#dcdcd2";
export const DEFAULT_GRADIENT_END_HEX = "#b45ce1";

export const MIN_GRADIENT_COLORS = 2;
export const MAX_GRADIENT_COLORS = 6;

/** Preset animation frame rates; 0 = uncapped (the display's refresh rate). */
export const FPS_PRESETS = Object.freeze([10, 15, 20, 30, 60, 0]);
export const MIN_CUSTOM_FPS = 5;
export const MAX_CUSTOM_FPS = 240;

/** Bubbles that follow the text animate slower, by this factor. */
export const BUBBLE_DURATION_FACTOR = 2;
