// Front-end tests for family accounts (change 0001): parent view, child notice, account without a role.
const { JSDOM } = require('jsdom');
const fs = require('fs');
const DIST = require('path').resolve(__dirname, '..', 'web-next', 'dist').replace(/\\/g, '/');
const appjs = fs.readFileSync(DIST + '/app.js', 'utf8');
const html = fs.readFileSync(DIST + '/index.html', 'utf8');
const pkg = require('../package.json');
const out = [];
const check = (n, c) => out.push((c ? 'PASS ' : 'FAIL ') + n);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const KID = 'aaaaaaaa-1111-2222-3333-44444444444a';
const today = new Date().toISOString().slice(0, 10);
const CHILD_DATA = {
  child: { sub: KID, name: 'Kid One', email: 'kid@example.com', lastSeen: Date.now() - 5 * 60000 },
  core: {
    profile: { name: 'Kid' }, settings: { level: '2eso', subjects: ['Maths'] },
    tasks: [
      { id: 't1', title: 'Fractions homework', subject: 'Maths', minutes: 30, importance: 'alta', due: '2000-01-01', done: false, goalId: '' },
      { id: 't2', title: 'Read chapter', subject: 'English', minutes: 20, importance: 'baja', due: '', done: true, goalId: '' },
    ],
    exams: [{ id: 'e1', subject: 'Maths', date: '2999-01-01', title: 'Unit 3' }], examWeeks: [], timetable: { '0-0': 'Maths' },
    goals: [{ id: 'g1', title: 'Pass Maths', due: '', steps: [{ id: 's1', title: 'Revise', done: true }] }],
    weeklyGoals: [{ id: 'w1', subject: 'Maths', minutes: 120, period: 'week' }],
    results: [{ id: 'r1', subject: 'Maths', kind: 'exam', title: 'Unit 1', date: '2026-10-01', score: 4, max: 10 }],
  },
  sessions: [{ id: 's1', date: today, minutes: 25, mode: 'timer', subject: 'Maths', title: 'Fractions', ts: Date.now() }],
  updatedAt: { core: 1, sessions: 1 },
};

