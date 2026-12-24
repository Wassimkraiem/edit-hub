// Presentation preference only; stored note/status values keep their compatibility names.
let name = 'Claude';
export const agentName = () => name;
// local addition: hand a review to the agent: the Claude conversation editing this film (server/events.js).
// Resolves to a line to show and where it went ({line, to}).
export async function sendToAgent(projectId, kind, text) {
  const r = await fetch(`/api/project/${encodeURIComponent(projectId)}/to-agent`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind, text }) });
  const j = await r.json().catch(() => null);
  if (!r.ok || !j) throw new Error(j?.error || 'Could not send it.');
  const line = {
    listening: `Sent to ${name}: your open conversation carries on by itself.`,
    busy: `Sent to ${name}: your conversation is still working and picks this up when it is done.`,
  }[j.listener] || `Saved. No conversation is open: in any ${name} chat say "continue the edit" to pick it up.`;
  return { line, to: 'claude' };
}
export function setAgentName(value) { name = typeof value === 'string' && value.trim() ? value.trim().slice(0,40) : 'Claude'; return name; }
