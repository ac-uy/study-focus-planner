// Parent pages: a read-only view of the linked children, and the form that adds a child.
// The server decides what a parent may see (see lambda/api/index.js, shareCore); this file only shows it.
import { h, todayKey, addDays, dayDiff, fmtMin } from '../util.js';
import { t, subjectName, fmtDate, weekdayShort, daysLeftText } from '../i18n.js';
import { register, refresh } from '../actions.js';
import { api, net, reloadMe } from '../api.js';
import { icon } from '../icons.js';
import { bar, barChart, lineChart, hBars } from '../ui.js';
import {
  minutesBetween, minutesBySubject, dayMinutesSeries, weekMinutesSeries, streakInfo, attentionList,
  subjectSummaries, overallAverage, weekStart, goalProgress, gradeOf, PASS_MARK,
} from '../calc.js';
import { trendChart, num } from './results.js';
import { fileToJpeg } from '../image.js';
import { getLang } from '../i18n.js';
import { eventsPanel } from './events.js';
import { asHref } from '../viewas.js';

const CACHE_MS = 60 * 1000;
const MAX_CHILDREN = 5;
const TABS = ['summary', 'study', 'tasks', 'grades', 'goals', 'reports', 'events', 'features'];
const PAGE_FEATURES = ['calendar', 'examweeks', 'plan', 'tasks', 'results', 'tutor', 'cards', 'notes', 'goals', 'streaks', 'stats', 'timer', 'timetable', 'history', 'design'];
const EXTRA_FEATURES = ['music', 'sounds', 'tutorPhotos', 'photoReview', 'aiExam', 'aiCards', 'aiSteps'];
const ffs = new Map(); // child sub -> { flags, loading, busy, msg, err }
const TERMS = ['1', '2', '3', 'final', 'other'];
const MAX_UPLOAD_BYTES = 4 * 1024 * 1024; // the API takes about 6 MB per request, and files travel as base64
const reps = new Map(); // child sub -> { loading, error, reports, advice, draft, editingId, busy, msg, err, adviceBusy }
const ARROW = { up: '↗', down: '↘', flat: '→', none: '–' };
const cache = new Map(); // child sub -> { at, loading } | { at, error } | { at, data }
const ui = { tab: 'summary', busy: false, msg: '', error: '', name: '', email: '' };
const adu = { busy: false, msg: '', error: '', name: '', email: '' };
const MAX_ADULTS = 4;
const isAdmin = () => !(net.me && net.me.admin === false);

const children = () => (net.me && net.me.children) || [];
const gcls = (g) => (g < PASS_MARK ? 'hot' : g >= 7 ? 'good' : '');
const trendMark = (dir) => h`<span class="trend ${dir}" title="${t('trend.' + dir)}">${ARROW[dir]}</span>`;

function ago(ts) {
  if (!ts) return t('fam.never');
  const min = Math.floor((Date.now() - ts) / 60000);
  if (min < 2) return t('fam.justNow');
  if (min < 60) return t('fam.minAgo', { n: min });
  if (min < 1440) return t('fam.hoursAgo', { n: Math.floor(min / 60) });
  if (min < 14 * 1440) return t('fam.daysAgo', { n: Math.floor(min / 1440) });
  return fmtDate(new Date(ts).toISOString().slice(0, 10));
}

// Loads one child's data. A recent answer (or an answer still on its way) is reused, so re-drawing the page never loops.
async function load(sub, force) {
  const hit = cache.get(sub);
  if (!force && hit && Date.now() - hit.at < CACHE_MS) return;
  cache.set(sub, { at: Date.now(), loading: true });
  try {
    cache.set(sub, { at: Date.now(), data: await api('GET', '/api/parent/children/' + encodeURIComponent(sub) + '/data') });
  } catch (e) {
    cache.set(sub, { at: Date.now(), error: true });
  }
  refresh();
}

function summarize(d) {
  const today = todayKey(), wk = weekStart(today);
  const pending = d.core.tasks.filter((x) => !x.done);
  const exams = d.core.exams.filter((e) => e.date >= today).sort((a, b) => a.date.localeCompare(b.date));
  return {
    today,
    weekMin: minutesBetween(d.sessions, wk, addDays(wk, 6)),
    streak: streakInfo(d.sessions).current,
    pending: pending.length,
    overdue: pending.filter((x) => x.due && x.due < today).length,
    next: exams[0] || null,
    exams,
    attention: attentionList(d.core.results, d.sessions, d.core.exams, today),
  };
}

function stat(label, value, sub, c) {
  return h`<div class="card stat"><div class="stat-h"><span>${label}</span></div><div class="stat-v ${c || ''}">${value}</div><div class="muted small">${sub || ''}</div></div>`;
}
function summaryStats(s) {
  return h`<div class="stats5">
    ${stat(t('minutesWeek'), fmtMin(s.weekMin), t('sinceMonday'))}
    ${stat(t('streak'), t('nDays', { n: s.streak }), '')}
    ${stat(t('pendingTasks'), s.pending, t('notDoneYet'))}
    ${stat(t('overdueTasks'), s.overdue, t('overdueSub'), s.overdue ? 'hot' : '')}
    ${stat(t('fam.nextExam'), s.next ? subjectName(s.next.subject) : '–', s.next ? daysLeftText(dayDiff(s.today, s.next.date)) : t('fam.noNextExam'))}
  </div>`;
}

