# Morph

Matte blue, big titles, one orange accent, and every shape turns into the next: a dot grows into a card, a card into a tile, the
camera pushes into the tile and lands on the next shot. The speaker can stand cut out in front of it. 9:16.
Start: `python "<Edit Hub folder>/styles/new.py" morph <films folder>/<name>`, then rewrite the scenes in `film.js` with the
functions that are there (`rrect`, `text`, `mix`, `ease`, `back`); its words and its 87 % are placeholders.

## Rules of the look
- Background: `#1E2A44` to `#2E4A7A`, a faint grid (white at 4 %). Matte: no glow, no neon. Text `#F4F6FA`, second text `#A9B6CF`.
- One accent, orange `#FF8A3D`: the key word, the shape that morphs, the last dot. Never a second bright colour.
- Space Grotesk 700 for Latin, IBM Plex Sans Arabic 600 for Arabic. Titles of 2 to 5 words, 110-150 px, in the top 55 %, one key
  word in orange. No running captions. Nothing over the face.
- Every scene change is a morph or a zoom into a detail, 0.6-1.0 s, ease in and out, never the same twice in a row. No cursor, no
  word-by-word pop, no hard cut.
- The end card says exactly the last thing the speaker says.

## Steps
1. Follow the editing order of the Edit Hub skill up to the approved cut.
2. Time the scenes on the spoken words. Replace `face()` (a grey placeholder) with the speaker's cut-out frames, or remove it.
3. Sound: a whoosh on each morph and zoom, a pop when a title lands, soft ticks while a number climbs, 12-18 dB under the voice.
   `make-audio.js` writes a placeholder; MIT sounds are in `<Edit Hub folder>/styles/mum2mum-glass/template/sounds`.
4. Set the length: `DUR` in `film.js` and `render.env.DUR` with `hub_project`. Check stills (`node render.js snap 1 2 …` with
   `VIDEOHUB_DIR` set to `<Edit Hub folder>`), then `hub_live`, `hub_wait`, stop. The user presses render.
