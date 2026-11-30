# SillyTavern Dialogue Colorizer-Plus

This is a fork of [XanadusWorks/SillyTavern-Dialogue-Colorizer](https://github.com/XanadusWorks/SillyTavern-Dialogue-Colorizer) with minor improvements.

## Improvements
- Assigns character colours to a CSS variable '--character-color' so that it can be used in custom css. Scoped to the .mes element to support group chats.
- **Live preview:** sample messages for the current chat's characters and your persona stay pinned at the top of the settings, styled exactly like the chat, and update while you drag sliders or pick colors. The character card / persona panel also shows a live sample.
- **Simple settings panel:** choose where colors come from and what to color; everything else is in collapsible sections that show their current state. Options only appear while they do something.
- **Gradients (optional)** for quoted text, names and chat bubbles:
  - **Visual gradient editor:** click the bar to add a color, drag markers to move them (or drag them off the bar to remove them), and set each stop's type (*Custom color* or *Dialogue color*), color, position and opacity. *Reverse* and *Space evenly* buttons included.
  - *Shape*: linear, radial or conic, with an adjustable angle.
  - *Colors*: shift the hue of the dialogue color, pick colors from the avatar, or use a custom gradient for everyone.
- **Animation (optional):** Pan, Flow, Shimmer, Hue Cycle or Pulse, with adjustable duration; can also animate gradient bubbles. Respects "reduce motion". The frame rate is limited (15 FPS by default, adjustable) to reduce GPU usage with blurred themes, especially in Firefox.
- **Effects:** glow around colored text, bold dialogue.
- **Readability (optional):** automatically lightens/darkens colors that would be hard to read on your theme background, with an adjustable minimum contrast (4.5:1 = WCAG AA).
- **Narration tint (optional):** tints *italic* narration outside quotes with a faded version of the character's color.
- **Per-character settings:** open **Dialogue Colors** on a character card or in the persona panel to set the dialogue color, whether gradients are used (Default / Off / Text / Bubbles / both), the animation, and the character's own gradient (edit the shown gradient to customize it; *Use global* undoes that). *Reset all* returns the character to the global settings.
- **AI color suggestions:** press **Suggest with AI** in the Dialogue Colors panel. The character's name, description, personality and scenario (or the persona description) are sent to the API you're connected to, and the suggested colors are shown as swatches. Nothing changes until you press **Apply**. The prompt can be edited under *AI suggestions*.
- **Name coloring (optional):** color the character/persona name above each message.

### Slash commands

| Command | Description |
| --- | --- |
| `/dc-color [for=Name\|user] [#hex\|reset]` | Set, reset or get a character's dialogue color. |
| `/dc-gradient [for=…] [mode=default\|off\|text\|bubbles\|both] [animation=default\|none\|pan\|flow\|shimmer\|hue\|pulse] [colors…\|reset]` | Set a character's gradient (evenly spaced; use `dialogue` for the dialogue color), gradient mode and animation. |
| `/dc-suggest [for=…] [apply=true]` | Ask the AI for colors; returns JSON and optionally applies them. |

Without `for=`, commands target the current character in a one-on-one chat.

### CSS variables
Set on every colored `.mes` element, for use in custom CSS:

| Variable | Value |
| --- | --- |
| `--character-color` | Dialogue color |
| `--character-color-2`, `--character-color-3`, … | The second, third, … gradient stop colors |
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
