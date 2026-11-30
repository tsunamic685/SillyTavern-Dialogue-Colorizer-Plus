# SillyTavern Dialogue Colorizer-Plus

This is a fork of [XanadusWorks/SillyTavern-Dialogue-Colorizer](https://github.com/XanadusWorks/SillyTavern-Dialogue-Colorizer) with minor improvements.

## Improvements
- Assigns character colours to a CSS variable '--character-color' so that it can be used in custom css. Scoped to the .mes element to support group chats.
- **Gradients (optional):** quoted text, names and chat bubbles can blend each character's color into a second color.
  - *End Color Source*: hue-shift the dialogue color, pick a second color from the avatar, or use one static color.
  - Adjustable angle, optional slow animation (respects "reduce motion"), and a per-character / per-persona **Gradient End Color** override next to the existing **Dialogue Color** override.
- **Name coloring (optional):** color the character/persona name above each message.
- Color targets are now checkboxes (Quoted Text, Names, Chat Bubbles) so they can be combined freely.

### CSS variables
Set on every colored `.mes` element, for use in custom CSS:

| Variable | Value |
| --- | --- |
| `--character-color` | Dialogue color |
| `--character-color-2` | Gradient end color |
| `--character-bubble-color` / `--character-bubble-color-2` | Same colors at the configured chat bubble lightness |
| `--character-gradient` | `linear-gradient(<angle>, --character-color, --character-color-2)` |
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
