import { AnimationStyle } from "./constants.js";
import { toCssGradient } from "./stops.js";

/**
 * @typedef {import("./schema.js").CharacterStyle} CharacterStyle
 * @typedef {import("./resolve.js").ResolvedColors} ResolvedColors
 */

/**
 * Message elements, plus the preview elements so previews use the exact same styles.
 * Previews use their own classes because SillyTavern queries `.mes` elements globally.
 */
const MES_SELECTOR = ":is(.mes, .xdc-preview-mes)";
const MES_TEXT_SELECTOR = ":is(.mes_text, .xdc-preview-text)";
const NAME_SELECTOR = ":is(.name_text, .xdc-preview-name)";
const BUBBLE_SELECTOR = ":is(.bubblechat .mes, .xdc-preview-mes.xdc-preview-bubble)";

/** Bubbles animate slower than text, by this factor. */
const BUBBLE_DURATION_FACTOR = 2;
/** Longest list of eased steps to generate. */
const MAX_EASED_STEPS = 1200;

/**
 * How long one animation cycle is, as a whole number of frames so that every animation changes on the same frames,
 * whatever each character's speed is. Always a multiple of 5 frames, so the moving part of the shimmer (the first
 * 60% of its cycle) is a whole number of frames too.
 *
 * @param {number} speed Seconds.
 * @param {number} fps 0 = uncapped.
 * @param {number=} factor
 * @returns {{ steps: number, seconds: number }} `steps` is 0 if the frame rate isn't capped.
 */
export function getCycle(speed, fps, factor = 1) {
    if (fps <= 0) {
        return { steps: 0, seconds: speed * factor };
    }
    const steps = Math.max(5, Math.round(speed * fps / 5) * 5) * factor;
    return { steps, seconds: steps / fps };
}

/**
 * Like `steps(steps)`, but with ease-in-out.
 *
 * @param {number} steps
 */
export function easedSteps(steps) {
    // Only reached by long animations at high frame rates. They move so little per frame that skipping some isn't visible.
    const count = Math.ceil(steps / Math.ceil(steps / MAX_EASED_STEPS));
    const round = (/** @type {number} */ value) => Number(value.toFixed(4));
    const parts = Array.from({ length: count }, (_, i) => {
        const t = i / (count - 1);
        return `${round(t * t * (3 - 2 * t))} ${round(i / count * 100)}% ${round((i + 1) / count * 100)}%`;
    });
    return `linear(${parts.join(", ")})`;
}

/**
 * Eased steps can be long, so they're shared between characters as variables.
 *
 * @param {Iterable<number>} stepCounts
 */
export function buildSharedCss(stepCounts) {
    const variables = [...new Set(stepCounts)].sort((a, b) => a - b).map(steps => `--xdc-eased-${steps}: ${easedSteps(steps)};`);
    return variables.length > 0 ? `:root { ${variables.join("\n")} }` : "";
}

/**
 * @param {string} style
 * @param {number} speed
 * @param {number} fps
 * @param {Set<number>} easedStepCounts Filled with the eased step counts that are used.
 * @param {number=} factor
 */
function animationCss(style, speed, fps, easedStepCounts, factor = 1) {
    const { steps, seconds } = getCycle(speed, fps, factor);
    const duration = `${Number(seconds.toFixed(4))}s`;
    const linear = steps > 0 ? `steps(${steps})` : "linear";
    const eased = () => {
        if (steps === 0) {
            return "ease-in-out";
        }
        easedStepCounts.add(steps);
        return `var(--xdc-eased-${steps}, ease-in-out)`;
    };
    switch (style) {
        case AnimationStyle.PAN:
            return `xdc-gradient-pan ${duration} ${eased()} infinite alternate`;
        case AnimationStyle.FLOW:
            return `xdc-gradient-flow ${duration} ${linear} infinite`;
        case AnimationStyle.SHIMMER:
            // Timing functions apply between keyframes, and the shimmer only moves during the first 60%.
            return `xdc-shimmer ${duration} ${steps > 0 ? `steps(${Math.round(steps * 0.6)})` : "linear"} infinite`;
        case AnimationStyle.HUE:
            return `xdc-hue-cycle ${duration} ${linear} infinite`;
        case AnimationStyle.PULSE:
            return `xdc-pulse ${duration} ${eased()} infinite alternate`;
        default:
            return "none";
    }
}

/**
 * Builds the rules for one character.
 *
 * @param {object} options
 * @param {string} options.escapedUid The character's uid, escaped for use in a CSS string. Avatar file names can
 * contain characters that would otherwise break out of the selector.
 * @param {CharacterStyle} options.style
 * @param {ResolvedColors} options.colors
 * @param {number} options.fps
 * @returns {{ css: string, easedStepCounts: Set<number> }}
 */
