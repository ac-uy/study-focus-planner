// Tests for the Home Assistant integration routes.
// Fake DynamoDB and Cognito, same CommonJS pattern as authz.test.js.
const path = require('path');
const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const { CognitoIdentityProviderClient } = require('@aws-sdk/client-cognito-identity-provider');
process.env.TABLE_NAME = 't';
process.env.MODEL_ID = 'm';
process.env.USER_POOL_ID = 'pool-1';
process.env.HA_TOKEN_INDEX = 'TokenIndex';

const out = [];
const check = (n, c) => out.push((c ? 'PASS ' : 'FAIL ') + n);

// ----- fake DynamoDB -----
const store = new Map();
const keyOf = (pk, sk) => pk + '|' + sk;
let queryCalled = 0;

DynamoDBClient.prototype.send = async function (cmd) {
  const i = cmd.input, kind = cmd.constructor.name;
  if (kind === 'GetItemCommand') {
    const it = store.get(keyOf(i.Key.pk.S, i.Key.sk.S));
    return it ? { Item: it } : {};
  }
  if (kind === 'PutItemCommand') {
    store.set(keyOf(i.Item.pk.S, i.Item.sk.S), i.Item);
    return {};
  }
  if (kind === 'DeleteItemCommand') {
    store.delete(keyOf(i.Key.pk.S, i.Key.sk.S));
    return {};
  }
  // Like real DynamoDB: a reserved word used bare in an expression is a ValidationException.
  for (const ex of [i.KeyConditionExpression, i.FilterExpression, i.UpdateExpression, i.ConditionExpression, i.ProjectionExpression]) {
    if (ex && /(^|[^#:\w])(token|name|date|status|role|data|count|value|timestamp)\b/i.test(ex)) {
      const e = new Error('reserved keyword in expression: ' + ex); e.name = 'ValidationException'; throw e;
    }
  }
  if (kind === 'QueryCommand') {
    queryCalled++;
    // HA_TOKEN_INDEX lookup: KeyConditionExpression uses '#t = :t' with #t -> token
    if (i.IndexName === 'TokenIndex') {
      if (!i.ExpressionAttributeNames || i.ExpressionAttributeNames['#t'] !== 'token') throw new Error('token lookup must use #t');
      const tokenVal = i.ExpressionAttributeValues[':t'] && i.ExpressionAttributeValues[':t'].S;
      const items = [...store.values()].filter((it) => it.token && it.token.S === tokenVal);
      return { Items: items.slice(0, i.Limit || 999) };
    }
    // Default pk + sk prefix query
    const pk = i.ExpressionAttributeValues[':pk'].S;
    const p = i.ExpressionAttributeValues[':p'] && i.ExpressionAttributeValues[':p'].S;
    return { Items: [...store.values()].filter((it) => it.pk.S === pk && (!p || it.sk.S.startsWith(p))) };
  }
  if (kind === 'UpdateItemCommand') return {};
  if (kind === 'TransactWriteItemsCommand') {
    for (const t of i.TransactItems) {
      if (t.Put) store.set(keyOf(t.Put.Item.pk.S, t.Put.Item.sk.S), t.Put.Item);
    }
    return {};
  }
  throw new Error('unexpected command ' + kind);
};

// ----- fake Cognito -----
CognitoIdentityProviderClient.prototype.send = async function () { return {}; };

const { handler } = require(path.resolve(__dirname, '..', 'lambda', 'api', 'index.js'));

// ----- helpers -----
const s = (v) => ({ S: v });
const n = (v) => ({ N: String(v) });
const uuid = (num) => '00000000-0000-4000-8000-' + String(num).padStart(12, '0');
const put = (pk, sk, extra) => store.set(keyOf(pk, sk), Object.assign({ pk: s(pk), sk: s(sk) }, extra));

// ----- seed -----
const P = uuid(1);
const C = uuid(2);
const N_SUB = uuid(99);

// Parent P and child C with profiles
put('USER#' + P, 'PROFILE', { role: s('parent'), name: s('Parent'), email: s('parent@example.com') });
put('USER#' + C, 'PROFILE', { role: s('child'), name: s('Child'), email: s('child@example.com') });

// Link P->C and C->P
put('USER#' + P, 'CHILD#' + C, { name: s('Child'), email: s('child@example.com'), linkedAt: n(1) });
put('USER#' + C, 'PARENT#' + P, { name: s('Parent'), email: s('parent@example.com'), linkedAt: n(1) });

// V2#core section for child C
const today = new Date().toISOString().slice(0, 10);
const tomorrow = (() => { const d = new Date(); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); })();
const in3 = (() => { const d = new Date(); d.setUTCDate(d.getUTCDate() + 3); return d.toISOString().slice(0, 10); })();
const in10 = (() => { const d = new Date(); d.setUTCDate(d.getUTCDate() + 10); return d.toISOString().slice(0, 10); })();
const yesterday = (() => { const d = new Date(); d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10); })();

