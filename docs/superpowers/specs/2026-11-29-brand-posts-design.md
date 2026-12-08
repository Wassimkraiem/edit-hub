# Brand posts: product photo in, branded post out

Status: draft for approval, 2026-11-29.
First piece of turning Edit Hub into a marketing agent for our own businesses (Kachabity, Kraiem AI). Other pieces
(setup interview that locks the app until done, strategist agents, market and competitor scout, content calendar,
results loop) are separate projects, brainstormed one at a time after this one.

## Why

We make product posts and info posts every week by hand or with expensive AI calls. We want to drop a product photo
and get a post that already has our logo, colours, fonts and layout, at no cost per post. We use our own Claude Code
subscription, not the API, so tokens are the budget: spend them once when designing a style, never on every post.

## Goals

- A product photo (or several at once) becomes a finished post PNG with the brand's logo, colours and fonts.
- Per post: **zero tokens.** Edit Hub fills the style's slots and renders the picture itself.
- **Post styles are code** (a small web page per style). Changing a style = editing that code, with the Director or by
  hand; every later post follows the change.
- New styles are made **together with the Director** in a conversation: describe it, maybe show a reference, look at
  the live preview, leave notes, repeat until it is right.
- **Both ready and AI looks:** a style can use AI-made pictures (a background scene, a decor) that are generated once and
  reused by every post; a single post can also get a full AI image through the existing Thumbnail Studio variant flow.
- Formats: square 1:1 (1080x1080), feed 4:5 (1080x1350), story/reel cover 9:16 (1080x1920), and multi-page
  carousels (Kraiem AI info posts).
- Review like films: a live preview with no render, notes on the picture, "Send to agent", fixes show up in place.

## Non-goals (this project)

- The full business setup interview and the lock until setup is done.
- Strategy, research and calendar agents; posting images to social networks; results tracking.
- New video styles. Video styles already work as style skills in a crew; a "video style library" is its own project.

## Anti-goals (a failure even if it works)

- A normal post costs tokens.
- The logo is redrawn, stretched or recoloured; colours drift from the brand's hex values.
- Styles that only the agent can change (hidden prompts instead of readable code).
- Anything leaves the computer without the user asking (Edit Hub never calls an image API itself).

## Constraints

- Edit Hub's rules in `CLAUDE.md`: Node 22, ES modules, no build step, vanilla-JS UI, no native modules or compiled
  helpers, loopback server only, Trash instead of deletes, tests isolated under `.test-tmp`.
- Runs on the user's own Claude Code (Director chat), never the Claude API.
- Rendering reuses what Edit Hub already ships: `puppeteer-core` and the installed Edge/Chrome.

## Approaches considered

1. **Code templates, rendered locally (chosen as the default).** Free per post, exact logo and colours; the look is only
   as good as the template.
2. **A full AI image per post.** Richer scenes, but tokens or credits on every post, and logos/products drift.
3. **Templates plus AI pictures made once (chosen as the AI option).** Richer looks, still free per post.

The user chose to have both: templates by default, AI as an option, and changes made in the template code.

## Design

### Brand assets (per crew folder, one crew per business)

- `brand/brand.json`: the values templates read: `colors` (background, text, accent, highlight, extra), `fonts`
  (heading, body, each a family name and an optional font file in `brand/fonts/`), `logo` (file names: main, light
  version for dark backgrounds), `handle`/`website`/`cta` texts.
- `brand/logo.png` (+ `logo-light.png`), `brand/fonts/*`.
- `brand.md` stays the human description the agents read. Onboarding (`server/onboarding.js`) writes both from the
  same answers; the logo and font files are uploaded in a small brand form on the Posts page, which also fills
  `brand.json` for a crew that never went through onboarding. *(My call: a JSON file so templates never guess values out of prose.)*

### A post style

A folder `post-styles/<style-id>/` in the crew folder:

- `style.json`: name, description, formats it supports, its **slots** (e.g. `photo` image, `title`, `price`, `badge`,
  `cta`; each with a label, kind `image|text`, a default and an optional max length), and for carousels a list of
  pages with their own slots.