function attentionBlock(list, today, limit) {
  const rows = list.slice(0, limit || 50);
  if (!rows.length) return h`<p class="good">✓ ${t('nothingToWorry')}</p>`;
  return h`${rows.map((a) => h`<div class="attn"><div class="row-line"><span><strong>${subjectName(a.subject)}</strong> ${trendMark(a.dir)}</span><span class="${gcls(a.avg)}">${t('avgShort')} ${num(a.avg)} · ${t('lastShort')} ${num(a.last)}</span></div>
    <ul class="why">${a.reasons.map((r) => h`<li>${t('why.' + r, { n: a.exam ? dayDiff(today, a.exam.date) : 0, min: a.minutes })}</li>`)}</ul></div>`)}`;
}

function examsCard(s) {
  return h`<section class="card"><h2>${t('upcomingExams')}</h2>${s.exams.length ? s.exams.slice(0, 6).map((e) => h`<div class="row-line"><span><strong>${subjectName(e.subject)}</strong>${e.title ? ' · ' + e.title : ''}</span><span class="muted small">${fmtDate(e.date)} · ${daysLeftText(dayDiff(s.today, e.date))}</span></div>`) : h`<p class="muted">${t('noExams')}</p>`}</section>`;
}

function childCard(k) {
  const e = cache.get(k.sub), s = e && e.data ? summarize(e.data) : null;
  return h`<section class="card famcard">
    <div class="row-line"><div><h2>${k.name}</h2><p class="muted small">${k.email} · ${t('fam.lastActive', { when: ago(k.lastSeen) })}</p></div><a class="btn" href="#/family/${k.sub}">${t('fam.open')}</a></div>
    ${s ? h`${summaryStats(s)}${s.attention.length ? h`<h3>${t('needsAttention')}</h3>${attentionBlock(s.attention, s.today, 2)}` : ''}`
      : e && e.error ? h`<p class="err">${t('fam.loadErr')} <button class="link" data-act="family.retry" data-sub="${k.sub}">${t('fam.retry')}</button></p>`
        : h`<p class="muted">${t('fam.loading')}</p>`}
  </section>`;
}

// ----- the five tabs of a child's page -----
function summaryTab(d, s) {
  const tt = d.core.timetable, hasTT = Object.keys(tt).length > 0;
  return h`${summaryStats(s)}
    <section class="card"><h2>${t('needsAttention')}</h2>${d.core.results.length ? attentionBlock(s.attention, s.today) : h`<p class="muted">${t('fam.noResultsYet')}</p>`}</section>
    ${examsCard(s)}
    ${hasTT ? h`<section class="card"><h2>${t('timetable')}</h2><div class="tablewrap"><table class="tt mini"><thead><tr><th></th>${[0, 1, 2, 3, 4].map((i) => h`<th>${weekdayShort(i)}</th>`)}</tr></thead>
      <tbody>${[0, 1, 2, 3, 4, 5, 6].map((p) => h`<tr><th>${p + 1}</th>${[0, 1, 2, 3, 4].map((i) => h`<td>${tt[i + '-' + p] || ''}</td>`)}</tr>`)}</tbody></table></div></section>` : ''}`;
}

function studyTab(d) {
  const today = todayKey(), ss = d.sessions;
  const days = dayMinutesSeries(ss, 14), weeks = weekMinutesSeries(ss, 8);
  const subj = Object.entries(minutesBySubject(ss, '0000-01-01', today)).sort((a, b) => b[1] - a[1]).slice(0, 8);
  const recent = ss.slice().sort((a, b) => b.date.localeCompare(a.date) || b.ts - a.ts).slice(0, 30);
  return h`<div class="grid2">
      <section class="card"><h2>${t('minutesPerDay')}</h2><p class="muted small">${t('last14Days')}</p>${barChart(days.map((x) => ({ label: fmtDate(x.date, { day: 'numeric' }), value: x.minutes })))}</section>
      <section class="card"><h2>${t('minutesPerWeek')}</h2><p class="muted small">${t('last8Weeks')}</p>${lineChart(weeks.map((w) => w.minutes))}<p class="muted small">${weeks.map((w) => w.minutes).join(' · ')}</p></section>
    </div>
    <section class="card"><h2>${t('bySubject')}</h2>${subj.length ? hBars(subj.map(([s, m]) => ({ label: subjectName(s), value: m, text: fmtMin(m) }))) : h`<p class="muted">${t('noData')}</p>`}</section>
    <section class="card"><h2>${t('fam.sessions')}</h2><div class="tablewrap"><table>
      <thead><tr><th>${t('date')}</th><th>${t('minutes')}</th><th>${t('modeLabel')}</th><th>${t('subject')}</th><th>${t('title')}</th></tr></thead>
      <tbody>${recent.length ? recent.map((x) => h`<tr><td>${fmtDate(x.date)}</td><td>${x.minutes}</td><td>${t('mode.' + x.mode)}</td><td>${subjectName(x.subject)}</td><td>${x.title}</td></tr>`) : h`<tr><td colspan="5" class="muted">${t('noSessions')}</td></tr>`}</tbody></table></div></section>`;
}

