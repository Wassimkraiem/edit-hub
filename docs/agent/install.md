# Installing, updating and uninstalling Edit Hub

Loaded only when needed; `CLAUDE.md` points here.

## Installing Edit Hub for the user
When the user opens this folder in Claude Code (or OpenCode) and asks to install or set up Edit Hub, do the install for them. Explain each step briefly in their language. Do not change application code during an install. Keep unrelated user rules and agent settings intact.

Edit Hub is a web page that you open for the user. There is no app window, Desktop shortcut or login start: do not offer or make one.

1. **Requirements.** Check Node 22+, ffmpeg and a native Chrome/Chromium/Edge browser (it draws the renders). Explain missing tools before installing system packages; setup itself only prints instructions. Windows hints: `winget install -e --id OpenJS.NodeJS.LTS`, `winget install -e --id Gyan.FFmpeg`, `winget install -e --id Google.Chrome`. Linux: the distribution's Node 22+ package and `apt install ffmpeg`, `dnf install ffmpeg` or `pacman -S ffmpeg`; use a native browser, not a Snap/Flatpak wrapper. macOS with Homebrew: `brew install node ffmpeg`, `brew install --cask google-chrome`.
2. **Inspect without changes.** Windows: `node scripts/install.mjs setup --dry-run`. Linux/macOS: `bash setup.sh --dry-run`. `node scripts/init-config.mjs --state` shows existing answers and discovered folders; `--detect` checks graphics encoders. Do not re-ask decisions already saved.
3. **Collect the missing answers** using a concise question tool and the recommended answer first: workspace (default `Documents/EditHub`, containing films, outputs, sounds, thumbnails and archive); watch discovered video folders (no); graphics encoding when available (yes); selected agents (Claude Code, OpenCode or both); review-before-render rule (yes); example film (yes). Validate a typed workspace with `node scripts/init-config.mjs --check "<folder>"`. Detect agents by their CLI or config folder. Ask which to use when both or neither are detected, unless already specified.
4. **Install once with the answers.** Windows: `node scripts/install.mjs setup --workspace "<folder>" --agents claude,opencode --watch-found yes|no --gpu-encoder yes|no --global-rule yes|no --example yes|no`. Linux/macOS: `bash setup.sh` with the same options. Pass only the selected agents and replace each choice with the actual answer. `--yes` accepts recommendations. Re-runs preserve folders, configuration values and remembered answers. Read the output and explain any remaining step or failure.
5. **Check the installation.** `node server/cli.js hub_workspace` starts Edit Hub and prints the workspace and the page's address (normally `http://127.0.0.1:7790`). Open that address in your browser pane so the user sees it; with no browser tool, give them the link. Show a new film in live preview before any render and wait for the user's review.
6. **Explain what comes next.** Give the workspace location, suggest opening the example card and leaving a note, and tell them to start a new chat (the `hub_*` tools load when a chat starts) and say "open Edit Hub". Films belong in `<workspace>/films`, never inside the Edit Hub folder.

On macOS, Finder Trash may require Automation permission. macOS cannot limit CPU cores: priority, background QoS and RAM protection remain available.

## Optional: what the styles need
The looks in `styles/` need Python 3.10+ (`winget install -e --id Python.Python.3.12`, on a Mac the 3.12 installer from python.org, because Homebrew's Python refuses `pip install`; or the distribution's package) and `python -m pip install numpy faster-whisper` (`python3` on a Mac and Linux). faster-whisper writes the word times for captions; its first run downloads a model of about 3 GB, and without a strong graphics card it is slow. Offer this step when the user wants to edit recordings; everything else works without it.

## Updating and uninstalling
From the new downloaded folder, preview then run `node scripts/install.mjs update --target "<install>"` on Windows (`UPDATE.cmd` is the clickable Node entry point) or `bash update.sh --target "<install>"` on Linux/macOS. The update stops only the identified install after checking no render/cleanup is active, backs up replaced code and preserves data, films and notes. Then start a new chat. An install older than the web-only version may leave an EditHub Desktop shortcut, `open.cmd`/`open.sh` or a login entry behind: tell the user, and remove them only if they agree.

Uninstall from the installed folder with `node scripts/install.mjs uninstall` (`UNINSTALL.cmd` is the clickable entry) on Windows or `bash uninstall.sh` on Linux/macOS, using `--dry-run` first. Optional `.ps1` compatibility wrappers respect native execution policy; use Node when that policy blocks scripts, without changing it. It removes only its own integrations. Films, outputs, notes, settings and program files remain.
