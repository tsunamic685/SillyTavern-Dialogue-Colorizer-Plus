/** Where a character's dialogue color comes from. */
export const ColorSource = Object.freeze({
    AVATAR: "avatar",
    CUSTOM: "custom",
    /** Leave the theme's own colors alone. */
    NONE: "none",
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

export const AnimationStyle = Object.freeze({
    NONE: "none",
    /** Slide the gradient back and forth (needs a gradient). */
    PAN: "pan",
    /** Scroll the gradient continuously in one direction (needs a gradient). */
    FLOW: "flow",
    /** A light band sweeps across the text. */
    SHIMMER: "shimmer",
    /** Cycle through all hues. */
    HUE: "hue",
    /** Gently pulse a glow in the character's color. */
    PULSE: "pulse",
});

export const DEFAULT_COLOR_HEX = "#e18a24";
export const DEFAULT_GRADIENT_END_HEX = "#b45ce1";

export const MIN_GRADIENT_COLORS = 2;
export const MAX_GRADIENT_COLORS = 6;

/** Preset animation frame rates; 0 = uncapped (the display's refresh rate). */
export const FPS_PRESETS = Object.freeze([10, 15, 20, 30, 60, 0]);
export const MIN_CUSTOM_FPS = 5;
export const MAX_CUSTOM_FPS = 240;