function tasksTab(d, s) {
  const today = s.today;
  const open = d.core.tasks.filter((x) => !x.done).sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999'));
  const done = d.core.tasks.filter((x) => x.done).sort((a, b) => (b.due || '').localeCompare(a.due || '')).slice(0, 30);
  const all = open.concat(done);
  const row = (x) => {
    const over = !x.done && x.due && x.due < today;
    return h`<tr class="${x.done ? 'done' : ''}"><td>${x.title}</td><td>${subjectName(x.subject)}</td><td>${fmtMin(x.minutes)}</td><td><span class="badge ttype-${x.type || 'homework'}">${t('ttype.' + (x.type || 'homework'))}</span></td>
      <td class="${over ? 'hot' : ''}">${x.due ? fmtDate(x.due) : '—'}</td><td>${x.done ? t('fam.status.done') : over ? t('fam.status.overdue') : t('fam.status.open')}</td></tr>`;
  };
  return h`<section class="card"><div class="tablewrap"><table>
    <thead><tr><th>${t('title')}</th><th>${t('subject')}</th><th>${t('time')}</th><th>${t('taskType')}</th><th>${t('dueDate')}</th><th></th></tr></thead>
    <tbody>${all.length ? all.map(row) : h`<tr><td colspan="6" class="muted">${t('noTasks')}</td></tr>`}</tbody></table></div></section>`;
}

function gradesTab(d, s) {
  const rs = d.core.results;
  if (!rs.length) return h`<section class="card"><p class="muted">${t('fam.noResultsYet')}</p></section>${examsCard(s)}`;
  const sums = subjectSummaries(rs).sort((a, b) => b.avg - a.avg);
  const overall = overallAverage(rs);
  return h`<div class="stats4">${stat(t('overallAvg'), num(overall), t('passMarkNote', { n: PASS_MARK }), gcls(overall))}</div>
    <section class="card"><h2>⚠ ${t('needsAttention')}</h2><p class="muted small">${t('needsAttentionSub')}</p>${attentionBlock(s.attention, s.today)}</section>
    <section class="card"><h2>${t('trends')}</h2><p class="muted small">${t('trendsSub')}</p>${trendChart(sums, { focus: '', staticLegend: true })}</section>
    <section class="card"><h2>${t('bySubject')}</h2><div class="tablewrap"><table>
      <thead><tr><th>${t('subject')}</th><th>${t('results')}</th><th>${t('average')}</th><th>${t('lastShort')}</th><th>${t('trendLabel')}</th><th>${t('best')}</th><th>${t('worst')}</th></tr></thead>
      <tbody>${sums.map((x) => h`<tr><td>${subjectName(x.subject)}</td><td>${x.count}</td><td class="${gcls(x.avg)}"><strong>${num(x.avg)}</strong></td><td class="${gcls(x.last)}">${num(x.last)}</td><td>${trendMark(x.dir)}</td><td>${num(x.best)}</td><td>${num(x.worst)}</td></tr>`)}</tbody></table></div></section>
    <section class="card"><h2>${t('allResults')}</h2><div class="tablewrap"><table>
      <thead><tr><th>${t('date')}</th><th>${t('subject')}</th><th>${t('kind')}</th><th>${t('title')}</th><th>${t('grade')}</th></tr></thead>
      <tbody>${rs.slice().sort((a, b) => b.date.localeCompare(a.date)).map((r) => h`<tr><td>${fmtDate(r.date)}</td><td>${subjectName(r.subject)}</td><td>${t('kind.' + r.kind)}</td><td>${r.title}</td><td class="${gcls(gradeOf(r))}"><strong>${num(r.score)}</strong>${r.max !== 10 ? h` <span class="muted small">/ ${num(r.max)}</span>` : ''}</td></tr>`)}</tbody></table></div></section>
    ${examsCard(s)}`;
}

function goalsTab(d) {
  const today = todayKey(), wg = d.core.weeklyGoals, goals = d.core.goals, tasks = d.core.tasks;
  return h`<section class="card"><h2>${t('fam.studyGoals')}</h2>${wg.length ? wg.map((g) => {
      const done = goalProgress(g, d.sessions);
      return h`<div class="goalrow"><div class="row-line"><span><strong>${g.subject ? subjectName(g.subject) : t('anySubject')}</strong> <span class="muted small">${t('period.' + g.period)}</span></span><span>${fmtMin(done)} / ${fmtMin(g.minutes)}</span></div>${bar((done / (g.minutes || 1)) * 100)}</div>`;
    }) : h`<p class="muted">${t('noStudyGoals')}</p>`}</section>
    <section class="card"><h2>${t('fam.objectives')}</h2>${goals.length ? goals.map((g) => {
      const linked = tasks.filter((x) => x.goalId === g.id);
      const total = g.steps.length + linked.length, done = g.steps.filter((x) => x.done).length + linked.filter((x) => x.done).length;
      return h`<div class="goalrow"><div class="row-line"><span><strong>${g.title}</strong>${g.due ? h` <span class="muted small">${fmtDate(g.due)} · ${daysLeftText(dayDiff(today, g.due))}</span>` : ''}</span><span class="muted small">${t('stepsDone', { done, total })}</span></div>${bar(total ? (done / total) * 100 : 0)}
        ${g.steps.map((x) => h`<div class="row-line${x.done ? ' done' : ''}"><span>${x.done ? '✓' : '○'} ${x.title}</span></div>`)}</div>`;
    }) : h`<p class="muted">${t('noObjectives')}</p>`}</section>`;
}

