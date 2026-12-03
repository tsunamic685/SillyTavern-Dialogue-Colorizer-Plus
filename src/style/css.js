import { BUBBLE_DURATION_FACTOR } from "./constants.js";
import { BUBBLE_SELECTOR, MES_SELECTOR, MES_TEXT_SELECTOR, NAME_SELECTOR } from "./selectors.js";
import { DIALOGUE_COLOR_STOP, toCssGradient } from "./stops.js";
import { BUBBLE_ANIMATIONS, enabledLayers } from "./layers.js";

/**
 * @typedef {import("./schema.js").CharacterStyle} CharacterStyle
 * @typedef {import("./resolve.js").ResolvedColors} ResolvedColors
 * @typedef {import("./layers.js").Layer} Layer
 */

/** Longest list of values to generate for one timing function. */
const MAX_TIMING_STEPS = 1200;

/** Where the gradient is, with every animation that moves it added up. */
const GRADIENT_POSITION = "calc(var(--xdc-pan) + var(--xdc-flow)) 50%";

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

const easeInOut = (/** @type {number} */ t) => t * t * (3 - 2 * t);

/** How dim a flickering text is (0-1) at a point in the cycle. Four uneven dips; 0 at both ends, so it loops. */
export function flickerCurve(/** @type {number} */ t) {
    const dips = [[0.13, 0.06, 0.55], [0.34, 0.09, 1], [0.6, 0.05, 0.4], [0.82, 0.08, 0.8]];
    return Math.max(...dips.map(([center, width, depth]) => depth * easeInOut(Math.max(0, 1 - Math.abs(t - center) / width))));
}

/**
 * A timing function that follows a curve.
 *
 * @param {number} steps Values it's limited to; 0 = smooth.
 * @param {(t: number) => number} curve
 */
export function curveTiming(steps, curve) {
    const round = (/** @type {number} */ value) => Number(value.toFixed(4));
    if (steps === 0) {
        return `linear(${Array.from({ length: 101 }, (_, i) => round(curve(i / 100))).join(", ")})`;
    }
    // Only reached by long animations at high frame rates. They move so little per frame that skipping some isn't visible.
    const count = Math.ceil(steps / Math.ceil(steps / MAX_TIMING_STEPS));
    const parts = Array.from({ length: count }, (_, i) =>
        `${round(curve(i / (count - 1)))} ${round(i / count * 100)}% ${round((i + 1) / count * 100)}%`);
    return `linear(${parts.join(", ")})`;
}

/**
 * Timing functions can be long, so they're shared between characters as variables.
 *
 * @param {Iterable<[string, string]>} variables
 */
export function buildSharedCss(variables) {
    const unique = [...new Map(variables)].map(([name, value]) => `${name}: ${value};`);
    return unique.length > 0 ? `:root { ${unique.join("\n")} }` : "";
}

/**
 * @param {Layer} layer
 * @param {number} fps
 * @param {Map<string, string>} variables Filled with the shared variables that are used.
 * @param {number=} factor
 * @returns {string} An `animation` value.
 */
function animationCss(layer, fps, variables, factor = 1) {
    const { steps, seconds } = getCycle(layer.speed, fps, factor);
    const duration = `${Number(seconds.toFixed(4))}s`;
    const linear = steps > 0 ? `steps(${steps})` : "linear";
    const shared = (/** @type {string} */ name, /** @type {(t: number) => number} */ curve) => {
        const variable = `--xdc-${name}-${steps}`;
        variables.set(variable, curveTiming(steps, curve));
        return `var(${variable}, ease-in-out)`;
    };
    const eased = () => steps > 0 ? shared("eased", easeInOut) : "ease-in-out";
    switch (layer.type) {
        case "pan":
            return `xdc-pan ${duration} ${eased()} infinite alternate`;
        case "flow":
            return `xdc-flow ${duration} ${linear} infinite${layer.direction === "left" ? " reverse" : ""}`;
        case "shimmer":
            // Timing functions apply between keyframes, and the shimmer only moves during the first 60%.
            return `xdc-shimmer ${duration} ${steps > 0 ? `steps(${Math.round(steps * 0.6)})` : "linear"} infinite`;
        case "hue":
            // Going back and forth, as only a full circle ends where it starts.
            return layer.range < 360 ? `xdc-hue ${duration} ${eased()} infinite alternate` : `xdc-hue ${duration} ${linear} infinite`;
        case "pulse":
            return `xdc-pulse ${duration} ${eased()} infinite alternate`;
        default:
            return `xdc-flicker ${duration} ${shared("flicker", flickerCurve)} infinite`;
    }
}

