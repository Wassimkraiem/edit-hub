import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { parseOptions, runInstaller } from './install.mjs';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const write = (f, text = '{}') => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
function fixture({ packages = true } = {}) {
  const base = path.join(ROOT, '.test-tmp', 'windows-installer-' + randomUUID()), home = path.join(base, 'home'), hub = path.join(base, 'download'), target = path.join(base, 'installed');
  const desktop = path.join(home, 'Redirected Desktop'), config = path.join(home, 'AppData', 'Roaming');
  for (const d of [hub, target, desktop]) fs.mkdirSync(d, { recursive: true });
  const code = install => {
    write(path.join(install, 'server', 'hub.js'), '// ' + path.basename(install));
    write(path.join(install, 'skill', 'edithub', 'SKILL.md'), '---\nname: videohub\ndescription: Fixture\n---\n{{VIDEOHUB_DIR}}/server/cli.js');
    write(path.join(install, 'claude', 'global-rule.md'), '{{VIDEOHUB_DIR}}/server/cli.js');
    write(path.join(install, 'examples', 'hello-film', 'index.html'), '<canvas></canvas>');
    write(path.join(install, 'examples', 'hello-film', 'videohub-project.json'), '{"title":"Example"}');
    if (packages) for (const name of ['@modelcontextprotocol/sdk', 'puppeteer-core']) write(path.join(install, 'node_modules', name, 'package.json'));
  };
  code(hub); code(target);
  const env = { HOME: home, USERPROFILE: home, APPDATA: config, LOCALAPPDATA: path.join(home, 'AppData', 'Local'), XDG_CONFIG_HOME: path.join(home, '.config'), XDG_DATA_HOME: path.join(home, '.local', 'share'), PATH: '', VIDEOHUB_PORT: '7799', VIDEOHUB_NO_WINDOW: '1' }, calls = [];
  const factory = install => ({
    OS: 'win32', IS_WIN: true, IS_MAC: false, IS_LINUX: false, dirs: { home, desktop, config }, casePath: p => String(p).toLowerCase(), findTool: () => null, findBrowser: () => ({ path: null }),
    shellCommand: command => ({ file: 'cmd.exe', args: ['/d', '/s', '/c', '"' + command + '"'], opts: { windowsVerbatimArguments: true } }),
    processList: async () => [], trash: async files => { calls.push(['trash', install, files]); return files.map(f => ({ path: f, ok: true })); }
  });
  return { base, home, hub, target, desktop, config, env, calls, platform: factory(hub), log: () => {}, discover: () => [], request: async () => null, run: () => { throw new Error('No external command may run in fake-home tests'); } };
}
test('Windows legacy parameter names and documented aliases map to common options', () => {
  const r = parseOptions(['setup', '-DryRun', '-Yes', '-Workspace', 'D:\\Video work', '-Agents', 'claude,opencode', '-WatchFound', 'No', '-GpuEncoder', 'YES', '-GlobalRule', 'no', '-Example', 'yes', '-NoAgent', '-NoGuard']);
  assert.equal(r['dry-run'], true); assert.equal(r.workspace, 'D:\\Video work'); assert.equal(r['watch-found'], 'no'); assert.equal(r['gpu-encoder'], 'yes'); assert.equal(r['global-rule'], 'no'); assert.equal(r['no-agent'], true); assert.equal(r['no-guard'], true);
  assert.equal(parseOptions(['setup', '-Test'])['dry-run'], true); assert.equal(parseOptions(['update', '-Target', 'D:\\VideoHub', '-NoSkill'])['no-skill'], true);
  assert.throws(() => parseOptions(['setup', '-Workspace', '-Yes']), /Missing value/);
});
test('Windows dry-run writes nothing and runs neither npm nor a server', async () => {
  const o = fixture({ packages: false }), workspace = path.join(o.base, 'Work');
  const r = await runInstaller({ action: 'setup', yes: true, 'dry-run': true, workspace, agents: 'opencode' }, o);
  assert.ok(r.actions.length); assert.deepEqual(o.calls, []); assert.equal(fs.existsSync(workspace), false); assert.equal(fs.existsSync(path.join(o.hub, 'data')), false); assert.equal(fs.existsSync(path.join(o.config, 'VideoHub')), false);
});
test('Windows setup writes fake-home config and agents, touches no Desktop, and remembers old answers', async () => {
  const o = fixture(), workspace = path.join(o.base, 'Work');
  write(path.join(o.hub, 'data', 'setup-answers.json'), JSON.stringify({ agents: ['opencode'], globalRule: 'no', shortcut: 'no', startup: 'no', example: 'no' }));
  await runInstaller({ action: 'setup', yes: true, workspace }, o);
  assert.equal(JSON.parse(fs.readFileSync(path.join(o.hub, 'data', 'config.json'), 'utf8')).agentName, 'OpenCode'); assert.ok(fs.existsSync(path.join(o.home, '.config', 'opencode', 'skills', 'edithub', 'SKILL.md'))); assert.equal(fs.existsSync(path.join(o.home, '.config', 'opencode', 'AGENTS.md')), false); assert.ok(fs.existsSync(path.join(o.config, 'EditHub', 'install.json'))); assert.deepEqual(o.calls, []); assert.deepEqual(fs.readdirSync(o.desktop), []);
});
test('Windows runtime package command uses a fixed cmd plan with cwd and environment passed separately', async () => {
  const o = fixture({ packages: false }), commands = [];
  await runInstaller({ action: 'setup', yes: true, workspace: path.join(o.base, 'Work'), agents: 'opencode', example: 'no' }, { ...o, run: (file, args, options) => { commands.push({ file, args, options }); return { status: 0 }; } });
  assert.equal(commands.length, 1); assert.equal(commands[0].file, 'cmd.exe'); assert.deepEqual(commands[0].args, ['/d', '/s', '/c', '"npm ci --no-audit --no-fund"']); assert.equal(commands[0].options.cwd, o.hub); assert.equal(commands[0].options.env, o.env); assert.equal(commands[0].options.windowsVerbatimArguments, true);
});
test('Windows update finds the installation by its record, keeps data and backs up the old code', async () => {
  const o = fixture(); write(path.join(o.config, 'EditHub', 'install.json'), JSON.stringify({ hub: o.target }));
  write(path.join(o.target, 'data', 'config.json'), '{"port":7799,"personal":"kept"}'); let refresh = 0;
  await runInstaller({ action: 'update' }, { ...o, agents: async args => { refresh++; assert.equal(args.hub, o.target); return { actions: [], errors: [] }; } });
  assert.equal(refresh, 1); assert.equal(fs.readFileSync(path.join(o.target, 'data', 'config.json'), 'utf8'), '{"port":7799,"personal":"kept"}'); assert.equal(fs.readFileSync(path.join(o.target, 'server', 'hub.js'), 'utf8'), '// download');
  assert.equal(fs.readdirSync(path.join(o.target, 'data', 'update-backup')).length, 1);
  await assert.rejects(runInstaller({ action: 'update' }, fixture()), /No installed Edit Hub found/);
});
test('Windows NoSkill skips integration refresh', async () => {
  const o = fixture();
  await runInstaller({ action: 'update', target: o.target, 'no-skill': true }, { ...o, agents: async () => { throw new Error('NoSkill must skip integration refresh'); } });
  assert.equal(fs.readFileSync(path.join(o.target, 'server', 'hub.js'), 'utf8'), '// download');
});