// ----- feature flags: what the child can use, on the web and in the Android app -----
const ffOf = (sub) => { if (!ffs.has(sub)) ffs.set(sub, { flags: null, loading: false, busy: false, msg: '', err: '' }); return ffs.get(sub); };
async function loadFlags(sub) {
  const st = ffOf(sub);
  if (st.loading || st.flags || st.err) return;
  st.loading = true;
  try { st.flags = (await api('GET', '/api/parent/children/' + encodeURIComponent(sub) + '/flags')).flags; } catch (e) { st.err = t('ff.loadErr'); }
  st.loading = false; refresh();
}
function featuresTab(sub) {
  const st = ffOf(sub);
  if (!st.flags) { loadFlags(sub); return h`<section class="card"><p class="${st.err ? 'err' : 'muted'}">${st.err || t('fam.loading')}</p></section>`; }
  const row = (id, label) => {
    const f = st.flags[id] || { web: true, app: true };
    const box = (where) => h`<input type="checkbox" data-change="family.ffToggle" data-sub="${sub}" data-id="${id}" data-where="${where}"${f[where] ? h` checked` : ''} aria-label="${label} ${t('ff.' + where)}">`;
    return h`<tr><td>${label}</td><td class="c">${box('web')}</td><td class="c">${box('app')}</td></tr>`;
  };
  const table = (ids, labelOf) => h`<div class="tablewrap"><table class="fftable"><thead><tr><th></th><th class="c">${t('ff.web')}</th><th class="c">${t('ff.app')}</th></tr></thead>
    <tbody>${ids.map((id) => row(id, labelOf(id)))}</tbody></table></div>`;
  return h`<section class="card"><h2>${t('ff.title')}</h2><p class="muted small">${t('ff.sub')}</p>
      <h3>${t('ff.pages')}</h3>${table(PAGE_FEATURES, (id) => t('nav.' + id))}
      <h3>${t('ff.extras')}</h3>${table(EXTRA_FEATURES, (id) => t('ff.f.' + id))}
      <div class="form"><button class="btn" data-act="family.ffSave" data-sub="${sub}"${st.busy ? h` disabled` : ''}>${st.busy ? t('rep.saving') : t('rep.save')}</button></div>
      ${st.msg ? h`<p class="good">${st.msg}</p>` : ''}${st.err ? h`<p class="err">${st.err}</p>` : ''}
      <p class="muted small">${t('ff.note')}</p></section>`;
}

// ----- school reports (boletines) -----
const repOf = (sub) => { if (!reps.has(sub)) reps.set(sub, { reports: null, advice: null, draft: null, editingId: '', busy: false, msg: '', err: '', adviceBusy: false }); return reps.get(sub); };
const repBase = (sub) => '/api/parent/children/' + encodeURIComponent(sub) + '/reports';
const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(9)), (b) => 'abcdefghijklmnopqrstuvwxyz0123456789'[b % 36]).join('');
const termName = (r) => r.termLabel || t('rep.term.' + r.term) + (r.year ? ' ' + r.year : '');
const gradeShown = (s) => (s.grade === null || s.grade === undefined ? (s.gradeText || '–') : num(s.grade));

async function loadReports(sub, force) {
  const st = repOf(sub);
  if (st.loading || (st.reports && !force)) return;
  st.loading = true; st.err = '';
  try {
    const res = await api('GET', repBase(sub));
    st.reports = res.reports || []; st.advice = res.advice || null;
  } catch (e) { st.err = t('rep.loadErr'); if (!st.reports) st.reports = null; }
  st.loading = false;
  refresh();
}

// Report grades as "results" so the student's charts and attention rules can be reused.
const reportResults = (reports) => reports.flatMap((r) => r.subjects.filter((x) => typeof x.grade === 'number').map((x) => ({ subject: x.subject, score: x.grade, max: 10, date: r.date, kind: 'exam', title: termName(r) })));

