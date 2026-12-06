// AI metering: every Bedrock reply adds its tokens and cost to USER#<account> / METER#<yyyy-mm>.
const path = require('path');
const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const { BedrockRuntimeClient } = require('@aws-sdk/client-bedrock-runtime');
process.env.TABLE_NAME = 't'; process.env.MODEL_ID = 'eu.amazon.nova-lite-v1:0'; process.env.REVIEW_MODEL_ID = 'eu.amazon.nova-2-lite-v1:0'; process.env.USER_POOL_ID = 'pool-1';

const out = [];
const check = (n, c) => out.push((c ? 'PASS ' : 'FAIL ') + n);
const store = new Map();
const key = (pk, sk) => pk + '|' + sk;
let meterFails = false;
// A small in-memory table that understands the meter's "ADD a :x, b :y SET c = :z".
function applyUpdate(i) {
  const k = key(i.Key.pk.S, i.Key.sk.S);
  const it = store.get(k) || { pk: i.Key.pk, sk: i.Key.sk };
  const [addPart, setPart] = i.UpdateExpression.replace(/^ADD /, '').split(' SET ');
  for (const term of addPart.split(',').map((t) => t.trim())) {
    const [name, val] = term.split(' ');
    const attr = name.startsWith('#') ? i.ExpressionAttributeNames[name] : name;
    it[attr] = { N: String(Number((it[attr] || { N: '0' }).N) + Number(i.ExpressionAttributeValues[val].N)) };
  }
  if (setPart) for (const term of setPart.split(',')) { const [a, v] = term.split('=').map((x) => x.trim()); it[a] = i.ExpressionAttributeValues[v]; }
  store.set(k, it);
}
DynamoDBClient.prototype.send = async function (cmd) {
  const i = cmd.input, kind = cmd.constructor.name;
  if (kind === 'GetItemCommand') { const it = store.get(key(i.Key.pk.S, i.Key.sk.S)); return it ? { Item: it } : {}; }
  if (kind === 'PutItemCommand') { store.set(key(i.Item.pk.S, i.Item.sk.S), i.Item); return {}; }
  if (kind === 'QueryCommand') {
    const pk = i.ExpressionAttributeValues[':pk'].S, p = i.ExpressionAttributeValues[':p'] ? i.ExpressionAttributeValues[':p'].S : '';
    return { Items: [...store.values()].filter((it) => it.pk.S === pk && it.sk.S.startsWith(p)) };
  }
  if (kind === 'UpdateItemCommand') {
    if (i.Key.sk.S.startsWith('METER#')) {
      if (meterFails) throw Object.assign(new Error('boom'), { name: 'ProvisionedThroughputExceededException' });
      applyUpdate(i);
    }
    return {};
  }
  return {};
};
let usage = { inputTokens: 1000, outputTokens: 200 };
const models = [];
BedrockRuntimeClient.prototype.send = async function (cmd) {
  models.push(cmd.input.modelId);
  return { usage, output: { message: { content: [{ text: '[{"front":"a","back":"b"}]' }] } } };
};
const { handler } = require(path.resolve(__dirname, '..', 'lambda', 'api', 'index.js'));
const { costMicro } = require(path.resolve(__dirname, '..', 'lambda', 'api', 'pricing.js'));

const uuid = (n) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const P = uuid(1), C = uuid(2), Q = uuid(3);
const s = (v) => ({ S: v }), n = (v) => ({ N: String(v) });
const put = (pk, sk, extra) => store.set(key(pk, sk), Object.assign({ pk: s(pk), sk: s(sk) }, extra));
put('USER#' + P, 'PROFILE', { role: s('parent'), name: s('Pat'), email: s('pat@example.com') });
put('USER#' + Q, 'PROFILE', { role: s('parent'), name: s('Quinn'), email: s('quinn@example.com') });
put('USER#' + C, 'PROFILE', { role: s('child'), name: s('Cleo'), email: s('cleo@example.com') });
put('USER#' + P, 'CHILD#' + C, { name: s('Cleo'), email: s('cleo@example.com'), linkedAt: n(1) });

