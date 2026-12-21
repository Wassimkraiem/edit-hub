// Presentation preference only; stored note/status values keep their compatibility names.
let name = 'Claude';
export const agentName = () => name;
// local addition: hand a message to the Crew's Director instead of the clipboard;
// the Director chat (server/director.js) continues its conversation, starting Claude Code if needed. Resolves to a line to show, rejects with the reason.
export async function sendToDirector(text) {
  const r = await fetch('/api/director/say', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) });
  const j = await r.json().catch(() => null);
  if (!r.ok || !j?.ok) throw new Error(j?.error || 'The Director could not take the message.');
  dispatchEvent(new Event('vh-director-sent'));   // the editor shows its Director tab
  return 'Sent to the Director.';
}
// local addition: hand a review to the agent: the Claude conversation editing this film (server/events.js), or the
// Director when the crew is on. Resolves to a line to show and where it went ({line, to}).
export async function sendToAgent(projectId, kind, text) {
  const r = await fetch(`/api/project/${encodeURIComponent(projectId)}/to-agent`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind, text }) });
  const j = await r.json().catch(() => null);
  if (!r.ok || !j) throw new Error(j?.error || 'Could not send it.');
  if (j.to === 'director') { dispatchEvent(new Event('vh-director-sent')); return { line: 'Sent to the Director.', to: 'director' }; }
  const line = {
    listening: `Sent to ${name}: your open conversation carries on by itself.`,
    busy: `Sent to ${name}: your conversation is still working and picks this up when it is done.`,
    new: `No conversation was open: a new ${name} window opened and is picking this up.`,
  }[j.listener] || `Saved. No conversation is open: in any ${name} chat say "continue the edit" to pick it up.`;
  return { line, to: 'claude' };
}
// local addition: is the crew (Director + agents) switched on? Settings "crew"; off hides its pages and tabs
let crewSet; export const crewOn = new Promise(r => { crewSet = r; });
export const setCrew = on => { crewSet(!!on); document.body.classList.toggle('no-crew', !on); };
export function setAgentName(value) { name = typeof value === 'string' && value.trim() ? value.trim().slice(0,40) : 'Claude'; return name; }