export function buildCharacterCss({ escapedUid, style, colors, fps }) {
    /** @type {Set<number>} */
    const easedStepCounts = new Set();
    const uidAttr = `[xdc-author_uid="${escapedUid}"]`;
    const mes = `${MES_SELECTOR}${uidAttr}`;
    const { targets, gradient, effects } = style;
    const animation = style.animation.style;
    const { type, angle } = gradient;

    const variables = (/** @type {string} */ name, /** @type {import("./stops.js").ResolvedStop[]} */ stops) =>
        stops.slice(1).map((stop, i) => `${name}-${i + 2}: #${stop.color.toHex()};`).join("\n");
    const glow = effects.glow > 0
        ? `drop-shadow(0 0 ${effects.glow}px var(--character-color))`
        : "drop-shadow(0 0 0 transparent)";

    let css = `
        ${mes} {
            --character-color: #${colors.dialogue.toHex()};
            ${variables("--character-color", colors.stops)}
            --character-bubble-color: #${colors.bubble.toHex()};
            ${variables("--character-bubble-color", colors.bubbleStops)}
            --character-gradient: ${toCssGradient(colors.stops, { type, angle })};
            --character-bubble-gradient: ${toCssGradient(colors.bubbleStops, { type, angle })};
            --xdc-glow: ${glow};
        }
    `;

    const textSelectors = [
        ...(targets.dialogue ? [`${mes} ${MES_TEXT_SELECTOR} q`] : []),
        ...(targets.names ? [`${mes} ${NAME_SELECTOR}`] : []),
    ];
    const isGradientAnimation = animation === AnimationStyle.PAN || animation === AnimationStyle.FLOW;

    if (textSelectors.length > 0) {
        const textSelector = textSelectors.join(",\n");
        const descendantSelector = textSelectors.map(selector => `${selector} *`).join(",\n");
        const animatesGradient = gradient.text && isGradientAnimation;
        const usesShimmer = animation === AnimationStyle.SHIMMER;

        css += `
            ${textSelector} {
                color: var(--character-color);
                ${effects.glow > 0 ? "filter: var(--xdc-glow);" : ""}
            }
        `;
        if (effects.bold && targets.dialogue) {
            css += `${mes} ${MES_TEXT_SELECTOR} q { font-weight: bold; }`;
        }

        // Text is painted with a clipped background when it has a gradient or a shimmer.
        if (gradient.text || usesShimmer) {
            const base = gradient.text
                ? toCssGradient(colors.stops, { type, angle, mirror: animatesGradient })
                : "linear-gradient(var(--character-color), var(--character-color))";
            const backgroundImage = usesShimmer
                ? `linear-gradient(110deg, transparent 40%, rgba(255, 255, 255, 0.75) 50%, transparent 60%), ${base}`
                : base;
            const backgroundSize = usesShimmer ? "250% 100%, 100% 100%" : (animatesGradient ? "200% 100%" : "100% 100%");
            css += `
                ${textSelector} {
                    background-image: ${backgroundImage};
                    background-size: ${backgroundSize};
                    background-repeat: repeat;
                    -webkit-background-clip: text;
                    background-clip: text;
                    -webkit-text-fill-color: transparent;
                    /* Shadows are drawn above the clipped background and would muddy the gradient. */
                    text-shadow: none;
                }
                ${descendantSelector} {
                    -webkit-text-fill-color: transparent;
                    text-shadow: none;
                }
            `;
        }

        if (animation !== AnimationStyle.NONE && (animatesGradient || !isGradientAnimation)) {
            css += `
                @media (prefers-reduced-motion: no-preference) {
                    ${textSelector} { animation: ${animationCss(animation, style.animation.speed, fps, easedStepCounts)}; }
                }
            `;
        }
    }

    if (targets.narration) {
        // Narration keeps the theme's italics color, tinted towards the character color.
        css += `
            ${mes} ${MES_TEXT_SELECTOR} :is(em, i):not(q *) {
                color: color-mix(in srgb, var(--character-color) ${style.narrationStrength}%, var(--SmartThemeEmColor, rgb(145, 145, 145)));
            }
        `;
    }

    if (targets.bubbles) {
        const bubble = `${BUBBLE_SELECTOR}${uidAttr}`;
        const animates = gradient.bubbles && style.animation.bubbles && isGradientAnimation;
        const bubbleGradient = animates
            ? toCssGradient(colors.bubbleStops, { type, angle, mirror: true })
            : "var(--character-bubble-gradient)";
        css += `
            ${bubble} {
                background-color: var(--character-bubble-color) !important;
                border-color: var(--character-bubble-color) !important;
                ${gradient.bubbles ? `background-image: ${bubbleGradient} !important;` : ""}
                ${animates ? "background-size: 200% 100%;" : ""}
            }
        `;
        if (animates) {
            css += `
                @media (prefers-reduced-motion: no-preference) {
                    ${bubble} { animation: ${animationCss(animation, style.animation.speed, fps, easedStepCounts, BUBBLE_DURATION_FACTOR)}; }
                }
            `;
        }
    }

    return { css, easedStepCounts };
}