/**
 * @param {string} color
 * @param {number} opacity In %.
 */
const withOpacity = (color, opacity) => opacity >= 100 ? color : `color-mix(in srgb, ${color} ${opacity}%, transparent)`;

/** @param {string} color */
const colorCss = (color) => color === DIALOGUE_COLOR_STOP ? "var(--character-color)" : color;

/** @param {string} color */
const bubbleColorCss = (color) => color === DIALOGUE_COLOR_STOP ? "var(--character-bubble-color)" : color;

/**
 * @param {Layer} layer
 * @param {string} color
 * @returns {string[]} A light band, as a background: image, size, position and repeat.
 */
function shimmerBackground(layer, color) {
    const { angle, width, strength } = layer;
    const image = `linear-gradient(${angle}deg, transparent ${50 - width / 2}%, ${withOpacity(color, strength)} 50%, transparent ${50 + width / 2}%)`;
    // Not repeated, or wide and slanted bands would still be partly visible while it rests.
    return [image, "250% 100%", "var(--xdc-shimmer) 0", "no-repeat"];
}

/**
 * @param {string} image
 * @param {boolean} moves
 * @returns {string[]} The same, for a gradient.
 */
const gradientBackground = (image, moves) => moves
    ? [image, "200% 100%", GRADIENT_POSITION, "repeat"]
    : [image, "100% 100%", "0 0", "repeat"];

/** @param {string[][]} backgrounds */
function backgroundCss(backgrounds, important = "") {
    const join = (/** @type {number} */ index) => backgrounds.map(background => background[index]).join(", ");
    return `background-image: ${join(0)}${important};
        background-size: ${join(1)};
        background-position: ${join(2)};
        background-repeat: ${join(3)};`;
}

/**
 * @param {Layer} layer A bubble effect.
 * @returns {string} A `box-shadow` value.
 */
function bubbleShadow(layer) {
    const color = withOpacity(bubbleColorCss(layer.color), layer.opacity);
    switch (layer.type) {
        case "glow":
            return `0 0 ${layer.size}px ${color}`;
        case "outline":
            // Inside, as the chat cuts off anything to the left and right of bubbles.
            return `inset 0 0 0 ${layer.size}px ${color}`;
        default:
            return `${layer.x}px ${layer.y}px ${layer.blur}px ${color}`;
    }
}

/**
 * Filters rather than text shadows, which are drawn above clipped backgrounds and would muddy gradients.
 *
 * @param {Layer} layer
 * @returns {string[]}
 */
function effectFilters(layer) {
    const color = layer.color && withOpacity(colorCss(layer.color), layer.opacity);
    const shadow = (/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ blur) => `drop-shadow(${x}px ${y}px ${blur}px ${color})`;
    switch (layer.type) {
        case "glow":
            return [shadow(0, 0, layer.size)];
        case "neon":
            return [`brightness(${1 + layer.brightness / 100})`, shadow(0, 0, layer.size / 4), shadow(0, 0, layer.size)];
        case "outline":
            return [shadow(layer.size, 0, 0), shadow(-layer.size, 0, 0), shadow(0, layer.size, 0), shadow(0, -layer.size, 0)];
        case "shadow":
            return [shadow(layer.x, layer.y, layer.blur)];
        default:
            return [];
    }
}

