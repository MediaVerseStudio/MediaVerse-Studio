# Setup wizard, shorter wording and languages (plan 2026-11-28)

Status: planned (D218), nothing built. The roadmap (`roadmap.md`) says when.
Items marked *(suggested)* are proposals the owner has not yet confirmed.

## Goal

A new user gets a working library in a few steps, and has fun doing it. An experienced user gets through quickly.

## Wizard steps (Windows)

1. **Language:** the first step from the start. For now it offers **English (United Kingdom)** and **English (United States)** as a placeholder until more languages are added.
2. **Library type:**
   - **This computer only**
   - **Networked / integrated:** a shared or network folder, or Jellyfin.
3. **Music folder:** choose an existing folder or create one. Suggest a default location that suits the library type.
   *(suggested)* Skip this step if the Jellyfin server alone is the library.
4. **Jellyfin (optional):** connect, skip, or open Jellyfin's setup guide (a link, to begin with).
5. **Your colors:** choose favorite colors for the highlights and the background.
   *(suggested)* Live preview, a few ready-made sets, "Reset", and a warning or correction if text would be hard to read.
6. **AI features (optional):** pick what to download. Each choice shows one line on what it does, its size and a licence link.

| Choice | One-line description | Size |
|---|---|---|
| Lyric timing | Finds, checks and times lyrics by listening. | model about 1.1 GB, plus runtime |
| Lyric drafts (Whisper) | Writes a first draft when no lyrics can be found. Needs Lyric timing's runtime. | about 1.6 GB |
| Photo reader | Reads lyrics from photos of booklets. | about 3 GB |

7. **Done:** a short summary, then open the library.

## Behaviour

- Colors can be changed later in Settings.
- *(suggested)* Every optional step has **Skip**; "Run setup again" is in Settings.
- *(suggested)* Detect the graphics card and preselect the right runtime.
- *(suggested)* "I already have these files": choose a folder and let the program find them.
- *(suggested)* Downloads show progress and size, can resume, are checked (SHA-256) and do not block the program.
- *(suggested)* Existing users with a working setup are not forced through the wizard.
- *(suggested)* Choosing a folder never moves, renames or changes music files.

## Later: Jellyfin connection wizard

A short wizard, launched at any time from Settings, that guides a user through connecting to a Jellyfin server once it is set up (find the server, sign in with a code, choose what to sync, confirm it works).
*(suggested)* Build the first-run Jellyfin step from the same screens.

## Wording rules (wizard first, then the whole program)

- A short label and at most one plain sentence.
- **File names and paths stay visible in Settings.** Each has either a suggested default location or a short line saying where it should point.
- A **?** icon next to the item opens a text box with the longer explanation and examples: what a first-time user may need and an experienced user can skip.
- *(suggested)* The **?** works with mouse and keyboard and closes with Escape.
- *(suggested)* What gets downloaded, what is sent online and what changes files stays visible, in a few words.
- *(suggested)* Errors say what is wrong and offer a button that fixes it.

## Roadmap: real language selection

- Split English into **English (United Kingdom), en-GB** and **English (United States), en-US**.
- Then add Spanish, Swedish, French, German and Italian, with more to follow.
- *(suggested)* Move all on-screen text into one file per language, falling back to English when a line is missing.
- *(suggested)* Do the wording cleanup before translating, so there is less text to translate.

## Suggested order

1. Reusable **?** text box.
2. Wording cleanup, starting with Settings > Lyrics.
3. Wizard: language (en-US and en-GB, with the support they need), library type, music folder, Jellyfin link, colors.
4. Model and runtime downloads (docs/lyric-models.md, step 4 and D151), then the AI step.
5. Further languages.
6. Jellyfin connection wizard.

## To check

- Where each model and the ONNX Runtime and CUDA libraries can be downloaded from, and under what terms.
- Download sizes.
- Which parts of the PC, phone and TV apps the colors and languages apply to.
- Which variants of Spanish (and others) to offer, and who reviews each translation.
- Whether the phone wizard (already in the roadmap) is part of this or separate.