- `index.html` (+ optional css/js): draws the post from `window.post = { brand, slots, format, page }` and calls
  `window.postReady()` when every image and font has loaded. It sizes itself to the format.
- `assets/`: pictures the style reuses (AI scenes, textures, stickers).
- Starter styles shipped in `templates/post-styles/` and copied on first use: `product-hero` (1:1 and 4:5),
  `product-story` (9:16) and `info-carousel` (multi-page). *(My call: three starters cover Kachabity and Kraiem AI.)*

### Making posts (the Posts page)

1. Pick the brand (crew) and a style.
2. Drop one or many product photos. Each photo becomes one post row with its slot values. The user fills them in one
   of two ways (decided 2026-11-29):
   - **types the text** in the slot fields: free;
   - or **gives the agent the text or a rough note** ("summer sale, 35 dinars, handmade") from the row or the Director
     chat; the agent puts it into the right slots (shortened to each slot's max length, in the brand's language) with
     `hub_post_fill`. A few tokens, only when used.
3. The live preview shows the selected row in the style's page right away, with no render.
4. **Render** writes the PNGs (one per format, one per carousel page) to the workspace:
   `posts/<brand>/<yyyy-mm-dd>-<name>/` plus a `post.json` with the values used, so it can be re-rendered.
5. Renders run one browser at a time in a small queue of their own (pictures are light; they don't wait behind a film
   render). *(My call.)*

### Background removal (optional, free)

A product shot on a busy background can be cut out locally before it goes into the photo slot. This is an optional
requirement, installed from Crew > Requirements > Quick setup like the voice model, with the model downloaded on the
user's computer and never stored in the repository. Without it, the style shows the photo as-is in a frame.
*(My call; the exact tool is for the builder, as long as it is free, local and needs no native module in Edit Hub.)*

### The AI option

- **AI pictures for a style:** in the Director chat, the user asks for a scene ("a wooden market table, warm light").
  The agent makes it with whatever image tool the user has connected, saves it to the style's `assets/` and the
  template uses it. Every later post reuses it for free.
- **A full AI image for one post:** the post opens in Thumbnail Studio's variant flow (`hub_thumb_variant`), with the
  rendered post as its reference.
- Edit Hub itself never calls an image service.

### Making or changing a style with the Director

- "New post style" on the Posts page sends the Director one setup message: the brand files, the starter it starts
  from, the formats, and what the user typed or showed as a reference.
- The Director copies a starter into `post-styles/<id>/`, edits it and opens the live preview.
- The user leaves notes on the preview (click or draw on the picture, type what is wrong) and presses "Send to
  agent". The agent edits the template code and marks each note fixed; the open preview reloads in place.
- Fixes change the style for every later post. A one-off change goes into that post's values instead.
- Notes live beside what they are about: `post-styles/<id>/notes.json` for a style, `post.json` for one post, in the
  same shape as film notes (where, what, status open/with agent/fixed). *(My call.)*
- The preview serves a style's files only from the active crew folders' `post-styles/` and `brand/`, through the hub's
  existing allowed-file check, never any other path.

### Agent tools (MCP, same server as `hub_*`)

- `hub_post_styles`: a crew's styles, their slots and formats.
- `hub_post_live`: open a style (or a post) in the live preview.
- `hub_post_notes` / `hub_post_note_update`: read and mark the notes on a style or post.
- `hub_post_fill`: write slot values into one post or a batch from the user's text.
- `hub_post_render`: render a post or a batch (only when the user asks, as for films).

## Testing

- Unit tests for reading and validating `style.json` and `brand.json`, slot filling and output paths (under
  `.test-tmp`).
- A render test on a scratch copy of a starter style: exact pixel size per format and a carousel page count.
- Check the Posts page and the console on a scratch hub (`VIDEOHUB_PORT=7799`).

## Left to the builder

- The Posts page layout (it follows Edit Hub's existing look; a v0 design can be ported to the vanilla UI later).
- The starter styles' visual design, the background-removal tool, the exact queue code.

## Decided with the user

- Post text: typed by the user, or given to the agent as text or a rough note (see "Making posts").
- Finished posts stay as files in `posts/<brand>/` for now; the user posts them. Scheduling them through the posting
  plan is a later project.
