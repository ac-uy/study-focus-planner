// Special days (swimming, excursions, ...): dated events shared by the student and her parents.
// One panel used in two places: the student's Calendar (key 'me') and the parent's child page (key = child sub).
import { h, todayKey, isDateKey } from '../util.js';
import { t, fmtDate } from '../i18n.js';
import { register, refresh } from '../actions.js';
import { api } from '../api.js';
import { fileToJpeg } from '../image.js';

const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
const panels = new Map(); // key -> state
const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(9)), (b) => 'abcdefghijklmnopqrstuvwxyz0123456789'[b % 36]).join('');

function st(key) {
  if (!panels.has(key)) panels.set(key, { base: '', list: null, loading: false, err: '', msg: '', busy: false, draft: null, hint: '', title: '', form: { title: '', time: '', note: '', date: '', dates: [] } });
  return panels.get(key);
}

export function eventsFor(key) { const s = panels.get(key); return (s && s.list) || []; }

export async function loadEvents(key, base, force) {
  const s = st(key);
  s.base = base;
  if (s.loading || ((s.list || s.err) && !force)) return; // after an error, wait for an explicit retry instead of looping
  s.loading = true;
  try { s.list = (await api('GET', base)).events || []; s.err = ''; } catch (e) { s.err = t('ev.loadErr'); }
  s.loading = false;
  refresh();
}

function readAsBase64(file) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result).split(',')[1] || '');
    fr.onerror = () => reject(new Error('read'));
    fr.readAsDataURL(file);
  });
}

function draftCard(key, s) {
  const inp = (i, f, v, attrs) => h`<input data-input="events.draftField" data-key="${key}" data-i="${i}" data-f="${f}" value="${v || ''}" ${attrs || ''}>`;
  return h`<section class="card"><h2>${t('ev.checkTitle')}</h2><p class="muted small">${t('ev.checkSub')}</p>
    <div class="tablewrap"><table class="repedit"><thead><tr><th>${t('ev.what')}</th><th>${t('date')}</th><th>${t('ev.time')}</th><th>${t('ev.note')}</th><th></th></tr></thead>
    <tbody>${s.draft.map((e, i) => h`<tr><td>${inp(i, 'title', e.title, 'type="text" maxlength="80"')}</td><td>${inp(i, 'date', e.date, 'type="date"')}</td>
      <td>${inp(i, 'time', e.time, 'type="time" class="num"')}</td><td>${inp(i, 'note', e.note, 'type="text" maxlength="300"')}</td>
      <td><button class="link" data-act="events.draftDel" data-key="${key}" data-i="${i}" aria-label="${t('delete')}">✕</button></td></tr>`)}</tbody></table></div>
    <div class="form"><button class="btn" data-act="events.draftSave" data-key="${key}"${s.busy ? h` disabled` : ''}>${s.busy ? t('rep.saving') : t('ev.saveN', { n: s.draft.length })}</button>
      <button class="btn ghost" data-act="events.draftDiscard" data-key="${key}">${t('rep.discard')}</button></div></section>`;
}

// Upcoming events grouped by series (dates added together) or by title.
function upcomingCard(key, s) {
  const today = todayKey();
  const list = (s.list || []).filter((e) => e.date >= today);
  const past = (s.list || []).length - list.length;
  const groups = [];
  list.forEach((e) => {
    const k = e.series || 't:' + e.title;
    let g = groups.find((x) => x.k === k);
    if (!g) { g = { k, title: e.title, items: [] }; groups.push(g); }
    g.items.push(e);
  });
  return h`<section class="card"><h2>${t('ev.upcoming')}</h2>
    ${groups.length ? groups.map((g) => h`<div class="evgroup"><div class="row-line"><strong>${g.title}</strong>
        ${g.items.length > 1 ? h`<button class="link" data-act="events.delGroup" data-key="${key}" data-ids="${g.items.map((e) => e.id).join(',')}">${t('ev.deleteAll', { n: g.items.length })}</button>` : ''}</div>
      <div class="evdates">${g.items.map((e) => h`<span class="chip evchip${e.date === today ? ' on' : ''}" title="${e.note || ''}">${fmtDate(e.date)}${e.time ? ' ' + e.time : ''}${e.note ? ' · ' + e.note : ''}
        <button class="link" data-act="events.del" data-key="${key}" data-id="${e.id}" aria-label="${t('delete')}">✕</button></span>`)}</div></div>`)
      : h`<p class="muted">${t('ev.none')}</p>`}
    ${past ? h`<p class="muted small">${t('ev.past', { n: past })}</p>` : ''}</section>`;
}

