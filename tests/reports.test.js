// School reports (change 0004): who may read and write them, how a file is read, validation and advice.
// In-memory fake of DynamoDB and a fake Bedrock that records what it was sent.
const path = require('path');
const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const { BedrockRuntimeClient } = require('@aws-sdk/client-bedrock-runtime');
process.env.TABLE_NAME = 't'; process.env.MODEL_ID = 'text-model'; process.env.REVIEW_MODEL_ID = 'vision-model'; process.env.USER_POOL_ID = 'pool-1';

const out = [];
const check = (n, c) => out.push((c ? 'PASS ' : 'FAIL ') + n);

// ----- fake DynamoDB -----
const store = new Map();
const key = (pk, sk) => pk + '|' + sk;
DynamoDBClient.prototype.send = async function (cmd) {
  const i = cmd.input, kind = cmd.constructor.name;
  if (kind === 'GetItemCommand') { const it = store.get(key(i.Key.pk.S, i.Key.sk.S)); return it ? { Item: it } : {}; }
  if (kind === 'PutItemCommand') { store.set(key(i.Item.pk.S, i.Item.sk.S), i.Item); return {}; }
  if (kind === 'DeleteItemCommand') { store.delete(key(i.Key.pk.S, i.Key.sk.S)); return {}; }
  if (kind === 'QueryCommand') {
    const pk = i.ExpressionAttributeValues[':pk'].S, p = i.ExpressionAttributeValues[':p'].S;
    return { Items: [...store.values()].filter((it) => it.pk.S === pk && it.sk.S.startsWith(p)) };
  }
  if (kind === 'UpdateItemCommand') return {};
  throw new Error('unexpected command ' + kind);
};

// ----- fake Bedrock -----
const bedrockCalls = [];
let bedrockReply = '{}';
BedrockRuntimeClient.prototype.send = async function (cmd) {
  bedrockCalls.push(cmd.input);
  return { output: { message: { content: [{ text: bedrockReply }] } } };
};

const { handler } = require(path.resolve(__dirname, '..', 'lambda', 'api', 'index.js'));

// ----- seed: parent P linked to child C, parent Q not linked, child C -----
const uuid = (n) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const P = uuid(1), C = uuid(2), Q = uuid(3);
const s = (v) => ({ S: v }), n = (v) => ({ N: String(v) });
const put = (pk, sk, extra) => store.set(key(pk, sk), Object.assign({ pk: s(pk), sk: s(sk) }, extra));
put('USER#' + P, 'PROFILE', { role: s('parent'), name: s('Pat'), email: s('pat@example.com') });
put('USER#' + Q, 'PROFILE', { role: s('parent'), name: s('Quinn'), email: s('quinn@example.com') });
put('USER#' + C, 'PROFILE', { role: s('child'), name: s('Cleo'), email: s('cleo@example.com') });
put('USER#' + P, 'CHILD#' + C, { name: s('Cleo'), email: s('cleo@example.com'), linkedAt: n(1) });
put('USER#' + C, 'PARENT#' + P, { name: s('Pat'), email: s('pat@example.com'), linkedAt: n(1) });
const today = new Date().toISOString().slice(0, 10);
put('USER#' + C, 'V2#core', { body: s(JSON.stringify({ exams: [{ id: 'e1', subject: 'Lengua', date: '2999-01-10', title: 'Tema 4' }], notes: 'SECRET' })), updatedAt: n(1) });
put('USER#' + C, 'V2#sessions', { body: s(JSON.stringify([{ id: 'x', date: today, minutes: 20, mode: 'timer', subject: 'Lengua', title: 't', ts: 1 }])), updatedAt: n(1) });

const call = async (sub, method, p, body) => {
  const ev = { rawPath: p, requestContext: { http: { method }, authorizer: sub ? { jwt: { claims: { sub } } } : undefined }, body: body === undefined ? undefined : JSON.stringify(body) };
  const r = await handler(ev);
  return { status: r.statusCode, body: r.body ? JSON.parse(r.body) : null };
};
const base = '/api/parent/children/' + C + '/reports';
const PDF = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(100, 32)]).toString('base64');
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(100, 1)]).toString('base64');
const MODEL_REPORT = JSON.stringify({
  year: '2026-2027', term: '1', termLabel: '1ª Evaluación', date: '2026-12-18',
  subjects: [
    { subject: 'Matemáticas', grade: 6.5, gradeText: '6,5', comment: 'Trabaja bien' },
    { subject: 'Lengua', grade: null, gradeText: 'IN', comment: 'Debe leer más' },
    { subject: 'Inglés', grade: '8,25', gradeText: '8,25', comment: '' },
    { subject: 'Música', grade: null, gradeText: 'Notable', comment: '' },
    { subject: '', grade: 5, gradeText: '5' },
  ],
  comment: 'Buen trimestre en general.',
});

