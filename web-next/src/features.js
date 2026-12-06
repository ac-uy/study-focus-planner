// Feature flags set by the parents, separately for the web and for the Android app.
// The server refuses switched-off AI and music features too; hiding them here keeps the app tidy.
import { net } from './api.js';

// The Android app adds "StudyPlannerApp/<version>" to its user agent.
export const IN_APP = typeof navigator !== 'undefined' && /\bStudyPlannerApp\//.test(navigator.userAgent || '');

export function feature(id) {
  if (net.role !== 'child') return true; // parents and local mode see everything
  const f = net.me && net.me.flags && net.me.flags[id];
  if (!f) return true;
  return IN_APP ? f.app !== false : f.web !== false;
}
