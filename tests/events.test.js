// Calendar events (change 0005): the child and linked parents share them; schedules are read from a photo or PDF.
const path = require('path');
const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const { BedrockRuntimeClient } = require('@aws-sdk/client-bedrock-runtime');
process.env.TABLE_NAME = 't'; process.env.MODEL_ID = 'text-model'; process.env.REVIEW_MODEL_ID = 'vision-model'; process.env.USER_POOL_ID = 'pool-1';
process.env.HA_TOKEN_INDEX = 'TokenIndex';

const out = [];
const check = (n, c) => out.push((c ? 'PASS ' : 'FAIL ') + n);

const store = new Map();
const key = (pk, sk) => pk + '|' + sk;
DynamoDBClient.prototype.send = async function (cmd) {
  const i = cmd.input, kind = cmd.constructor.name;
  if (kind === 'GetItemCommand') { const it = store.get(key(i.Key.pk.S, i.Key.sk.S)); return it ? { Item: it } : {}; }
  if (kind === 'PutItemCommand') { store.set(key(i.Item.pk.S, i.Item.sk.S), i.Item); return {}; }
  if (kind === 'DeleteItemCommand') { store.delete(key(i.Key.pk.S, i.Key.sk.S)); return {}; }
  if (kind === 'QueryCommand' && i.IndexName === 'TokenIndex') {
    const tok = i.ExpressionAttributeValues[':t'].S;
    return { Items: [...store.values()].filter((it) => it.token && it.token.S === tok) };
  }
  if (kind === 'QueryCommand') {
    const pk = i.ExpressionAttributeValues[':pk'].S, p = i.ExpressionAttributeValues[':p'].S;
    return { Items: [...store.values()].filter((it) => it.pk.S === pk && it.sk.S.startsWith(p)) };
  }
  if (kind === 'UpdateItemCommand') return {};
  throw new Error('unexpected command ' + kind);
};
const bedrockCalls = [];
let bedrockReply = '{}';
BedrockRuntimeClient.prototype.send = async function (cmd) { bedrockCalls.push(cmd.input); return { output: { message: { content: [{ text: bedrockReply }] } } }; };

const { handler } = require(path.resolve(__dirname, '..', 'lambda', 'api', 'index.js'));

const uuid = (n) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const P = uuid(1), C = uuid(2), Q = uuid(3), D = uuid(4), N = uuid(5);
const s = (v) => ({ S: v }), n = (v) => ({ N: String(v) });
const put = (pk, sk, extra) => store.set(key(pk, sk), Object.assign({ pk: s(pk), sk: s(sk) }, extra));
put('USER#' + P, 'PROFILE', { role: s('parent'), name: s('Pat'), email: s('pat@example.com') });
put('USER#' + Q, 'PROFILE', { role: s('parent'), name: s('Quinn'), email: s('quinn@example.com') });
put('USER#' + C, 'PROFILE', { role: s('child'), name: s('Cleo'), email: s('cleo@example.com') });
put('USER#' + D, 'PROFILE', { role: s('child'), name: s('Dana'), email: s('dana@example.com') });
put('USER#' + P, 'CHILD#' + C, { name: s('Cleo'), email: s('cleo@example.com'), linkedAt: n(1) });

const call = async (sub, method, p, body) => {
  const ev = { rawPath: p, requestContext: { http: { method }, authorizer: sub ? { jwt: { claims: { sub } } } : undefined }, body: body === undefined ? undefined : JSON.stringify(body) };
  const r = await handler(ev);
  return { status: r.statusCode, body: r.body ? JSON.parse(r.body) : null };
};
const mine = '/api/events', theirs = '/api/parent/children/' + C + '/events';
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(50, 1)]).toString('base64');
const today = new Date().toISOString().slice(0, 10);
const ty = +today.slice(0, 4), tm = +today.slice(5, 7);
const syStart = tm >= 9 ? ty : ty - 1; // the school year runs from September to August

