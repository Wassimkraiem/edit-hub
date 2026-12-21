# Plan: a real multi-track editor for films written as code

Status (2026-12-17): **steps 1–4 built and the Edit page is the only page for a film** (`#/editor/<id>`: rough cut, edit,
rendered videos, notes). Server: `server/timeline.js` (checks, `rev`, 50-file history, `sound.build` after each save).
Not built: film strips on clips, sounds that follow animations, partial renders from what changed, a film template that
starts on a timeline, a server-side voice build for films without a sound script.

Goal: cut, trim, drag and swap the talking head, the
animations and the audio **by hand**, each on its own track, like Premiere/CapCut, so Claude is only needed to make
new animations, never to move or trim things.

## What exists and what is missing

| Exists | Where | Missing |
|---|---|---|
| Trim / cut (C) / delete / move clips, non-destructive edit list, waveforms, undo | rough-cut page (`ui/roughcut-page.js`, `roughcut.json`) | only voice+camera, only before the build |
| Multi-track timeline, clip lanes you drag, mixer, stems, sound build queue | edit page (`ui/review/timeline.js`, `tracks.js`, `soundedit.js`) | picture row is view-only; nothing about animations |
| Razor on the film audio (mute / cut) | `server/audiocut.js` | rewrites the audio file: no edges to drag back |
| Scene / 2D-layer editors | `engine-hooks/` | 3D studio films only; loaded with `fetch`, which pages opened from disk cannot use |
| Animations | the film's `film.js` | their times are numbers in code: nobody can drag them |

## The workflow it gives (2026-12-13)

1. **Cut.** Claude cuts the recordings (retakes, false starts, dead air) straight onto the timeline: V1 face + A1
   voice, **no animations**. There is no separate rough-cut page any more.
2. **The user fixes the cut by hand** on the same timeline (drag edges, C, Delete) and approves it.
3. **Animations.** Claude adds the animations as clips on V2+ of that same timeline.
4. **The user moves, trims, swaps them by hand**; notes only for what needs new code (a new animation, a change inside
   one). Then sound review and render as today.

(The storyboard stage is not in this flow. Say if it should stay between 2 and 3.)

## The idea in one line

Every film gets one **timeline file** that lists every clip on every track. The film's code draws *from* it instead
of from numbers in code, and the edit page edits it. A change saves the file; the live preview reloads; sound is
rebuilt by Edit Hub with ffmpeg. No agent in the loop.

## 1. The timeline file (`timeline.json`, mirrored as `timeline.js`)

```jsonc
{
  "v": 1, "fps": 30, "w": 1080, "h": 1920,
  "sources": { "cam": { "file": "raw/recording.mp4", "dur": 35.67, "words": "words.json", "frames": "frames/" } },
  "tracks": {
    "V1": [ { "id": "c1", "src": "cam", "in": 0, "out": 10.62, "at": 0, "link": "a1" } ],        // talking head / footage
    "V2": [ { "id": "k1", "anim": "coton-card", "at": 12.5, "len": 2.4, "in": 0 } ],               // animations, top lanes win
    "V3": [ { "id": "k2", "anim": "end-card", "at": 29.93, "len": 8.74, "in": 0, "full": true } ], // full-frame covers V1
    "A1": [ { "id": "a1", "src": "cam", "in": 0, "out": 10.62, "at": 0, "link": "c1" } ],          // voice
    "T1": "auto"                                                                                   // captions from A1 words
  },
  "captions": { "words": "captions.src.json" }   // spelling fixed by hand, times on the recording
}
```
- Every clip has `at` (where it sits in the film). V1/A1 clips are pieces of a recording (`in`/`out`, like
  `roughcut.json`); V2+ clips are animations: `anim` = a name the film registers, `in` = offset into that animation.
