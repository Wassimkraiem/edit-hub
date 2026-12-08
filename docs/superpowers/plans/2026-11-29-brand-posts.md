# Brand Posts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A product photo (or a batch) becomes a branded post PNG rendered locally from a code template, at zero tokens per post, with styles made and fixed together with the Director.

**Architecture:** A post style is a folder (`style.json` + `index.html`) in a crew folder; Edit Hub serves it to a live preview with `window.post` injected, and renders it to PNG with the `puppeteer-core` + Edge/Chrome it already ships. Brand values live in `brand/brand.json`. Server code in four flat `server/posts*.js` modules, one UI page, six MCP tools.

**Tech Stack:** Node 22 ES modules, `node:test`, `puppeteer-core` (already a dependency), vanilla-JS UI, `zod` tool schemas.

**Spec:** `docs/superpowers/specs/2026-11-29-brand-posts-design.md`

## Global Constraints

- Node 22+, ES modules, no build step, vanilla-JS UI; the UI never imports `server/` or Node modules.
- No native modules or compiled helpers; no new npm dependency.
- Loopback server only; files served only through an allow-list check (`isInside`).
- Never hard-delete: removals go to Trash via `recyclePaths` (`server/janitor.js`).
- Tests isolate everything under `.test-tmp` (the runner already sets `VIDEOHUB_BASE_DIR`, `VIDEOHUB_DATA_DIR`, `HOME`). New test files live directly in `server/` or `ui/` so `scripts/test.mjs` finds them.
- Formats, exact pixels: `1:1` = 1080x1080, `4:5` = 1080x1350, `9:16` = 1080x1920.
- Per post: zero tokens. Edit Hub never calls an image service or the Claude API.
- Output path: `<baseDir()>/posts/<brand-slug>/<yyyy-mm-dd>-<post-slug>/` with the PNGs and `post.json`.
- English code, comments and UI text; compact style of the surrounding files.
- Render only on explicit request (button or `hub_post_render`), one browser at a time.

## Review Focus

1. **Arabic text (Kachabity defaults to `ar`):** a slot in Arabic renders right to left with the brand's Arabic-capable font, not boxes. Test in Task 4.
2. **Text longer than the slot's `max`:** it is cut to `max` characters on save (word boundary when possible), never overflowing the template. Test in Task 3.
3. **Unsupported photo (HEIC, PDF, a 60 MB file):** rejected with a plain message naming the accepted types (png, jpg, jpeg, webp) and the 25 MB limit. Test in Task 3.
4. **No logo yet / missing font file:** the post still renders; `postReady` is not blocked; the Posts page shows "No logo in the brand yet". Test in Task 4.
5. **A page that never calls `postReady()`:** the render fails after 15 s with "the style never said it was ready (postReady)", and the browser is closed. Test in Task 4.

---

### Task 1: Brand values (`brand.json`)

**Files:**
- Create: `server/posts-brand.js`, `server/posts-brand.test.js`
- Modify: `server/onboarding.js` (`finish()` also writes `brand/brand.json`)

**Interfaces:**
- Produces:
  - `brandOf(dir: string) -> { name, colors: {background,text,accent,highlight,extra[]}, fonts: {heading:{family,file?}, body:{family,file?}}, logo: {main?, light?}, handle, website, cta, missing: string[] }`. `missing` lists what is not set (`'logo'`, `'colors'`, `'fonts'`); reads `<dir>/brand/brand.json`, defaults for absent keys.
  - `saveBrand(dir, body) -> brand` validates and writes `brand.json`: colors must match `/^#[0-9a-f]{6}$/i`, texts trimmed (name 80, handle 60, website 120, cta 120), font `file` and logo names must be plain file names that exist in `brand/fonts/` or `brand/`.
  - `saveBrandFile(dir, {kind:'logo'|'logo-light'|'font', name, dataBase64}) -> {file}` writes into `brand/` or `brand/fonts/`; accepts `.png .jpg .jpeg .webp .svg` for logos, `.woff2 .woff .ttf .otf` for fonts; 10 MB max.
  - `routes(route, readBody)`: `GET /api/posts/brand?dir=`, `PUT /api/posts/brand`, `POST /api/posts/brand/file`.