(async () => {
  // ----- who may use the routes -----
  check('no token -> 401', (await call(null, 'GET', base)).status === 401);
  check('a child cannot list reports -> 403', (await call(C, 'GET', base)).status === 403);
  check('a child cannot upload a report -> 403', (await call(C, 'POST', base + '/read', { files: [{ type: 'pdf', data: PDF }] })).status === 403);
  check('an unlinked parent gets 404 on list', (await call(Q, 'GET', base)).status === 404);
  check('an unlinked parent gets 404 on read, and Bedrock is not called', (await call(Q, 'POST', base + '/read', { files: [{ type: 'pdf', data: PDF }] })).status === 404 && bedrockCalls.length === 0);
  check('an unlinked parent gets 404 on save', (await call(Q, 'PUT', base + '/abc123', { subjects: [{ subject: 'X', grade: 5 }] })).status === 404);
  check('a malformed child id -> 404', (await call(P, 'GET', '/api/parent/children/not-a-uuid/reports')).status === 404);
  let r = await call(P, 'GET', base);
  check('linked parent lists an empty set', r.status === 200 && r.body.reports.length === 0 && r.body.advice === null);

  // ----- reading a file -----
  check('no file -> 400', (await call(P, 'POST', base + '/read', { files: [] })).status === 400);
  check('a file that is not a PDF -> 400', (await call(P, 'POST', base + '/read', { files: [{ type: 'pdf', data: JPEG }] })).status === 400);
  check('an image that is not a JPEG -> 400', (await call(P, 'POST', base + '/read', { files: [{ type: 'jpeg', data: PDF }] })).status === 400);
  check('an unknown type -> 400', (await call(P, 'POST', base + '/read', { files: [{ type: 'docx', data: PDF }] })).status === 400);
  const big = Buffer.concat([Buffer.from('%PDF'), Buffer.alloc(4.6 * 1024 * 1024)]).toString('base64');
  check('a file over 4.5 MB -> 413', (await call(P, 'POST', base + '/read', { files: [{ type: 'pdf', data: big }] })).status === 413);
  check('none of the rejected files reached Bedrock', bedrockCalls.length === 0);

  bedrockReply = 'Here it is: ' + MODEL_REPORT;
  r = await call(P, 'POST', base + '/read', { files: [{ type: 'pdf', data: PDF }, { type: 'jpeg', data: JPEG }] });
  const sent = bedrockCalls[bedrockCalls.length - 1];
  check('reading returns a draft', r.status === 200 && r.body.draft && r.body.draft.subjects.length === 4);
  check('the vision model gets the PDF as a document and the photo as an image', sent.modelId === 'vision-model' && sent.messages[0].content[0].document.format === 'pdf' && sent.messages[0].content[1].image.format === 'jpeg');
  check('the prompt tells the model to leave out personal data', /Do NOT include any names/.test(sent.messages[0].content[2].text));
  const d = r.body.draft;
  check('numeric grades are kept, comma decimals are understood', d.subjects[0].grade === 6.5 && d.subjects[2].grade === 8.25);
  check('words are turned into numbers (IN -> 3, Notable -> 7.5)', d.subjects[1].grade === 3 && d.subjects[3].grade === 7.5);
  check('a row without a subject is dropped', !d.subjects.some((x) => !x.subject));
  check('term, year, date and comments come through', d.term === '1' && d.year === '2026-2027' && d.date === '2026-12-18' && d.comment === 'Buen trimestre en general.' && d.subjects[1].comment === 'Debe leer más');
  check('reading does not save anything', [...store.keys()].every((k) => !/REPORT#/.test(k)));

  bedrockReply = '{"subjects": []}';
  check('a document with no grades -> 422', (await call(P, 'POST', base + '/read', { files: [{ type: 'pdf', data: PDF }] })).status === 422);
  bedrockReply = 'not json at all';
  check('an answer that is not JSON -> 422', (await call(P, 'POST', base + '/read', { files: [{ type: 'pdf', data: PDF }] })).status === 422);

  // ----- saving, editing, deleting -----
  check('a bad report id -> 404', (await call(P, 'PUT', base + '/BAD ID', { subjects: [{ subject: 'X', grade: 5 }] })).status === 404);
  check('a report with no subjects -> 400', (await call(P, 'PUT', base + '/r00001', { subjects: [] })).status === 400);
  r = await call(P, 'PUT', base + '/r00001', { ...d, term: 'weird', grade: 'x', extra: 'IGNORED', subjects: d.subjects.concat([{ subject: 'Física', grade: 42, gradeText: '42' }]) });
  check('saving cleans the report (unknown term -> other, impossible grade -> null, unknown fields dropped)', r.status === 200 && r.body.report.term === 'other' && r.body.report.subjects[4].grade === null && !('extra' in r.body.report));
  await call(P, 'PUT', base + '/r00002', { year: '2026-2027', term: '2', date: '2027-03-20', subjects: [{ subject: 'Matemáticas', grade: 5 }, { subject: 'Lengua', grade: 4 }] });
  r = await call(P, 'GET', base);
  check('both reports are listed, oldest first, with who saved them', r.status === 200 && r.body.reports.length === 2 && r.body.reports[0].id === 'r00001' && r.body.reports[1].updatedBy === P);
  await call(P, 'PUT', base + '/r00002', { year: '2026-2027', term: '2', date: '2027-03-20', subjects: [{ subject: 'Matemáticas', grade: 5.5 }, { subject: 'Lengua', grade: 4 }] });
  r = await call(P, 'GET', base);
  check('saving the same id again edits it', r.body.reports.length === 2 && r.body.reports[1].subjects[0].grade === 5.5);
  check('the child still cannot read reports', (await call(C, 'GET', base)).status === 403);
  check('the child cannot write a report through the parent route', (await call(C, 'PUT', base + '/r00003', { subjects: [{ subject: 'X', grade: 10 }] })).status === 403);

  // ----- advice -----
  bedrockReply = JSON.stringify({ summary: 'Lengua baja.', strengths: ['Inglés'], focus: [{ subject: 'Lengua', why: 'Bajó de 3 a 4', suggestion: 'Leer 20 minutos al día' }, { subject: '' }] });
  r = await call(P, 'POST', base + '/advice', { lang: 'es' });
  const adv = bedrockCalls[bedrockCalls.length - 1];
  check('advice is returned and cleaned', r.status === 200 && r.body.advice.summary === 'Lengua baja.' && r.body.advice.focus.length === 1 && r.body.advice.strengths[0] === 'Inglés');
  check('advice uses the text model and the reports, study minutes and exams', adv.modelId === 'text-model' && /Matem/.test(adv.messages[0].content[0].text) && /"Lengua":20/.test(adv.messages[0].content[0].text) && /2999-01-10/.test(adv.messages[0].content[0].text));
  check('advice never sees the child\'s notes', !/SECRET/.test(adv.messages[0].content[0].text));
  r = await call(P, 'GET', base);
  check('the last advice is stored and listed with the reports', r.body.advice && r.body.advice.summary === 'Lengua baja.' && r.body.advice.basedOn.length === 2);
  check('an unlinked parent cannot ask for advice', (await call(Q, 'POST', base + '/advice', {})).status === 404);

  check('delete removes a report', (await call(P, 'DELETE', base + '/r00002')).status === 200 && (await call(P, 'GET', base)).body.reports.length === 1);
  check('an unlinked parent cannot delete', (await call(Q, 'DELETE', base + '/r00001')).status === 404 && store.has(key('USER#' + C, 'REPORT#r00001')));
  await call(P, 'DELETE', base + '/r00001');
  check('advice with no reports -> 422', (await call(P, 'POST', base + '/advice', {})).status === 422);

  console.log(out.join('\n'));
  const fails = out.filter((l) => l.startsWith('FAIL')).length;
  console.log(fails ? fails + ' failed' : 'all report tests PASS');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log(out.join('\n')); console.log('EXCEPTION ' + e.stack); process.exit(1); });