function draftEditor(st) {
  const dr = st.draft;
  const inp = (path, value, attrs) => h`<input data-input="family.repField" data-path="${path}" value="${value === null || value === undefined ? '' : value}" ${attrs || ''}>`;
  return h`<section class="card"><h2>${st.editingId ? t('rep.editTitle') : t('rep.checkTitle')}</h2>
    <p class="muted small">${st.editingId ? '' : t('rep.checkSub')}</p>
    <div class="form">
      <label class="small">${t('rep.year')} ${inp('year', dr.year, 'type="text" maxlength="12" placeholder="2026-2027"')}</label>
      <label class="small">${t('rep.termLabel')} <select data-change="family.repField" data-path="term">${TERMS.map((x) => h`<option value="${x}"${dr.term === x ? h` selected` : ''}>${t('rep.term.' + x)}</option>`)}</select></label>
      <label class="small">${t('date')} ${inp('date', dr.date, 'type="date"')}</label>
    </div>
    <div class="tablewrap"><table class="repedit"><thead><tr><th>${t('subject')}</th><th>${t('grade')}</th><th>${t('rep.asPrinted')}</th><th>${t('rep.teacherComment')}</th><th></th></tr></thead>
      <tbody>${dr.subjects.map((x, i) => h`<tr>
        <td>${inp('s.' + i + '.subject', x.subject, 'type="text" maxlength="60"')}</td>
        <td>${inp('s.' + i + '.grade', x.grade, 'type="number" min="0" max="10" step="0.01" class="num"')}</td>
        <td>${inp('s.' + i + '.gradeText', x.gradeText, 'type="text" maxlength="30" class="num"')}</td>
        <td>${inp('s.' + i + '.comment', x.comment, 'type="text" maxlength="500"')}</td>
        <td><button class="link" data-act="family.repDelRow" data-i="${i}" aria-label="${t('delete')}">✕</button></td></tr>`)}</tbody></table></div>
    <p><button class="btn ghost" data-act="family.repAddRow">+ ${t('rep.addRow')}</button></p>
    <label class="small">${t('rep.tutorComment')}<textarea data-input="family.repField" data-path="comment" maxlength="1500" rows="3">${dr.comment || ''}</textarea></label>
    <div class="form"><button class="btn" data-act="family.repSave"${st.busy ? h` disabled` : ''}>${st.busy ? t('rep.saving') : t('rep.save')}</button>
      <button class="btn ghost" data-act="family.repDiscard">${t('rep.discard')}</button></div>
  </section>`;
}

function evolutionTable(reports) {
  const subjects = [...new Set(reports.flatMap((r) => r.subjects.map((x) => x.subject)))];
  return h`<div class="tablewrap"><table><thead><tr><th>${t('subject')}</th>${reports.map((r) => h`<th>${termName(r)}</th>`)}</tr></thead>
    <tbody>${subjects.map((name) => h`<tr><td>${name}</td>${reports.map((r) => {
      const x = r.subjects.find((y) => y.subject === name);
      return x ? h`<td class="${typeof x.grade === 'number' ? gcls(x.grade) : ''}" title="${x.comment || ''}"><strong>${gradeShown(x)}</strong></td>` : h`<td class="muted">–</td>`;
    })}</tr>`)}</tbody></table></div>`;
}

function adviceCard(sub, st) {
  const a = st.advice;
  const current = st.reports.map((r) => r.id + ':' + r.updatedAt).sort().join(',');
  const stale = a && (a.basedOn || []).slice().sort().join(',') !== current;
  return h`<section class="card"><h2>${t('rep.adviceTitle')}</h2>
    ${a ? h`<p>${a.summary}</p>
      ${a.strengths && a.strengths.length ? h`<h3>${t('rep.strengths')}</h3><ul>${a.strengths.map((x) => h`<li>${x}</li>`)}</ul>` : ''}
      ${a.focus && a.focus.length ? h`<h3>${t('rep.focus')}</h3>${a.focus.map((f) => h`<div class="attn"><strong>${f.subject}</strong><p class="small">${f.why}</p>${f.suggestion ? h`<p class="small">👉 ${f.suggestion}</p>` : ''}</div>`)}` : ''}
      <p class="muted small">${t('rep.adviceDate', { when: fmtDate(new Date(a.createdAt).toISOString().slice(0, 10)) })}${stale ? ' ' + t('rep.adviceStale') : ''}</p>`
      : h`<p class="muted">${t('rep.adviceNone')}</p>`}
    <button class="btn${a && !stale ? ' ghost' : ''}" data-act="family.repAdvice" data-sub="${sub}"${st.adviceBusy ? h` disabled` : ''}>${st.adviceBusy ? t('rep.adviceBusy') : a ? t('rep.adviceRefresh') : t('rep.adviceAsk')}</button>
    <p class="muted small">${t('rep.adviceNote')}</p>
  </section>`;
}

