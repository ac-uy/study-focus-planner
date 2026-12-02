// "Child view": a parent sees the student app exactly as the child does, with her data, read only.
// The data is the same filtered copy the family pages use; notes, flashcards and tutor chats are never sent.
// Addresses look like #/as/<childSub>/<page>/<arg>.
import { state, defaults, normalize, setReadOnly, replaceState } from './store.js';
import { api } from './api.js';
import { loadEvents } from './pages/events.js';

export const viewAs = { sub: '', name: '', loading: false, error: false, ready: false };
let saved = null; // the parent's own state, put back when leaving

// Actions that only change what is shown (filters, months, tabs); everything else is blocked.
export const VIEW_ONLY_ACTIONS = new Set([
  'app.lang', 'app.signOut', 'app.menu', 'home.newQuote',
  'calendar.prev', 'calendar.next', 'calendar.today', 'calendar.search',
  'plan.prev', 'plan.next', 'plan.today',
  'tasks.search', 'tasks.type', 'tasks.overdue', 'tasks.showDone',
  'goals.tab', 'results.focus', 'history.search',
]);
// Pages with the child's private content: shown as "private" in the child view.
export const PRIVATE_PAGES = new Set(['notes', 'cards', 'tutor']);

export function parseAs(hash) {
  const p = String(hash || '').replace(/^#\/?/, '').split('/');
  if (p[0] !== 'as' || !p[1]) return null;
  return { sub: decodeURIComponent(p[1]), page: p[2] || '', arg: p[3] ? decodeURIComponent(p[3]) : '' };
}
export const asHref = (sub, rest) => '#/as/' + encodeURIComponent(sub) + '/' + String(rest || '').replace(/^#?\/?/, '');

function childState(d) {
  const s = defaults();
  const c = d.core || {};
  s.profile = normalize('profile', { name: (c.profile && c.profile.name) || (d.child && d.child.name) || '' });
  s.settings = normalize('settings', { ...s.settings, ...(c.settings || {}) });
  ['tasks', 'exams', 'examWeeks', 'timetable', 'goals', 'weeklyGoals', 'results'].forEach((k) => { if (c[k] !== undefined) s[k] = normalize(k, c[k]); });
  s.sessions = normalize('sessions', d.sessions || []);
  s.lang = state.lang;
  return s;
}

// Starts (or keeps) the child view for one child. Returns true when her data is in place.
export async function enterAs(sub, onReady) {
  if (viewAs.sub === sub && (viewAs.ready || viewAs.loading)) return viewAs.ready;
  if (!saved) saved = JSON.parse(JSON.stringify(state));
  setReadOnly(true);
  Object.assign(viewAs, { sub, name: '', loading: true, error: false, ready: false });
  try {
    const d = await api('GET', '/api/parent/children/' + encodeURIComponent(sub) + '/data');
    if (viewAs.sub !== sub) return false;
    replaceState(childState(d));
    viewAs.name = (d.child && d.child.name) || state.profile.name || '';
    viewAs.ready = true;
    loadEvents(sub, '/api/parent/children/' + encodeURIComponent(sub) + '/events', true); // fresh special days
  } catch (e) {
    viewAs.error = true;
  }
  viewAs.loading = false;
  if (onReady) onReady();
  return viewAs.ready;
}

export function leaveAs() {
  if (!viewAs.sub && !saved) return;
  if (saved) { replaceState(saved); saved = null; }
  setReadOnly(false);
  Object.assign(viewAs, { sub: '', name: '', loading: false, error: false, ready: false });
}