- [ ] **Step 1: Write the failing tests** in `server/posts-brand.test.js`: `brandOf on an empty crew lists logo, colors, fonts as missing`; `saveBrand rejects "#12345" with "colour must be #rrggbb"`; `saveBrand rejects a logo name with a slash`; `saveBrandFile writes brand/logo.png and brandOf then has logo.main = "logo.png"`; `onboarding finish writes brand.json with the chosen colors and fonts` (call `onboarding.finish(body, scratchDir)` with `style.colors ['#112233','#ffffff','#ff6600']`, `heading 'Cairo'`, assert `colors.background '#112233'`, `colors.text '#ffffff'`, `colors.accent '#ff6600'`, `fonts.heading.family 'Cairo'`). Crew dir: `.test-tmp/posts-brand-crew`.
- [ ] **Step 2: Run** `node --test server/posts-brand.test.js`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement `server/posts-brand.js`** and in `onboarding.finish` call `saveBrand(dir, …)` mapping the onboarding colours in order background, text, accent, highlight; keep `brand.md` as today.
- [ ] **Step 4: Run** `node --test server/posts-brand.test.js server/onboarding.test.js`. Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Posts: brand values in brand/brand.json"`.

### Task 2: Post styles and the three starters

**Files:**
- Create: `server/posts-styles.js`, `server/posts-styles.test.js`, `templates/post-styles/product-hero/{style.json,index.html}`, `templates/post-styles/product-story/{style.json,index.html}`, `templates/post-styles/info-carousel/{style.json,index.html}`, `templates/post-styles/README.md` (the page contract below, for the Director)

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `FORMATS = { '1:1': [1080,1080], '4:5': [1080,1350], '9:16': [1080,1920] }`
  - `STARTERS_DIR = path.join(HUB_DIR, 'templates', 'post-styles')`
  - `readStyle(folder) -> { id, name, desc, formats: string[], slots: {[k]: {label, kind:'image'|'text', default?, max?}}, pages?: [{id, label, slots}], dir }` throws `bad style: <why>` (formats must be keys of `FORMATS`; slot kinds `image|text`; `max` 1–500; id kebab-case = folder name).
  - `listStyles(crewDir) -> style[]` from `<crewDir>/post-styles/*/style.json`, invalid ones listed with `error`.
  - `newStyle(crewDir, {id, from}) -> style` copies a starter (or another crew style) into `post-styles/<id>/`; refuses an existing id.
  - Page contract (README + starters): the page reads `window.post = { brand, slots, format, page }` (set before the page's scripts run), sizes itself to `FORMATS[format]`, uses brand colours as CSS variables `--bg --text --accent --highlight`, loads fonts with `@font-face` from `brand/fonts/`, and calls `window.postReady()` after `document.fonts.ready` and every `<img>` decode.

- [ ] **Step 1: Write the failing tests**: `readStyle rejects format "2:3"`; `readStyle rejects slot kind "video"`; `each shipped starter passes readStyle and its index.html calls postReady`; `newStyle copies product-hero to post-styles/summer-sale and refuses it twice`; `info-carousel has at least 3 pages`.
- [ ] **Step 2: Run** `node --test server/posts-styles.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement `server/posts-styles.js` and the starters.** `product-hero`: formats `1:1`,`4:5`; slots `photo` (image), `title` (max 40), `price` (max 20), `badge` (max 16), `cta` (max 30); logo top corner. `product-story`: `9:16`, same slots. `info-carousel`: `4:5`; pages `cover` (title max 60, subtitle max 90), `point` x3 (heading max 50, text max 220), `end` (cta max 40); RTL-aware (`dir` from the brand language).
- [ ] **Step 4: Run** the test file. Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Posts: post styles and three starter styles"`.

### Task 3: Posts, slot values and notes

**Files:**
- Create: `server/posts.js`, `server/posts.test.js`

**Interfaces:**
- Consumes: `readStyle`, `FORMATS` (Task 2); `brandOf` (Task 1); `baseDir()` (`server/config.js`); `recyclePaths` (`server/janitor.js`).
- Produces:
  - `postsRoot() -> path.join(baseDir(), 'posts')`
  - `createPosts(crewDir, {style, photos: [{name, dataBase64}], format?}) -> post[]`: one post per photo, folder `<postsRoot>/<brand-slug>/<yyyy-mm-dd>-<photo-slug>` (suffix `-2`, `-3` on collision), photo saved as `photo.<ext>`, `post.json = { v:1, crew, style, format, values: {photo:'photo.<ext>', …defaults}, page?:null, notes: [], renders: [], created }`. Accepts png/jpg/jpeg/webp up to 25 MB, else `"Use a PNG, JPG or WEBP photo up to 25 MB."`.
  - `listPosts(crewDir) -> post[]` newest first. `readPost(dir)`. `setValues(dir, values) -> post` (only the style's slot keys; text cut to the slot's `max` at a word boundary, else hard cut).
  - Notes (same shape as film notes, statuses from `ui/values.js`): `addNote(target, {x, y, text, page?})`, `notesOf(target)`, `updateNote(target, id, {status, reply?})`, where `target` is `{post: dir}` or `{style: folder}`; style notes in `<style>/notes.json`, post notes in `post.json`.
  - `removePost(dir)` → Trash via `recyclePaths`.
  - `routes(route, readBody)`: `GET /api/posts?dir=`, `POST /api/posts`, `PUT /api/posts/values`, `GET|POST /api/posts/notes`, `PUT /api/posts/note`, `POST /api/posts/remove`, `GET /api/posts/styles?dir=`, `POST /api/posts/styles`.

- [ ] **Step 1: Write the failing tests**: `createPosts makes one folder per photo under posts/<brand>/<date>-<slug>`; `a second photo with the same name gets -2`; `a .heic photo is refused with "Use a PNG, JPG or WEBP photo up to 25 MB."`; `setValues cuts a 60-character title to the slot max 40 at a word boundary`; `setValues ignores keys the style has no slot for`; `a note on a style is stored in its notes.json and updateNote marks it fixed`; `removePost moves the folder to Trash, never rmSync` (inject a fake `recyclePaths`).
- [ ] **Step 2: Run** `node --test server/posts.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement `server/posts.js`.**
- [ ] **Step 4: Run** the test file. Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Posts: posts, slot values and notes"`.

### Task 4: Preview server and the PNG render

**Files:**
- Create: `server/posts-render.js`, `server/posts-render.test.js`
- Modify: `server/hub.js` (register `posts`, `posts-brand`, `posts-render` routes next to `posting.routes`; broadcast `posts` events)

**Interfaces:**
- Consumes: Tasks 1–3; `TOOLS.path` (the browser, from `server/util.js`); `puppeteer-core`.
- Produces:
  - `previewFile(crewDir, styleId, rel) -> absolute path | null`: only inside `<crewDir>/post-styles/<styleId>/` or `<crewDir>/brand/`; `null` for anything else (`..`, absolute paths, other folders).
  - Route `GET /posts-live/:crew/:style/*` (`crew` = `idOf(crewDir)` among `crews()`): serves `index.html` with `<script>window.post = {…}</script>` injected first (values from `?post=<dir>` or the style's defaults, `format`, `page`), other files via `previewFile`, photos of `?post=` from that post folder only. Live reload: watching the style folder broadcasts `posts-live-changed {style}`.
  - `renderPost(postDir, {formats?, pages?}) -> { files: string[] }` and route `POST /api/posts/render {dirs:[…]}`: a queue of its own, one browser at a time; per format and page: `setViewport` to `FORMATS[format]`, `deviceScaleFactor 1`, wait for `window.postReady` (15 s timeout), screenshot to `<postDir>/<format with : → x>[-<page>].png` (e.g. `1x1.png`, `4x5-cover.png`), append to `post.renders`.

- [ ] **Step 1: Write the failing tests**: `previewFile refuses ../ and a path outside the style`; `renderPost on product-hero 1:1 writes 1x1.png of 1080x1080` (read width/height from the PNG IHDR bytes 16–23); `info-carousel renders one PNG per page`; `Arabic title renders` (render with title `'حرفة تونسية'`, assert the PNG exists and the page reported `document.dir === 'rtl'`); `a style without logo still renders`; `a page that never calls postReady fails with "the style never said it was ready (postReady)"`. Skip the render tests with `t.skip('no native browser')` when `TOOLS.path` is empty. Work on scratch copies under `.test-tmp/posts-render`.
- [ ] **Step 2: Run** `node --test server/posts-render.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement `server/posts-render.js`** and wire the routes in `hub.js`.
- [ ] **Step 4: Run** `npm test`. Expected: all pass.
- [ ] **Step 5: Commit** `git commit -m "Posts: live preview page and local PNG render"`.

### Task 5: Agent tools

**Files:**
- Modify: `server/tools.js` (add to `TOOLS`), `skill/edithub/SKILL.md` (a short "Brand posts" section: the page contract is in `templates/post-styles/README.md`; preview before render; fix code, mark notes)
- Create: `server/posts-tools.test.js`

**Interfaces:**
- Consumes: the routes of Tasks 1–4 through the existing `call(method, path, body)`; `POST /api/show {hash}` to open a window.
- Produces tools (zod schemas): `hub_post_styles({crew?})`; `hub_post_live({crew?, style, post?, format?, page?})` → opens `#/posts/<crewId>/<style>[?post=…]`; `hub_post_notes({style? | post})`; `hub_post_note_update({style? | post, id, status, reply?})`; `hub_post_fill({post | posts[], values})` → `PUT /api/posts/values`; `hub_post_render({posts[]})`. Each returns plain text the way `hub_live` does, ending with: preview first, render only when the user asks.

- [ ] **Step 1: Write the failing test**: `TOOLS has the six hub_post_* tools, each with a description and a zod schema`.
- [ ] **Step 2: Run** `node --test server/posts-tools.test.js`. Expected: FAIL.
- [ ] **Step 3: Add the tools and the skill section.**
- [ ] **Step 4: Run** the test and `node server/mcp-selftest.js`. Expected: PASS; the self-test lists the new tools.
- [ ] **Step 5: Commit** `git commit -m "Posts: agent tools"`.

### Task 6: The Posts page

**Files:**
- Create: `ui/posts-page.js`, `ui/posts.css`
- Modify: `ui/app.js` (`pages.posts = postsPage`), `ui/index.html` (nav link `#/posts` "Posts" after "Thumbnail", and the stylesheet)

**Interfaces:**
- Consumes: the routes of Tasks 1–4; `h, api, toast` from `ui/app.js`; `sendToDirector(text)` from `ui/agent.js`; SSE events `posts`, `posts-live-changed`.
- Produces: route `#/posts/<crewId>/<style>`.

What the page does (layout is the builder's, in the existing Edit Hub look):
- Brand picker (crews, not the head Director). When `brandOf().missing` is not empty: a brand form (four colours, two fonts, logo + light logo upload) saving through `PUT /api/posts/brand` and `POST /api/posts/brand/file`.
- Styles list with "New post style" (name, starter, what it should look like) → `POST /api/posts/styles`, then `sendToDirector('[Edit Hub new post style] …')` naming the crew folder, the style folder, the README contract, the brand files and the user's words, ending: open it with hub_post_live, then wait for notes.
- Drop zone for photos (several at once) → `POST /api/posts`; one row per post with a field per text slot (saved on blur) and "Ask the agent to fill" → `sendToDirector('[Edit Hub post text] …')` with the post folders, the slots and their max lengths, and the user's note.
- Preview: an `<iframe>` of `/posts-live/<crew>/<style>?post=…&format=…&page=…`, scaled to fit; format and page switches; reloads on `posts-live-changed`.
- Notes: click on the preview to drop a note (x, y as 0–1, text) on the style or on this post; "Send to agent" → `sendToDirector('[Edit Hub post notes] …')` asking for `hub_post_notes`, code fixes, `hub_post_note_update`.
- "AI scene for this style" → `sendToDirector('[Edit Hub post scene] …')`: make one picture with the image tool the user has connected, save it in the style's `assets/`, use it in the template. "Full AI image" → `sendToDirector` asking for a Thumbnail Studio variant with the rendered PNG as reference (`hub_thumb_brief` / `hub_thumb_variant`).
- Render (selected rows) → `POST /api/posts/render`; thumbnails of the PNGs; "Show in folder" through the same open-folder route the Recent renders page already calls.

- [ ] **Step 1: Start a scratch hub** (`VIDEOHUB_PORT=7799`, `VIDEOHUB_DATA_DIR`, `VIDEOHUB_BASE_DIR` under `.test-tmp/posts-ui`, `VIDEOHUB_GUARD=off`, `VIDEOHUB_JOBS=off`, `VIDEOHUB_NO_WINDOW=1`, `VIDEOHUB_CREW_DIR` a scratch crew).
- [ ] **Step 2: Build the page** and the nav link.
- [ ] **Step 3: Check in the browser** at `http://127.0.0.1:7799/#/posts`: brand form saves; two dropped photos make two rows; typing a title updates the preview; the 4:5 switch resizes it; a note shows on the preview; Render writes `1x1.png` and its thumbnail appears; the console has no errors.
- [ ] **Step 4: Run** `npm test`. Expected: all pass.
- [ ] **Step 5: Commit** `git commit -m "Posts: the Posts page"`.

### Task 7: Optional background removal

**Files:**
- Modify: `server/requirements.js` (an optional item `cutout`, label "Background removal for product photos (optional)"; Quick setup installs it with the existing Python), `server/posts.js` (`cutout(postDir) -> {file:'photo-cut.png'}` and `POST /api/posts/cutout`), `ui/posts-page.js` (a "Remove background" button per row when the item is ok)
- Test: `server/posts.test.js`

**Interfaces:**
- Consumes: the Python found by `requirements.check()`; `run()` from `server/util.js`.
- Produces: `cutout(postDir, {exec = run} = {})` runs the local tool on `photo.<ext>` → `photo-cut.png`, then `setValues(postDir, {photo:'photo-cut.png'})`. The tool is the builder's choice as long as it is free, runs locally, installs through pip into the user's Python, downloads its model on the user's computer (never into this repository) and adds no native module to Edit Hub.

- [ ] **Step 1: Write the failing tests**: `cutout calls the tool with the photo and the output path and switches the photo slot` (inject `exec`); `cutout without the tool installed says "Install background removal in Crew > Requirements"`.
- [ ] **Step 2: Run** `node --test server/posts.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement** the requirement item, `cutout`, the route and the button.
- [ ] **Step 4: Run** `npm test`. Expected: all pass.
- [ ] **Step 5: Commit** `git commit -m "Posts: optional local background removal"`.
