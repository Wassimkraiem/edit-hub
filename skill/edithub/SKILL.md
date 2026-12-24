---
name: edithub
description: How an agent makes and reviews videos with Edit Hub, the user's local hub for videos written as code (project catalog, live preview that plays a film from its code with no render, review notes on frames, a protected one-at-a-time render queue with partial re-renders). Use whenever the user asks for a video, animation, explainer, short or film made in code; whenever a video project is previewed, rendered, re-rendered, reviewed or cleaned up; when the user mentions Edit Hub, review notes, "Send to your agent", the render queue, or pastes a "Edit Hub: N notes on …" or "Edit Hub Thumbnail: …" message; for a named look or style ("Mum2Mum style", "which styles are there?"); and for thumbnails made from a Edit Hub sketch (hub_thumb_*).
---

# Edit Hub workflow

Edit Hub (installed at `{{VIDEOHUB_DIR}}`, a web page at http://127.0.0.1:7790) is where the user watches a film, steps through
frames, draws on them and leaves notes, and where renders are queued one at a time with CPU/RAM protection.
**The user's rule: a film is reviewed in Edit Hub's live preview first and rendered only when the user asks.**

## Opening Edit Hub
Edit Hub is a web page and has no window of its own: **you open it.** The `hub_*` tools start the server when it is off and print
the page's address. Open that address in your browser pane and keep the tab; when a page is already open, the tools switch it
to the right film by themselves. With no browser tool (a plain terminal), give the user the link. "Open Edit Hub" with no film
named: `hub_workspace()`, then open the address it prints. The server stops 2 minutes after the last page closes; any `hub_*`
call starts it again.

## Styles
When the user names a look ("Mum2Mum style"), asks which styles exist, or has no look in mind, read
`{{VIDEOHUB_DIR}}/styles/README.md`, then only the `STYLE.md` of the one they pick, and follow it. `<Edit Hub folder>` in those files is
`{{VIDEOHUB_DIR}}`. A style only decides how things look, move and sound: the stages and reviews below stay. Never change
the files under `styles/` for one film; change the film's own copy.

## The editing order for recorded footage (talking head, long-form, screen recordings)
Four stages, in this order. **Each stage ends with the user's review; never start the next stage before they approve.**
Stage 1 matters most: fixing a cut there is cheap, fixing it after the animations is not.
**Autopilot:** if the user says "do everything" / "do the rest" (any stage), run the remaining stages without stopping
and stop only for what only they can decide (a line never said, an unclear fact, a missing clip). At the end show the
result and list which stages they did not review.

1. **Rough cut (review gate).** Inputs can be several sources: camera takes, screen recordings, other clips (copy
   them into the film's `raw/` folder). Transcribe word by word, then cut retakes (keep the last clean take), false
   starts, stutters and dead air (keep a breath at every join), in script order. Write the result as `roughcut.json`
   in the film folder (format: `docs/ROUGHCUT.md`): kept pieces per source, V1 = voice/camera, V2 = clips on top; the
   recordings are never changed, so every cut can be undone. Call `hub_roughcut({project})`: it opens the film's
   Edit page, a timeline like Premiere/CapCut. Then STOP. The user fixes the cut by hand there (C at the mouse cuts, Delete
   removes, dragging an edge pulls back what was cut, Before/After compare) and presses "Cut is good → edit it"; never
   spend turns perfecting edges yourself. When the approval comes back (`hub_wait`, or pasted), `hub_roughcut({project, open:false})` gives the
   approved edit list: build from it only. No graphics yet.
2. **Edit (review gate).** Put the approved cut on a timeline (`timeline.json`, `docs/PROJECT-CONTRACT.md` §5.5): the
   face on V1 and the voice on A1, linked; every animation is its own clip on V2+, tied to the words it shows; voice,
   music and effects are separate sounds. Then the user moves, trims and mutes everything by hand on the same page,
   and only asks you for what needs new code. Check your own stills, have a fresh subagent (one that did not build it)
   check the frames, then `hub_live` and the notes loop below (sections 2-3). No storyboard unless the user asks for one.
3. **Sound design (review gate).** Only after the picture is approved: effects on the animation events (whoosh on a
   transition, click or pop on a reveal) from a short list of sounds the user approved, voice untouched, mastered to
   about -14 LUFS. The user listens in the live preview.
4. **Render.** Only when the user asks, through the queue (section 4).

### From the Claude app, without a crew (since 2026-12-11)
The Claude conversation is the editor; there is no Director. Edit Hub is only where the user reviews.
- **There is one page for a film, the Edit page** (`#/editor/<id>`; the tools print the address). Open it in Claude's
  browser pane at every stage: the rough cut, the edit and the rendered videos are all shown and noted there.
- **After you open a page, wait in the background and end your turn:**
  `node "<Edit Hub folder>/server/cli.js" hub_wait "{\"project\":\"<film folder>\"}"` (Bash, run in background).
  It returns when the user presses "Cut is good → edit it" or "Send to Claude", which brings you back here; read what
  it printed and go on. If it ends with nothing, start it again. If it says another conversation took over, stop.
- **What the user did by hand stays.** They cut, trim, move, zoom, mute, change levels, fix captions and add text and
  sounds themselves. Read `hub_timeline({project})` right before each change, change only what the note asks, and give
  its `rev` back with `set`: a save made from an older timeline is refused, so read it again.
- **Storyboard, only when the user asks for one:** write `<film>/storyboard.json` (`{"title","status":"review","w","h",
  "audio":"<cut voice>","words":"<word timings>","beats":[{"n","t0","t1","says","shows","stills":[…],"motion":"<page with
  renderOut(t)>"}]}`), then `hub_storyboard({project})`. Every beat shows what its own words say.
- **Notes:** change only what each note or beat asks: the smallest edit in place, nothing else redone.
- **Render is the user's button.** Never render yourself. A film page with no render script renders on the graphics
  card (`server/render_page.py`, a third of the processor, time left shown in the queue).
- **Another account, a fresh chat:** keep `<film>/RESUME.md` current after every beat or note (stage, done, next,
  the files that matter, their decisions; at most 40 lines; credits can run out mid-turn). A new conversation that is
  told to continue an edit calls `hub_resume({project})` first and reads only what it names. The user gets the message
  for the other chat (another Claude account, Codex…) from "Continue in another chat" on the Edit page; an agent without
  the MCP server runs the same tools as `node "<Edit Hub folder>/server/cli.js" <tool> "<film folder>"`.

## Tools (MCP server `edithub`)

| Tool | Use |
|---|---|
| `hub_live({project?, open?})` | Show the film in the live preview — it plays from its code, no render — and get its address. Call it as soon as a new film plays, then stop and wait for the user's notes. |
| `hub_timeline({project?, set?, open?})` | Films on a timeline (`timeline.json`): read every clip on every track before you touch the film; `set` (with the `rev` you read) saves a whole new timeline (e.g. your animation clips on V2+), `open:true` opens the Edit page where the user cuts, trims and moves clips by hand. Never move his clips back. |
| `hub_roughcut({project?, open?})` | Rough cut review: opens the Edit page on your `roughcut.json`; with `open:false` reads the user's edit list and whether it is approved. |
| `hub_workspace()` | Where this PC keeps its video work: the workspace, the films folder for new films, the outputs folder. Call it before creating a new film. |
| `hub_project({project?, set?})` | Find the project (folder / name / id; default: the working folder): status, versions, open notes, render recipe. `set` saves `title`, `status`, `render` (`env.DUR`, `workers`, `mux`). |
| `hub_notes({project?})` | The user's open notes: time, frame, chunks, text, picture paths. Marks them "claude". |
| `hub_note_update({id, status:"fixed", reply})` | After fixing a note; reply = one sentence of what changed. |
| `hub_render({mode, notes?, seconds?, chunks?, wait:true})` | Queue a render — only when the user asked for one. `partial` re-renders only the chunks the notes touch. |
| `hub_job({id, wait:true})` | Wait for / check a render. |
| `hub_register_version({file, changedRanges?, note?})` | Register a video made outside the queue. |
| `hub_cleanup()` | What can be cleaned up (the user approves it in Edit Hub; never delete yourself). |
| `hub_thumbs` / `hub_thumb_brief` / `hub_thumb_variant` | Thumbnails (see below). |

**Without the MCP tools** (the server is not loaded in this session) the same tools run from the command line:
`node "{{VIDEOHUB_DIR}}/server/cli.js" <tool> "<json>"`, e.g.
`node "{{VIDEOHUB_DIR}}/server/cli.js" hub_live "{\"project\":\"/home/me/film\"}"`. The tools start the hub
themselves when it is not running.

## 1. The user asks for a video → build it as code

1. Call `hub_workspace` and make the film's own folder in the films folder it names (`<workspace>/films/<name>`), even
   when this chat runs in another folder: every film lives in the workspace, one folder per film, and nothing of one
   film goes into another film's folder. Finished renders are collected in `<workspace>/outputs` by Edit Hub itself
   (`hub_project` on any folder tells you whether Edit Hub sees it). Start from the template:
   copy `{{VIDEOHUB_DIR}}/templates/new-film` (see its README) — or study `{{VIDEOHUB_DIR}}/examples/hello-film`.
2. Follow the project contract (`{{VIDEOHUB_DIR}}/docs/PROJECT-CONTRACT.md`). The essentials:
   - the page defines `window.renderOut(t)`: draws second `t` **synchronously** on **fixed-size** canvases
     (e.g. 1920×1080), as a pure function of `t` (no `Date.now()`, no state between frames, no unseeded random);
   - `window.READY = true` once every asset is loaded;
   - the sound is `audio/mix.wav`; the scenes are in `window.VH_SCENES = [{name, t0, t1}]`;
   - `render.js` renders 2-second chunks to `render/chunks/c_NNN.mp4` and honours `ONLY=` (the template's does).
     Keep the template's script as it is: it reads frames straight from a single full-size canvas (keep the picture on
     one `VW`×`VH` canvas, no HTML text over it, or it falls back to slower screenshots) and uses the graphics-card
     encoder chosen in Edit Hub (`VIDEOHUB_ENCODER`).
3. Save the film's length once: `hub_project({project, set:{title, status:"in-progress", render:{workers:2, env:{DUR:"<seconds>"}}}})`.
   If the sound is mastered with its own ffmpeg command, save it as `render.mux` (array of ffmpeg args with `{video}`
   and `{out}`); otherwise the queue puts `audio/mix.wav` (first render) or the previous final's sound under the picture.
4. Check it yourself cheaply if you need to (a few stills: `node render.js snap 1 4.5 9`), never a full render.

## 2. It plays → open it in Edit Hub and STOP

Call `hub_live({project: "<film folder>"})`. Open the address it prints. Do **not** render. Then tell the user, **in the user's own language**,
in one or two sentences: the film is open in Edit Hub's live preview; watch it, click on any frame (or draw on it) to
leave a note, and press **Send to your agent** when done, then paste the message here.
If `hub_live` says the page cannot play live, fix the page (the reason says what is missing). Only if the user asked
for a finished video outright, or the film cannot have a live page, go straight to a render — and say so.
Do the same after any big change to an already rendered film.

## 3. Notes arrive → fix them in code

The pasted message starts `Edit Hub: N notes on "…"` and names the project folder: pass it as `project` to every
`hub_*` call, whatever folder this chat runs in. If this chat does not know the project yet, read its
STATE.md / CLAUDE.md / README first.
1. `hub_notes({project})` → for each note open the `close-up` picture with Read (the full annotated frame only if the
   close-up is not enough). Do not render frames or contact sheets to find the moment: the note gives time, frame and chunk.
   A note marked `RANGE frames A–B` covers that whole range: look at its first/last-frame pictures and make the fix hold
   for every frame in it. `narration at that moment: «…»` is the sentence being spoken there — use it to find the shot.
2. Fix the cause **in the code**. Notes marked `LIVE PREVIEW` need no render at all: the user's open preview reloads by
   itself when a file changes.
3. `hub_note_update({project, id, status:"fixed", reply:"<one sentence>"})` for each note.
4. Tell the user in 1–2 sentences what changed and to check it in Edit Hub. Do not re-review the whole film yourself.
A note with status `reopened` ("STILL THERE") means your last fix did not work: read the user's new text and your
previous reply before trying again.

## 4. The user says to render → one render, through the queue

Only now: `hub_render({project, mode:"full", wait:true})` for the first render; later, after fixing notes on a rendered
version, `hub_render({project, mode:"partial", notes:[ids], wait:true})` re-renders just those 2-second chunks, joins the
film again and saves `<name>_vN.mp4` with the changed ranges. One render at a time on the PC: never run `node render.js`
for a full film yourself and never start renders in parallel (the queue waits while another session renders, and the
render protection keeps the PC usable). `mode:"preview"` gives a quick half-size pass where the project supports it.
- If `hub_render` / `hub_job` print programs holding a lot of RAM (e.g. an Android emulator), tell the user in one
  sentence that closing it makes the render faster. Never close anything yourself.
- After the first full render set the status `review` (`hub_project({set:{status:"review"}})`); the user moves it to
  `approved` / `published`.
- When it is done, give the user the version and the path, and point them to **Watch only the changes** in Edit Hub,
  which plays just the re-rendered ranges; the **Check fixes** tour walks the fixed notes (before/after) and the user
  either approves them or marks them "Still there" — those come back to you as `reopened`.

## What the user changes in Edit Hub without you
A film's `tweaks.json` holds edits the user makes in Edit Hub: `sound` (levels, "Remove music", ducking),
`audio.clips` (sounds added on the timeline, files in `vhaudio/`), and — on engines with Edit Hub's hooks — `shots` /
`cuts` (scene editor), `items2d` / `actors2d` (2D layers, files in `vh2d/`). Never delete or overwrite these files or
keys when you edit the film; read them when a note mentions something the code does not draw. "Make permanent" = move
an entry into the film's code and remove it from `tweaks.json`.

## Thumbnails
The user lays a thumbnail out in Edit Hub → Thumbnail and presses **Send to your agent**, which copies a message starting
`Edit Hub Thumbnail: "…"`. Then: `hub_thumb_brief({id})` → Read `sketch.png` (annotated) and `layout.png` (the
composition guide; if missing, ask the user to press "Export" first) → generate with whatever image tool you have
(layout.png as the first reference image) → `hub_thumb_variant({id, file, prompt?, parent?, fixes?})`. Never draw the
title text into the image: the user adds it in Edit Hub's Final step. New templates go into the user templates folder
(Settings) in the format of `{{VIDEOHUB_DIR}}/templates/thumbnail/SCHEMA.md`.

## Brand posts
A brand's posts (1:1, 4:5, 9:16 pictures, carousels) are made from **post styles**: pages in the crew folder's
`post-styles/<id>/`, written to the contract in `{{VIDEOHUB_DIR}}/templates/post-styles/README.md` (read it before
writing or changing a style). Same rule as films: **preview first, render only when the user asks.**
`hub_post_styles({crew?})` lists styles and their slots (with max lengths) → `hub_post_live({style, post?, format?, page?})`
opens the preview, then STOP and wait for notes → `hub_post_notes({style | post})` → fix the style code (the preview
reloads itself), then `hub_post_note_update({style | post, id, status:"fixed", reply})` for each note →
`hub_post_render({posts:[folders]})` only on the user's request. `hub_post_fill({post | posts[], values})` writes a
post's slot values; keep text within each slot's max length and in the brand's language (carousel keys are
`<pageId>.<slotKey>`). `crew` is a crew id (its folder name) or folder; default the active crew.

## Cleanup
Intermediate files (silent renders next to a voiced final, old chunks, browser profiles, old QA frames, old versions)
are listed by `hub_cleanup` and removed by the user from Edit Hub → Disk (Recycle Bin; old versions to the archive).
Do not delete them yourself.