function reportsTab(sub, d, s) {
  const st = repOf(sub);
  if (!st.reports && !st.loading && !st.err) loadReports(sub);
  const upload = h`<section class="card"><h2>${t('rep.uploadTitle')}</h2><p class="muted small">${t('rep.uploadSub')}</p>
    <div class="form"><button class="btn" data-act="family.repPick" data-sub="${sub}"${st.busy ? h` disabled` : ''}>${st.busy && !st.draft ? t('rep.reading') : t('rep.upload')}</button>
      <button class="btn ghost" data-act="family.repTake" data-sub="${sub}"${st.busy ? h` disabled` : ''}>${t('takePhoto')}</button></div>
    <input type="file" id="repPick" accept="application/pdf,image/*" multiple hidden data-change="family.repFiles" data-sub="${sub}">
    <input type="file" id="repTake" accept="image/*" capture="environment" hidden data-change="family.repFiles" data-sub="${sub}">
    ${st.msg ? h`<p class="good">${st.msg}</p>` : ''}${st.err ? h`<p class="err">${st.err}</p>` : ''}
    <p class="muted small">${t('rep.privacy')}</p></section>`;
  if (!st.reports) return h`${upload}${st.draft ? draftEditor(st) : ''}<p class="muted">${st.loading ? t('fam.loading') : ''}</p>`;
  const reports = st.reports;
  if (!reports.length) return h`${upload}${st.draft ? draftEditor(st) : ''}<section class="card"><p class="muted">${t('rep.none')}</p></section>`;
  const results = reportResults(reports);
  const sums = subjectSummaries(results).sort((a, b) => a.avg - b.avg);
  const attention = attentionList(results, d.sessions, d.core.exams, s.today);
  const last = reports[reports.length - 1];
  const lastComments = last.subjects.filter((x) => x.comment);
  return h`${upload}${st.draft ? draftEditor(st) : ''}
    <section class="card"><h2>${t('rep.evolution')}</h2><p class="muted small">${t('rep.evolutionSub', { n: reports.length })}</p>
      ${sums.length ? trendChart(sums, { focus: '', staticLegend: true }) : ''}${evolutionTable(reports)}</section>
    <section class="card"><h2>⚠ ${t('needsAttention')}</h2><p class="muted small">${t('rep.attentionSub')}</p>${attentionBlock(attention, s.today)}
      ${lastComments.length ? h`<h3>${t('rep.lastComments', { term: termName(last) })}</h3><ul>${lastComments.map((x) => h`<li><strong>${x.subject}:</strong> ${x.comment}</li>`)}</ul>` : ''}
      ${last.comment ? h`<p class="small"><strong>${t('rep.tutorComment')}:</strong> ${last.comment}</p>` : ''}</section>
    ${adviceCard(sub, st)}
    <section class="card"><h2>${t('rep.history')}</h2>${reports.slice().reverse().map((r) => h`<div class="row-line"><span><strong>${termName(r)}</strong> <span class="muted small">${fmtDate(r.date)} · ${t('rep.nSubjects', { n: r.subjects.length })}</span></span>
      <span><button class="link" data-act="family.repEdit" data-sub="${sub}" data-id="${r.id}">${t('edit')}</button> · <button class="link" data-act="family.repDel" data-sub="${sub}" data-id="${r.id}">${t('delete')}</button></span></div>`)}</section>`;
}

function readAsBase64(file) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result).split(',')[1] || '');
    fr.onerror = () => reject(new Error('read'));
    fr.readAsDataURL(file);
  });
}

function childView(sub) {
  const k = children().find((x) => x.sub === sub);
  if (!k) return h`<p><a href="#/family">${t('fam.back')}</a></p><p class="muted">${t('fam.notFound')}</p>`;
  const e = cache.get(sub);
  const head = h`<p><a href="#/family">${t('fam.back')}</a></p>
    <div class="page-head"><div><h1>${k.name}</h1><p class="muted small">${k.email} · ${t('fam.lastActive', { when: ago(k.lastSeen) })}</p></div>
      <span><a class="btn" id="asOpen" href="${asHref(sub, 'home')}">👁 ${t('as.open', { name: k.name })}</a>
      <button class="btn ghost" data-act="family.retry" data-sub="${sub}">${icon('refresh')} ${t('fam.refresh')}</button></span></div>
    <div class="tabs">${TABS.map((x) => h`<button class="tab${ui.tab === x ? ' on' : ''}" data-act="family.tab" data-tab="${x}">${t('fam.tab.' + x)}</button>`)}</div>`;
  if (!e || e.loading) return h`${head}<p class="muted">${t('fam.loading')}</p>`;
  if (e.error) return h`${head}<p class="err">${t('fam.loadErr')}</p>`;
  const d = e.data, s = summarize(d);
  const body = ui.tab === 'features' ? featuresTab(sub) : ui.tab === 'events' ? eventsPanel(sub, '/api/parent/children/' + encodeURIComponent(sub) + '/events') : ui.tab === 'reports' ? reportsTab(sub, d, s) : ui.tab === 'study' ? studyTab(d) : ui.tab === 'tasks' ? tasksTab(d, s) : ui.tab === 'grades' ? gradesTab(d, s) : ui.tab === 'goals' ? goalsTab(d) : summaryTab(d, s);
  return h`${head}${body}<p class="muted small">${t('fam.readOnly')} ${t('fam.notShared')}</p>`;
}

export const family = {
  id: 'family', titleKey: 'nav.family',
  view(arg) {
    if (arg) return childView(arg);
    const kids = children();
    return h`<div class="page-head"><div><h1>${t('nav.family')}</h1><p class="muted">${t('fam.sub')}</p></div>
        <button class="btn ghost" data-act="family.reload">${icon('refresh')} ${t('fam.refresh')}</button></div>
      <p class="muted small">${t('fam.readOnly')} ${t('fam.notShared')}</p>
      ${kids.length ? kids.map(childCard) : h`<section class="card"><p class="muted">${t('fam.noChildren')}</p>${isAdmin() ? h`<a class="btn" href="#/addchild">${t('nav.addchild')}</a>` : ''}</section>`}`;
  },
  mount(arg) {
    if (arg) load(arg); else children().forEach((k) => load(k.sub));
  },
};

