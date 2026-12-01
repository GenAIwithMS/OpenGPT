/**
 * The message box's @ and / picks.
 *
 * `@` picks a connected app (a connector that is on for chat) or one of its
 * tools; `/` picks an enabled skill. A pick is sent with the message in its
 * `tools` list as a string (the backend reads them in chatbot.picks_text):
 *   skill:<skill name>
 *   connector:<connector id>
 *   tool:<connector id>:<tool name>
 */
import { connectorsService, skillsService } from '../services/api';

export const SKILL = 'skill:';
export const CONNECTOR = 'connector:';
export const TOOL = 'tool:';

export const isPick = (key) =>
  typeof key === 'string' && (key.startsWith(SKILL) || key.startsWith(CONNECTOR) || key.startsWith(TOOL));

// Loaded lists, kept for a short while so the menu opens at once.
const FRESH_MS = 30_000;
let cache = { connectors: null, skills: null, at: 0 };
let loading = null;

/** {connectors, skills}: connectors on for chat with their tools, and enabled skills. */
export async function loadPickable({ force = false } = {}) {
  if (!force && cache.connectors && Date.now() - cache.at < FRESH_MS) return cache;
  if (!loading) {
    loading = Promise.all([
      connectorsService.chatTools().catch(() => []),
      skillsService.list().catch(() => []),
    ]).then(([connectors, skills]) => {
      // One skill per name (the backend uses the first enabled one).
      const seen = new Set();
      const enabled = skills.filter((s) => s.enabled && !seen.has(s.name) && seen.add(s.name));
      cache = { connectors, skills: enabled, at: Date.now() };
      return cache;
    }).finally(() => { loading = null; });
  }
  return loading;
}

/** The lists already loaded (for labels), or empty ones. */
export const pickable = () => cache;

/** A short label for a pick key, from the loaded lists where possible. */
export function pickLabel(key) {
  if (key.startsWith(SKILL)) return key.slice(SKILL.length);
  if (key.startsWith(CONNECTOR)) {
    const id = key.slice(CONNECTOR.length);
    return cache.connectors?.find((c) => c.id === id)?.title || 'Connected app';
  }
  if (key.startsWith(TOOL)) {
    const [id, ...rest] = key.slice(TOOL.length).split(':');
    const tool = rest.join(':');
    const conn = cache.connectors?.find((c) => c.id === id);
    const found = conn?.tools.find((t) => t.tool === tool);
    return found ? `${conn.title}: ${found.title}` : tool;
  }
  return key;
}

/**
 * The @ or / being typed just before the caret: {trigger, query, start}
 * (start = index of the trigger character), or null. A trigger counts at the
 * start of the text or after a space, so emails and paths don't open the menu.
 */
export function activeTrigger(text, caret) {
  const before = text.slice(0, caret);
  const match = /(^|\s)([@/])([^\s@/]{0,40})$/.exec(before);
  if (!match) return null;
  return { trigger: match[2], query: match[3], start: before.length - match[3].length - 1 };
}

const matches = (query, ...fields) => {
  const q = query.toLowerCase();
  return !q || fields.some((f) => (f || '').toLowerCase().includes(q));
};

/**
 * Menu items for a trigger and query:
 * [{key, kind: 'connector'|'tool'|'skill'|'note', label, detail, group}].
 */
export function menuItems(trigger, query, data, picked = []) {
  const items = [];
  if (trigger === '/') {
    // Name matches first (starting with the query, then containing it), then description matches.
    const q = query.toLowerCase();
    const rank = (s) => {
      const name = s.name.toLowerCase();
      if (!q || name.startsWith(q)) return 0;
      if (name.includes(q)) return 1;
      return (s.description || '').toLowerCase().includes(q) ? 2 : -1;
    };
    const found = (data.skills || [])
      .filter((s) => !picked.includes(SKILL + s.name))
      .map((s) => [rank(s), s])
      .filter(([r]) => r >= 0)
      .sort((a, b) => a[0] - b[0]);
    for (const [, s] of found) {
      items.push({ key: SKILL + s.name, kind: 'skill', label: s.name, detail: s.description, group: 'Skills' });
    }
    if (!items.length) {
      items.push({ key: 'note', kind: 'note', label: (data.skills || []).length
        ? 'No skill matches' : 'No skills turned on. Add them in Settings > Skills.' });
    }
    return items;
  }
  for (const c of data.connectors || []) {
    const ckey = CONNECTOR + c.id;
    const connMatches = matches(query, c.title, c.name);
    const tools = c.tools.filter((t) =>
      !picked.includes(`${TOOL}${c.id}:${t.tool}`) && (connMatches || matches(query, t.title, t.tool, t.description)));
    if (!picked.includes(ckey) && (connMatches || tools.length)) {
      items.push({
        key: ckey, kind: 'connector', label: c.title, group: c.title, disabled: !c.connected,
        detail: c.connected ? `All ${c.tools.length} tool${c.tools.length === 1 ? '' : 's'}` : 'Not connected right now',
      });
    }
    // With no query, show a few tools per app; typing narrows to the rest.
    for (const t of query ? tools : tools.slice(0, 5)) {
      items.push({ key: `${TOOL}${c.id}:${t.tool}`, kind: 'tool', label: t.title, detail: t.description, group: c.title });
    }
  }
  if (!items.length) {
    items.push({ key: 'note', kind: 'note', label: (data.connectors || []).length
      ? 'No app or tool matches' : 'No connected apps for chat. Add them in Settings > Connectors.' });
  }
  return items;
}