function makeDom(role, opts = {}) {
  const calls = [];
  const dom = new JSDOM(html, { url: 'http://localhost/next/', runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window;
  w.__errors = [];
  w.addEventListener('error', (e) => w.__errors.push(e.message));
  w.scrollTo = () => {}; w.confirm = () => true; w.Element.prototype.scrollIntoView = function () {};
  const ok = (j) => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(j) });
  const bad = (s) => Promise.resolve({ ok: false, status: s, json: () => Promise.resolve({}) });
  w.fetch = (url, o) => {
    const method = (o && o.method) || 'GET';
    calls.push({ url, method });
    if (/config\.json$/.test(url)) return ok({ clientId: 'c', cognitoDomain: 'https://x', apiUrl: 'https://api', redirectUri: 'http://localhost/next/' });
    if (/\/api\/me$/.test(url)) {
      if (role === 'none') return bad(403);
      if (role === 'error') return bad(500);
      if (role === 'viewer') return ok({ role: 'parent', admin: false, name: 'Viewer', email: 'viewer@example.com', children: [{ sub: KID, name: 'Kid One', email: 'kid@example.com', lastSeen: 0 }] });
      if (role === 'parent') return ok({ role: 'parent', admin: true, adults: w.__adults || [], name: 'Parent', email: 'parent@example.com', children: w.__children || [{ sub: KID, name: 'Kid One', email: 'kid@example.com', lastSeen: Date.now() - 5 * 60000 }] });
      return ok({ role: 'child', name: 'Kid', email: 'kid@example.com', parents: [{ name: 'Parent', email: 'parent@example.com' }] });
    }
    if (/\/api\/parent\/children$/.test(url) && method === 'POST') {
      const b = JSON.parse(o.body);
      if (/dup/.test(b.email)) return bad(409);
      w.__children = [{ sub: KID, name: 'Kid One', email: 'kid@example.com', lastSeen: 0 }, { sub: 'bbbbbbbb-1111-2222-3333-44444444444a', name: b.name, email: b.email, lastSeen: 0 }];
      return ok({ child: { sub: 'bbbbbbbb-1111-2222-3333-44444444444a', name: b.name, email: b.email } });
    }
    if (/\/api\/parent\/adults$/.test(url) && method === 'POST') {
      const b = JSON.parse(o.body);
      if (/dup/.test(b.email)) return bad(409);
      w.__adults = [{ sub: 'cccccccc-1111-2222-3333-44444444444a', name: b.name, email: b.email }];
      return ok({ ok: true, adult: { name: b.name, email: b.email }, children: 1 });
    }
    if (/\/api\/ha\/token$/.test(url) && method === 'POST') return ok({ token: 'a'.repeat(64) });
    if (/\/api\/ha\/token$/.test(url) && method === 'DELETE') return ok({ ok: true });
    if (/\/api\/ha\/token$/.test(url) && method === 'GET') return ok({ hasToken: false });
    if (/\/events\/read$/.test(url) && method === 'POST') {
      w.__evReadBody = JSON.parse(o.body);
      return ok({ draft: { events: [{ title: 'Natación', date: '2026-10-15', time: '', note: '', series: 'srs001' }, { title: 'Natación', date: '2026-10-22', time: '', note: '', series: 'srs001' }] } });
    }
    if (/\/events$/.test(url) && method === 'POST') {
      const b = JSON.parse(o.body);
      w.__events = (w.__events || []).concat(b.events.map((e, i) => ({ ...e, id: 'ev' + Date.now() + i + Math.floor(Math.random() * 1e6) })));
      return ok({ ok: true });
    }
    if (/\/events\/[a-z0-9]+$/.test(url) && method === 'DELETE') { const id = url.split('/').pop(); w.__events = (w.__events || []).filter((e) => e.id !== id); return ok({ ok: true }); }
    if (/\/events$/.test(url)) return ok({ events: (w.__events || []).slice().sort((a, b) => a.date.localeCompare(b.date)) });
    if (/\/reports\/read$/.test(url) && method === 'POST') {
      w.__readBody = JSON.parse(o.body);
      return ok({ draft: { year: '2026-2027', term: '1', termLabel: '1ª Evaluación', date: '2026-12-18', comment: 'Buen trimestre',
        subjects: [{ subject: 'Mates', grade: 6, gradeText: '6', comment: 'Bien' }, { subject: 'Lengua', grade: 4, gradeText: 'IN', comment: 'Debe leer más' }] } });
    }
    if (/\/reports\/advice$/.test(url) && method === 'POST') {
      return ok({ advice: { summary: 'Lengua necesita apoyo.', strengths: ['Constancia en Mates'], focus: [{ subject: 'Lengua', why: 'Bajó a un 4', suggestion: 'Leer 20 minutos al día' }], createdAt: Date.now(), basedOn: (w.__reports || []).map((r) => r.id + ':' + r.updatedAt) } });
    }
    if (/\/reports\/[a-z0-9]+$/.test(url) && method === 'PUT') {
      const id = url.split('/').pop(), body = JSON.parse(o.body);
      w.__reports = (w.__reports || []).filter((r) => r.id !== id).concat([{ ...body, id, updatedAt: Date.now() }]).sort((a, b) => a.date.localeCompare(b.date));
      return ok({ ok: true });
    }
    if (/\/reports\/[a-z0-9]+$/.test(url) && method === 'DELETE') { const id = url.split('/').pop(); w.__reports = (w.__reports || []).filter((r) => r.id !== id); return ok({ ok: true }); }
    if (/\/reports$/.test(url)) return ok({ reports: w.__reports || [], advice: null });
    if (/\/api\/parent\/children\/[^/]+\/data$/.test(url)) return ok(CHILD_DATA);
    if (/\/api\/v2$/.test(url)) return ok({ sections: {} });
    if (/\/api\/data$/.test(url)) return ok({ data: null });
    if (/\/api\/v2\//.test(url)) return ok({ ok: true });
    return bad(404);
  };
  w.localStorage.setItem('sp2-auth', JSON.stringify({ idToken: 'a.' + Buffer.from(JSON.stringify({ email: 'x@example.com' })).toString('base64').replace(/=/g, '') + '.c', refreshToken: 'r', exp: Date.now() + 3600000 }));
  if (opts.setup) opts.setup(w);
  w.eval(appjs);
  return { w, calls };
}
const $ = (w, s) => w.document.querySelector(s);
const $$ = (w, s) => Array.from(w.document.querySelectorAll(s));
const click = (w, el) => el.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
const text = (w) => w.document.getElementById('view').textContent;
const go = async (w, hash) => { w.location.hash = hash; await sleep(60); };
const syncCalls = (calls) => calls.filter((c) => /\/api\/(v2|data)(\/|$)/.test(c.url));

(async () => {
  try {
    // ---------- parent ----------
    {
      const { w, calls } = makeDom('parent');
      await sleep(400);
      check('parent: nav has family, add-child, add-adult and integrations', $$(w, 'a.nav').length === 4);
      check('parent: lands on the family page', /Kid One/.test(text(w)) && /Familia/.test(text(w)));
      check('parent: no study data sync calls', syncCalls(calls).length === 0);
      const dataCalls = () => calls.filter((c) => /\/data$/.test(c.url) && /parent\/children/.test(c.url)).length;
      check('parent: child data loaded once', dataCalls() === 1);
      check('parent: overview shows the summary numbers', /25 min|0h 25|25m/.test(text(w)) || /Minutos/i.test(text(w)));
      check('parent: sidebar shows the version', $(w, '#appVersion') && $(w, '#appVersion').textContent === 'v' + pkg.version);
      check('parent: never says read-only is editable (no inputs on overview)', $$(w, '#view input').length === 0);

      await go(w, '#/family/' + KID);
      check('parent: child page renders summary', /Kid One/.test(text(w)) && $$(w, '[data-act="family.tab"]').length === 7);
      check('parent: child data still loaded once', dataCalls() === 1);
      for (const tab of ['study', 'tasks', 'grades', 'goals', 'summary']) {
        click(w, $(w, '[data-tab="' + tab + '"]'));
        await sleep(30);
        const tx = text(w);
        check('parent: tab ' + tab + ' renders cleanly', tx.trim().length > 20 && !/undefined|\[object|NaN/.test(tx));
      }
      click(w, $(w, '[data-tab="tasks"]')); await sleep(30);
      check('parent: tasks tab lists tasks and marks overdue', /Fractions homework/.test(text(w)) && /Atrasada/.test(text(w)));
      click(w, $(w, '[data-tab="grades"]')); await sleep(30);
      check('parent: grades tab shows the grade', /Unit 1/.test(text(w)));
      check('parent: no editing controls on the child page', $$(w, '#view input, #view textarea, #view select').length === 0);

      await go(w, '#/tasks');
      check('parent: student page falls back to family', /Familia/.test(text(w)) && !$(w, '#tkTitle'));
      await go(w, '#/family/not-a-child');
      check('parent: unknown child shows not-linked message', /no está vinculado/.test(text(w)));

      await go(w, '#/addchild');
      const nm = $(w, '#acName'), em = $(w, '#acEmail');
      nm.value = 'New Kid'; nm.dispatchEvent(new w.Event('input', { bubbles: true }));
      em.value = 'new@example.com'; em.dispatchEvent(new w.Event('input', { bubbles: true }));
      click(w, $(w, '[data-act="family.add"]'));
      await sleep(80);
      check('parent: add child success message and list updated', /new@example\.com/.test(text(w)) && /Cuenta creada/.test(text(w)) && /New Kid/.test(text(w)));
      const nm2 = $(w, '#acName'), em2 = $(w, '#acEmail');
      nm2.value = 'Dup'; nm2.dispatchEvent(new w.Event('input', { bubbles: true }));
      em2.value = 'dup@example.com'; em2.dispatchEvent(new w.Event('input', { bubbles: true }));
      click(w, $(w, '[data-act="family.add"]'));
      await sleep(80);
      check('parent: duplicate email shows a clear error', /ya tiene una cuenta/.test(text(w)));
      const nm3 = $(w, '#acName'); nm3.value = ''; nm3.dispatchEvent(new w.Event('input', { bubbles: true }));
      click(w, $(w, '[data-act="family.add"]'));
      await sleep(40);
      check('parent: empty name is rejected before calling the server', /nombre y un correo válido/.test(text(w)) && calls.filter((c) => c.method === 'POST').length === 2);
      await go(w, '#/addadult');
      check('parent: add-adult page renders with empty list', /Añadir otro adulto/.test(text(w)) && /Todavía no has añadido/.test(text(w)));
      const an = $(w, '#adName'), ae = $(w, '#adEmail');
      an.value = 'Ana'; an.dispatchEvent(new w.Event('input', { bubbles: true }));
      ae.value = 'ana@example.com'; ae.dispatchEvent(new w.Event('input', { bubbles: true }));
      click(w, $(w, '[data-act="family.addAdult"]'));
      await sleep(80);
      check('parent: add adult success message and listed', /Invitación enviada a ana@example\.com/.test(text(w)) && /Ana/.test(text(w)));
      const ae2 = $(w, '#adEmail'), an2 = $(w, '#adName');
      an2.value = 'Dup'; an2.dispatchEvent(new w.Event('input', { bubbles: true }));
      ae2.value = 'dup@example.com'; ae2.dispatchEvent(new w.Event('input', { bubbles: true }));
      click(w, $(w, '[data-act="family.addAdult"]'));
      await sleep(80);
      check('parent: duplicate adult email shows a clear error', /ya tiene una cuenta/.test(text(w)));

      // ----- school reports (change 0004) -----
      await go(w, '#/family/' + KID);
      click(w, $(w, '[data-tab="reports"]'));
      await sleep(80);
      check('reports: tab shows the upload card and the empty state', /Subir un boletín/.test(text(w)) && /Todavía no hay boletines/.test(text(w)));
      const pick = $(w, '#repPick');
      const pdf = new w.File([new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31])], 'boletin.pdf', { type: 'application/pdf' });
      Object.defineProperty(pick, 'files', { value: [pdf], configurable: true });
      pick.dispatchEvent(new w.Event('change', { bubbles: true }));
      await sleep(150);
      check('reports: the PDF is sent as a pdf in base64', w.__readBody && w.__readBody.files.length === 1 && w.__readBody.files[0].type === 'pdf' && w.__readBody.files[0].data === 'JVBERi0x');
      check('reports: the draft is shown for review and nothing is saved yet', /Revisa las notas/.test(text(w)) && $$(w, '.repedit tbody tr').length === 2 && !(w.__reports || []).length);
      const gradeInput = $(w, '[data-path="s.1.grade"]');
      gradeInput.value = '4,5'; gradeInput.dispatchEvent(new w.Event('input', { bubbles: true }));
      click(w, $(w, '[data-act="family.repAddRow"]')); await sleep(30);
      check('reports: a row can be added', $$(w, '.repedit tbody tr').length === 3);
      click(w, $(w, '[data-act="family.repSave"]'));
      await sleep(150);
      check('reports: saving stores the corrected grade and drops the empty row', (w.__reports || []).length === 1 && w.__reports[0].subjects.length === 2 && w.__reports[0].subjects[1].grade === 4.5);
      check('reports: after saving the evolution, attention and history are shown', /Boletín guardado/.test(text(w)) && /Evolución de las notas/.test(text(w)) && /Boletines guardados/.test(text(w)) && /Lengua/.test(text(w)));
      check('reports: the failing subject is listed under needs attention with the teacher comment', /Necesita atención|necesita/i.test(text(w)) && /Debe leer más/.test(text(w)));
      click(w, $(w, '[data-act="family.repAdvice"]'));
      await sleep(120);
      check('reports: suggestions show summary, strengths and focus', /Lengua necesita apoyo/.test(text(w)) && /Constancia en Mates/.test(text(w)) && /Leer 20 minutos al día/.test(text(w)));
      click(w, $(w, '[data-act="family.repEdit"]')); await sleep(40);
      check('reports: edit opens the saved report in the editor', /Editar boletín/.test(text(w)) && $(w, '[data-path="s.1.grade"]').value === '4.5');
      click(w, $(w, '[data-act="family.repDiscard"]')); await sleep(40);
      click(w, $(w, '[data-act="family.repDel"]')); await sleep(150);
      check('reports: delete removes the report', !(w.__reports || []).length && /Todavía no hay boletines/.test(text(w)));
      check('reports: no script errors', w.__errors.length === 0);

      // ----- special days (change 0005) -----
      click(w, $(w, '[data-tab="events"]'));
      await sleep(80);
      check('events: tab shows the add form, the file reader and the empty list', /Días especiales/.test(text(w)) && /Desde una foto o un PDF/.test(text(w)) && /No hay días especiales próximos/.test(text(w)));
      const hint = $(w, '[data-act]') && $(w, '[data-input="events.hint"]');
      hint.value = '1ºA'; hint.dispatchEvent(new w.Event('input', { bubbles: true }));
      const evPick = $(w, '[data-change="events.files"]');
      Object.defineProperty(evPick, 'files', { value: [new w.File([new Uint8Array([0x25, 0x50, 0x44, 0x46])], 'natacion.pdf', { type: 'application/pdf' })], configurable: true });
      evPick.dispatchEvent(new w.Event('change', { bubbles: true }));
      await sleep(150);
      check('events: the schedule is sent with the group hint', w.__evReadBody && w.__evReadBody.hint === '1ºA' && w.__evReadBody.files[0].type === 'pdf');
      check('events: the dates are shown for review and nothing is saved yet', /Revisa las fechas/.test(text(w)) && $$(w, '[data-act="events.draftDel"]').length === 2 && !(w.__events || []).length);
      click(w, $(w, '[data-act="events.draftSave"]'));
      await sleep(200);
      check('events: saving stores both dates in one series', (w.__events || []).length === 2 && w.__events[0].series === w.__events[1].series && /Guardadas 2 fechas/.test(text(w)));
      const setIn = (sel, v) => { const x = $(w, sel); x.value = v; x.dispatchEvent(new w.Event('input', { bubbles: true })); };
      setIn('[data-input="events.formField"][data-f="title"]', 'Excursión');
      setIn('[data-input="events.formField"][data-f="date"]', '2099-05-01');
      click(w, $(w, '[data-act="events.addDate"]')); await sleep(30);
      setIn('[data-input="events.formField"][data-f="date"]', '2099-05-02');
      click(w, $(w, '[data-act="events.addManual"]')); await sleep(200);
      check('events: adding by hand saves every chosen date', (w.__events || []).filter((e) => e.title === 'Excursión').length === 2 && /Excursión/.test(text(w)));
      click(w, $(w, '[data-act="events.delGroup"]')); await sleep(200);
      check('events: delete all removes one whole series', (w.__events || []).length === 2);
      check('events: no script errors', w.__errors.length === 0);

      // ----- child view (read only) -----
      w.__events = [{ id: 'evas1', title: 'Natación', date: new Date().toISOString().slice(0, 10), time: '', note: '', series: 's9' }];
      const lsBefore = w.localStorage.getItem('study-planner-v2');
      const writesBefore = calls.filter((c) => c.method !== 'GET').length;
      const openAs = $(w, '#asOpen');
      check('child view: the child page has a "Ver como" button', openAs && /Ver como Kid One/.test(openAs.textContent) && openAs.getAttribute('href') === '#/as/' + KID + '/home');
      await go(w, openAs.getAttribute('href')); await sleep(150);
      check('child view: banner says it is read only and shows her name', /Viendo la app como Kid One · solo lectura/.test(text(w)) && !!$(w, '.asbar a[href="#/family/' + KID + '"]'));
      check('child view: the student menu is shown and stays inside the child view', $$(w, 'a.nav').length === 16 && $$(w, 'a.nav').every((a) => a.getAttribute('href').startsWith('#/as/' + KID + '/')));
      check('child view: home shows her special day', /Natación/.test(text(w)));
      await go(w, '#/as/' + KID + '/tasks'); await sleep(60);
      check('child view: her tasks are listed', /Fractions homework/.test(text(w)));
      check('child view: the add form is disabled, the search is not', $(w, '#tkTitle').disabled && $(w, '[data-act="tasks.add"]').disabled && !$(w, '#tkQ').disabled);
      check('child view: task links stay inside the child view', $$(w, '#view a[href*="/tasks/"]').every((a) => a.getAttribute('href').startsWith('#/as/' + KID + '/tasks/')));
      $(w, '[data-act="tasks.add"]').disabled = false; $(w, '#tkTitle').disabled = false;
      $(w, '#tkTitle').value = 'Sneaky'; click(w, $(w, '[data-act="tasks.add"]')); await sleep(40);
      check('child view: even a forced click cannot add a task', !/Sneaky/.test(text(w)));
      await go(w, '#/as/' + KID + '/notes'); await sleep(40);
      check('child view: notes are shown as private', /Privado/.test(text(w)) && /no se muestran a los padres/.test(text(w)));
      await go(w, '#/as/' + KID + '/calendar'); await sleep(80);
      check('child view: the calendar shows her special day but no edit panel', $$(w, '.chip-event').some((x) => /Natación/.test(x.textContent)) && !$(w, '[data-act="events.addManual"]'));
      check('child view: nothing was saved locally or sent to the server', w.localStorage.getItem('study-planner-v2') === lsBefore && calls.filter((c) => c.method !== 'GET').length === writesBefore && !calls.some((c) => /\/api\/(v2|data)(\/|$)/.test(c.url)));
      click(w, $(w, '.asbar a')); await go(w, '#/family/' + KID); await sleep(60);
      check('child view: Volver goes back to the family view with the parent menu', $$(w, 'a.nav').length === 4 && /Kid One/.test(text(w)) && !$(w, '.asbar'));
      check('child view: no script errors', w.__errors.length === 0);
      check('parent: still no study data sync calls', syncCalls(calls).length === 0);
      check('parent: no script errors', w.__errors.length === 0);
      if (w.__errors.length) console.log('parent errors:', w.__errors.join(' | '));
    }

    // ---------- added adult (parent who is not the family admin) ----------
    {
      const { w, calls } = makeDom('viewer');
      await sleep(400);
      check('viewer: nav has only the family page', $$(w, 'a.nav').length === 1 && /Kid One/.test(text(w)));
      check('viewer: no add-child button in the page', !$(w, 'a[href="#/addchild"]'));
      await go(w, '#/addchild');
      check('viewer: add-child route falls back to family', !$(w, '#acName') && /Familia/.test(text(w)));
      await go(w, '#/addadult');
      check('viewer: add-adult route falls back to family', !$(w, '#adName'));
      check('viewer: no study data sync and no POST', syncCalls(calls).length === 0 && !calls.some((c) => c.method === 'POST'));
      check('viewer: no script errors', w.__errors.length === 0);
    }

    // ---------- child ----------
    {
      const { w, calls } = makeDom('child', { setup: (x) => { x.__events = [{ id: 'evtoday1', title: 'Natación', date: today, time: '', note: '', series: 's1' }]; } });
      await sleep(400);
      check('child: student nav intact (16 links)', $$(w, 'a.nav').length === 16 && !/Familia/.test($(w, '#side').textContent));
      check('child: sync still happens', syncCalls(calls).some((c) => /\/api\/v2$/.test(c.url)));
      check('child: no parent routes called', !calls.some((c) => /\/api\/parent/.test(c.url)));
      check('child: home shows today\'s special day', /Natación/.test($(w, '#view').textContent) && calls.some((c) => /\/api\/events$/.test(c.url)));
      check('child: notice shows who can see her progress', $(w, '.notice') && /Parent/.test($(w, '.notice').textContent) && /no pueden ver/i.test($(w, '.notice').textContent));
      click(w, $(w, '[data-act="home.dismissNotice"]'));
      await sleep(30);
      check('child: notice can be dismissed', !$(w, '.notice') && w.localStorage.getItem('sp2-notice') === 'parent@example.com');
      await go(w, '#/design');
      check('child: design page has the who-can-see card', /Quién puede ver mi progreso/.test(text(w)));
      await go(w, '#/calendar');
      check('child: calendar shows the special day and the shared panel without saying who added it', $$(w, '.chip-event').some((x) => /Natación/.test(x.textContent)) && /Días especiales/.test(text(w)) && !/padre|parent/i.test($(w, '.evgroup') ? $(w, '.evgroup').textContent : ''));
      click(w, $(w, '[data-act="events.del"]')); await sleep(150);
      check('child: she can delete an event (also ones a parent added)', !(w.__events || []).length);
      await go(w, '#/home');
      check('child: notice stays dismissed', !$(w, '.notice'));
      await go(w, '#/family');
      check('child: cannot open the family page', !/Cómo van tus hijos/.test(text(w)));
      check('child: sidebar shows the version', $(w, '#appVersion') && $(w, '#appVersion').textContent === 'v' + pkg.version);
      check('child: no script errors', w.__errors.length === 0);
      if (w.__errors.length) console.log('child errors:', w.__errors.join(' | '));
    }

    // ---------- no profile ----------
    {
      const { w, calls } = makeDom('none');
      await sleep(400);
      check('none: notice shown', /Cuenta sin configurar/.test(text(w)));
      check('none: no nav links', $$(w, 'a.nav').length === 0);
      check('none: no sync calls', syncCalls(calls).length === 0);
      check('none: no script errors', w.__errors.length === 0);
      if (w.__errors.length) console.log('none errors:', w.__errors.join(' | '));
    }

    // ---------- /api/me fails: the student app keeps working ----------
    {
      const { w, calls } = makeDom('error');
      await sleep(400);
      check('me 500: student app still shown', $$(w, 'a.nav').length === 16);
      check('me 500: sync still happens', syncCalls(calls).some((c) => /\/api\/v2$/.test(c.url)));
      check('me 500: no script errors', w.__errors.length === 0);
    }
    // ---------- integrations page ----------
    {
      const { w } = makeDom('child');
      await sleep(400);
      check('child: no Integrations entry in the menu', !$(w, 'a.nav[href="#/integrations"]'));
      await go(w, '#/integrations');
      check('child: the integrations address falls back to the student app', !$(w, '#ha-gen') && !/Home Assistant/.test(text(w)));
      check('child: no script errors after trying the integrations address', w.__errors.length === 0);
    }
    {
      const { w } = makeDom('parent');
      await sleep(400);
      await go(w, '#/integrations');
      check('parent: integrations page renders', /Integr/.test(text(w)) || /Home Assistant/.test(text(w)));
      check('parent: no script errors on integrations page', w.__errors.length === 0);
    }

  } catch (e) { console.log('EXCEPTION', e && e.stack || e); }
  console.log(out.join('\n'));
  const fails = out.filter((l) => l.startsWith('FAIL')).length;
  console.log(fails ? fails + ' failed' : 'all family tests PASS');
  process.exit(fails ? 1 : 0);
})();
