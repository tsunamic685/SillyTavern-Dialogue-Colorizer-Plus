# SillyTavern Dialogue Colorizer-Plus

This is a fork of [XanadusWorks/SillyTavern-Dialogue-Colorizer](https://github.com/XanadusWorks/SillyTavern-Dialogue-Colorizer) with minor improvements.

## Improvements
- Assigns character colours to a CSS variable '--character-color' so that it can be used in custom css. Scoped to the .mes element to support group chats.
- **Gradients (optional):** quoted text, names and chat bubbles can blend each character's color into one or more other colors.
  - *End Color Source*: hue-shift the dialogue color, pick colors from the avatar, or use a fixed list of colors.
  - *Colors in Gradient*: 2–6 colors for automatic gradients.
  - Adjustable angle and optional slow animation (respects "reduce motion").
- **Per-character colors:** open **Dialogue Colors** on a character card or in the persona panel to set:
  - a dialogue color,
  - whether this character uses a gradient (Default / Off / Text / Chat Bubbles / Both),
  - this character's own list of gradient colors (add, edit, remove as many stops as you like),
  - with a live preview.
- **AI color suggestions:** press **Suggest with AI** in the Dialogue Colors panel. The character's name, description, personality and scenario (or the persona description) are sent to the API you're connected to, and the suggested colors are shown as swatches. Nothing changes until you press **Apply**. The prompt can be edited under *AI Color Suggestions* in the extension settings.
- **Name coloring (optional):** color the character/persona name above each message.
- Color targets are now checkboxes (Quoted Text, Names, Chat Bubbles) so they can be combined freely.

### CSS variables
Set on every colored `.mes` element, for use in custom CSS:

| Variable | Value |
| --- | --- |
| `--character-color` | Dialogue color |
| `--character-color-2`, `--character-color-3`, … | Gradient colors after the dialogue color |
| `--character-bubble-color`, `--character-bubble-color-2`, … | Same colors at the configured chat bubble lightness |
| `--character-gradient` | `linear-gradient(<angle>, <all colors>)` |
| `--character-bubble-gradient` | Same, using the bubble colors |

![image](https://github.com/user-attachments/assets/0dbfd4a9-929a-4393-b436-cf3dc0d1d6cd)


```css
/* Avatar Icon */
.mesAvatarWrapper .avatar {
    margin-bottom: 8px;
    outline-offset: 3px;
}
div.mes .mesAvatarWrapper .avatar, div.mes .mesIDDisplay:not(:empty), div.mes .mes_timer:not(:empty), div.mes .tokenCounterDisplay:not(:empty) {
    outline: 1px solid var(--character-color);
    box-shadow: 0px 0px 2px 1px rgb(from var(--character-color) r g b / 80%);
}

/* MessageID, Timer & Token Displays */
div.mes .mesIDDisplay:not(:empty), div.mes .mes_timer:not(:empty), div.mes .tokenCounterDisplay:not(:empty) {
    outline: 1px solid var(--character-color);
    outline-offset: -1px;
    box-shadow: 0px 0px 1px 1px rgb(from var(--character-color) r g b / 20%);
    background-color: rgba(20, 20, 20, 0.7);
    border-radius: 3px;
    margin-bottom: 3px;
}
```

## Installation and Basic Usage
Use ST's built-in third-party extension installer. Enter this repository's URL in the Extensions tab under "Install Extension".

For detailed usage instructions and features, see the [original repository](https://github.com/XanadusWorks/SillyTavern-Dialogue-Colorizer).

## License
MIT License - see [LICENSE](./LICENSE)