const call = async (sub, method, p, body) => {
  const ev = { rawPath: p, headers: {}, requestContext: { http: { method }, authorizer: { jwt: { claims: { sub } } } }, body: body === undefined ? undefined : JSON.stringify(body) };
  const r = await handler(ev);
  return { status: r.statusCode, body: r.body ? JSON.parse(r.body) : null };
};
const month = new Date().toISOString().slice(0, 7);
const meter = (sub) => store.get(key('USER#' + sub, 'METER#' + month));
const num = (it, a) => (it && it[a] ? Number(it[a].N) : 0);
const PDF = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(30, 1)]).toString('base64');

(async () => {
  // ----- prices -----
  check('Nova Lite: 1000 in + 200 out = 125 micro-USD (rounded up)', costMicro('eu.amazon.nova-lite-v1:0', usage).micro === 125);
  check('Nova 2 Lite: 1000 in + 200 out = 1006 micro-USD', costMicro('eu.amazon.nova-2-lite-v1:0', usage).micro === 1006);
  const unk = costMicro('some.new-model:1', usage);
  check('an unknown model is charged at the highest known price', unk.micro === 1006 && unk.key === 'somenewmodel1');
  check('cache reads count as input', costMicro('eu.amazon.nova-lite-v1:0', { inputTokens: 0, cacheReadInputTokens: 1000, outputTokens: 0 }).micro === 69);

  // ----- the child's own AI -----
  let r = await call(C, 'POST', '/api/ai/cards', { text: 'La fotosíntesis convierte la luz en energía química en los cloroplastos de las plantas verdes.', lang: 'es' });
  let m = meter(C);
  check('flashcards are metered for the child, under aiCards', r.status === 200 && num(m, 'calls') === 1 && num(m, 'f_aiCards_calls') === 1 && num(m, 'usdMicro') === 125 && num(m, 'm_novalite_in') === 1000 && num(m, 'm_novalite_out') === 200);

  const before = models.length;
  r = await call(C, 'POST', '/api/ai/chat', { messages: [{ role: 'user', content: 'Hola, ¿me ayudas con fracciones?' }] });
  m = meter(C);
  const tutorCalls = models.length - before;
  check('every tutor model call is metered under tutor (reply and guard pass)', r.status === 200 && tutorCalls >= 1 && num(m, 'f_tutor_calls') === tutorCalls && num(m, 'f_tutor_usdMicro') === 1006 * tutorCalls);
  check('the monthly total adds up the features', num(m, 'usdMicro') === 125 + 1006 * tutorCalls && num(m, 'calls') === 1 + tutorCalls);
  check('an updatedAt time is kept', num(m, 'updatedAt') > 0);

  // ----- a parent asking about the child -----
  const parentBefore = num(meter(C), 'usdMicro');
  r = await call(P, 'POST', '/api/parent/children/' + C + '/reports/read', { files: [{ type: 'pdf', data: PDF }] });
  check('reading a report for the child is metered for the child, not the parent', num(meter(C), 'f_reports_calls') === 1 && num(meter(C), 'usdMicro') === parentBefore + 1006 && !meter(P));
  const modelsBefore = models.length;
  r = await call(Q, 'POST', '/api/parent/children/' + C + '/reports/read', { files: [{ type: 'pdf', data: PDF }] });
  check('an unlinked parent gets 404, nothing is called or metered', r.status === 404 && models.length === modelsBefore && num(meter(C), 'f_reports_calls') === 1 && !meter(Q));

  // ----- failures -----
  meterFails = true;
  r = await call(C, 'POST', '/api/ai/cards', { text: 'Los volcanes expulsan lava, gases y cenizas cuando el magma sube a la superficie.', lang: 'es' });
  check('a meter write that fails does not break the request', r.status === 200);
  meterFails = false;
  usage = undefined;
  const c0 = num(meter(C), 'calls');
  r = await call(C, 'POST', '/api/ai/cards', { text: 'El ciclo del agua: evaporación, condensación, precipitación y escorrentía.', lang: 'es' });
  check('a reply without usage is answered and not metered', r.status === 200 && num(meter(C), 'calls') === c0);

  console.log(out.join('\n'));
  console.log(out.every((l) => l.startsWith('PASS')) ? 'all meter tests PASS' : 'meter tests FAILED');
})().catch((e) => { console.log('EXCEPTION ' + (e && e.stack)); process.exit(1); });
