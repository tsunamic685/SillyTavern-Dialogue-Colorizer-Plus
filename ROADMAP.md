# Roadmap

The plan for the rewrite, which is in **alpha** on the `rewrite` branch. `legacy` is the default branch and stays so until the rewrite has been thoroughly tested. Work is done in increments, each reviewed before the next one starts.

## Principles
- **Styles belong to characters.** There are no global style settings. Characters that were never edited use their avatar's color on dialogue.
- **The extension panel only has core settings**: things that depend on the user's device or theme, like the frame rate, not on a character.
- **Anything the user can do in the editor, an AI can do too when given a prompt.** It can't change the extension settings, as that would be more destructive. Every new option goes into the style schema (`src/style/schema.js`), where it's validated, so the editor, slash commands and AI can all use it.
- **Going back to `legacy` keeps working.** Version 1's settings are read, never changed.

## Done
- [x] `legacy` and `rewrite` branches; `legacy` is the default, `main` is deleted
- [x] Core settings only in the extension panel
- [x] Editor, opened from a button next to *Add to Favorites* and in the persona panel
- [x] All style options per character or persona, with migration from version 1

## Next
The order is proposed, not agreed yet.

1. [ ] **Color banding:** gradients without transitions between colors
2. [ ] **Effects:** additional effects that can be stacked on top of each other
3. [ ] **Fonts:** a font picker for Google Fonts
4. [ ] **AI expansion:** anything the user can do in the editor, an AI can do when given a prompt
    - [ ] Designs full styles: colors, gradient, font, effects and animation
    - [ ] Revises styles from instructions like "make it colder and spookier"
5. [ ] **Separate project:** potentially leave the fork under a new name, as it does more than colorize dialogue
    - [ ] Decide on it, and on a name (e.g. "Dialogue Styles"; check that it isn't taken)
    - [ ] Credit the original creators (XanadusWorks, ZeroFata) and keep the MIT license notices
    - [ ] Decide what else is renamed: the settings key, the folder, slash commands and CSS names. Renaming the settings key needs another migration, so it's best done before leaving alpha.
    - [ ] Decide how existing installs move over

## Before leaving alpha
- [ ] Test group chats
- [ ] Test renaming, duplicating and deleting real characters and personas
- [ ] Test a real AI connection
- [ ] Check the GPU usage of animations, with a blurred theme in Firefox
- [ ] Check the editor more fully in Firefox and on a phone, with light themes and the Bubbles chat style
- [ ] Migrate a copy of real version 1 settings, and go back to `legacy`
- [ ] Decide how existing installs move over. Those that track `main` no longer get updates.

## Ideas
Suggested, not agreed yet.

- **Presets:** save a style under a name and apply it to any character
- **Sharing:** export and import styles, or save them inside the character card
- **Several characters:** edit more than one at once, give a group a matching set of distinct colors, and warn when two characters in a group are hard to tell apart
- **Fonts:** only download the fonts that characters use, with local or self-hosted fonts as an option, as Google sees the IP address of anyone who loads its fonts. Size, spacing and weight per character.
- **Effects:** layers that can be reordered and turned off. Mark the ones that use a lot of GPU. Candidates: outline, shadow, neon, underline, letter spacing, flicker, wave, typewriter, glitch, texture or image fill
- **Banding:** a set number of equal bands, as well as hard edges between the existing colors
- **Editor:** keep the chat undimmed while it's open, and an undo that survives closing it
- **Thoughts:** a style separate from dialogue and narration