const coreData = {
  timetable: { '0-0': 'Maths', '0-1': 'English', '1-0': 'Science', '4-6': 'PE' },
  exams: [
    { id: 'e-past', subject: 'History', date: yesterday, title: 'Past exam' },
    { id: 'e-soon', subject: 'Maths', date: tomorrow, title: 'Unit 3' },
    { id: 'e-later', subject: 'Science', date: in10, title: 'Chapter 2' },
  ],
  tasks: [
    { id: 't1', title: 'Task due tomorrow', subject: 'Maths', due: tomorrow, done: false },
    { id: 't2', title: 'Task in 3 days', subject: 'English', due: in3, done: false },
    { id: 't3', title: 'Task done', subject: 'PE', due: tomorrow, done: true },
    { id: 't4', title: 'Task in 10 days (too far)', subject: 'Science', due: in10, done: false },
    { id: 't5', title: 'Task overdue', subject: 'History', due: yesterday, done: false },
  ],
  weeklyGoals: [
    { id: 'wg0', subject: '', minutes: 180, period: 'week' },
    { id: 'wg1', subject: 'Maths', minutes: 60, period: 'week' },
  ],
  settings: { level: '2eso', subjects: ['Maths'] },
  profile: { name: 'Child' },
};
put('USER#' + C, 'V2#core', { body: s(JSON.stringify(coreData)), updatedAt: n(2000) });

// V2#sessions for child C: two this week, one last week
const monday = (() => { const d = new Date(); d.setUTCHours(0, 0, 0, 0); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10); })();
const lastWeek = (() => { const d = new Date(); d.setUTCHours(0, 0, 0, 0); d.setUTCDate(d.getUTCDate() - 8); return d.toISOString().slice(0, 10); })();
const sessionsData = [
  { id: 's1', date: monday, minutes: 45, mode: 'timer', subject: 'Maths', title: 'Practice' },
  { id: 's2', date: today, minutes: 30, mode: 'timer', subject: 'English', title: 'Reading' },
  { id: 's3', date: lastWeek, minutes: 999, mode: 'timer', subject: 'Old', title: 'Old session' },
];
put('USER#' + C, 'V2#sessions', { body: s(JSON.stringify(sessionsData)), updatedAt: n(3000) });

