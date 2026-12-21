# Design canvas

A design tool as the stage, in one take: artboards with file names, dashed link lines, cursors that cause every change,
captions drawn as selected text layers, code lines drifting in a band at the bottom, and the speaker's cut-out head as an
image layer that folds into the "you" cursor. 9:16, for tech explainers. Start:
`python "<Edit Hub folder>/styles/new.py" design-canvas <films folder>/<name>`, then change only the `FILM` block in `comp.html`.
Same engine as `blue-canvas`, plus the layers and parts below.

## Rules of the look
- Stay in the blue family (`#7F93B0`, `#5A7196`, `#44567A`, ink `#283752`, accents `#7CCBFF`, `#BFE3FF`): no warm accent, no neon.
- Fonts: Geist, Geist Mono, IBM Plex Sans Arabic Bold for Arabic captions.
- Every beat is a real moving thing, never a box holding one word. Anything made up carries the tag `illustrative`; no
  invented numbers; real logos only.
- One focal object, in the centre. Cursors never click on empty space.
- No hard cuts, zooms, whips, tilts or orbits. Never the same kind of transition twice in a row.

## Build
1. Audio first: `audio/mix.wav` (voice + sfx) and `words.json` from the verified cut.
2. Real captures in `assets/shots`, real logos in `assets/logos` (only a neutral `app.svg` is there: get the real ones from their owners), real frames of a demo in `assets/demo/<x>/0001.jpg`...
3. Face frames: transparent 640x1138 webp `0001.webp`... in `assets/face/fN`, listed in `face.show [{t0, t1, dir, frames}]`. `face.cursor` = the cursor it folds into (0), `face.chip` = the layer name (`you.png`), `face.fold: false` = the old slide.
4. Fill `FILM` in `comp.html`: `dur`, `face`, `rulers` (keep false), `codeBand`, `links`, `cursors [{label, color, logo, path [[t,x,y]], clicks [t], show [[t0,t1]]}]`, `stations`, `captions [[t0, t1, html]]` (`<em>` or `<b>` = key word, `<bdi dir=ltr>` = Latin word).
5. `.videohub/project.json`: title, `live.dur` and `render.env.DUR` = `dur`.
5b. Speech cut AFTER the build (review notes): add `FILM.skip [[a, b], ...]` in FILM (pre-cut) times and cut voice, sfx and words.json with the same spans; canvas.js maps every entry point (`__seek`, `renderOut` for the live preview, scenes, chunk preload) through it, so face, captions and cues stay on the voice. Then `live.dur` / `DUR` = `dur` minus the skips, and move any caption, station `move` or face `t0` that starts inside a skip to the skip's end (drop a caption of a cut sentence). A face clip that starts later than its `t0`: `face.show` entry `off` (s into the clip). Measure the face offset (camera audio vs voice) after any cut.
6. Stills in the film folder with `VIDEOHUB_DIR` set to `<Edit Hub folder>`: `node render.js snap 1 2.4 …`, start / middle / end of at least 3 transitions; the object that carries the change must never pop or land empty. Then `hub_live`, `hub_wait`, stop. The user presses render.

## Stations and transitions
- A station is one 1080x1920 screen `{ name, move, dir?, home?, morph?, parts }`; content in x 60-1020, y 370-1300; with the head on, keep it above y ~860 (the caption sits at 880).
- The change peaks at `move + 0.3` (the whoosh time). `morph: { from, to, fromN?, toN? }` reshapes the old station's first `from` part into the new `to` part (uniform scale, content crossfades).
  - No `dir`: morph on the spot, 0.6 s. `dir` (R, L, D, U, RD, RU): the camera travels 0.9 s along a dashed link line while the carrier morphs; `dir` without `morph` = plain travel.
  - `home: true`: the camera travels back to the first station (the loop). Put the first artboard there again so the end lands on the first frame.
- Never the same kind twice in a row.

## Parts
From `blue-canvas`: `terminal`, `brief`, `roll`, `tree`, `shot`, `frame`, `clip`, `node` (real logo), `follow` (name, pressAt, avatar), `chip`, `drain`, `hourglass`, `library`, `cable`, `build`, `swap`, `text`, `count`, `tiles`, `bars`, `wrong`, `cta`.
Canvas parts:
- `board` artboard: `name` above it; `src` (capture) or `seq {dir, n, fps, hold, pad, ext}` (a frame loop; `hold` = held frames for a stiff copy) or nothing (illustrative mock); `seg [{text, at}]` toggle; `sel [t0, t1]`; `grey`; `fillAt` (empty dashed twin until then); `tag`.
- `strip` frame row f01..: `n`, `srcs []` or `seq {dir, step}`, `label`, `reads [t]` (light one by one), `grey`.
- `track` keyframe timeline: `keys [0..1]`, `keysAt [t]`, `bad` (dashed grey), `fixAt [t]` + `to [0..1]` (snap to match), `run [t0, t1]` playhead, `lockAt`, `label`.
- `link` dashed noodle `from [x,y]` → `to [x,y]`, `ringAt [t]` (spinner = open question), `lockAt` (check), `out`.
- `layers` panel: `groups [{name, at, to, run}]` racing frame_0001 → frame_<to>; `prefix`, `title`, `tag` (tag example sizes `illustrative`).
- `meter` Usage panel: `fills [[t, 0..1]]`, `title`, `logo`; never a number on it.
- `logos` row: `items [{logo, name, at}]` (real logos only).
- `comment` field: `text`, `typeAt`, `cps`, `sendAt`, `placeholder`, `send`.
- `file` code/text file card: `name`, `rows [{text, at, light [t0,t1], grey [t0,t1], ok, out}]`, `sel`, `fs`, `rh`.
- `dots` token dots streaming `from` -> `to` during `runs [[t0,t1]]`; `grey` = paid for nothing.
Every part takes `at` (entrance) and most take `out` and `hitAt`. Anything made up is tagged `illustrative`.

## Sound
One soft whoosh per transition, its loudest point at `move + 0.3`; a click on each cursor click; nothing louder than the voice, no hits.
MIT sounds that fit are in `<Edit Hub folder>/styles/mum2mum-glass/template/sounds` (`swish/soft`, `whoosh_fast/sleeve`,
`pro_tap/soft`). Mix voice and effects into `audio/mix.wav` with ffmpeg at about -14 LUFS, peaks under -1 dB. You cannot hear
it: ask the user to listen.