export const addchild = {
  id: 'addchild', titleKey: 'nav.addchild',
  view() {
    const kids = children();
    return h`<div class="page-head"><div><h1>${t('add.title')}</h1><p class="muted">${t('add.sub')}</p></div></div>
      <section class="card">
        <div class="form">
          <input id="acName" type="text" maxlength="40" placeholder="${t('add.name')}" value="${ui.name}" data-input="family.field" data-field="name" data-enter="family.add" aria-label="${t('add.name')}">
          <input id="acEmail" type="email" maxlength="120" placeholder="${t('add.email')}" value="${ui.email}" data-input="family.field" data-field="email" data-enter="family.add" aria-label="${t('add.email')}">
          <button class="btn" data-act="family.add"${ui.busy ? h` disabled` : ''}>${ui.busy ? t('add.sending') : t('add.send')}</button>
        </div>
        ${ui.msg ? h`<p class="good">${ui.msg}</p>` : ''}${ui.error ? h`<p class="err">${ui.error}</p>` : ''}
        <p class="muted small">${t('add.note')}</p>
      </section>
      <section class="card"><h2>${t('fam.yourChildren')}</h2>${kids.length ? kids.map((k) => h`<div class="row-line"><span><strong>${k.name}</strong> <span class="muted small">${k.email}</span></span><a href="#/family/${k.sub}">${t('fam.open')}</a></div>`) : h`<p class="muted">${t('fam.noChildren')}</p>`}</section>`;
  },
};

export const addadult = {
  id: 'addadult', titleKey: 'nav.addadult',
  view() {
    const adults = (net.me && net.me.adults) || [];
    return h`<div class="page-head"><div><h1>${t('adl.title')}</h1><p class="muted">${t('adl.sub')}</p></div></div>
      <section class="card">
        <div class="form">
          <input id="adName" type="text" maxlength="40" placeholder="${t('add.name')}" value="${adu.name}" data-input="family.afield" data-field="name" data-enter="family.addAdult" aria-label="${t('add.name')}">
          <input id="adEmail" type="email" maxlength="120" placeholder="${t('add.email')}" value="${adu.email}" data-input="family.afield" data-field="email" data-enter="family.addAdult" aria-label="${t('add.email')}">
          <button class="btn" data-act="family.addAdult"${adu.busy ? h` disabled` : ''}>${adu.busy ? t('add.sending') : t('adl.send')}</button>
        </div>
        ${adu.msg ? h`<p class="good">${adu.msg}</p>` : ''}${adu.error ? h`<p class="err">${adu.error}</p>` : ''}
        <p class="muted small">${t('adl.note')}</p>
      </section>
      <section class="card"><h2>${t('adl.list')}</h2>${adults.length ? adults.map((a) => h`<div class="row-line"><span><strong>${a.name}</strong> <span class="muted small">${a.email}</span></span></div>`) : h`<p class="muted">${t('adl.none')}</p>`}</section>`;
  },
};

// Shown instead of the app when an account has no role yet.
export const noprofile = {
  id: 'noprofile', titleKey: 'nopro.title',
  view() {
    return h`<section class="card"><h1>${t('nopro.title')}</h1><p>${t('nopro.text')}</p></section>`;
  },
};

