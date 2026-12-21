# Styles

One folder per look. When the user names a style, or asks which ones exist, use this list; then read only that style's
`STYLE.md`. If they ask for a look that is not here, say so and offer the closest one.

| Style | Look | Use it for | Needs |
|---|---|---|---|
| `mum2mum-glass` | a real person talking, soft cream and green, frosted-glass captions, photo and contact cards | product and shop videos filmed on a phone, 9:16, up to 100 s once cut; "Mum2Mum style" | Python with numpy (captions: faster-whisper) |
| `blue-canvas` | a matte blue canvas in one take, real windows and cards that morph into each other, cursors | tech explainers, 9:16 | Python |
| `design-canvas` | the same engine as a design tool: artboards, link lines, captions as text layers, the head as a layer | tech explainers about tools, design, code, 9:16 | Python |
| `morph` | matte blue, big titles, one orange accent, every shape turns into the next | short talks with one idea per beat, 9:16 | Python |

All of them follow the Edit Hub skill: cut, edit, sound, render, with a stop for the user after each. `transcribe.py` writes the
word times (`python -m pip install faster-whisper numpy`). On a Mac the command is `python3`.