export function eventsPanel(key, base) {
  const s = st(key);
  s.base = base;
  if (!s.list && !s.loading && !s.err) loadEvents(key, base);
  const f = s.form;
  return h`<section class="card"><h2>${t('ev.title')}</h2><p class="muted small">${t('ev.sub')}</p>
      <div class="form">
        <input type="text" maxlength="80" placeholder="${t('ev.whatPh')}" value="${f.title}" data-input="events.formField" data-key="${key}" data-f="title" aria-label="${t('ev.what')}">
        <input type="date" value="${f.date}" data-input="events.formField" data-key="${key}" data-f="date" aria-label="${t('date')}">
        <button class="btn ghost" data-act="events.addDate" data-key="${key}">+ ${t('ev.addDate')}</button>
        <input type="time" value="${f.time}" data-input="events.formField" data-key="${key}" data-f="time" aria-label="${t('ev.time')}">
        <input type="text" maxlength="300" placeholder="${t('ev.notePh')}" value="${f.note}" data-input="events.formField" data-key="${key}" data-f="note" aria-label="${t('ev.note')}">
        <button class="btn" data-act="events.addManual" data-key="${key}"${s.busy ? h` disabled` : ''}>${t('add')}</button>
      </div>
      ${f.dates.length ? h`<div class="evdates">${f.dates.map((d) => h`<span class="chip">${fmtDate(d)} <button class="link" data-act="events.dropDate" data-key="${key}" data-date="${d}" aria-label="${t('delete')}">✕</button></span>`)}</div>` : ''}
      <h3>${t('ev.fromFile')}</h3><p class="muted small">${t('ev.fromFileSub')}</p>
      <div class="form">
        <input type="text" maxlength="120" placeholder="${t('ev.hintPh')}" value="${s.hint}" data-input="events.hint" data-key="${key}" aria-label="${t('ev.hintPh')}">
        <input type="text" maxlength="80" placeholder="${t('ev.titlePh')}" value="${s.title}" data-input="events.title" data-key="${key}" aria-label="${t('ev.titlePh')}">
        <button class="btn" data-act="events.pick" data-key="${key}"${s.busy ? h` disabled` : ''}>${s.busy && !s.draft ? t('ev.reading') : t('rep.upload')}</button>
        <button class="btn ghost" data-act="events.take" data-key="${key}"${s.busy ? h` disabled` : ''}>${t('takePhoto')}</button>
      </div>
      <input type="file" id="evPick-${key}" accept="application/pdf,image/*" multiple hidden data-change="events.files" data-key="${key}">
      <input type="file" id="evTake-${key}" accept="image/*" capture="environment" hidden data-change="events.files" data-key="${key}">
      ${s.msg ? h`<p class="good">${s.msg}</p>` : ''}${s.err ? h`<p class="err">${s.err}</p>` : ''}
    </section>
    ${s.draft ? draftCard(key, s) : ''}
    ${s.list ? upcomingCard(key, s) : h`<p class="muted">${s.loading ? t('fam.loading') : ''}</p>`}`;
}

async function saveMany(s, events) {
  s.busy = true; s.err = ''; s.msg = ''; refresh();
  try {
    for (let i = 0; i < events.length; i += 100) await api('POST', s.base, { events: events.slice(i, i + 100) });
    s.msg = t('ev.saved', { n: events.length });
    s.busy = false;
    await loadEvents([...panels.entries()].find(([, v]) => v === s)[0], s.base, true);
    return true;
  } catch (e) { s.busy = false; s.err = t('rep.saveErr'); refresh(); return false; }
}

