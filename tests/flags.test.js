// Feature flags (2.10.0): parents switch features per child for the web and the Android app; the server enforces them.
const path = require('path');
const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const { BedrockRuntimeClient } = require('@aws-sdk/client-bedrock-runtime');
process.env.TABLE_NAME = 't'; process.env.MODEL_ID = 'text-model'; process.env.REVIEW_MODEL_ID = 'vision-model'; process.env.USER_POOL_ID = 'pool-1';

const out = [];
const check = (n, c) => out.push((c ? 'PASS ' : 'FAIL ') + n);
const store = new Map();
const key = (pk, sk) => pk + '|' + sk;
DynamoDBClient.prototype.send = async function (cmd) {
  const i = cmd.input, kind = cmd.constructor.name;
  if (kind === 'GetItemCommand') { const it = store.get(key(i.Key.pk.S, i.Key.sk.S)); return it ? { Item: it } : {}; }
  if (kind === 'PutItemCommand') { store.set(key(i.Item.pk.S, i.Item.sk.S), i.Item); return {}; }
  if (kind === 'QueryCommand') {
    const pk = i.ExpressionAttributeValues[':pk'].S, p = i.ExpressionAttributeValues[':p'] ? i.ExpressionAttributeValues[':p'].S : '';
    return { Items: [...store.values()].filter((it) => it.pk.S === pk && it.sk.S.startsWith(p)) };
  }
  if (kind === 'UpdateItemCommand') {
    if (i.ConditionExpression && /calls/.test(i.ConditionExpression)) return {}; // AI quota counter
    return {};
  }
  return {};
};
let bedrockCalls = 0;
BedrockRuntimeClient.prototype.send = async function () { bedrockCalls++; return { output: { message: { content: [{ text: '{"cards":[{"front":"a","back":"b"}],"steps":["x"]}' }] } } }; };
const { handler } = require(path.resolve(__dirname, '..', 'lambda', 'api', 'index.js'));

const uuid = (n) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const P = uuid(1), C = uuid(2), Q = uuid(3);
const s = (v) => ({ S: v }), n = (v) => ({ N: String(v) });
const put = (pk, sk, extra) => store.set(key(pk, sk), Object.assign({ pk: s(pk), sk: s(sk) }, extra));
put('USER#' + P, 'PROFILE', { role: s('parent'), name: s('Pat'), email: s('pat@example.com') });
put('USER#' + Q, 'PROFILE', { role: s('parent'), name: s('Quinn'), email: s('quinn@example.com') });
put('USER#' + C, 'PROFILE', { role: s('child'), name: s('Cleo'), email: s('cleo@example.com') });
put('USER#' + P, 'CHILD#' + C, { name: s('Cleo'), email: s('cleo@example.com'), linkedAt: n(1) });

const call = async (sub, method, p, body, app) => {
  const ev = { rawPath: p, headers: app ? { 'x-sp-client': 'app' } : {}, requestContext: { http: { method }, authorizer: sub ? { jwt: { claims: { sub } } } : undefined }, body: body === undefined ? undefined : JSON.stringify(body) };
  const r = await handler(ev);
  return { status: r.statusCode, body: r.body ? JSON.parse(r.body) : null };
};
const flagsUrl = '/api/parent/children/' + C + '/flags';
const cardsBody = { text: 'La fotosíntesis convierte la luz en energía química en los cloroplastos de las plantas verdes.', lang: 'es' };
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(30, 1)]).toString('base64');

(async () => {
  let r = await call(C, 'GET', '/api/me');
  check('the child gets her flags in /api/me, everything on by default', r.status === 200 && r.body.flags && r.body.flags.music.web === true && r.body.flags.music.app === true && Object.keys(r.body.flags).length === 22);
  check('a child cannot read flags through the parent route -> 403', (await call(C, 'GET', flagsUrl)).status === 403);
  check('an unlinked parent -> 404', (await call(Q, 'GET', flagsUrl)).status === 404 && (await call(Q, 'PUT', flagsUrl, { flags: {} })).status === 404);
  r = await call(P, 'GET', flagsUrl);
  check('a linked parent reads the list of features and the flags', r.status === 200 && r.body.features.includes('music') && r.body.flags.tutor.web === true);

  r = await call(P, 'PUT', flagsUrl, { flags: { music: { web: true, app: false }, aiCards: { web: false, app: false }, tutorPhotos: { web: true, app: false }, bogus: { web: false } } });
  check('saving keeps only known features and fills the rest as on', r.status === 200 && r.body.flags.music.app === false && r.body.flags.music.web === true && !('bogus' in r.body.flags) && r.body.flags.tasks.app === true);
  r = await call(C, 'GET', '/api/me');
  check('the child sees the new flags', r.body.flags.music.app === false && r.body.flags.aiCards.web === false);

  r = await call(C, 'POST', '/api/music/search', { q: 'lofi' }, true);
  check('music switched off in the app -> 403 from the app', r.status === 403 && r.body.error === 'feature disabled');
  r = await call(C, 'POST', '/api/music/check', { id: 'abcdefghijk' }, true);
  check('pasted links are blocked in the app too', r.status === 403);
  const before = bedrockCalls;
  r = await call(C, 'POST', '/api/ai/cards', cardsBody, false);
  check('AI flashcards switched off everywhere -> 403 on the web, and the model is never called', r.status === 403 && bedrockCalls === before);
  r = await call(C, 'POST', '/api/ai/chat', { messages: [{ role: 'user', content: 'Hola', images: [JPEG] }] }, true);
  check('tutor photos switched off in the app -> 403 when a photo is sent', r.status === 403);
  r = await call(C, 'POST', '/api/ai/chat', { messages: [{ role: 'user', content: 'Hola, ¿me ayudas con fracciones?' }] }, true);
  check('the tutor without photos still works in the app', r.status === 200);
  r = await call(C, 'POST', '/api/ai/chat', { messages: [{ role: 'user', content: 'Hola', images: [JPEG] }] }, false);
  check('tutor photos still work on the web', r.status !== 403);

  await call(P, 'PUT', flagsUrl, { flags: { tutor: { web: false, app: true } } });
  r = await call(C, 'POST', '/api/ai/chat', { messages: [{ role: 'user', content: 'Hola' }] }, false);
  check('a whole page switched off on the web blocks its AI route on the web', r.status === 403);
  check('...but not in the app', (await call(C, 'POST', '/api/ai/chat', { messages: [{ role: 'user', content: 'Hola' }] }, true)).status === 200);

  console.log(out.join('\n'));
  const fails = out.filter((l) => l.startsWith('FAIL')).length;
  console.log(fails ? fails + ' failed' : 'all flag tests PASS');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log(out.join('\n')); console.log('EXCEPTION ' + e.stack); process.exit(1); });
