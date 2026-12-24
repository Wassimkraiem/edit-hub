# Edit Hub: notes for agents working on this repo

Edit Hub is a local web page, opened by Claude in its browser pane, for editing and reviewing videos with Claude, with a protected render queue. It does only that: no crew of agents, terminal, phone access, posts or thumbnails. It has no app window, shortcut or login start: never add one back (`scripts/install.test.js` checks). Windows, Linux and macOS, with Claude Code or OpenCode. Linux and macOS are new, not yet tested on real machines. Node 22+, ES modules, no build step, vanilla-JS UI and built-in render protection. Read [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/PLATFORMS.md](docs/PLATFORMS.md) and the film [project contract](docs/PROJECT-CONTRACT.md). Root `AGENTS.md` points to these same instructions.

## Install, update, uninstall
When the user asks to install, set up, update or uninstall Edit Hub, read `docs/agent/install.md` first and follow it.

## Agent integration
Each selected agent gets its own MCP registration, skill and optional marked Edit Hub rule block. The installed skill is `skill/edithub/SKILL.md`; it points to the others in `skill/` (cutting, reference videos), which are read from this folder; never copy personal rules from one agent to the other. Claude global rules are in `~/.claude/CLAUDE.md`; OpenCode uses `~/.config/opencode/AGENTS.md` (or `$XDG_CONFIG_HOME/opencode/AGENTS.md`). When OpenCode's file exists, it takes precedence over the Claude compatibility rules; setup prints this consequence. MCP changes prefer the agent CLI, and unreadable/conflicting configuration is left untouched. Update/uninstall may change only integration entries owned by the target install. Settings → Agent name controls presentation; stored note values remain compatible.

## Map
- `server/platform.js`: operating-system integrations and injectable dependencies. Keep OS selection here; preserve Windows behavior and existing public return shapes.
- `server/hub.js`: loopback HTTP/SSE; `scan.js`: catalog; `live.js`: preview; `notes.js`: review; `jobs.js`: queue; `tools.js`, `mcp.js`, `cli.js`: agent tools.
- `server/guard.js`: built-in render protection; `ramhogs.js`: RAM consumers; `encoders.js`: probed encoder arguments.
- `server/config.js`, `scripts/init-config.mjs`: workspace and settings; `scripts/agents.mjs`: agent integrations; `scripts/install.mjs`: shared Windows/Unix install/update/uninstall decisions.
- `ui/app.js`, `ui/editor-page.js`, `ui/review/`: vanilla browser UI (`ui/imports.test.js`: no missing or unused module). `skill/`: the skills. `engine-hooks/`: page hooks; `examples/hello-film`: example; `templates/new-film`: film starter; `styles/`: ready-made looks (`STYLE.md` + starter each, listed in `styles/README.md`; no private data, paths or non-redistributable files: `scripts/styles.test.js`).

## Development rules
- Work on scratch copies and test hubs, never the user's films or another install. Other sessions may be rendering.
- Installer development: use dry-run or a fake home/data/temp entirely under `.test-tmp`, including `HOME`, `USERPROFILE`, `APPDATA`, `LOCALAPPDATA`, `XDG_CONFIG_HOME` and `XDG_DATA_HOME`. Never run agent CLI registration against the real profile during tests.
- Test hub: `VIDEOHUB_PORT=7799`, `VIDEOHUB_DATA_DIR=<scratch>`, `VIDEOHUB_BASE_DIR=<scratch>`, `VIDEOHUB_GUARD=off`, `VIDEOHUB_JOBS=off`, `VIDEOHUB_NO_WINDOW=1`. Set the same port on every CLI call so it cannot reach/start the real hub.
- New code-made films/scenes must open through `hub_live` before rendering. Stop for the user to watch, leave notes and send them to the agent. Fix code only; render only on explicit request, one render at a time through the queue. Render tests use a scratch example copy, only after the required preview review.
- Never use hard deletion as a fallback for failed Trash. Cleanup requires user approval in the UI; archive copies are verified before removing originals. Custom command jobs retain their approval step.
- No native modules, compiled helper binaries, unsigned `.app` bundles, inline C#/custom P/Invoke, generated PowerShell runtime files or encoded PowerShell commands. System integrations use transparent commands and installed Windows/.NET libraries. All lifecycle and runtime paths respect the existing execution policy. Windows setup/update/uninstall entry points call Node directly; optional PowerShell wrappers only forward to Node and never add policy overrides. Unix niceness restoration is best effort; no elevated privileges are requested.
- English code/comments/UI. Keep the compact ES module style. Read old stored values through `legacy.js`; preserve exported names and result shapes.
- The UI never imports `server/` or Node modules. After changing UI, check pages and the console with a scratch hub. Do not play or render a film merely to inspect application pages.
- Before committing: `npm test`, `node --check` changed source files and inspect the staged diff for private paths, identities, tokens and user content. Tests isolate home, temp, workspace and data under `.test-tmp`; OS tests inject dependencies. Linux/macOS desktop and rendering acceptance still requires real hardware.
- Keep `templates/new-film/render.js` equal to `examples/hello-film/render.js`. See [docs/RENDER-SPEED.md](docs/RENDER-SPEED.md) for render-specific verification.
- Publish only when asked. `scripts/make-upload.mjs` prepares the normal upload folder when publishing is authorized.

Older distributed copies are not updated by source edits: distribute the new version and explicitly update the intended install.

For a Windows security warning, collect the product, exact alert/detection ID, affected file and version. Distinguish malware detection, SmartScreen reputation, Smart App Control and PowerShell execution policy. Source hardening and passing tests do not establish a false-positive verdict or guarantee future scanner results. Do not disable security tools, add broad exclusions, remove download protections or lower execution policy. A vendor review, when appropriate, uses that vendor's official process and only a file the user has authorized for submission; never upload automatically. See [Windows security guidance](docs/WINDOWS-SECURITY.md).

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for performance, filesystem watcher, media and local-server security pitfalls.

## Handoff between sessions

@.claude/handoff.md