// Make an event for authenticated routes
function makeEvent(method, rawPath, sub, body, qs) {
  return {
    rawPath,
    requestContext: {
      http: { method },
      authorizer: sub ? { jwt: { claims: { sub } } } : undefined,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    queryStringParameters: qs || null,
  };
}

// Make a summary event (no authorizer)
function makeSummaryEvent(token, qs) {
  return {
    rawPath: '/api/ha/' + token + '/summary',
    requestContext: { http: { method: 'GET' } },
    queryStringParameters: qs || null,
  };
}

(async () => {
  // 0. Only parents connect Home Assistant: a child gets 403 on every token route and nothing is written
  let r;
  for (const m of ['GET', 'POST', 'DELETE']) {
    r = await handler(makeEvent(m, '/api/ha/token', C));
    check('a child gets 403 on ' + m + ' /api/ha/token', r.statusCode === 403);
  }
  check('no token was written for the child', !store.get(keyOf('USER#' + C, 'HA_TOKEN')));

  // 1. POST /api/ha/token as parent -> returns 64-char hex token, item written to DB
  r = await handler(makeEvent('POST', '/api/ha/token', P));
  const body1 = JSON.parse(r.body);
  check('POST /api/ha/token as parent returns 200', r.statusCode === 200);
  check('token is 64-char hex string', typeof body1.token === 'string' && /^[0-9a-f]{64}$/.test(body1.token));
  const token1 = body1.token;
  const item1 = store.get(keyOf('USER#' + P, 'HA_TOKEN'));
  check('HA_TOKEN item written to DB', !!item1 && item1.token.S === token1);

  // 2. POST /api/ha/token again -> new token (different value), HA_TOKEN item updated
  r = await handler(makeEvent('POST', '/api/ha/token', P));
  const body2 = JSON.parse(r.body);
  check('second POST returns 200', r.statusCode === 200);
  check('second token is 64-char hex', typeof body2.token === 'string' && /^[0-9a-f]{64}$/.test(body2.token));
  check('second token differs from first', body2.token !== token1);
  const token2 = body2.token;

  // 3. DELETE /api/ha/token -> { ok: true }, item removed
  r = await handler(makeEvent('DELETE', '/api/ha/token', P));
  check('DELETE returns 200 with ok:true', r.statusCode === 200 && JSON.parse(r.body).ok === true);
  check('HA_TOKEN item removed from DB', !store.get(keyOf('USER#' + P, 'HA_TOKEN')));

  // 4. After delete, GET /api/ha/{old_token}/summary -> 404
  r = await handler(makeSummaryEvent(token2));
  check('summary with deleted token -> 404', r.statusCode === 404);

  // A child token can no longer be created, but one made before 2.6.1 keeps answering with the child's own summary.
  const tokenC = 'c'.repeat(64);
  store.set(keyOf('USER#' + C, 'HA_TOKEN'), { pk: { S: 'USER#' + C }, sk: { S: 'HA_TOKEN' }, token: { S: tokenC }, createdAt: { N: '1' } });

  // 5. GET /api/ha/{token}/summary (child) -> 200 with correct shape
  r = await handler(makeSummaryEvent(tokenC));
  check('child summary returns 200', r.statusCode === 200);
  const sum = JSON.parse(r.body);
  check('summary has account.role=child', sum.account && sum.account.role === 'child');
  check('summary has timetable with day name keys', sum.timetable && typeof sum.timetable === 'object');
  const dayKeys = Object.keys(sum.timetable || {});
  check('timetable has monday and tuesday', dayKeys.includes('monday') && dayKeys.includes('tuesday'));
  check('monday has correct slots (Maths, English)', Array.isArray(sum.timetable.monday) && sum.timetable.monday[0] === 'Maths' && sum.timetable.monday[1] === 'English');
  check('summary has nextExam with correct subject', sum.nextExam && sum.nextExam.subject === 'Maths');
  check('nextExam date is tomorrow', sum.nextExam && sum.nextExam.date === tomorrow);
  check('nextExam daysLeft >= 0', sum.nextExam && typeof sum.nextExam.daysLeft === 'number' && sum.nextExam.daysLeft >= 0);
  check('tasksDueSoon is an array', Array.isArray(sum.tasksDueSoon));
  check('tasksDueSoon only contains tasks where done=false', sum.tasksDueSoon.every((t) => t.done === false));
  check('tasksDueSoon only tasks due within 7 days', sum.tasksDueSoon.every((t) => t.due <= in3));
  check('tasksDueSoon does not include in-10-days task', !sum.tasksDueSoon.some((t) => t.due === in10));
  check('tasksDueSoon does not include done task', !sum.tasksDueSoon.some((t) => t.id === 't3'));
  check('tasksDueSoon is sorted by due date ascending', (() => {
    const dues = sum.tasksDueSoon.map((t) => t.due);
    return dues.every((d, i) => i === 0 || d >= dues[i - 1]);
  })());
  check('tasksOverdue is an array', Array.isArray(sum.tasksOverdue));
  check('tasksOverdue contains overdue undone task (yesterday)', sum.tasksOverdue.some((t) => t.due === yesterday));
  check('tasksOverdue does not include done tasks', sum.tasksOverdue.every((t) => t.done === false));
  check('tasksOverdue items have daysOverdue field', sum.tasksOverdue.every((t) => typeof t.daysOverdue === 'number' && t.daysOverdue >= 0));
  check('tasksDueSoon does not include overdue tasks', !sum.tasksDueSoon.some((t) => t.due < today));
  check('studyThisWeek.minutes is correct (45+30=75)', sum.studyThisWeek && sum.studyThisWeek.minutes === 75);
  check('studyThisWeek.goalMinutes is 180 (empty-subject goal)', sum.studyThisWeek && sum.studyThisWeek.goalMinutes === 180);
  check('summary has no top-level children array', !('children' in sum));

  // 5b. Extra data for the Home Assistant calendar and charts (v2.4.0)
  check('exams lists only upcoming exams, soonest first', Array.isArray(sum.exams) && sum.exams.length === 2 && sum.exams[0].date === tomorrow && sum.exams[1].date === in10 && !sum.exams.some((e) => e.date === yesterday));
  check('exams carry subject, title and daysLeft', sum.exams[0].subject === 'Maths' && sum.exams[0].title === 'Unit 3' && sum.exams[0].daysLeft === 1 && sum.exams[1].daysLeft === 10);
  check('tasksOpen holds every open task with a due date and no done task', Array.isArray(sum.tasksOpen) && sum.tasksOpen.length === 4 && !sum.tasksOpen.some((t) => t.title === 'Task done'));
  check('tasksOpen is sorted by due date and overdue tasks have a negative daysLeft', sum.tasksOpen.every((t, i) => i === 0 || t.due >= sum.tasksOpen[i - 1].due) && sum.tasksOpen[0].daysLeft === -1);
  const st = sum.study;
  const todayMinutes = monday === today ? 75 : 30;
  check('study.daily has 14 days ending today', st && st.daily.length === 14 && st.daily[13].date === today && st.daily[0].date < st.daily[1].date);
  check('study.daily minutes add up (this week 75 + 999 eight days ago)', st.daily.reduce((a, d) => a + d.minutes, 0) === 75 + 999);
  check('study.today is the minutes of today', st.today === todayMinutes && st.daily[13].minutes === todayMinutes);
  check('study.weeks has 8 weeks and the last one is this week (75)', st.weeks.length === 8 && st.weeks[7].start === monday && st.weeks[7].minutes === 75);
  check('study.streak counts consecutive days ending today', st.streak === 1 + (monday === yesterday ? 1 : 0));
  check('study.bySubject is sorted by minutes', st.bySubject.length === 3 && st.bySubject[0].subject === 'Old' && st.bySubject[1].subject === 'Maths' && st.bySubject[1].minutes === 45);
  check('study.goals report progress per goal', st.goals.length === 2 && st.goals[0].goalMinutes === 180 && st.goals[0].doneMinutes === 75 && st.goals[1].subject === 'Maths' && st.goals[1].doneMinutes === 45);

  // 6. lang=es
  r = await handler(makeSummaryEvent(tokenC, { lang: 'es' }));
  check('summary with lang=es has lang=es', r.statusCode === 200 && JSON.parse(r.body).lang === 'es');

  // 7. Parent summary
  r = await handler(makeEvent('POST', '/api/ha/token', P));
  const tokenP = JSON.parse(r.body).token;
  r = await handler(makeSummaryEvent(tokenP));
  check('parent summary returns 200', r.statusCode === 200);
  const psum = JSON.parse(r.body);
  check('parent summary has account.role=parent', psum.account && psum.account.role === 'parent');
  check('parent summary has children array', Array.isArray(psum.children));
  check('parent summary has no top-level timetable', !('timetable' in psum));
  check('parent summary children has child C', psum.children.some((ch) => ch.sub === C));
  check('parent child summary has timetable', psum.children[0] && typeof psum.children[0].timetable === 'object');

  // 8. Token not found (random 64 hex chars) -> 404
  const randomToken = '0'.repeat(64);
  r = await handler(makeSummaryEvent(randomToken));
  check('unknown token -> 404', r.statusCode === 404);

  // 9. Token with wrong format (not 64 hex chars) -> 404 without DB query
  const qBefore = queryCalled;
  r = await handler({ rawPath: '/api/ha/abc/summary', requestContext: { http: { method: 'GET' } }, queryStringParameters: null });
  check('malformed token path -> 404', r.statusCode === 404);
  check('malformed token path does not call QueryCommand', queryCalled === qBefore);

  // 10. No profile -> 403 on POST /api/ha/token
  r = await handler(makeEvent('POST', '/api/ha/token', N_SUB));
  check('no profile -> 403 on POST /api/ha/token', r.statusCode === 403);

  // 11. updatedAt is a valid ISO 8601 string
  r = await handler(makeSummaryEvent(tokenC));
  const updatedAt = JSON.parse(r.body).updatedAt;
  check('updatedAt is a valid ISO 8601 string', typeof updatedAt === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(updatedAt));

  // 12. GET /api/ha/token returns { hasToken: true } when a token exists
  r = await handler(makeEvent('GET', '/api/ha/token', P));
  check('GET /api/ha/token when token exists -> hasToken=true', r.statusCode === 200 && JSON.parse(r.body).hasToken === true);
  check('GET /api/ha/token does not return the token value', !JSON.parse(r.body).token);

  // 13. GET /api/ha/token returns { hasToken: false } after revoke
  await handler(makeEvent('DELETE', '/api/ha/token', P));
  r = await handler(makeEvent('GET', '/api/ha/token', P));
  check('GET /api/ha/token after revoke -> hasToken=false', r.statusCode === 200 && JSON.parse(r.body).hasToken === false);

  // 14. GET /api/ha/token without auth -> 401
  r = await handler(makeEvent('GET', '/api/ha/token', null));
  check('GET /api/ha/token without auth -> 401', r.statusCode === 401);

  console.log(out.join('\n'));
  const fails = out.filter((l) => l.startsWith('FAIL')).length;
  if (fails) console.log(fails + ' tests failed');
  else console.log('all ha tests PASS');
})().catch((e) => { console.log(out.join('\n')); console.log('EXCEPTION ' + e.stack); process.exit(1); });
