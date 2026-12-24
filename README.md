# Edit Hub

**Give Claude a raw recording, say which style you want, fix the cut by hand, get a finished video.**
Edit Hub is a web page that Claude opens for you, made for [Claude Code](https://claude.com/claude-code). Claude does the
cutting, captions, animations and sound; you review everything on a timeline and change what you like. It runs on your own
computer and your videos stay there.

![The Edit page: preview, timeline with picture, voice, music and effects, and sound levels](docs/screenshots/edit-page.png)

> Windows 10/11 is the main platform. **macOS and Linux are new and not yet tested on real machines**: please open an
> issue with anything that breaks.

## How it works
There is no app to open. You talk to Claude; when there is something to look at, Claude starts Edit Hub and opens its page in
Claude's own browser, next to the chat. Your cuts and notes on that page go straight back to Claude. When you stop using it,
it switches itself off.

## What it does
- **Cuts your recording.** Claude writes down what you say, keeps the best take of each line and removes mistakes and long
  silences. The recording itself is never changed, so every cut can be undone.
- **One Edit page, like a normal video editor.** Split, trim, move, zoom and mute clips, fix captions, add text and sounds,
  set the levels, reduce noise. Claude never overwrites what you changed by hand.
- **Notes on the picture.** Click or draw on a frame, write what is wrong, press **Send to Claude**. The fix shows up in the
  same preview.
- **Nothing to wait for.** Films play straight from their code; you render only at the end, when you are happy.
- **Renders that leave your computer usable.** One at a time, with processor and memory protection. A later fix can render only
  the seconds that changed, for films rendered in chunks.
- **Ready-made styles**, below.
- **Also in the box:** a Director and a small crew of agents you can talk to, thumbnails, product picture posts, disk
  clean-up, and review from your phone.

## Styles

![Mum2Mum glass captions and end card, blue canvas, design canvas, morph](docs/screenshots/styles.png)

| Style | Good for | Good to know |
|---|---|---|
| **Mum2Mum glass** | product and shop videos filmed on a phone: glass captions, photo and contact cards | ready to use; the finished cut can be up to 100 seconds |
| **Blue canvas** | tech explainers: windows and cards that turn into each other | a starting point: you bring screen captures and a cut-out of the speaker |
| **Design canvas** | explainers about tools, design or code | same as blue canvas |
| **Morph** | short talks with one idea at a time | you bring a cut-out of the speaker |

All are vertical (9:16). Details: [styles](styles/README.md). You can also describe your own look instead.

## Install
You need [Claude Code](https://claude.com/claude-code) with a paid Claude plan, Node.js 22 or newer, ffmpeg, and
Chrome or Edge (it draws the finished video). The easiest place is the Code tab of the Claude desktop app, because it has the
browser built in. The styles and automatic captions also need Python 3.10 or newer.

**1. Install the tools**

Windows, in a terminal:
```
winget install -e --id OpenJS.NodeJS.LTS
winget install -e --id Gyan.FFmpeg
winget install -e --id Python.Python.3.12
python -m pip install numpy faster-whisper
```
macOS, with [Homebrew](https://brew.sh). Install Python 3.12 from [python.org](https://www.python.org/downloads/), not from
Homebrew, whose Python refuses the last command:
```
brew install node ffmpeg
brew install --cask google-chrome
python3 -m pip install numpy faster-whisper
```
Linux: Node 22+, ffmpeg, Python and a native Chrome or Chromium (not Snap or Flatpak) from your distribution.

**2. Get Edit Hub.** Click **Code → Download ZIP** on this page and unpack it in a folder you will keep, or `git clone` it.

**3. Set it up.** Open that folder in Claude Code and say **"install this"**. Claude asks a few questions and connects Edit Hub
to itself. You can also run setup yourself: double-click `SETUP.cmd` on Windows, or run `bash setup.sh` on macOS and Linux.

**4. Start a new Claude Code chat** and say **"open Edit Hub"**. The new chat is needed: the tools load when a chat starts.

## Your first video
Say this in Claude Code, with the path of your own recording:

> Edit this clip in Mum2Mum glass style: C:\Videos\my-clip.mp4

1. **Words and cut.** Claude shows you the text it heard, so you can correct it, then opens the cut in Edit Hub. The first
   time, it downloads a speech model of about 3 GB. Fix the cut and press **Cut is good → edit it**.
2. **Edit.** Claude asks for what only you know (phone number, sizes, photos) and builds the edit. What you leave out is
   not shown.
3. **Review.** Play it, change clips by hand, leave notes, press **Send to Claude**. Repeat until it is right.
4. **Render.** Press **Render**. The finished video is in `Documents/EditHub/outputs`, unless you chose another folder.

To look around without a recording, say "open the example film in Edit Hub" (setup offers to add it).

## Things to say to Claude

| You want | Say |
|---|---|
| See your films | "open Edit Hub" |
| Start an edit | "edit this clip in Mum2Mum glass style:" and the path of the recording |
| A video with no recording | "make a 30-second explainer about …" |
| Go back to an edit, also from another chat or account | "continue my edit" and the name of the film |
| Let it finish alone | "do everything" |

## If something goes wrong
- **The page says the server is off:** it switches off after 2 minutes without a page or a render. Say "open Edit Hub".
- **Claude gives you a link instead of opening the page:** your Claude Code has no built-in browser (the terminal, for example).
  Open the link in any browser on the same computer; it works the same.
- **Claude does not see the `hub_*` tools:** start a new chat. `claude mcp list` should show `edithub`; if not, run setup again.
- **"This folder is not a project":** keep the video's folder in `Documents/EditHub/films`, or add its folder in Settings.
- **Renders fail at once:** ffmpeg, Chrome or Edge is missing. Settings shows what was found.
- **No captions, or Python errors:** run the `pip install` line above again (`python3` on macOS and Linux).
- **A Windows security warning:** see [Windows security](docs/WINDOWS-SECURITY.md). Keep your protection on.
- **Limits on macOS and Linux:** see [platform support](docs/PLATFORMS.md).

## Update and uninstall
Download the new version into a separate folder. Films, notes and settings are kept.

| | Update, from the new folder | Uninstall, from the installed folder |
|---|---|---|
| Windows | `UPDATE.cmd` | `UNINSTALL.cmd` |
| macOS, Linux | `bash update.sh --target /path/to/installed/folder` | `bash uninstall.sh` |

Add `--dry-run` to a `.sh` command to see what it would do first.

**Coming from a version with a Desktop shortcut?** That version is gone. In the old one, turn off Settings → "Start Edit Hub at
login" before you update, then delete the EditHub shortcut and any `open.cmd` or `open.sh` left in the folder.

## Privacy and security
Edit Hub runs on your computer and answers only on `127.0.0.1:7790`. Never open that port to the internet: Edit Hub can run
commands on your computer. Phone access is off until you turn it on; it uses your private Tailscale network and a PIN. Speech
is turned into text on your computer. What Claude reads while it works (the text, the code, still pictures) goes to your
Claude account, like any Claude Code chat.

## For developers
Node, ES modules and plain JavaScript, with no build step. `npm test` runs the tests. Start with [CLAUDE.md](CLAUDE.md) and the
[architecture](docs/ARCHITECTURE.md). What a film folder contains: [project contract](docs/PROJECT-CONTRACT.md). Every tool Claude
uses also runs from a terminal: `node server/cli.js <tool> "<json>"`. Moving from an older VideoHub: [migrating](docs/MIGRATING.md).

## Credits and licence
[MIT](LICENSE). Based on [VideoHub](https://github.com/TensaikunYT/Videohub) by its contributors. The cut pipeline in the starter
crew is [herk-edit-kit](https://github.com/nateherkai/herk-edit-kit) by Nate Herk (MIT). Fonts and sounds in the styles keep their
own licences, next to the files.
