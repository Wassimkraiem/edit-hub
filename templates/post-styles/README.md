# Post styles: the page contract

A style is a folder `post-styles/<id>/` (id = kebab-case = folder name) with:

- `style.json`: `{ id, name, desc, formats, slots, pages? }`.
  - `formats`: any of `1:1` (1080x1080), `4:5` (1080x1350), `9:16` (1080x1920).
  - `slots`: `{ key: { label, kind: "image" | "text", max?: 1-500, default? } }`.
  - `pages` (carousels): `[{ id, label, slots }]`, one PNG per page; each page has its own slots.
- `index.html`: the page that is shot as a PNG. Copy a starter with `newStyle` and edit it.

## What the page gets

`window.post = { brand, slots, format, page }` is set before the page's scripts run.

- `brand`: `{ name, colors:{background,text,accent,highlight,extra[]}, fonts:{heading:{family,file?}, body:{family,file?}}, logo:{main?,light?}, handle, website, cta }`.
- `slots`: `{ key: value }`. Text is already cut to `max`. An image value is a URL usable as `<img src>`.
- `format`: `"1:1"`, `"4:5"` or `"9:16"`. Size the page to exactly that many pixels (`html` width and height).
- `page`: the page id for a carousel (for example `point-2`), otherwise undefined.

## Brand files: relative URLs

The preview and the render serve the crew's brand folder under the style's own URL, so the page uses relative URLs:

- logo: `brand/<logo file>`  (for example `brand/logo.png`)
- fonts: `brand/fonts/<font file>`

Names come from `post.brand.logo` and `post.brand.fonts.*.file`. Encode them with `encodeURIComponent`.

## Rules

- Colours as CSS variables `--bg --text --accent --highlight`, set from `post.brand.colors` with fallbacks.
- The PNG render blocks every external URL: only the style folder, the brand files and the post photo load. Put web fonts and images in the style's `assets/` or `brand/fonts/`.
- Load fonts from `brand/fonts/` (`@font-face` or `FontFace`). Fall back to a stack with an Arabic-capable font: `"Segoe UI", Tahoma, "Noto Naskh Arabic", sans-serif`.
- Never stretch or recolour the logo: `object-fit: contain`, set only a height or max-width.
- Right-to-left: set `document.documentElement.dir = 'rtl'` when a text slot contains Arabic script (`/[؀-ۿݐ-ݿﭐ-﷿ﹰ-﻿]/`); otherwise `ltr`. Use logical CSS properties (`inset-inline-start`, `margin-inline-end`) so the layout mirrors.
- Call `window.postReady?.()` once, after `document.fonts.ready` and every `<img>` has decoded. A missing logo, font or photo must not block it (use `Promise.allSettled`). A page that never calls it fails the render after 15 seconds.
- Hide empty slots; do not leave placeholder text in the PNG.
