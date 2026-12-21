// The tools agents use (through mcp.js, or `node server/cli.js <tool> '<json>'` without MCP).
// They talk to the hub over http://127.0.0.1:7788 and start it when it is not running.
// Status inputs accept the English values and, as aliases, the Turkish words older versions used.
import { z } from 'zod';
import path from 'node:path';
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { HUB_DIR, DATA_DIR, readJson } from './util.js';
import { NOTE_STATUSES, NOTE_STATUS_ALIASES, PROJECT_STATUSES, PROJECT_STATUS_ALIASES, noteStatus, projectStatus, isOpenNote, normalizeNote } from '../ui/values.js';

// renders and versions made through these tools are labelled "Claude"; the tools never look at which chat called them
const BY_AGENT = { title: (readJson(path.join(DATA_DIR, 'config.json'), {}) || {}).agentName || 'Claude' };
const PORT = +process.env.VIDEOHUB_PORT || (readJson(path.join(DATA_DIR, 'config.json'), {}) || {}).port || 7788;   // env: talk to a test hub
const BASE = `http://127.0.0.1:${PORT}`;

async function ping() { try { const r = await fetch(BASE + '/api/ping', { signal: AbortSignal.timeout(1500) }); return r.ok; } catch { return false; } }
async function ensureHub() {
  if (await ping()) return;
  const child = spawn(process.execPath, [path.join(HUB_DIR, 'server', 'hub.js')], { cwd: HUB_DIR, detached: true, stdio: 'ignore', windowsHide: true });
  child.unref();
  for (let i = 0; i < 40; i++) { await new Promise(r => setTimeout(r, 500)); if (await ping()) return; }
  throw new Error('Could not start the VideoHub server (' + BASE + ').');
}
async function call(method, p, body, timeoutMs = 120e3) {
  await ensureHub();
  const r = await fetch(BASE + p, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(timeoutMs) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j;
}

const TC = s => { const m = Math.floor(s / 60), r = s - m * 60; return `${m}:${r.toFixed(2).padStart(5, '0')}`; };
const GB = b => b >= 1073741824 ? (b / 1073741824).toFixed(1) + ' GB' : Math.round(b / 1048576) + ' MB';
async function resolve(projectArg) {
  const q = projectArg || process.cwd();
  const p = await call('GET', '/api/find?q=' + encodeURIComponent(q));
  if (Array.isArray(p.notes)) p.notes.forEach(normalizeNote);
  return p;
}
const FAM = { A: 'chunked (partial re-renders available)', B: 'worker parts', C: 'segments', studio: '3D studio scene', otomasyon: 'text-to-video pipeline', snipp: 'Snipp', media: 'video folder', code: 'code (no chunked render script)', other: 'other' };
const isOpen = n => isOpenNote({ status: noteStatus(n.status) });

// a thumbnail by project + id, or by its id alone (then the hub searches every project)
async function thumbLoc(a) {
  if (!a.id) throw new Error('id is required (the thumbnail id, e.g. 20261104-k3f9)');
  if (a.project && a.project !== '_') {
    const p = await resolve(a.project);
    const list = await call('GET', '/api/thumbstudio/list?project=' + encodeURIComponent(p.id));
    const t = (list || []).find(x => x.id === a.id);
    if (!t) throw new Error(`Project "${p.title}" has no thumbnail ${a.id}.`);
    return { pid: p.id, dir: t.dir };
  }
  const t = await call('GET', '/api/thumbstudio/find/' + encodeURIComponent(a.id));
  return { pid: t.pid, dir: t.dir };
}

// brand posts: a crew by id (its folder name) or absolute folder; default the active crew
const CREW = z.string().optional().describe('Crew id (its folder name) or absolute crew folder. Default: the active crew.');
const POST_RULE = 'Now STOP, do not render. Tell the user (in their language) to look at it in Edit Hub and leave notes; render with hub_post_render only when the user asks.';
async function crewOf(arg) {
  const list = await call('GET', '/api/crews'), want = String(arg || '').toLowerCase().replace(/[\\/]+$/, '');
  const c = arg ? list.find(x => x.dir.toLowerCase() === want || path.basename(x.dir).toLowerCase() === want) : list.find(x => x.active);
  if (!c) throw new Error(arg ? `No crew "${arg}". Crews: ${list.map(x => path.basename(x.dir)).join(', ')}` : 'No active crew.');
  return { dir: c.dir, id: path.basename(c.dir) };
}
// notes belong to a post folder or to a style of a crew
async function targetOf(a) {
  if (a.post) return { query: { post: a.post }, body: { post: a.post }, label: `post ${a.post}` };
  if (!a.style) throw new Error('Give post (a post folder) or style.');
  const c = await crewOf(a.crew);
  return { query: { dir: c.dir, style: a.style }, body: { dir: c.dir, style: a.style }, label: `style "${a.style}" of crew "${c.id}"` };
}

export const TOOLS = {
  hub_live: {
    description: 'Open the film in VideoHub\'s live preview WITHOUT RENDERING: it plays straight from its code, the user watches and leaves notes, and the preview reloads itself when the code changes. Call this as soon as a new film (or a big change) plays, BEFORE any render; then stop and wait for the user\'s notes. Render only when the user asks. If the page lacks window.renderOut(t) + window.READY, it says why.',
    schema: {
      project: z.string().optional().describe('Project folder, name or id. Default: the working folder.'),
      open: z.boolean().optional().describe('false = only check, do not open a window'),
    },
    run: async a => {
      const p = await resolve(a.project);
      const li = await call('GET', `/api/project/${p.id}/live`);   // also starts watching the code for changes
      if (!li.ok) return `The live preview could not open: ${li.reason}\nWhat it needs (docs/PROJECT-CONTRACT.md): the page defines window.renderOut(t), which draws second t synchronously on fixed-size canvases, and sets window.READY = true when ready; the sound in audio/mix.wav. Anything different goes in .videohub/project.json → live: {page, audio, dur, fps}.`;
      let how = 'none';
      if (a.open !== false) how = (await call('POST', '/api/show', { hash: `#/editor/${p.id}` })).how;
      return [
        `Live preview ready: "${p.title}" · ${li.page} · ${li.fps} fps · ${TC(li.dur)} (length from: ${li.durFrom}) · sound: ${li.audioName || 'none'}`,
        how === 'window' ? 'The open VideoHub window switched to this film.' : how === 'opened' ? 'A VideoHub window opened.' : '',
        'Now STOP, do not render. Tell the user (in their language): watch it in VideoHub, leave notes on the frames, then press "Send to agent" and paste the message here. Get the notes with hub_notes, fix the code (the preview reloads itself), mark each with hub_note_update. Render with hub_render only when the user asks for a render.',
        li.durFrom === 'default' ? 'The film length is unknown (60 s assumed): save it with hub_project({set:{render:{env:{DUR:"…"}}}}).' : '',
      ].filter(Boolean).join('\n');
    },
  },
  hub_timeline: {
    description: 'The film\'s timeline (timeline.json, contract: docs/PROJECT-CONTRACT.md §5.5): every clip on every track (V1 face / recordings, V2+ animations on top, A1 voice). The user cuts, trims, moves, resizes clips and adds text by hand on the Edit page; read it before you add or change an animation, and never move his clips back. set = a whole new timeline (checked, the old one kept in history, the film\'s sound build re-run): use it to add animation clips. open:true opens the Edit page.',
    schema: {
      project: z.string().optional().describe('Project folder, name or id. Default: the working folder.'),
      set: z.record(z.string(), z.any()).optional().describe('the whole timeline to save (same shape as read)'),
      rev: z.string().optional().describe('with set: the rev you read. The save is refused when the user changed the timeline after that'),
      open: z.boolean().optional().describe('true = open the Edit page'),
    },
    run: async a => {
      const p = await resolve(a.project);
      let tl = await call('GET', `/api/project/${p.id}/timeline`);
      if (tl.none) return `"${p.title}" is not on a timeline yet (no timeline.json). Write one first (docs/PROJECT-CONTRACT.md §5.5).`;
      let saved = '';
      if (a.set) { const r = await call('POST', `/api/project/${p.id}/timeline`, { timeline: a.set, rev: a.rev }); if (r.stale) return 'NOT saved: the user changed the timeline after you read it. Read it again with hub_timeline and make your change on that one.'; saved = `Saved.${r.build ? ' The sound build is running.' : ''}`; tl = await call('GET', `/api/project/${p.id}/timeline`); }
      let how = 'none';
      if (a.open) how = (await call('POST', '/api/show', { hash: `#/editor/${p.id}` })).how;
      const missing = Object.entries(tl.sources).filter(([, s]) => !s.exists).map(([k, s]) => `${k} (${s.path})`);
      return [saved, missing.length ? `Missing source files: ${missing.join(', ')}` : '',
        how === 'window' ? 'The open Edit Hub window switched to the Edit page.' : how === 'opened' ? 'An Edit Hub window opened on the Edit page.' : '',
        tl.build ? `Last sound build: ${tl.build.state}${tl.build.error ? ' — ' + tl.build.error : ''}` : '',
        `Timeline of "${p.title}" · rev ${tl.rev} (give it back with set) (times in seconds; "at" = where a clip starts in the film):`, JSON.stringify(tl.timeline)].filter(Boolean).join('\n');
    },
  },
  hub_roughcut: {
    description: 'Rough cut review (first stage of editing recorded footage): the user fixes your cut of the raw recordings on a timeline (C cuts at the mouse, Delete removes, drag an edge to pull back what was cut, move clips, V2 clips on top). First write roughcut.json in the film folder (format: docs/ROUGHCUT.md; recordings in the film\'s raw/ folder, never changed). Call it to open the page, then STOP and wait for the user to approve; build nothing before. Call it again with open:false to read the user\'s edit list and whether it is approved.',
    schema: {
      project: z.string().optional().describe('Project folder, name or id. Default: the working folder.'),
      open: z.boolean().optional().describe('false = only read the cut, do not open the page'),
    },
    run: async a => {
      const p = await resolve(a.project);
      const rc = await call('GET', `/api/project/${p.id}/roughcut`);
      if (rc.none) return `"${p.title}" has no roughcut.json yet. Write it first (format: docs/ROUGHCUT.md in the Edit Hub folder), then call hub_roughcut again.`;
      let how = 'none';
      if (a.open !== false) how = (await call('POST', '/api/show', { hash: `#/editor/${p.id}/~cut` })).how;
      const v1 = rc.v1 || [], v2 = rc.v2 || [];
      const len = v1.reduce((t, c) => t + c.out - c.in, 0);
      const missing = Object.entries(rc.sources).filter(([, s]) => !s.exists).map(([k, s]) => `${k} (${s.file})`);
      const approved = rc.status === 'approved';
      return [
        `Rough cut of "${p.title}": ${approved ? `APPROVED ${rc.approvedAt || ''}` : 'in review, not approved yet'} · V1 ${v1.length} pieces, ${TC(len)} · V2 ${v2.length} clips`,
        missing.length ? `Missing source files: ${missing.join(', ')}` : '',
        how === 'window' ? 'The open Edit Hub window switched to the rough cut.' : how === 'opened' ? 'An Edit Hub window opened on the rough cut.' : '',
        approved
          ? `Approved edit list (in/out = seconds in each source; V2 "at" = seconds in the cut):\n${JSON.stringify({ v1, v2 })}\nBuild from this list only, never from your first cut.`
          : a.open !== false ? 'Now run hub_wait in the background and STOP. Tell the user (in their language): fix the cut in Edit Hub (C at the mouse cuts, Delete removes, drag an edge to get back what was cut), then press "Cut is good → edit it": it comes back to this conversation by itself.' : 'Not approved yet: wait for the user.',
      ].filter(Boolean).join('\n');
    },
  },
  // local addition: the way back from Edit Hub to the Claude conversation (server/events.js), and the resume on another account
  hub_wait: {
    description: 'Wait for the user\'s next review in Edit Hub on this film (cut approved, notes sent, film approved) and return it. Run it in the BACKGROUND right after you open a review step and end your turn: it returns when the user presses the button, which brings you back. If it ends with no event, start it again.',
    schema: { project: z.string().optional().describe('Project folder, name or id. Default: the working folder.') },
    run: async a => {
      const p = await resolve(a.project), started = Date.now();
      for (;;) {
        try {
          const { events, replaced } = await call('GET', `/api/project/${p.id}/events?wait=${started}`);   // the newest waiting conversation has the film
          if (replaced) return `Another conversation took over "${p.title}" (a newer hub_wait or hub_resume). Stop working on it and do not start hub_wait again, unless you called hub_resume yourself just now or the user tells you to go on here.`;
          if (events.length) {
            await call('POST', `/api/project/${p.id}/events/seen`, { seq: events.at(-1).seq });
            return `Edit Hub, "${p.title}" (${p.path}):\n` + events.map(e => `[${e.kind}] ${e.text}`).join('\n\n') + '\n\nCarry on with the next stage. Keep RESUME.md in the film folder current as you work.';
          }
        } catch { /* the hub restarted: try again */ }
        await new Promise(r => setTimeout(r, 1500));
      }
    },
  },
  hub_storyboard: {
    description: 'Optional storyboard, only when the user asks for one (the normal order is cut, then the edit on the timeline): after you wrote <film>/storyboard.json (beats on his words, each with stills and a motion page; format in the edithub skill), this checks it and gives the page to open in the browser pane. The user marks beats Good or Change with a note and sends the notes or approves; hub_wait brings that back.',
    schema: { project: z.string().optional().describe('Project folder, name or id. Default: the working folder.') },
    run: async a => {
      const p = await resolve(a.project), sb = await call('GET', `/api/project/${p.id}/storyboard`);
      if (sb.none) return `"${p.title}" has no storyboard.json yet. Write it first, then call hub_storyboard again.`;
      const ch = (sb.beats || []).filter(b => b.review === 'change' || b.note);
      return [`Storyboard of "${p.title}": ${sb.status || 'review'} · ${(sb.beats || []).length} beats${sb.audio ? '' : ' · no audio (set "audio" to the cut voice)'}${(sb.words || []).length ? '' : ' · no word timings (set "words")'}`,
        ch.length ? 'Beats to change:\n' + ch.map(b => `- ${b.n}: ${b.note || '(marked Change)'}`).join('\n') : '',
        `Open in the browser pane: ${BASE}/#/storyboard/${p.id}`,
        sb.status === 'approved' ? 'Approved: build the film from these beats.' : 'Now run hub_wait in the background and STOP: the user reviews the beats there.'].filter(Boolean).join('\n');
    },
  },
  hub_resume: {
    description: 'Pick up an edit in a new conversation (another account, a fresh chat) without re-reading the old one: where the film stands (cut, timeline, notes, reviews not handled yet) and the film\'s RESUME.md. Call it first when the user says "continue the edit" or names a film you do not know yet.',
    schema: { project: z.string().optional().describe('Project folder, name or id. Default: the working folder.') },
    run: async a => {
      const p = await resolve(a.project), f = n => path.join(p.path, n), j = n => { try { return JSON.parse(fs.readFileSync(f(n), 'utf8')); } catch { return null; } };
      const rc = j('roughcut.json'), tl = j('timeline.json'), anims = Object.values(tl?.tracks || {}).filter(Array.isArray).flat().some(c => c.anim), { events } = await call('GET', `/api/project/${p.id}/events?wait=${Date.now()}`).catch(() => ({ events: [] }));   // this conversation has the film now
      if (events.length) await call('POST', `/api/project/${p.id}/events/seen`, { seq: events.at(-1).seq }).catch(() => { });
      const open = (p.notes || []).filter(isOpen).length;
      const stage = (tl ? (anims ? 'edit on the timeline' : 'cut on the timeline, no animations yet') : rc && rc.status !== 'approved' ? 'rough cut in review' : rc ? 'rough cut approved: put it on a timeline and build the edit' : 'film without a timeline')
        + (open ? ` · ${open} open note${open > 1 ? 's' : ''} (hub_notes)` : '');
      let resume = ''; try { resume = fs.readFileSync(f('RESUME.md'), 'utf8').split('\n').slice(0, 80).join('\n'); } catch { }
      return [`Film "${p.title}": ${p.path}`, `Stage: ${stage}`,
        events.length ? `Reviews not handled yet (handle them now):\n` + events.map(e => `[${e.kind}] ${e.text}`).join('\n') : 'No review waiting.',
        resume ? `RESUME.md:\n${resume}` : 'No RESUME.md yet: write one now (stage, what is done, what is next, the files that matter, their decisions).',
        `Pages (open them in the browser pane): edit ${BASE}/#/editor/${p.id} · rough cut ${BASE}/#/editor/${p.id}/~cut`,
        'Read only the files RESUME.md names. When you open a review step, run hub_wait in the background.'].join('\n\n');
    },
  },
  hub_workspace: {
    description: 'Where this PC keeps its video work: the workspace folder and, inside it, the films folder (make every new film there, one folder per film), the outputs folder (finished renders are collected there by VideoHub; never write there yourself) and the other watched folders. Call it before creating a new film.',
    schema: {},
    run: async () => {
      const c = await call('GET', '/api/config');
      const roots = (c.roots || []).filter(r => r.enabled !== false);
      const films = (roots.find(r => r.type === 'container') || {}).path;
      return [
        `Workspace: ${c.workspace}`,
        films ? `New films go in: ${films}\\<film-name>  (one folder per film; copy templates\\new-film from the VideoHub folder)` : 'No films folder is set: ask the user to add one in VideoHub > Settings > Folders.',
        `Finished renders are collected in: ${c.outputsDir}  (VideoHub links every render there by day; do not write there)`,
        `Sounds: ${c.soundLibDir}  ·  Thumbnails: ${c.thumbstudio?.globalDir}  ·  Archive: ${c.archiveDir}`,
        roots.length > 1 ? 'Other watched folders: ' + roots.filter(r => r.path !== films).map(r => `${r.path} (${r.type})`).join(', ') : '',
        'Keep each film self-contained in its own folder (code, audio, render/); never put one film\'s files into another film\'s folder.',
      ].filter(Boolean).join('\n');
    },
  },
  hub_project: {
    description: 'Find this project in VideoHub (project folder, name or id). Gives its status, versions, open notes and render recipe (DUR, chunk length). `set` saves title / status / render recipe; render.mux is an ffmpeg argument array with {video} and {out} placeholders.',
    schema: {
      project: z.string().optional().describe('Project folder, name or id. Default: the working folder.'),
      set: z.object({ title: z.string().optional(), status: z.enum([...PROJECT_STATUSES, ...PROJECT_STATUS_ALIASES]).optional().describe('in-progress | review | revision | approved | published | archived | done'), render: z.object({ script: z.string().optional(), workers: z.number().optional(), env: z.record(z.string(), z.string()).optional(), mux: z.array(z.string()).optional() }).optional() }).optional(),
    },
    run: async a => {
      let p = await resolve(a.project);
      if (a.set) { const set = { ...a.set }; if (set.status) set.status = projectStatus(set.status); await call('POST', `/api/project/${p.id}/meta`, set); p = await resolve(p.id); }
      const rc = await call('GET', `/api/project/${p.id}/recipe`).catch(() => null);
      const vs = (p.versionsLog || []).slice(-5);
      const open = (p.notes || []).filter(isOpen);
      return [
        `Project: ${p.title} (id ${p.id})  ·  ${p.path}`,
        `Kind: ${FAM[p.family] || p.family}  ·  status: ${projectStatus(p.status)}${p.statusAuto ? ' (automatic)' : ''}`,
        rc ? `Render: ${rc.script || 'make.mjs'}, ${rc.fps} fps${rc.chunkSec ? `, ${rc.chunkSec} s chunks (${rc.chunks ?? '?'} chunks)` : ''}${rc.env?.DUR ? `, DUR=${rc.env.DUR}${rc.durInferred ? ' (worked out from the chunks)' : ''}` : ''}${rc.mux ? ', own sound recipe (render.mux)' : ', sound: the previous final\'s track, else the film\'s own audio file'}` : '',
        `Latest video: ${p.latest || '—'}  ·  folder ${GB(p.sizes?.total || 0)}`,
        vs.length ? 'Latest versions: ' + vs.map(v => `v${v.v} ${v.file}${v.changedRanges ? ` (changed: ${v.changedRanges.map(([x, y]) => TC(x) + '–' + TC(y)).join(', ')})` : ''}`).join(' | ') : '',
        `Notes: ${open.length} open / ${(p.notes || []).length} total${open.length ? ' → get them with hub_notes' : ''}`,
      ].filter(Boolean).join('\n');
    },
  },

  hub_notes: {
    description: 'The notes the user left on frames in VideoHub\'s review: time, frame, the render chunks it touches, text, and the paths of the annotated pictures. Open the pictures with Read (the crop first, the annotated frame if needed). Default: open + reopened notes; they are marked "claude" (taken).',
    schema: {
      project: z.string().optional(),
      status: z.enum(['all', ...NOTE_STATUSES, ...NOTE_STATUS_ALIASES]).optional().describe('open = open + reopened (default)'),
      take: z.boolean().optional().describe('Mark the returned open notes "claude" (default true)'),
    },
    run: async a => {
      const p = await resolve(a.project);
      const st = a.status ? (a.status === 'all' ? 'all' : noteStatus(a.status)) : 'open';
      const notes = (p.notes || []).filter(n => st === 'all' || (st === 'open' ? isOpen(n) : n.status === st)).sort((x, y) => x.t - y.t);
      if (!notes.length) return `No ${st === 'open' ? 'open ' : ''}notes on "${p.title}".`;
      if (a.take !== false) for (const n of notes) if (isOpen(n)) await call('POST', `/api/project/${p.id}/note/${n.id}`, { status: 'claude', by: 'claude' });
      const lines = [`"${p.title}" (${p.path}) — ${notes.length} note${notes.length === 1 ? '' : 's'}:`];
      for (const n of notes) {
        const fr = n.frames || (n.t2 != null && n.fps ? [Math.floor(n.t * n.fps + 1e-6), Math.floor(n.t2 * n.fps + 1e-6)] : null);
        lines.push(`#${n.id} [${n.status === 'reopened' ? 'STILL THERE (the previous fix did not work)' : n.status}] ${TC(n.t)}${n.t2 != null ? '–' + TC(n.t2) : ''}  ${fr ? `RANGE frames ${fr[0]}–${fr[1]}${n.frame != null && n.frame !== fr[0] ? ` (drawing on frame ${n.frame})` : ''}` : `frame ${n.frame ?? '?'}`}${n.chunks ? `  chunks ${n.chunks.join(',')}` : ''}  ${n.kind}${n.layer ? '  layer: ' + n.layer : ''}  ${n.file === '~live' ? 'LIVE PREVIEW (no render — fix the code, do not render)' : 'file: ' + (n.file || '?')}`);
        if (n.text) lines.push(`   "${n.text}"`);
        if (n.say) lines.push(`   narration at that moment: «${n.say}»`);
        if (n.images?.crop) lines.push(`   close-up: ${n.images.crop}`);
        if (n.images?.annotated) lines.push(`   full frame + drawing: ${n.images.annotated}`);
        if (n.images?.start) lines.push(`   first frame of the range: ${n.images.start}`);
        if (n.images?.end) lines.push(`   last frame of the range: ${n.images.end}`);
        if (n.reply) lines.push(`   your previous reply: ${n.reply}`);
      }
      const liveN = notes.filter(n => n.file === '~live').length;
      if (liveN) lines.push('', `LIVE PREVIEW notes (${liveN}): fix the code, do NOT render — the user's open preview reloads itself when the code changes and shows the fix at once. Then for each note hub_note_update(status:"fixed", reply:"what you did, 1 sentence"). The user asks for the render at the end.`);
      if (liveN < notes.length) lines.push('', 'Notes on a rendered video: after fixing, mark each with hub_note_update(status:"fixed", reply:"what you did, 1 sentence"). Render only when the user asks; then hub_render({mode:"partial", notes:[...]}) re-renders just those chunks. Do not re-review the whole film yourself — the user checks the changed ranges in VideoHub.');
      return lines.join('\n');
    },
  },

  hub_note_update: {
    description: 'Save a note\'s status and a short reply (the user sees it in VideoHub). After fixing: status "fixed" + reply.',
    schema: { project: z.string().optional(), id: z.number(), status: z.enum(['claude', 'fixed', 'open', ...NOTE_STATUS_ALIASES]).optional(), reply: z.string().optional() },
    run: async a => { const p = await resolve(a.project); const n = await call('POST', `/api/project/${p.id}/note/${a.id}`, { status: a.status ? noteStatus(a.status) : undefined, reply: a.reply, by: 'claude' }); return `#${n.id} → ${n.status}${n.reply ? ' · ' + n.reply : ''}`; },
  },

  hub_render: {
    description: 'Put a render in VideoHub\'s queue (one render at a time on this computer; CPU/RAM protection on when the agent is installed). Only when the user asked for a render. mode "partial": only the chunks the notes/seconds/chunks touch are rendered again, the film is joined, the previous final\'s sound is put back, and a new version (…_vN.mp4) is saved with the changed ranges. "full": the whole film. "preview": PREVIEW=1 (projects that support it). "command": your own command (cmd) + output file; the user has to approve it in VideoHub before it runs. wait=true waits until it ends (at most ~9 min). Options: workers (parallel workers / Chrome copies for 3D), env.FPS (if the script reads FPS, full only), env.CODEC (3D: x264|nvenc|amf); what a project supports: GET /api/project/<id>/render-options.',
    schema: {
      project: z.string().optional(),
      mode: z.enum(['partial', 'full', 'preview', 'command']).optional(),
      notes: z.array(z.number()).optional().describe('Note numbers (partial)'),
      seconds: z.array(z.tuple([z.number(), z.number()])).optional().describe('[[start,end]] in seconds (partial)'),
      chunks: z.array(z.number()).optional().describe('Chunk numbers (partial)'),
      env: z.record(z.string(), z.string()).optional(),
      copyTo: z.string().optional().describe('Also copy the result into this folder when done (full path); the original stays in the project'),
      workers: z.number().optional(),
      cmd: z.string().optional().describe('mode command: the command line (runs in the project folder)'),
      output: z.string().optional().describe('mode command: the video it makes (relative to the project folder)'),
      note: z.string().optional().describe('Version description'),
      wait: z.boolean().optional(),
    },
    run: async a => {
      const p = await resolve(a.project);
      const j = await call('POST', '/api/jobs', { project: p.id, mode: a.mode || 'partial', notes: a.notes, seconds: a.seconds, chunks: a.chunks, env: a.env, workers: a.workers, cmd: a.cmd, output: a.output, note: a.note, copyTo: a.copyTo, session: BY_AGENT });
      const head = `Job ${j.id} queued (position ${j.position}) · ${j.mode}${j.chunks ? ` · ${j.chunks.length} chunk${j.chunks.length === 1 ? '' : 's'} (${j.chunks.join(',')}) = ${j.changedRanges.map(([x, y]) => TC(x) + '–' + TC(y)).join(', ')}` : ''}` +
        (j.ramNote ? `\n${j.ramNote} → Tell the user this in one sentence; never close the program yourself.` : '');
      if (j.needsApproval) return head + '\nThis is a custom command, so it does NOT run until the user approves it in VideoHub (Renders page: it shows the command with Approve / Cancel). Tell the user that now, in one sentence, then check with hub_job({id:"' + j.id + '", wait:true}).';
      if (!a.wait) return head + '\nWait with hub_job({id:"' + j.id + '", wait:true}).';
      return head + '\n' + await TOOLS.hub_job.run({ id: j.id, wait: true });
    },
  },

  hub_job: {
    description: 'The state of a render job. wait=true waits until it ends (at most ~9 min); call again if it has not ended.',
    schema: { id: z.string(), wait: z.boolean().optional() },
    run: async a => {
      const j = await call('GET', `/api/jobs/${a.id}` + (a.wait ? '?wait=540' : ''), null, 600e3);
      const parts = [`Job ${j.id}: ${j.state}${j.state === 'running' ? ` ${Math.round((j.progress || 0) * 100)}%` : ''}${j.state === 'queued' && j.waiting ? ` (waiting: ${j.waiting})` : ''}`];
      if (j.output) parts.push(`Output: ${j.output} (v${j.version})${j.changedRanges ? ` · changed: ${j.changedRanges.map(([x, y]) => TC(x) + '–' + TC(y)).join(', ')}` : ''}${j.durationSec ? ` · took ${j.durationSec} s` : ''}`);
      if (j.ramNote && j.state !== 'done') parts.push(j.ramNote);
      if (j.error) parts.push('Error: ' + j.error);
      if (j.log) parts.push('Log: ' + j.log);
      if (j.state === 'done') parts.push('The user checks the new version in VideoHub with "Watch only the changes"; do not re-review the whole film.');
      if (j.state === 'done' && j.outputPath) parts.push(`Full path: ${j.outputPath}${j.copiedTo ? ` (copy: ${j.copiedTo})` : ''}${j.linkedTo ? `\nIn the outputs folder: ${j.linkedTo}` : ''}\nIt is listed in VideoHub > Renders > "Recent renders" (▶ Watch / 📂 Show in folder); no need to show the video in the chat, the path is enough.`);
      return parts.join('\n');
    },
  },

  hub_register_version: {
    description: 'Register a video made outside VideoHub\'s queue as this project\'s new version (with the seconds that changed).',
    schema: { project: z.string().optional(), file: z.string(), note: z.string().optional(), changedRanges: z.array(z.tuple([z.number(), z.number()])).optional(), notes: z.array(z.number()).optional(), kind: z.enum(['final', 'preview']).optional() },
    run: async a => { const p = await resolve(a.project); const r = await call('POST', `/api/project/${p.id}/version`, { ...a, session: BY_AGENT }); return `Registered: v${r.v} ${r.file}`; },
  },

  hub_cleanup: {
    description: 'List the files of this project that can safely be removed (a list only; the user decides on VideoHub\'s Disk page).',
    schema: { project: z.string().optional() },
    run: async a => {
      const p = await resolve(a.project); const d = await call('GET', `/api/project/${p.id}`);
      if (!d.cleanup.length) return 'Nothing to clean up.';
      return [`"${p.title}" — ${GB(d.cleanup.reduce((s, c) => s + c.size, 0))} can be cleaned up:`, ...d.cleanup.map(c => `- ${GB(c.size)} ${c.path} — ${c.reason}`), 'Tell the user to approve it on VideoHub\'s Disk page (Recycle Bin / archive). Never delete these yourself.'].join('\n');
    },
  },

  hub_thumbs: {
    description: 'List the thumbnails of a project or of the shared area: id, title, status, number of variants and folder.',
    schema: {
      project: z.string().optional().describe('Project folder, name or id. Empty: every thumbnail (projects + shared).'),
    },
    run: async a => {
      let pId = null;
      if (a.project && a.project !== '_') {
        const p = await resolve(a.project);
        pId = p.id;
      } else if (a.project === '_') {
        pId = '_';
      }
      const list = await call('GET', '/api/thumbstudio/list' + (pId ? '?project=' + encodeURIComponent(pId) : ''));
      if (!list || !list.length) return 'No thumbnails found.';
      const lines = [`${list.length} thumbnail${list.length === 1 ? '' : 's'}:`, ''];
      for (const t of list) {
        lines.push(`- [${t.id}] "${t.title}" (${t.format}) · Status: ${t.status} · Variants: ${t.variantCount || 0} · Project: ${t.projectName || 'Shared'}\n  Folder: ${t.dir}`);
      }
      return lines.join('\n');
    },
  },

  hub_thumb_brief: {
    description: 'The thumbnail brief for the agent in one text: goal, camera, light, style, the layers in words, an English prompt draft, references (role and full paths), the paths of layout.png / sketch.png / depth.png and open variant notes. Includes what to do.',
    schema: {
      project: z.string().optional().describe('Project folder, name or id. For a shared thumbnail "_" or leave empty.'),
      id: z.string().describe('Thumbnail id (e.g. 20261104-k3f9)'),
    },
    run: async a => {
      const { pid: pId } = await thumbLoc(a);
      const brief = await call('GET', `/api/thumbstudio/${pId}/${a.id}`);
      const folder = (await thumbLoc(a)).dir;

      const layoutPath = path.join(folder, 'layout.png');
      const sketchPath = path.join(folder, 'sketch.png');
      const depthPath = path.join(folder, 'depth.png');
      const hasLayout = fs.existsSync(layoutPath);
      const hasSketch = fs.existsSync(sketchPath);

      // open notes on the variants
      const openNotes = [];
      for (const v of brief.variants || []) {
        for (const n of v.notes || []) {
          if (noteStatus(n.status) === 'open') openNotes.push({ vid: v.id, ...n });
        }
      }

      const { generatePrompt } = await import('./thumbstudio/prompt.js');
      const gp = generatePrompt(brief), prompt = gp.prompt, summary = gp.summary || gp.summaryTr;
      const mark = f => fs.existsSync(f) ? '✓ (exists)' : '✗ (not exported yet)';

      const parts = [
        `=== VIDEOHUB THUMBNAIL BRIEF: "${brief.title || 'Untitled'}" (${brief.format || '16:9'}) ===`,
        `Id: ${brief.id}`,
        `Folder: ${folder}`,
        '',
        summary,
        '',
        '--- Pictures ---',
        `- layout.png: ${layoutPath} ${mark(layoutPath)}`,
        `- sketch.png: ${sketchPath} ${mark(sketchPath)}`,
        `- depth.png: ${depthPath} ${mark(depthPath)}`,
      ];

      if (openNotes.length > 0) {
        parts.push('\n--- Open variant notes (fix requests) ---');
        for (const n of openNotes) {
          const loc = n.x !== undefined ? (n.y < 0.38 ? 'top' : n.y > 0.62 ? 'bottom' : 'middle') + ' ' + (n.x < 0.38 ? 'left' : n.x > 0.62 ? 'right' : 'centre') : '';
          parts.push(`- Variant ${n.vid} [note #${n.id}]: "${n.text}" (${loc})`);
        }
      }

      const refs = (brief.refs || []).filter(r => r.file);
      if (refs.length) {
        parts.push('\n--- Reference files (full paths) ---');
        for (const r of refs) parts.push(`- [${r.role}] ${path.join(folder, r.file)}${r.note ? ' — ' + r.note : ''}`);
      }
      if ((brief.variants || []).length) {
        parts.push('\n--- Variants ---');
        for (const v of brief.variants) parts.push(`- ${v.id}${v.id === brief.chosen ? ' (CHOSEN)' : ''}: ${path.join(folder, v.file)} · ${v.by}${v.parent ? ' · fix of ' + v.parent : ''}`);
      }
      parts.push('\n--- English image prompt draft ---');
      parts.push(prompt);

      parts.push('\n--- What to do ---');
      if (!hasLayout) {
        parts.push('NOTE: layout.png has not been exported yet. Ask the user to press "💬 Send to agent" (or Ctrl+S) in VideoHub\'s editor; do not generate anything until then.');
      } else {
        parts.push('1. Open `sketch.png` and `layout.png` with Read and study the composition.' + (hasSketch ? '' : ' (sketch.png is missing: use layout.png.)'));
        if (openNotes.length > 0) {
          parts.push(`2. There are open variant notes: take variant ${openNotes[0].vid} as the reference together with layout.png and change only what the notes ask for.`);
        } else {
          parts.push('2. Generate the image with whatever image tool you have; the first reference image must be ' + layoutPath + '.');
        }
        parts.push('3. Register the result with `hub_thumb_variant({id:"' + a.id + '", file:"<path of the generated file>"' + (openNotes.length ? ', parent:"' + openNotes[0].vid + '", fixes:[' + openNotes.filter(n => n.vid === openNotes[0].vid).map(n => n.id).join(',') + ']' : '') + '})`.');
        parts.push('4. Do NOT draw the title text into the image (text policy: overlay; the user adds the text in VideoHub).');
      }

      return parts.join('\n');
    },
  },

  hub_thumb_variant: {
    description: 'Register an image made by the agent or another tool as a VideoHub thumbnail variant. The file is copied into variants/ and shows up in the open editor at once.',
    schema: {
      project: z.string().optional().describe('Project folder or id. Shared: "_" or leave empty.'),
      id: z.string().describe('Thumbnail id'),
      file: z.string().describe('Full path of the generated image'),
      prompt: z.string().optional().describe('The English prompt used'),
      parent: z.string().optional().describe('The variant id this fixes (e.g. v1_2)'),
      fixes: z.array(z.number()).optional().describe('Ids of the variant notes this answers (e.g. [1, 2])'),
    },
    run: async a => {
      const { pid: pId } = await thumbLoc(a);
      const res = await call('POST', `/api/thumbstudio/${pId}/${a.id}/variant`, {
        file: a.file,
        prompt: a.prompt,
        parent: a.parent,
        fixes: a.fixes,
        by: 'claude',
      });
      return `Variant saved: ${res.variant.id} (${res.variant.file})\nIf the editor is open it shows up at once. Tell the user to look at it in VideoHub → Thumbnail.`;
    },
  },

  // ---- brand posts (a post style is a page in the crew folder; contract: templates/post-styles/README.md) ----
  hub_post_styles: {
    description: 'List the post styles of a crew (default: the active crew): id, name, formats, slots (text and image slots with max lengths) and carousel pages. Call it before filling a post, so you know the slots.',
    schema: { crew: CREW },
    run: async a => {
      const c = await crewOf(a.crew), list = await call('GET', '/api/posts/styles?dir=' + encodeURIComponent(c.dir));
      if (!list.length) return `Crew "${c.id}" has no post styles yet (${path.join(c.dir, 'post-styles')}).`;
      return [`Post styles of crew "${c.id}":`, ...list.map(s => s.error ? `- ${s.id}: BROKEN: ${s.error}` : `- ${s.id} "${s.name}" · ${(s.formats || []).join(', ')} · slots: ${JSON.stringify(s.slots)}${s.pages ? ' · pages: ' + JSON.stringify(s.pages) : ''}${s.desc ? ' · ' + s.desc : ''}  (folder ${s.dir})`)].join('\n');
    },
  },
  hub_post_live: {
    description: 'Open a post style (or one post in it) in Edit Hub\'s live preview WITHOUT RENDERING: the page plays from the style code and reloads itself when the code changes. Call it as soon as a style is new or changed, BEFORE any render; then stop and wait for the user\'s notes.',
    schema: { crew: CREW, style: z.string().describe('Style id (folder in post-styles)'), post: z.string().optional().describe('Absolute post folder, to preview its own values'), format: z.enum(['1:1', '4:5', '9:16']).optional(), page: z.string().optional().describe('Carousel page id') },
    run: async a => {
      const c = await crewOf(a.crew), q = new URLSearchParams();
      for (const k of ['post', 'format', 'page']) if (a[k]) q.set(k, a[k]);
      const how = (await call('POST', '/api/show', { hash: `#/posts/${encodeURIComponent(c.id)}/${encodeURIComponent(a.style)}${q.size ? '?' + q : ''}` })).how;
      return [`Post preview opened: crew "${c.id}" · style "${a.style}"${a.post ? ' · ' + a.post : ''}`, how === 'window' ? 'The open Edit Hub window switched to it.' : how === 'opened' ? 'An Edit Hub window opened.' : '', POST_RULE].filter(Boolean).join('\n');
    },
  },
  hub_post_notes: {
    description: 'The notes the user left on a post style or a post in Edit Hub (position, page, text). Give `post` (a post folder) or `style` (+ crew). Open notes are marked "claude" (taken).',
    schema: { crew: CREW, style: z.string().optional(), post: z.string().optional(), status: z.enum(['all', ...NOTE_STATUSES, ...NOTE_STATUS_ALIASES]).optional().describe('open = open + reopened (default)'), take: z.boolean().optional().describe('Mark the returned open notes "claude" (default true)') },
    run: async a => {
      const t = await targetOf(a), st = a.status ? (a.status === 'all' ? 'all' : noteStatus(a.status)) : 'open';
      const notes = (await call('GET', '/api/posts/notes?' + new URLSearchParams(t.query))).map(n => ({ ...n, status: noteStatus(n.status) })).filter(n => st === 'all' || (st === 'open' ? isOpen(n) : n.status === st));
      if (!notes.length) return `No ${st === 'open' ? 'open ' : ''}notes on ${t.label}.`;
      if (a.take !== false) for (const n of notes) if (isOpen(n)) await call('PUT', '/api/posts/note', { ...t.body, id: n.id, status: 'claude' });
      return [`${t.label}: ${notes.length} note${notes.length === 1 ? '' : 's'}:`, ...notes.map(n => `#${n.id} [${n.status === 'reopened' ? 'STILL THERE (the previous fix did not work)' : n.status}]${n.page ? ' page ' + n.page : ''} at ${Math.round(n.x * 100)}% / ${Math.round(n.y * 100)}%: "${n.text}"${n.reply ? ' · your previous reply: ' + n.reply : ''}`), '', 'Fix the style code (the open preview reloads itself), then hub_post_note_update(status:"fixed", reply) for each. Do not render unless the user asks.'].join('\n');
    },
  },
  hub_post_note_update: {
    description: 'Save a post note\'s status and a short reply (the user sees it in Edit Hub). After fixing: status "fixed" + reply. Give `post` or `style` (+ crew), like hub_post_notes.',
    schema: { crew: CREW, style: z.string().optional(), post: z.string().optional(), id: z.number(), status: z.enum([...NOTE_STATUSES, ...NOTE_STATUS_ALIASES]).optional(), reply: z.string().optional() },
    run: async a => { const t = await targetOf(a), n = await call('PUT', '/api/posts/note', { ...t.body, id: a.id, status: a.status ? noteStatus(a.status) : undefined, reply: a.reply }); return `#${n.id} → ${n.status}${n.reply ? ' · ' + n.reply : ''}`; },
  },
  hub_post_fill: {
    description: 'Write the slot values of a post (or several posts). Text is cut to each slot\'s max length (see hub_post_styles), so write it short and in the brand\'s language; carousel keys are "<pageId>.<slotKey>". Image slots take a file name from the post folder. Does not render.',
    schema: { post: z.string().optional().describe('Absolute post folder'), posts: z.array(z.object({ post: z.string(), values: z.record(z.string(), z.string()) })).optional().describe('Several posts at once, each with its own values'), values: z.record(z.string(), z.string()).optional().describe('Slot values for `post`') },
    run: async a => {
      const items = a.posts?.length ? a.posts : a.post ? [{ post: a.post, values: a.values || {} }] : [];
      if (!items.length) throw new Error('Give post + values, or posts[].');
      const out = [];
      for (const it of items) {
        try { const p = await call('PUT', '/api/posts/values', { post: it.post, values: it.values }); out.push(`${it.post}: ${JSON.stringify(p.values)}`); }
        catch (e) { throw new Error(`${e.message} (failed on ${it.post}; already written: ${out.length ? out.map(l => l.split(': ')[0]).join(', ') : 'none'})`); }
      }
      return [`Filled ${items.length} post${items.length === 1 ? '' : 's'} (text cut to the slot maximum):`, ...out, POST_RULE].join('\n');
    },
  },
  hub_post_render: {
    description: 'Render posts to PNG (one browser at a time, no tokens). Only when the user asked for a render; preview first with hub_post_live. Takes absolute post folders; returns the files written.',
    schema: { posts: z.array(z.string()).min(1).describe('Absolute post folders') },
    run: async a => {
      const { results } = await call('POST', '/api/posts/render', { dirs: a.posts });
      return results.map(r => r.error ? `${r.dir}: FAILED: ${r.error}` : `${r.dir}: ${(r.files || []).join(', ') || 'done'}`).join('\n');
    },
  },
};
