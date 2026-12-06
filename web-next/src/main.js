import { state, load, flags, save } from './store.js';
import { setLang, t, getLang } from './i18n.js';
import { applyDesign } from './theme.js';
import { ACTIONS, register, setRefresh } from './actions.js';
import { h, byId } from './util.js';
import { net, startCloud, signOut } from './api.js';
import { clock, initClock, setHooks, formatClock, audio } from './clock.js';
import { resetExam } from './exam.js';
import { home } from './pages/home.js';
import { calendar } from './pages/calendar.js';
import { examweeks } from './pages/examweeks.js';
import { plan } from './pages/plan.js';
import { tasks } from './pages/tasks.js';
import { tutor } from './pages/tutor.js';
import { cards } from './pages/cards.js';
import { notes } from './pages/notes.js';
import { goals } from './pages/goals.js';
import { streaks } from './pages/streaks.js';
import { stats } from './pages/stats.js';
import { timer, paintClock } from './pages/timerpage.js';
import { timetable } from './pages/timetable.js';
import { history } from './pages/history.js';
import { design } from './pages/design.js';
import { results } from './pages/results.js';
import { icon } from './icons.js';
import { renderDock } from './music.js';
import { family, addchild, addadult, noprofile } from './pages/family.js';
import { integrations } from './pages/integrations.js';
import { viewAs, parseAs, asHref, enterAs, leaveAs, VIEW_ONLY_ACTIONS, PRIVATE_PAGES } from './viewas.js';
import { feature, IN_APP } from './features.js';

const VERSION = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev';
const STUDENT_PAGES = [home, calendar, examweeks, plan, tasks, results, tutor, cards, notes, goals, streaks, stats, timer, timetable, history, design];
const PARENT_PAGES = [family, addchild, addadult, integrations];
const VIEWER_PAGES = [family]; // an adult added by the family admin only looks
// Who is signed in decides which pages exist: students get the study app, parents the family view,
// and an account that has no role yet gets only a notice.
// Pages a parent switched off (for the web or for the Android app) are left out; home is always there.
const studentPages = () => STUDENT_PAGES.filter((p) => p.id === 'home' || feature(p.id));
const pages = () => (net.role === 'parent' ? (net.me && net.me.admin === false ? VIEWER_PAGES : PARENT_PAGES) : net.role === 'none' ? [noprofile] : studentPages());