- `link`: V1 and A1 pieces cut from the same moment move and trim together (Premiere's linked clips). Alt-drag
  unlinks, so the face and the voice can be moved apart.
- `timeline.js` is the same data as `window.VH_TIMELINE = {...}`, written by Edit Hub on every save. Pages load it with
  a `<script>` tag, which works from disk and over http, in the live preview and in renders alike.
- **One source of truth.** `timeline.json` replaces `roughcut.json`. A film that already has a `roughcut.json` is
  seeded from it once (its v1 becomes V1 + A1, linked); after that `roughcut.json` is no longer read.
- **Recordings stay untouched.** `audio/voice.wav` (and any recording) is never overwritten: the built voice goes to
  `audio/vo.wav` (a stem the mixer already knows), so nothing gets cut twice.
- Music and user-added sounds stay where they are today (`tweaks.json` `audio.clips`, already draggable).
- **Generated sound.** Many films make their own music, whooshes and caption ticks in code (`make_audio.py`), timed
  on cuts, animations and captions. The film declares its sound build once (`project.json` `sound.build`, e.g.
  `python make_audio.py`, like `render.mux`), and that script reads `timeline.json`, so its cues follow the clips.
  Edit Hub runs it after every save that moves a cut, a voice piece, an animation or a caption, then rebuilds the
  mix. Films with no such script get their effects as `follow: "<clip id>"` sound clips instead.

### Face frames for long recordings
Films today preload every frame as a JPEG (`frames/00001.jpg`…), fine for a 35 s reel, not for a 10-minute talking
head. Plan: Edit Hub extracts each source once into `frames/<src>/` (cached, re-lit by the film's own grade), the
helper keeps only the frames around the playhead in memory (preview), and the render calls `VH.prepare(t0, t1)`
(async: loads that chunk's frames) before each 2-second chunk, so `renderOut(t)` stays synchronous. `render.js` gets
that one call (template + contract).

## 2. The film side (contract addition, template, this film first)

(Sketch below from the proposal; the built signatures are in `PROJECT-CONTRACT.md` §5.5: every callback gets the
context first, e.g. `VH.anim(name, opt, (g, t, clip) => …)`, and `VH.draw(T, g)`.)

```js
// film.js registers named animations; each is a pure function of its own local time
VH.anim('coton-card', { len: 2.4, sounds: [{ t: 0.1, sfx: 'pro_pop_in/round' }] }, (t, g, api) => { /* draw */ });
// renderOut(T) stays the entry point; the helper draws the timeline:
window.renderOut = T => VH.draw(T);   // V1 frame at T, then each animation clip active at T (V2, V3, … in order), then captions
```
- A small shared helper (`engine-hooks/vhtimeline.js`, copied into the template) does the mapping: which V1 frame
  shows at T, which animation clips are active and at what local time, which caption words show.
- The default timeline is written by the film's own code the first time (`VH.defaults([...])`), so Claude still builds
  films the usual way; after that the file is the truth and the code never overrides it.
- Transitions between V1 pieces: a property of the cut (`"tr": "glass"`), picked from a menu on the cut.

## 3. Edit Hub server (`server/timeline.js`)

- `GET/POST /api/project/:id/timeline`: read, validate (clips in range, sources exist, ids unique), save
  `timeline.json` + `timeline.js`, keep the last 50 versions in `.videohub/timeline-history/` (undo across reloads).
- **Sound build** on save: if A1 changed, ffmpeg joins the A1 pieces (10 ms crossfades that do not shorten the
  film: each join overlaps into the gap, so caption times stay exact) into `audio/vo.wav`; then the film's
  `sound.build` script if it has one; then the existing sound build queue remakes `audio/mix.wav`.
- **Changed ranges**: the diff between the old and new timeline gives the seconds that changed, so a partial render
  re-renders only those chunks (`hub_render` partial already takes ranges).
- MCP: `hub_timeline({project, set?})` so Claude reads the timeline before making a new animation and can place it.

## 4. The edit page (where you work)

Rows added to the existing timeline (`tracks.js` `buildRows`), above the sound rows:
- **V3 / V2 Animations**: one block per animation clip, its name and a thumbnail. Drag = move, drag an edge = trim
  (or extend, up to the animation's length), C = cut, Delete = remove, drag to another lane = change what is on top.
- **V1 Talking head**: the face pieces, film strip inside. Same tools; an edge pulls back footage that was cut.
- **A1 Voice**: the voice pieces with waveform. Same tools. Linked to V1 unless unlinked.
- **T1 Captions**: the words, rebuilt from A1. Double-click a word to fix its spelling.
- **Delete** on V1/A1 ripples (closes the gap and moves everything after it earlier), as the rough-cut page does
  today, so cutting dead air stays one key. **Shift+Delete** lifts (leaves a gap, e.g. to drop an animation in).
  On animation lanes Delete just removes the clip.
- **Animation bin** (side panel): every animation the film registers, with a still. Drag one onto V1 to cover the
  face there with it, which is the "replace the talking head with an animation" move.
- The interaction code (hit-testing, trimming, snapping, C, Delete, undo) is taken out of `roughcut-page.js` into one
  shared module, so the rough-cut page and the edit page behave the same.

## 5. Order of work (each step usable on its own)

1. **Contract + helper + this film.** `vhtimeline.js`, `timeline.json` for the first film seeded from its
   `roughcut.json` (its animations split into named clips), film draws from it, `make_audio.py` reads it.
   *Done = stills at 1, 5, 10.5, 12.8, 20, 31, 37 s match today's pixel for pixel, and the mix is the same.*
2. **Server.** `server/timeline.js` (API, validation, history, voice build, changed ranges) with tests.
3. **Talking head + voice rows** on the edit page, with the shared trim/cut module. *Done = the user trims the voice and
   the face by hand, preview and sound update, no Claude.*
4. **Animation rows + bin + replace-the-face.** *Done = the user moves, trims and swaps animations by hand.*
5. **Sounds that follow animations**, transitions menu on cuts, partial re-render from the diff.
6. **Template, skill, docs**: `templates/new-film` builds on the timeline, the `edithub` skill's stages become the
   workflow above (cut → fix → animations → sound → render), and the rough-cut page is retired (its code lives on in
   the shared trim/cut module).

Steps 1–3 already give the voice/face editing that was asked for; 4 gives the animations.

## Decisions (2026-12-13)

1. **Where to edit**: the edit page.
2. **Which films**: new films and the first film; old films keep working as today.
3. **Face and voice linked by default**, Alt-drag unlinks.
4. **No storyboard stage**: cut → fix → animations → sound → render.

### Learned in step 1
- the first film's rough cut only cut the *voice*; its picture is the uncut recording. So its V1 is that recording
  split at its shot cuts (each with its `tr`) and A1 is the approved voice pieces, **not linked**. A film whose rough cut
  also cut the picture seeds V1 = A1 pieces, linked, as planned above.
- A1 pieces back to back must join on the sample the last one ended (int truncation of `in`/`out`), not at
  `round(at*SR)`, or the voice moves by one sample. `make_audio.py` does that; the server's voice build (step 2) must too.
- Until step 2, `timeline.js` is rewritten by the film's sound build (`python make_audio.py`).
- Not done yet: `VH.defaults()`, the clip-reads-T check, face frames loaded in chunks (`VH.prepare`), `sound.build` in
  `project.json` (the server step reads it).

## Risks

- Films whose animations depend on each other (one card handing off to the next) must be split with care: an
  animation clip has to draw from its own local time only. The helper's check fails the film if a clip reads `T`.
- `review.js` is large (96 KB); the new rows go in their own modules (`ui/review/cliptracks.js`), not into it.
- Long films: `timeline.js` is rewritten on each save; fine up to thousands of clips.

## CapCut features: what is in, what is not (2026-12-17)

Chosen from the most used editing actions and CapCut's keys. Only behaviour was taken, no code or assets.

| In | How |
|---|---|
| Split, trim left/right, delete closes the gap, duplicate, copy/paste, snapping, link | `Ctrl+K`, `Q`/`W`, `Del`, `Ctrl+D`, `Ctrl+C/V/X`, `S`, `Ctrl+L`; `↑`/`↓` go to the cuts, `I`/`O` set a range |
| Size, place, turn, mirror, opacity, slow zoom, fades | clip settings, or drag on the picture |
| Speed of the picture | clips not tied to a voice |
| Volume, mute, added sounds with fades and loop, noise (off / a little / a lot) | clip settings and "Sound of the whole film" |
| Text with a move (fade, pop, slide), captions and wrong words fixed by typing | Text and Captions tabs, double-click a word |

Not in, ask Claude for them in a note: effects, stickers, filters, masks, green screen, tracking, new transitions (only
those the film has), full keyframes (only a size at the start and at the end), reverse, speed on a clip with its voice,
bringing in new b-roll or photos by hand.
