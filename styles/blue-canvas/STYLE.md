# Blue canvas

A matte blue design canvas in one take: faint code lines drift behind real things (a terminal that types, a card whose rows
fill, a file tree, real screen captures), cursors cause every change, and scenes turn into each other by morphs and smooth
camera travel. 9:16, for tech explainers. Start: `python "<Edit Hub folder>/styles/new.py" blue-canvas <films folder>/<name>`,
then change only the `FILM` block in `comp.html`; `canvas.js` and the CSS are the style.

## Rules of the look
- Stay in the blue family (`#7F93B0`, `#5A7196`, `#44567A`, ink `#283752`, accents `#7CCBFF`, `#BFE3FF`): no warm accent, no neon.
- Fonts: Geist, Geist Mono, IBM Plex Sans Arabic Bold for Arabic captions.
- Every beat is a real moving thing, never a box holding one word. Anything made up carries the tag `illustrative`; no
  invented numbers; real logos only.
- One focal object, in the centre. Cursors never click on empty space.
- No hard cuts, zooms, whips, tilts or orbits. Never the same kind of transition twice in a row.

## Build
1. Audio first: `audio/mix.wav` (voice + sfx) and `words.json` from the verified cut.
2. Real captures go in `assets/shots` and real logos in `assets/logos` (only a neutral `app.svg` is there: get the real ones from their owners).
3. Face frames: transparent 640x1138 webp files `0001.webp`... in `assets/face/fN`, listed in `face.show [{t0,t1,dir,frames}]`.
4. Fill `FILM` in `comp.html`: `dur`, `face`, `cursors`, `stations`, `captions [[t0,t1,html]]`. In captions, `<em>` is the key word and `<bdi dir=ltr>` marks Latin words.
5. In `.videohub/project.json`, set the title, `live.dur` and `render.env.DUR` to match `dur`.
6. Stills in the film folder with `VIDEOHUB_DIR` set to `<Edit Hub folder>`: `node render.js snap 1 2.4 …`, start / middle / end of at least 3 transitions; the object that carries the change must never pop or land empty. Then `hub_live`, `hub_wait`, stop. The user presses render.

## Stations and transitions
- A station is one 1080x1920 screen: `{ name, move, dir?, morph?, parts }`. Its content goes in x 60-1020, y 370-1300 (centred). With the face on, keep everything above y 1260.
- The change happens at `move + 0.3`, which is the peak and the whoosh time.
  - With `morph: { from, to, fromN?, toN? }`: the first `from` part of the old station reshapes into the `to` part of the new one. The scale stays uniform, the content crossfades, the other parts fade out and the new ones rise in.
  - Without `dir`: a morph on the spot, 0.6 s.
  - With `dir` (R, L, D, U, RD, RU): the camera travels there in 0.9 s on an S-curve and the carrier morphs in screen space during the move.
  - `dir` without `morph`: a plain camera travel.
- The engine pulls the incoming carrier's `at` (and its `rows[].at`) earlier so it never lands empty.
- Mix the kinds and never use the same kind twice in a row: about half morph on the spot, the rest camera+morph, plus a few plain travels.

## Parts
`terminal` (text, typeAt, run, title, logo), `brief` (rows [{text, at, spin?}], lockAt), `roll` (a conversation strip: n, lit, scans, newAt, scroll), `tree` (rows [{text, dir, in, at}]), `shot` (real capture: src, imgW, pan, run, tag), `frame` (a highlight box on a shot), `drain`, `hourglass`, `follow` (name, pressAt), `clip` (a real screen recording as frames in a browser window: dir, seq [[t, frame]], url, tag; brief also takes title, logo), `node` (a box with a real **logo**: never a word-only box), `library`, `cable`, `build`, `swap`. Anything made up is tagged `illustrative`.

## Sound
One soft whoosh per transition, its loudest point at `move + 0.3`; a click on each cursor click; nothing louder than the voice, no hits.
MIT sounds that fit are in `<Edit Hub folder>/styles/mum2mum-glass/template/sounds` (`swish/soft`, `whoosh_fast/sleeve`,
`pro_tap/soft`). Mix voice and effects into `audio/mix.wav` with ffmpeg at about -14 LUFS, peaks under -1 dB. You cannot hear
it: ask the user to listen.