/**
 * @param {Layer} layer
 * @returns {string} Declarations of effects that aren't filters.
 */
function effectDeclarations(layer) {
    switch (layer.type) {
        case "bold":
            return `font-weight: ${layer.weight};`;
        case "spacing":
            return `letter-spacing: ${layer.size}px; word-spacing: ${layer.words}px;`;
        case "underline":
            return `text-decoration: underline ${layer.line} ${layer.size}px ${withOpacity(colorCss(layer.color), layer.opacity)}; text-underline-offset: ${layer.distance}em; text-decoration-skip-ink: none;`;
        default:
            return "";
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
 * @returns {{ css: string, variables: Map<string, string> }}
 */
export function buildCharacterCss({ escapedUid, style, colors, fps }) {
    /** @type {Map<string, string>} */
    const variables = new Map();
    const uidAttr = `[xdc-author_uid="${escapedUid}"]`;
    const mes = `${MES_SELECTOR}${uidAttr}`;
    const { targets, gradient } = style;
    const separateBubble = style.bubble.separate || !colors.dialogue;
    const effects = enabledLayers(style.effects);
    const animations = enabledLayers(style.animations);
    const find = (/** @type {string} */ name) => animations.find(layer => layer.type === name);

    const gradientCss = (/** @type {import("./stops.js").ResolvedStop[]} */ stops, /** @type {Layer[]} */ moving, /** @type {{ type: string, angle: number, banded: boolean }} */ { type, angle, banded } = gradient) => {
        // Bands can simply repeat. Anything else, or going back and forth, needs a mirrored copy to be seamless.
        const tile = moving.length === 0 ? null : (banded && moving.every(layer => layer.type === "flow") ? "repeat" : "mirror");
        return toCssGradient(stops, { type, angle, banded, tile });
    };
    const colorVariables = (/** @type {string} */ name, /** @type {import("./stops.js").ResolvedStop[]} */ stops) =>
        stops.slice(1).map((stop, i) => `${name}-${i + 2}: #${stop.color.toHex()};`).join("\n");

    let css = `
        ${mes} {
            ${colors.dialogue ? `--character-color: #${colors.dialogue.toHex()};` : ""}
            ${colorVariables("--character-color", colors.stops)}
            --character-bubble-color: #${colors.bubble.toHex()};
            ${colorVariables("--character-bubble-color", colors.bubbleStops)}
            ${colors.dialogue ? `--character-gradient: ${gradientCss(colors.stops, [])};` : ""}
            --character-bubble-gradient: ${gradientCss(colors.bubbleStops, [], separateBubble ? style.bubble.gradient : gradient)};
        }
    `;

    const textSelectors = colors.dialogue ? [
        ...(targets.dialogue ? [`${mes} ${MES_TEXT_SELECTOR} q`] : []),
        ...(targets.names ? [`${mes} ${NAME_SELECTOR}`] : []),
    ] : [];
    const gradientMoves = animations.filter(layer => layer.type === "pan" || layer.type === "flow");

    if (textSelectors.length > 0) {
        const textSelector = textSelectors.join(",\n");
        const descendantSelector = textSelectors.map(selector => `${selector} *`).join(",\n");
        const textMoves = gradient.text ? gradientMoves : [];
        const filters = effects.flatMap(effectFilters);

        css += `
            ${textSelector} {
                color: var(--character-color);
                ${filters.length > 0 ? `filter: ${filters.join(" ")};` : ""}
                ${effects.map(effectDeclarations).filter(Boolean).join("\n")}
            }
        `;

        // Text is painted with a clipped background when it has a gradient or a shimmer.
        const shimmer = find("shimmer");
        if (gradient.text || shimmer) {
            const backgrounds = [
                ...(shimmer ? [shimmerBackground(shimmer, colorCss(shimmer.color))] : []),
                gradient.text
                    ? gradientBackground(gradientCss(colors.stops, textMoves), textMoves.length > 0)
                    : gradientBackground("linear-gradient(var(--character-color), var(--character-color))", false),
            ];
            css += `
                ${textSelector} {
                    ${backgroundCss(backgrounds)}
                    -webkit-background-clip: text;
                    background-clip: text;
                    -webkit-text-fill-color: transparent;
                    /* Slanted letters lean out of the box that's painted, so make it wider without moving the text. */
                    padding-inline: 0.25em;
                    margin-inline: -0.25em;
                    /* Shadows are drawn above the clipped background and would muddy the gradient. */
                    text-shadow: none;
                }
                ${descendantSelector} {
                    -webkit-text-fill-color: transparent;
                    text-shadow: none;
                }
                /* SillyTavern's stream fade-in changes the opacity of words. Except in Firefox, clipped backgrounds don't
                   include text that isn't opaque, so words would be invisible until they've faded in. */
                @supports not (-moz-appearance: none) {
                    ${textSelectors.map(selector => `${selector} .text_segment`).join(",\n")} { animation: none; }
                }
                /* Firefox rounds the position of clipped text to pixels separately from other text, so it jumps up and
                   down by one while scrolling. With a transform, all text in there is rounded together. */
                @supports (-moz-appearance: none) {
                    ${[...(targets.dialogue ? [`${mes} ${MES_TEXT_SELECTOR}`] : []), ...(targets.names ? [`${mes} ${NAME_SELECTOR}`] : [])].join(",\n")} { transform: translate(0); }
                }
            `;
        }

        const running = animations.filter(layer => !gradientMoves.includes(layer) || gradient.text);
        if (running.length > 0) {
            // Each animation has its own variable, so they can be combined instead of replacing each other.
            const pulse = find("pulse");
            const hue = find("hue");
            const flicker = find("flicker");
            const animatedFilters = [
                ...filters,
                ...(pulse ? [
                    `drop-shadow(0 0 calc(var(--xdc-pulse) * ${pulse.size}em) color-mix(in srgb, ${colorCss(pulse.color)} calc(var(--xdc-pulse) * 100%), transparent))`,
                    `brightness(calc(1 + var(--xdc-pulse) * ${pulse.brightness / 100}))`,
                ] : []),
                ...(hue ? [hue.range < 360 ? `hue-rotate(calc(var(--xdc-hue) * ${Number((hue.range / 360).toFixed(4))}))` : "hue-rotate(var(--xdc-hue))"] : []),
            ];
            css += `
                @media (prefers-reduced-motion: no-preference) {
                    ${textSelector} {
                        animation: ${running.map(layer => animationCss(layer, fps, variables)).join(", ")};
                        ${animatedFilters.length > filters.length ? `filter: ${animatedFilters.join(" ")};` : ""}
                        ${flicker ? `opacity: calc(1 - var(--xdc-flicker) * ${flicker.strength / 100});` : ""}
                    }
                }
            `;
        }
    }

    if (targets.narration && colors.dialogue) {
        // Narration keeps the theme's italics color, tinted towards the character color.
        css += `
            ${mes} ${MES_TEXT_SELECTOR} :is(em, i):not(q *) {
                color: color-mix(in srgb, var(--character-color) ${style.narrationStrength}%, var(--SmartThemeEmColor, rgb(145, 145, 145)));
            }
        `;
    }

    if (targets.bubbles && separateBubble) {
        css += buildSeparateBubbleCss(`${BUBBLE_SELECTOR}${uidAttr}`, style.bubble, colors, fps, variables, gradientCss);
    }
    else if (targets.bubbles) {
        const bubble = `${BUBBLE_SELECTOR}${uidAttr}`;
        const bubbleMoves = gradient.bubbles ? gradientMoves.filter(layer => layer.bubbles) : [];
        const bubbleGradient = bubbleMoves.length > 0 ? gradientCss(colors.bubbleStops, bubbleMoves) : "var(--character-bubble-gradient)";
        css += `
            ${bubble} {
                background-color: var(--character-bubble-color) !important;
                border-color: var(--character-bubble-color) !important;
                ${gradient.bubbles ? `background-image: ${bubbleGradient} !important;` : ""}
                ${bubbleMoves.length > 0 ? `background-size: 200% 100%; background-position: ${GRADIENT_POSITION};` : ""}
            }
        `;
        if (bubbleMoves.length > 0) {
            css += `
                @media (prefers-reduced-motion: no-preference) {
                    ${bubble} { animation: ${bubbleMoves.map(layer => animationCss(layer, fps, variables, BUBBLE_DURATION_FACTOR)).join(", ")}; }
                }
            `;
        }
    }

    return { css, variables };
}

/**
 * @param {string} selector
 * @param {import("./schema.js").BubbleStyle} bubble
 * @param {ResolvedColors} colors
 * @param {number} fps
 * @param {Map<string, string>} variables
 * @param {(stops: import("./stops.js").ResolvedStop[], moving: Layer[], gradient: any) => string} gradientCss
 * @returns {string}
 */
function buildSeparateBubbleCss(selector, bubble, colors, fps, variables, gradientCss) {
    const { gradient } = bubble;
    const animations = enabledLayers(bubble.animations).filter(layer => gradient.enabled || !BUBBLE_ANIMATIONS[layer.type].needsGradient);
    const moving = animations.filter(layer => BUBBLE_ANIMATIONS[layer.type].needsGradient);
    const pulse = animations.find(layer => layer.type === "pulse");
    const shimmer = animations.find(layer => layer.type === "shimmer");
    const shadows = enabledLayers(bubble.effects).map(bubbleShadow);

    const backgrounds = [
        ...(shimmer ? [shimmerBackground(shimmer, bubbleColorCss(shimmer.color))] : []),
        ...(gradient.enabled ? [gradientBackground(gradientCss(colors.bubbleStops, moving, gradient), moving.length > 0)] : []),
    ];
    let css = `
        ${selector} {
            background-color: var(--character-bubble-color) !important;
            border-color: var(--character-bubble-color) !important;
            ${backgrounds.length > 0 ? backgroundCss(backgrounds, " !important") : ""}
            ${shadows.length > 0 ? `box-shadow: ${shadows.join(", ")} !important;` : ""}
        }
    `;
    if (animations.length > 0) {
        // Hidden behind the bubble while the pulse is 0.
        const pulseShadow = pulse && `0 0 calc(var(--xdc-pulse) * ${pulse.size}em) calc(var(--xdc-pulse) * 0.15em) ${bubbleColorCss(pulse.color)}`;
        css += `
            @media (prefers-reduced-motion: no-preference) {
                ${selector} {
                    animation: ${animations.map(layer => animationCss(layer, fps, variables)).join(", ")};
                    ${pulseShadow ? `box-shadow: ${[...shadows, pulseShadow].join(", ")} !important;` : ""}
                }
            }
        `;
    }
    return css;
}

/**
 * Other text is colored by SillyTavern's own rules, so it's enough to give them other colors inside the messages.
 * This also covers what else they color there, like the name and buttons of a message.
 *
 * @param {string} escapedUid
 * @param {import("./resolve.js").OtherTextColors?} colors
 * @returns {string}
 */
export function buildOtherTextCss(escapedUid, colors) {
    if (!colors) {
        return "";
    }
    const { text, italics, quotes, underline, shadow } = colors;
    return `
        ${MES_SELECTOR}[xdc-author_uid="${escapedUid}"] {
            --SmartThemeBodyColor: #${text.toHex()};
            --SmartThemeEmColor: #${italics.toHex()};
            --SmartThemeQuoteColor: #${quotes.toHex()};
            --SmartThemeUnderlineColor: #${underline.toHex()};
            ${shadow ? `--SmartThemeShadowColor: #${shadow.toHex()};` : ""}
        }
    `;
}
