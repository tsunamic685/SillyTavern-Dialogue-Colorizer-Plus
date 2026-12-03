# SillyTavern Dialogue Colorizer-Plus

This is a fork of [XanadusWorks/SillyTavern-Dialogue-Colorizer](https://github.com/XanadusWorks/SillyTavern-Dialogue-Colorizer) with minor improvements.

## Features
- **Every character and persona has its own style.** There are no global style settings: characters you never edited use their avatar's color on dialogue, and nothing else.
- **Editor:** press the palette button next to *Add to Favorites* on a character card, or the one in the persona panel. Changes show in the chat right away. *Undo changes* goes back to how it was when you opened the editor, *Reference* shows the avatar to the left of the editor, to pick colors from. *Reset* goes back to the default after asking, and *Copy from…* copies the style of another character or persona.
  - **Color:** from the avatar, a custom color, or off; applied to dialogue, the name, *italic* narration and/or chat bubbles. Bubbles follow the text, or can be **customized separately** with their own colors, gradient, animations and effects.
  - **Other text:** the rest of the text keeps the theme's colors, or plain text gets a color of its own. *Keep other text readable* lightens or darkens it just enough for the character's bubbles. When the bubbles leave it hard to read, the editor says so, with a button to fix it.
  - **Font:** a font installed on your device, one that your theme imports with its custom CSS, or a Google font (if you turn those on); for dialogue, the name and/or other text, with adjustable size. Installed and theme fonts always have a Google font as a fallback, which is only downloaded where the font is missing.
  - **Gradient:** for text and/or bubbles. Colors come from a hue shift, the avatar, or a visual gradient editor (click the bar to add a color, drag markers to move them, drag them off the bar to remove them). Linear, radial or conic. *Color bands* shows the colors as solid bands, without transitions.
  - **Animation:** Pan, Flow, Shimmer, Hue Cycle, Pulse and Flicker, each with its own duration. They can be combined. Respects "reduce motion".
  - **Effects:** glow, neon, outline, shadow, underline, bold and letter spacing. They're stacked in the order of the list, can be turned off separately, and some can be added more than once. Effects and animations have options like color, opacity, size, width, angle and direction.
  - **AI:** designs a style from the character's description, or revises it when you ask for something like "make it colder and spookier". You choose the model (your current connection or a connection profile), which parts it may change (the rest is never touched), and optionally how much. Nothing is saved until you press **Apply**, and you can step back to earlier versions. It knows the colors of your theme, can't change the extension settings, and only uses fonts that are available.
    - Say how smart the model is (Small, Capable or Frontier, remembered for each model): smarter ones get more freedom and less advice.
    - Choose what it's asked to avoid, like flashing. Web search is off unless you turn it on, and the character's description can be left out.
    - Every text that's sent can be edited, for each level, and you can add your own. **Preview** shows exactly what will be sent, and lets you change it for one request. **What was sent** shows it afterwards.
    - **Send an image** (off by default) shows the preview to models that can see images, so they see how the style really looks. You can send an image of your own instead, like handwriting, for the AI to recreate. It uses SillyTavern's *Inline Image Quality*, and needs a chat completion connection.
    - Structured output is used for small models, or always or never if you prefer.
- **Themes:** a character can have its own SillyTavern theme (Theme tab of its editor): colors, chat style and width, text size, avatar shape, blur, shadows and CSS. It shows while that character's own chat is open; anywhere else your global theme stays, and SillyTavern's settings are never changed. CSS can be edited with controls: pick a part of the page or choose one from a list, then set its borders, corners, glows, fonts, spacing, a look when hovered, or a pulsing glow. The code view shows the same CSS, and anything the controls don't understand is kept as it is. Each setting says in plain words what it does, and hovering a part outlines it on the page. A theme's CSS never applies to this extension's own windows, so a theme can't make them unreadable. A saved theme only shows in that character's chat; *Preview on page* shows it anywhere while you edit it, and unsaved changes are always previewed. Copies of themes can be kept under a name in the Theme tab (for later, or for other characters) without adding them to SillyTavern's UI themes; each has a switch that makes it the character's theme. Themes can also be exported as a SillyTavern theme file. New global themes are made with the palette button next to User Settings → UI Theme, which also says when a character's theme is shown over the one picked there. `/dc-themes off` shows your global theme everywhere. Character themes and saved themes are stored as files in SillyTavern's user data (`user/files`), like revisions, as their CSS can be long; the settings only list them.
- **Revisions:** save a style with a name and note, and go back to it later, whole or only some parts. A revision is also saved automatically before *Reset*, *Copy from…*, *Undo changes*, restoring a revision and applying an AI style, and every AI style is kept with the name the AI gave it, its request and the model. Each character keeps the last 20 automatic ones (can be changed in the extension settings); ones you saved yourself are never removed. Revisions of other characters can be used too. They're stored as files in SillyTavern's user data (`user/files`), not in the settings, and follow renamed and duplicated characters. Deleting a character deletes its revisions.
- **Side view:** the editor's *Side view* button moves it to a side of the page, so you can see the chat while you change things, and use the chat and menus meanwhile. It moves out of the way of side panels as they open, and takes the bottom half of the screen on phones. *Compare* (held down) shows how it looked when you opened the editor. Escape or *Middle* brings it back.
- **Extension settings** (Extensions → Dialogue Colorizer) only has settings of the extension itself: turning it off, the animation frame rate (15 FPS by default, to reduce GPU usage with blurred themes), the readability adjustment, Google Fonts, how many automatic revisions are kept, and the AI's options, prompts and reply length.
- Styles follow characters when they're renamed or duplicated, and are removed when they're deleted.
- Colors are available as CSS variables, scoped to each message to support group chats.

### Updating from version 1
Characters and personas with settings of their own keep their look: your global settings are copied into each of them once, except the global animation, as it would start on only some characters. All others use the default. A custom AI prompt isn't taken over, as it only asked for colors. Version 1's settings aren't changed, so you can go back to the `legacy` branch.

### Slash commands

| Command | Description |
| --- | --- |
| `/dc-color [for=Name\|user] [#hex\|reset]` | Set, reset or get a character's dialogue color. |
| `/dc-gradient [for=…] [mode=default\|off\|text\|bubbles\|both] [animation=default\|none\|pan\|flow\|shimmer\|hue\|pulse\|flicker] [colors…\|reset]` | Set a character's gradient (evenly spaced; use `dialogue` for the dialogue color), gradient mode and animation (replacing any it has). `default` means off. |
| `/dc-suggest [for=…] [parts=colors,font,gradient,animation,effects,bubbles] [strength=auto\|subtle\|moderate\|bold] [model=profile] [apply=true] [request]` | Ask an AI to design or revise a style; returns JSON and optionally applies it. |

Without `for=`, commands target the current character in a one-on-one chat.

### CSS variables
Set on the `.mes` elements of colored characters, for use in custom CSS:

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

## Privacy
Nothing is loaded from Google unless you turn on *Load Google Fonts*, as Google can see the IP address of anyone who loads its fonts. When it's on, only fonts that characters use are downloaded, and previews of those you scroll to while choosing one. Themes that import fonts from Google do so by themselves; this setting doesn't affect them.

## Development
The style, gradient, font, CSS and settings code in `src/style`, `src/fonts` and `src/settings` doesn't depend on SillyTavern. Test it with `npm test`.

## Installation and Basic Usage
Use ST's built-in third-party extension installer. Enter this repository's URL in the Extensions tab under "Install Extension".

For detailed usage instructions and features, see the [original repository](https://github.com/XanadusWorks/SillyTavern-Dialogue-Colorizer).

## License
MIT License - see [LICENSE](./LICENSE)
