/**
 * What the AI can be asked to avoid. Only a request to the AI: nothing is enforced by these.
 *
 * @type {Record<string, { label: string, text: string, on: boolean }>}
 */
export const CONCERNS = {
    flashing: { label: "Flashing", text: "Avoid fast flashing (stay below 3 times per second).", on: true },
    readability: { label: "Hard-to-read text", text: "Keep text easy to read.", on: true },
    distraction: { label: "Distraction", text: "Keep motion calm.", on: false },
    gpu: { label: "GPU use", text: "Prefer effects that are cheap to draw.", on: false },
};
