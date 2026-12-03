# Roadmap

The plan for the rewrite, which is in **alpha** on the `rewrite` branch. `legacy` is the default branch and stays so until the rewrite has been thoroughly tested. Work is done in increments, each reviewed before the next one starts.

## Principles
- **Styles belong to characters.** There are no global style settings. Characters that were never edited use their avatar's color on dialogue.
- **The extension panel only has core settings**: things that depend on the user's device or theme, like the frame rate, not on a character.
- **Anything the user can do in the editor, an AI can do too when given a prompt.** It can't change the extension settings, as that would be more destructive. Every new option goes into the style schema (`src/style/schema.js`, with effects and animations described in `src/style/layers.js`), where it's validated, so the editor, slash commands and AI can all use it.
- **Going back to `legacy` keeps working.** Version 1's settings are read, never changed.

## Done
- [x] `legacy` and `rewrite` branches; `legacy` is the default, `main` is deleted
- [x] Core settings only in the extension panel
- [x] Editor, opened from a button next to *Add to Favorites* and in the persona panel
- [x] All style options per character or persona, with migration from version 1

## Next
In order of complexity.

1. [x] **Color banding:** gradients without transitions between colors
2. [x] **Effects:** additional effects that can be stacked on top of each other: neon, outline, shadow, underline, letter spacing and flicker. Animations can be combined too.
3. [x] **Fonts:** a font picker for Google Fonts, fonts installed on the device, and fonts that themes import
    - [x] Google Fonts are off by default, for privacy
    - [x] Every font has a fallback. Installed and theme fonts may be missing on other devices, with other themes, or for people a style is shared with, so they need a fallback that's available everywhere, like a similar Google font. The editor shows when a font is missing.
4. [x] **AI expansion:** anything the user can do in the editor, an AI can do when given a prompt
    - [x] Designs full styles: colors, gradient, font, effects and animation
    - [x] Revises styles from instructions like "make it colder and spookier"
    - [x] The user selects which parts the AI may change with each request, and optionally how much
    - [x] The user picks the model
    - [x] The AI knows the colors of the theme. A start for theme styling.
    - [x] Copes better with small models, which often ignore the format: repair replies, keep text readable, and retry
    - [x] The user says how smart a model is, every text can be edited and previewed, web search is off unless turned on, structured output
5. [x] **Revisions** of styles (and CSS later), saved by hand and automatically, then **vision**
    - [x] Revisions of styles
    - [x] Vision
    - [x] Test vision with real models (GLM 5.3 Flash and Gemini 4 Neon, over OpenRouter)
6. [ ] **Themes:** let an AI make whole SillyTavern themes
    - [x] Themes by hand: a Theme tab for character themes, new global themes from User Settings → UI Theme, `/dc-themes`, revisions include the theme. Themes cover the colors, chat style and width, text size, avatar shape, blur and shadows, as SillyTavern themes do.
    - [x] Visual CSS editor: style any part of SillyTavern with controls (borders, corners, glows, fonts, spacing, gradients, hiding parts, hover looks, a pulsing glow), pick parts on the page, import theme files, and a code view of the same CSS. Edits change only their own text, so CSS written by hand or by an AI survives.
    - [x] Side view: the editor docks beside the chat (bottom half on phones) and moves away from side panels; hold Compare for the version from when it opened; plain explanations of every CSS setting and unit; hovering a part outlines it on the page. A theme's CSS doesn't apply to the extension's own windows. Neither does the global Custom CSS.
    - [x] Saved themes: copies kept by name in the Theme tab (not in SillyTavern's UI themes), each with an on/off switch for the character, export as a theme file. Opening the editor doesn't show a character's theme outside its chat unless previewed. Themes are stored as files in `user/files`; the settings keep an index with a hash of each.
    - [ ] The AI makes and revises themes, CSS included (as code)
    - [ ] Saved only when the user does so: as a character or group theme, or as a global theme, which is a normal SillyTavern theme
    - [ ] Opening a chat applies its theme, or goes back to the global one. SillyTavern's own settings aren't changed.
    - [ ] Group themes have their own button, and are made from a description by the user and optionally the first message
    - [ ] Themes are independent: nothing is inherited from the global theme. Their CSS comes with the console. Personas have no themes.
7. [ ] **Console**, CSS written by an AI, and its toggles. Users understand the risks without being restricted.
8. [ ] **Separate project:** potentially leave the fork under a new name, as it does more than colorize dialogue
    - [ ] Decide on it, and on a name (e.g. "Dialogue Styles"; check that it isn't taken)
    - [ ] Credit the original creators (XanadusWorks, ZeroFata) and keep the MIT license notices
    - [ ] Decide what else is renamed: the settings key, the folder, slash commands and CSS names. Renaming the settings key needs another migration, so it's best done before leaving alpha.
    - [ ] Decide how existing installs move over

## Requested
Done in between the increments above, or not scheduled yet.

- [x] **Text and bubbles:** an option to separate them, so they're customized completely independently (colors, gradient, animations, effects)
- [x] **Reset:** ask for confirmation first, with a clear warning that all work on that character is reset
- [x] **Gradient editor:** show clearly what's selected
- [ ] **Shimmering stars:** an effect with individual shimmering stars

- [x] **Effects:** more customization, like the color of the shimmer
- [x] **Names:** the AI names its styles, so revisions can be told apart
- [x] **Scrolling:** animated gradient text jumped by a pixel in Firefox
- [x] **Other text:** a color for the rest of the text, and a notice with a fix when light bubbles leave the theme's text hard to read
- [x] **Reference:** a button that shows the avatar of the character or persona, e.g. to pick colors from it
- [x] **Vision:** if the model can see images, optionally send it an image of the text, to revise it; or an image of e.g. handwriting, to recreate it as closely as possible
- [ ] **Console:** view and edit the raw code of effects, and paste existing ones. Only styles, never scripts, and nothing that loads from other sites, as pasted code may come from others.

After the dialogue features are complete:

- [ ] **Theme editor:** CSS styling and themes, also with an AI rewrite feature

## Before leaving alpha
- [x] Test streaming with a local LLM: replies, swipes, continue, regenerate, stop and group chats, with and without stream fade-in
- [x] Test group chats with two characters
- [ ] Test renaming, duplicating and deleting real characters and personas
- [x] Test AI suggestions with a real connection (a 0.6B local model)
- [x] Test the AI with a larger local model (4B)
- [x] Test the AI with hosted models (GLM 5.3, GLM 5.3 Flash and Gemini 4 Neon, over OpenRouter)
- [ ] Check the GPU usage of animations, with a blurred theme in Firefox
- [ ] Check the editor more fully in Firefox and on a phone, with light themes and the Bubbles chat style
- [ ] Migrate a copy of real version 1 settings, and go back to `legacy`
- [ ] Decide how existing installs move over. Those that track `main` no longer get updates.

## Ideas
Suggested, not agreed yet.

- **Presets:** save a style under a name and apply it to any character
- **Sharing:** export and import styles, or save them inside the character card
- **Several characters:** edit more than one at once, give a group a matching set of distinct colors, and warn when two characters in a group are hard to tell apart
- **Fonts:** spacing and weight per character
- **Effects:** more of them. Candidates: wave, typewriter, glitch, texture or image fill
- **Banding:** a set number of equal bands, as well as hard edges between the existing colors
- **Editor:** keep the chat undimmed while it's open, and an undo that survives closing it
- **Thoughts:** a style separate from dialogue and narration