register('family', {
  tab(el) { ui.tab = el.dataset.tab; refresh(); },
  ffToggle(el) {
    const st = ffOf(el.dataset.sub);
    if (!st.flags) return;
    const f = st.flags[el.dataset.id] || (st.flags[el.dataset.id] = { web: true, app: true });
    f[el.dataset.where] = el.checked; st.msg = '';
  },
  async ffSave(el) {
    const sub = el.dataset.sub, st = ffOf(sub);
    if (st.busy || !st.flags) return;
    st.busy = true; st.err = ''; st.msg = ''; refresh();
    try { st.flags = (await api('PUT', '/api/parent/children/' + encodeURIComponent(sub) + '/flags', { flags: st.flags })).flags; st.msg = t('ff.saved'); }
    catch (e) { st.err = t('rep.saveErr'); }
    st.busy = false; refresh();
  },
  repPick() { const el = document.getElementById('repPick'); if (el) el.click(); },
  repTake() { const el = document.getElementById('repTake'); if (el) el.click(); },
  async repFiles(el) {
    const sub = el.dataset.sub, st = repOf(sub);
    const list = Array.from(el.files || []).slice(0, 5);
    el.value = '';
    if (!list.length || st.busy) return;
    st.err = ''; st.msg = '';
    const files = [];
    try {
      for (const f of list) {
        const isPdf = f.type === 'application/pdf' || /\.pdf$/i.test(f.name || '');
        if (isPdf) {
          if (f.size > MAX_UPLOAD_BYTES) { st.err = t('rep.tooBig'); refresh(); return; }
          files.push({ type: 'pdf', data: await readAsBase64(f) });
        } else {
          const url = await fileToJpeg(f, 2000, 0.85);
          files.push({ type: 'jpeg', data: url.split(',')[1] });
        }
      }
    } catch (e) { st.err = t('rep.fileErr'); refresh(); return; }
    if (files.reduce((a, f) => a + f.data.length * 0.75, 0) > MAX_UPLOAD_BYTES) { st.err = t('rep.tooBig'); refresh(); return; }
    st.busy = true; refresh();
    try {
      const res = await api('POST', repBase(sub) + '/read', { files });
      st.draft = res.draft; st.editingId = '';
    } catch (e) {
      st.err = e && e.status === 422 ? t('rep.noGrades') : e && e.status === 413 ? t('rep.tooBig') : t('rep.readErr');
    }
    st.busy = false; refresh();
  },
  repField(el) {
    const st = [...reps.values()].find((x) => x.draft);
    if (!st) return;
    const p = el.dataset.path.split('.');
    if (p[0] === 's') {
      const row = st.draft.subjects[+p[1]];
      if (!row) return;
      if (p[2] === 'grade') { const v = el.value.trim().replace(',', '.'); row.grade = v === '' ? null : Math.max(0, Math.min(10, Number(v))); }
      else row[p[2]] = el.value;
    } else st.draft[p[0]] = el.value;
    if (el.tagName === 'SELECT') refresh();
  },
  repAddRow() { const st = [...reps.values()].find((x) => x.draft); if (st) { st.draft.subjects.push({ subject: '', grade: null, gradeText: '', comment: '' }); refresh(); } },
  repDelRow(el) { const st = [...reps.values()].find((x) => x.draft); if (st) { st.draft.subjects.splice(+el.dataset.i, 1); refresh(); } },
  repDiscard() { reps.forEach((st) => { st.draft = null; st.editingId = ''; }); refresh(); },
  async repSave() {
    const entry = [...reps.entries()].find(([, x]) => x.draft);
    if (!entry) return;
    const [sub, st] = entry;
    const dr = st.draft;
    dr.subjects = dr.subjects.filter((x) => String(x.subject || '').trim());
    if (!dr.subjects.length) { st.err = t('rep.needSubject'); refresh(); return; }
    st.busy = true; st.err = ''; refresh();
    try {
      await api('PUT', repBase(sub) + '/' + (st.editingId || newId()), dr);
      st.draft = null; st.editingId = ''; st.msg = t('rep.saved');
      st.busy = false;
      await loadReports(sub, true);
    } catch (e) { st.busy = false; st.err = t('rep.saveErr'); }
    refresh();
  },
  repEdit(el) {
    const st = repOf(el.dataset.sub), r = (st.reports || []).find((x) => x.id === el.dataset.id);
    if (!r) return;
    st.draft = JSON.parse(JSON.stringify({ year: r.year, term: r.term, termLabel: r.termLabel, date: r.date, subjects: r.subjects, comment: r.comment }));
    st.editingId = r.id; st.msg = ''; refresh();
  },
  async repDel(el) {
    const sub = el.dataset.sub, st = repOf(sub);
    if (!confirm(t('rep.delConfirm'))) return;
    try { await api('DELETE', repBase(sub) + '/' + el.dataset.id); await loadReports(sub, true); } catch (e) { st.err = t('rep.saveErr'); refresh(); }
  },
  async repAdvice(el) {
    const sub = el.dataset.sub, st = repOf(sub);
    if (st.adviceBusy) return;
    st.adviceBusy = true; st.err = ''; refresh();
    try { const res = await api('POST', repBase(sub) + '/advice', { lang: getLang() }); st.advice = res.advice; } catch (e) { st.err = t('rep.adviceErr'); }
    st.adviceBusy = false; refresh();
  },
  retry(el) { load(el.dataset.sub, true); refresh(); },
  async reload() {
    try { await reloadMe(); } catch (e) { /* keep the list we have */ }
    children().forEach((k) => load(k.sub, true));
    refresh();
  },
  field(el) { ui[el.dataset.field] = el.value; },
  afield(el) { adu[el.dataset.field] = el.value; },
  async addAdult() {
    if (adu.busy) return;
    const name = adu.name.trim(), email = adu.email.trim();
    adu.msg = ''; adu.error = '';
    if (!name || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { adu.error = t('add.err400'); refresh(); return; }
    adu.busy = true; refresh();
    try {
      await api('POST', '/api/parent/adults', { name, email });
      adu.msg = t('adl.ok', { email: email.toLowerCase() });
      adu.name = ''; adu.email = '';
      await reloadMe();
    } catch (e) {
      adu.error = e && e.status === 409 ? t('add.err409') : e && e.status === 422 ? t('adl.err422', { n: MAX_ADULTS }) : e && e.status === 400 ? t('add.err400') : t('add.err');
    }
    adu.busy = false; refresh();
  },
  async add() {
    if (ui.busy) return;
    const name = ui.name.trim(), email = ui.email.trim();
    ui.msg = ''; ui.error = '';
    if (!name || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { ui.error = t('add.err400'); refresh(); return; }
    ui.busy = true; refresh();
    try {
      await api('POST', '/api/parent/children', { name, email });
      ui.msg = t('add.ok', { email: email.toLowerCase() });
      ui.name = ''; ui.email = '';
      await reloadMe();
    } catch (e) {
      ui.error = e && e.status === 409 ? t('add.err409') : e && e.status === 422 ? t('add.err422', { n: MAX_CHILDREN }) : e && e.status === 400 ? t('add.err400') : t('add.err');
    }
    ui.busy = false; refresh();
  },
});