(async () => {
  // ----- access -----
  check('no token -> 401', (await call(null, 'GET', mine)).status === 401);
  check('a parent cannot use the child routes -> 403', (await call(P, 'GET', mine)).status === 403);
  check('an account without a profile -> 403', (await call(N, 'GET', mine)).status === 403);
  check('a child cannot use the parent routes -> 403', (await call(C, 'GET', theirs)).status === 403);
  check('an unlinked parent -> 404', (await call(Q, 'GET', theirs)).status === 404);
  check('a child starts with no events', (await call(C, 'GET', mine)).body.events.length === 0);

  // ----- adding and validation -----
  check('no events -> 400', (await call(C, 'POST', mine, { events: [] })).status === 400);
  check('a missing title -> 400 and nothing saved', (await call(C, 'POST', mine, { events: [{ date: today }] })).status === 400 && ![...store.keys()].some((k) => /EVENT#/.test(k)));
  check('an impossible date -> 400', (await call(C, 'POST', mine, { events: [{ title: 'X', date: '2027-02-30' }] })).status === 400);
  check('more than 100 at once -> 400', (await call(C, 'POST', mine, { events: Array.from({ length: 101 }, () => ({ title: 'X', date: today })) })).status === 400);
  let r = await call(P, 'POST', theirs, { events: [
    { title: ' Natación ', date: '2026-10-15', time: '09:30', note: 'Traer bañador', series: 'swim01', id: 'IGNORED', extra: 'x' },
    { title: 'Natación', date: '2026-10-22', time: '25:99', series: 'swim01' },
  ] });
  check('a parent adds two dates at once', r.status === 200 && r.body.events.length === 2);
  check('fields are cleaned (trimmed title, bad time dropped, new ids, unknown fields dropped)', r.body.events[0].title === 'Natación' && r.body.events[0].time === '09:30' && r.body.events[1].time === '' && r.body.events[0].id !== 'IGNORED' && !('extra' in r.body.events[0]));
  r = await call(C, 'GET', mine);
  check('the child sees the events the parent added, without who added them', r.body.events.length === 2 && r.body.events[0].note === 'Traer bañador' && !('updatedBy' in r.body.events[0]));
  r = await call(C, 'POST', mine, { events: [{ title: 'Excursión', date: '2026-11-05' }] });
  const exId = r.body.events[0].id;
  r = await call(P, 'GET', theirs);
  check('the parent sees the child\'s own event, sorted by date', r.body.events.length === 3 && r.body.events.map((e) => e.date).join(',') === '2026-10-15,2026-10-22,2026-11-05');
  check('another child sees nothing of it', (await call(D, 'GET', mine)).body.events.length === 0);

  // ----- editing and deleting (both can do it to all events) -----
  const swimId = r.body.events[0].id;
  r = await call(C, 'PUT', mine + '/' + swimId, { title: 'Natación', date: '2026-10-15', time: '10:00', note: 'Gorro' });
  check('the child edits an event the parent added', r.status === 200 && r.body.event.time === '10:00');
  r = await call(P, 'PUT', theirs + '/' + exId, { title: 'Excursión al museo', date: '2026-11-06' });
  check('the parent edits the child\'s event', r.status === 200 && r.body.event.date === '2026-11-06');
  check('editing an id that does not exist -> 404', (await call(C, 'PUT', mine + '/abcdef123', { title: 'X', date: today })).status === 404);
  check('a bad id -> 404', (await call(C, 'PUT', mine + '/BAD', { title: 'X', date: today })).status === 404);
  check('an invalid edit -> 400', (await call(C, 'PUT', mine + '/' + exId, { title: '', date: today })).status === 400);
  check('the child deletes an event the parent added', (await call(C, 'DELETE', mine + '/' + swimId)).status === 200);
  check('the parent deletes the child\'s event', (await call(P, 'DELETE', theirs + '/' + exId)).status === 200);
  check('one event is left', (await call(P, 'GET', theirs)).body.events.length === 1);
  check('an unlinked parent cannot delete', (await call(Q, 'DELETE', theirs + '/' + exId)).status === 404);

  // ----- reading a schedule -----
  bedrockReply = JSON.stringify({ events: [{ title: 'Natación', dates: [{ day: 15, month: 10 }, { day: 21, month: 1 }, { day: 31, month: 2 }, { day: 4, month: 3, year: 2031 }, { day: 15, month: 10 }], time: '', note: '' }] });
  r = await call(P, 'POST', theirs + '/read', { files: [{ type: 'jpeg', data: JPEG }], hint: '1ºA <script>', title: 'Natación' });
  const sent = bedrockCalls[bedrockCalls.length - 1];
  const dates = r.status === 200 ? r.body.draft.events.map((e) => e.date) : [];
  check('reading returns a draft and saves nothing', r.status === 200 && (await call(P, 'GET', theirs)).body.events.length === 1);
  check('months without a year get the school year (October -> first year, January -> second)', dates.includes(syStart + '-10-15') && dates.includes((syStart + 1) + '-01-21'));
  check('a printed year is kept', dates.includes('2031-03-04'));
  check('impossible dates and duplicates are dropped', !dates.some((d) => d.endsWith('-02-31')) && dates.length === 3);
  check('all dates share one series so they can be managed together', new Set(r.body.draft.events.map((e) => e.series)).size === 1);
  check('the group hint reaches the model without angle brackets', /<who>1ºA script<\/who>/.test(sent.messages[0].content[1].text) && sent.modelId === 'vision-model');
  check('the child can read a schedule too', (await call(C, 'POST', mine + '/read', { files: [{ type: 'jpeg', data: JPEG }] })).status === 200);
  bedrockReply = '{"events": []}';
  check('no dates found -> 422', (await call(P, 'POST', theirs + '/read', { files: [{ type: 'jpeg', data: JPEG }] })).status === 422);
  check('a bad file -> 400 before Bedrock', await (async () => { const before = bedrockCalls.length; const x = await call(P, 'POST', theirs + '/read', { files: [{ type: 'pdf', data: JPEG }] }); return x.status === 400 && bedrockCalls.length === before; })());

  // ----- Home Assistant summary includes upcoming events -----
  await call(C, 'POST', mine, { events: [{ title: 'Natación', date: today, time: '09:30' }, { title: 'Pasado', date: '2000-01-01' }] });
  put('USER#' + C, 'HA_TOKEN', { token: s('a'.repeat(64)) });
  const ha = await handler({ rawPath: '/api/ha/' + 'a'.repeat(64) + '/summary', requestContext: { http: { method: 'GET' } } });
  const sum = JSON.parse(ha.body);
  check('the HA summary lists today\'s event and not past ones', ha.statusCode === 200 && Array.isArray(sum.events) && sum.events.some((e) => e.date === today && e.title === 'Natación' && e.time === '09:30') && !sum.events.some((e) => e.date === '2000-01-01'));

  console.log(out.join('\n'));
  const fails = out.filter((l) => l.startsWith('FAIL')).length;
  console.log(fails ? fails + ' failed' : 'all event tests PASS');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log(out.join('\n')); console.log('EXCEPTION ' + e.stack); process.exit(1); });
