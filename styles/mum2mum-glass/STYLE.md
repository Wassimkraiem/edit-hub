# Mum2Mum glass

A real person talking to the phone, in the shop's soft colours, with Apple-like frosted glass on top: word-by-word
captions in a glass pill, a slow push-in, soft glass / zoom / light changes between shots, then a card with photos and
how to order, and a last card with the name. 9:16, up to 100 s once cut (the recording itself can be longer). Plain "Mum2Mum style" means this one;
the handmade stop-motion look is `mum2mum-felt`.

Follow the editing order of the Edit Hub skill. This file only adds what is special to the style. Speak the user's
language, in simple words: they may never have edited a video.

## Steps
1. **Words.** `python -I "<Edit Hub folder>/styles/transcribe.py" <recording> <words.json> --lang ar`
   (Tunisian = `ar`; French words are often written wrong). Speech recognition gets dialect wrong: correct what you are
   sure of, and show the user the full text so they can fix the rest. Every mistake is visible in the captions.
2. **Film.** `python "<Edit Hub folder>/styles/mum2mum-glass/new.py" <films folder>/<name> <recording> <words.json>`
   (films folder: `hub_workspace`).
3. **Rough cut.** Write the cut into `roughcut.json` (`v1` and `claude.v1`): last clean take of each line, no false
   starts or long silences. `hub_roughcut`, `hub_wait`, stop.
4. **Ask once, all together,** what the end cards say, and fill `brand.json`. **Never invent a phone number, price, size, date or
   delivery promise, and never take one from another film.** What they leave out stays empty and is not shown.

   | Field | Example of the form |
   |---|---|
   | `name` | the shop's name; put `logo.png` (transparent) in the film folder to show the logo instead |
   | `ask` | `ابعثولنا *ميساج*` (stars = green word) |
   | `sizes` | one short line on the sizes |
   | `phone` | `كلّمونا *<number>*` |
   | `facebook`, `instagram` | the page name |
   | `delivery` | one short line, only if they deliver |
   | `closing` | one or two short lines, e.g. `["من أمّ لأمّ،", "وبكل *حبّ*"]` |
   | `handle` | `@name` |
   | `contactAt` | second of the recording where the speaker starts saying how to order; the card covers the rest. `null` = after the last word |

   Up to 6 product photos go in `photos/` (jpg, png or webp, upright ones look best; iPhone HEIC must be converted first). Ask before using a child's face.
5. **Edit.** In the film folder: `python make_timeline.py` (once, after the approval). Then:
   - look at 3 pictures in `frames/`: natural skin, whites not green or grey.
   - `captions.src.json`: regroup phrases that read badly, put `, 1` on the words that matter (they turn green):
     `["مرتاحة", 4.92, 1]`. One or two per phrase at most.
   - run `python make_audio.py` after any change to `captions.src.json`, `brand.json`, `photos/` or `logo.png`.
   - later changes to clips go through `hub_timeline`, never by running `make_timeline.py` again.
6. **Check** stills: `node render.js snap 0.5 3 …` in the film folder with `VIDEOHUB_DIR` set to `<Edit Hub folder>`, one per shot
   and one per card. Then `hub_live`, `hub_wait`, stop. The user presses render.

## Rules of the look
- Nothing over the face or the product: the caption pill stays low (y 1650), no other graphics on the footage.
- Colours are the ones in `film.js` (`C`): cream, ink, sage, blush, butter. Add no others.
- Fonts: IBM Plex Sans Arabic Bold; Latin letters and digits in Fraunces. Canvas text is right to left by itself: never
  reverse Arabic.
- Two shot changes never sit closer than 1.8 s and never repeat the same move twice in a row.
- The voice leads: music and effects stay under it. You cannot hear the mix: say so and ask the user to listen.

## Problems
- On a Mac the command is `python3`, not `python`, everywhere in this guide. "externally-managed-environment" there means
  Homebrew's Python: install 3.12 from python.org and open a new terminal.
- `python` not found, or no `faster_whisper` / `numpy`: `python -m pip install faster-whisper numpy`. The first transcription
  downloads a model of about 3 GB; on a PC without a strong graphics card it takes several times the length of the clip.
- The cut is over 100 s: shorten it with the user, or make two films.
- Colours look flat or grey: the phone recorded in HDR; `new.py` corrects it, but check the pictures.