function route() {
  const as = net.role === 'parent' ? parseAs(location.hash) : null;
  if (as) { // child view: the student pages, for one linked child, read only
    const found = STUDENT_PAGES.find((p) => p.id === as.page);
    return { page: found || STUDENT_PAGES[0], arg: found ? as.arg : '', as };
  }
  const list = pages();
  const parts = location.hash.replace(/^#\/?/, '').split('/');
  const found = list.find((p) => p.id === parts[0]);
  const page = found || list[0];
  return { page, arg: found && parts[1] ? decodeURIComponent(parts[1]) : '' };
}

// In the child view nothing can be changed: only actions that change what is shown run.
const inChildView = () => net.role === 'parent' && !!parseAs(location.hash);
const allowed = (name) => !inChildView() || VIEW_ONLY_ACTIONS.has(name);

function childViewBody(page, arg, as) {
  if (viewAs.sub !== as.sub) leaveAs();
  if (!viewAs.ready && !viewAs.loading && !viewAs.error) enterAs(as.sub, () => render());
  const back = '#/family/' + encodeURIComponent(as.sub);
  const bar = h`<div class="asbar">👁 ${viewAs.name ? t('as.bar', { name: viewAs.name }) : t('as.barAnon')} <a class="btn small" href="${back}">${t('as.back')}</a></div>`;
  if (viewAs.error) return h`${bar}<section class="card"><p class="err">${t('as.error')}</p><a class="btn" href="${back}">${t('as.back')}</a></section>`;
  if (!viewAs.ready) return h`${bar}<p class="muted">${t('fam.loading')}</p>`;
  if (PRIVATE_PAGES.has(page.id)) return h`${bar}<section class="card"><h2>🔒 ${t('as.private')}</h2><p class="muted">${t('as.privateText')}</p></section>`;
  return h`${bar}${page.view(arg)}`;
}

// After drawing the child view: links stay inside it, and every control that would change data is disabled.
function lockChildView(as) {
  const view = byId('view');
  view.querySelectorAll('a[href^="#/"]').forEach((a) => {
    const href = a.getAttribute('href');
    if (!/^#\/(as|family)\//.test(href)) a.setAttribute('href', asHref(as.sub, href.slice(2)));
  });
  view.querySelectorAll('input, select, textarea, button').forEach((el) => {
    const name = el.dataset.act || el.dataset.change || el.dataset.input || el.dataset.enter || '';
    if (!VIEW_ONLY_ACTIONS.has(name) && !el.closest('.asbar')) el.disabled = true;
  });
  view.querySelectorAll('[role="button"][data-act]').forEach((el) => { if (!VIEW_ONLY_ACTIONS.has(el.dataset.act)) el.removeAttribute('tabindex'); });
}

let lastKey = '';
function render() {
  const { page, arg, as } = route();
  const key = (as ? 'as:' + as.sub + ':' : '') + page.id + '/' + arg;
  const changed = key !== lastKey;
  lastKey = key;
  if (as) {
    byId('view').innerHTML = childViewBody(page, arg, as).s;
    document.body.classList.add('asview');
    lockChildView(as);
  } else {
    if (viewAs.sub) leaveAs(); // back to the parent's own (empty) state
    document.body.classList.remove('asview');
    byId('view').innerHTML = page.view(arg).s;
    if (page.mount) page.mount(arg);
  }
  renderSide();
  updateMini();
  if (changed) window.scrollTo(0, 0);
}

function refresh() {
  const a = document.activeElement;
  const id = a && a.id, start = a && a.selectionStart, end = a && a.selectionEnd;
  const y = window.scrollY;
  render();
  if (id) {
    const el = byId(id);
    if (el && el !== document.activeElement) {
      el.focus();
      try { if (start != null && el.setSelectionRange) el.setSelectionRange(start, end); } catch (e) { /* not a text field */ }
    }
  }
  window.scrollTo(0, y);
}

function userName() {
  if (inChildView() && viewAs.ready) return viewAs.name || state.profile.name || t('student');
  if (net.role === 'parent' && net.me && net.me.name) return net.me.name;
  return state.profile.name || (net.email ? net.email.split('@')[0] : t('student'));
}

function renderSide() {
  const r = route(), cur = r.page.id;
  const navPages = r.as ? STUDENT_PAGES : net.role === 'none' ? [] : pages();
  const href = (p) => (r.as ? asHref(r.as.sub, p.id) : '#/' + p.id);
  byId('side').innerHTML = h`
    <div class="brand"><span class="logo">📚</span><div><strong>${t('appName')}</strong><div class="muted small">${t('appSub')}</div></div></div>
    <nav>${navPages.map((p) => h`<a class="nav${p.id === cur ? ' on' : ''}" href="${href(p)}">${icon(p.id)}<span>${t(p.titleKey)}</span></a>`)}</nav>
    <div class="side-foot">
      <div class="seg"><button class="chip${getLang() === 'es' ? ' on' : ''}" data-act="app.lang" data-lang="es">ES</button><button class="chip${getLang() === 'en' ? ' on' : ''}" data-act="app.lang" data-lang="en">EN</button></div>
      <div class="who"><span class="avatar">${userName().charAt(0).toUpperCase()}</span><span class="small">${userName()}</span></div>
      ${net.cloud ? h`<button class="link" data-act="app.signOut">${t('signOut')}</button>` : h`<span class="muted small">${t('localMode')}</span>`}
      <span class="muted small" id="appVersion">v${VERSION}</span>
    </div>`.s;
}

function renderBanner() {
  const msgs = [];
  if (flags.loadError) msgs.push(t('errLoad'));
  if (flags.storageError) msgs.push(t('errSave'));
  if (net.syncError === 'size') msgs.push(t('errSyncSize'));
  else if (net.syncError) msgs.push(t('errSync'));
  byId('banner').innerHTML = msgs.map((m) => h`<div class="banner">${m}</div>`.s).join('');
}

function updateMini() {
  const el = byId('miniTimer');
  const show = (clock.running || clock.acc > 0 || clock.preview) && route().page.id !== 'timer';
  el.hidden = !show;
  if (show) el.innerHTML = h`<a href="#/timer">⏱️ ${formatClock(clock.seconds)}${clock.running ? '' : ' ⏸'}</a>`.s;
}

register('app', {
  lang(el) { state.lang = el.dataset.lang; setLang(state.lang); save('lang'); refresh(); },
  signOut() { signOut(); },
  menu() { document.body.classList.toggle('menu-open'); },
});

function boot() {
  if (IN_APP) document.body.classList.add('inapp');
  load();
  setLang(state.lang);
  applyDesign(state.design);
  if (window.matchMedia) {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    if (mq.addEventListener) mq.addEventListener('change', () => applyDesign(state.design));
  }
  initClock();
  setHooks({
    tick() {
      paintClock(); updateMini();
      document.title = clock.running ? formatClock(clock.seconds) + ' · ' + t('appName') : t('appName');
    },
    done(kind) { if (kind !== 'break' || route().page.id === 'timer') refresh(); },
  });
  setRefresh(refresh);
  document.title = t('appName');

  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act]');
    if (!el || el.disabled || !allowed(el.dataset.act)) return;
    const fn = ACTIONS[el.dataset.act];
    if (fn) fn(el, e);
  });
  document.addEventListener('change', (e) => {
    const el = e.target.closest('[data-change]');
    const fn = el && allowed(el.dataset.change) && ACTIONS[el.dataset.change];
    if (fn) fn(el, e);
  });
  document.addEventListener('input', (e) => {
    const el = e.target.closest('[data-input]');
    const fn = el && allowed(el.dataset.input) && ACTIONS[el.dataset.input];
    if (fn) fn(el, e);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.tagName !== 'TEXTAREA') {
      const el = e.target.closest('[data-enter]');
      const fn = el && allowed(el.dataset.enter) && ACTIONS[el.dataset.enter];
      if (fn) { e.preventDefault(); fn(el, e); return; }
    }
    if ((e.key === 'Enter' || e.key === ' ') && e.target.getAttribute && e.target.getAttribute('role') === 'button' && e.target.dataset.act) {
      e.preventDefault();
      const fn = allowed(e.target.dataset.act) && ACTIONS[e.target.dataset.act];
      if (fn) fn(e.target, e);
    }
  });
  byId('menuBtn').addEventListener('click', () => document.body.classList.toggle('menu-open'));
  byId('scrim').addEventListener('click', () => document.body.classList.remove('menu-open'));
  window.addEventListener('hashchange', () => { document.body.classList.remove('menu-open'); resetExam(); render(); });

  net.onChange = () => { renderBanner(); renderSide(); };
  render();
  renderDock();
  renderBanner();
  startCloud().then((changed) => {
    if (changed) { setLang(state.lang); applyDesign(state.design); if (!clock.running && clock.acc === 0) initClock(); audio(); }
    renderBanner();
    refresh();
  });
}

boot();