register('events', {
  formField(el) { st(el.dataset.key).form[el.dataset.f] = el.value; },
  hint(el) { st(el.dataset.key).hint = el.value; },
  title(el) { st(el.dataset.key).title = el.value; },
  addDate(el) {
    const s = st(el.dataset.key), d = s.form.date;
    if (isDateKey(d) && !s.form.dates.includes(d)) { s.form.dates.push(d); s.form.dates.sort(); }
    s.form.date = ''; refresh();
  },
  dropDate(el) { const s = st(el.dataset.key); s.form.dates = s.form.dates.filter((d) => d !== el.dataset.date); refresh(); },
  async addManual(el) {
    const s = st(el.dataset.key), f = s.form;
    const dates = f.dates.slice();
    if (isDateKey(f.date) && !dates.includes(f.date)) dates.push(f.date);
    if (!f.title.trim() || !dates.length) { s.err = t('ev.needWhat'); s.msg = ''; refresh(); return; }
    const series = newId();
    const ok = await saveMany(s, dates.map((date) => ({ title: f.title.trim(), date, time: f.time, note: f.note.trim(), series })));
    if (ok) { s.form = { title: '', time: '', note: '', date: '', dates: [] }; refresh(); }
  },
  pick(el) { const x = document.getElementById('evPick-' + el.dataset.key); if (x) x.click(); },
  take(el) { const x = document.getElementById('evTake-' + el.dataset.key); if (x) x.click(); },
  async files(el) {
    const s = st(el.dataset.key);
    const list = Array.from(el.files || []).slice(0, 5);
    el.value = '';
    if (!list.length || s.busy) return;
    s.err = ''; s.msg = '';
    const files = [];
    try {
      for (const f of list) {
        if (f.type === 'application/pdf' || /\.pdf$/i.test(f.name || '')) {
          if (f.size > MAX_UPLOAD_BYTES) { s.err = t('rep.tooBig'); refresh(); return; }
          files.push({ type: 'pdf', data: await readAsBase64(f) });
        } else files.push({ type: 'jpeg', data: (await fileToJpeg(f, 2000, 0.85)).split(',')[1] });
      }
    } catch (e) { s.err = t('rep.fileErr'); refresh(); return; }
    if (files.reduce((a, f) => a + f.data.length * 0.75, 0) > MAX_UPLOAD_BYTES) { s.err = t('rep.tooBig'); refresh(); return; }
    s.busy = true; refresh();
    try {
      const res = await api('POST', s.base + '/read', { files, hint: s.hint.trim(), title: s.title.trim() });
      s.draft = res.draft.events;
    } catch (e) { s.err = e && e.status === 422 ? t('ev.noDates') : e && e.status === 413 ? t('rep.tooBig') : t('ev.readErr'); }
    s.busy = false; refresh();
  },
  draftField(el) { const s = st(el.dataset.key), row = s.draft && s.draft[+el.dataset.i]; if (row) row[el.dataset.f] = el.value; },
  draftDel(el) { const s = st(el.dataset.key); s.draft.splice(+el.dataset.i, 1); if (!s.draft.length) s.draft = null; refresh(); },
  draftDiscard(el) { st(el.dataset.key).draft = null; refresh(); },
  async draftSave(el) {
    const s = st(el.dataset.key);
    const rows = (s.draft || []).filter((e) => String(e.title || '').trim() && isDateKey(e.date));
    if (!rows.length) { s.err = t('ev.needWhat'); refresh(); return; }
    const series = newId();
    if (await saveMany(s, rows.map((e) => ({ title: e.title.trim(), date: e.date, time: e.time || '', note: (e.note || '').trim(), series: e.series || series })))) { s.draft = null; refresh(); }
  },
  async del(el) {
    const s = st(el.dataset.key);
    try { await api('DELETE', s.base + '/' + el.dataset.id); await loadEvents(el.dataset.key, s.base, true); } catch (e) { s.err = t('rep.saveErr'); refresh(); }
  },
  async delGroup(el) {
    const s = st(el.dataset.key), ids = el.dataset.ids.split(',');
    if (!confirm(t('ev.deleteAllConfirm', { n: ids.length }))) return;
    try { for (const id of ids) await api('DELETE', s.base + '/' + id); } catch (e) { s.err = t('rep.saveErr'); }
    await loadEvents(el.dataset.key, s.base, true);
  },
});
