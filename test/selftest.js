// Runs the API against the in-memory store. Correct behaviours must pass; the two seeded API defects
// are asserted as "present" (they are the intended findings for the QA agent, see BUGS.md).
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { createApp, seedUsers } = require('../server');
const { createStore } = require('../lib/store');

const S = (f) => fs.readFileSync(path.join(__dirname, '../sample-data', f));

(async () => {
  const store = createStore({}); // memory
  await seedUsers(store);
  const log = console.log;
  console.log = () => {};
  const server = createApp(store).listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  let n = 0;
  const t = async (name, fn) => { try { await fn(); n++; log('  ✓', name); } catch (e) { log('  ✗', name, '\n    ', e.message); process.exitCode = 1; } };

  const login = async (u, p) => (await (await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: u, password: p }) })).json()).token;
  const admin = await login('admin', 'Admin@123');
  const teacher = await login('teacher', 'Teacher@123');
  const post = (token, fields, file) => {
    const fd = new FormData();
    Object.entries(fields).forEach(([k, v]) => fd.set(k, v));
    if (file) fd.set('studentsCsv', new File([file.data], file.name));
    return fetch(base + '/api/schools', { method: 'POST', headers: token ? { authorization: 'Bearer ' + token } : {}, body: fd });
  };
  const valid = { name: 'S1_valid_students.csv', data: S('S1_valid_students.csv') };

  log('\nAuth');
  await t('wrong password -> 401', async () => assert.equal((await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"username":"admin","password":"x"}' })).status, 401));
  await t('API without token -> 401', async () => assert.equal((await fetch(base + '/api/schools')).status, 401));

  log('\nScenarios');
  await t('S1 valid school + CSV -> 201, 5 imported', async () => { const r = await post(admin, { schoolName: 'Greenfield', city: 'Springfield' }, valid); assert.equal(r.status, 201); assert.equal((await r.json()).imported, 5); });
  await t('S2 empty required fields -> 400 with schoolName AND city errors (API is correct)', async () => { const r = await post(admin, { schoolName: '', city: '' }, valid); const b = await r.json(); assert.equal(r.status, 400); assert(b.errors.schoolName && b.errors.city); });
  await t('S3 missing columns -> 422 naming "grade"', async () => { const r = await post(admin, { schoolName: 'MC', city: 'X' }, { name: 'a.csv', data: S('S3_missing_grade_column.csv') }); const b = await r.json(); assert.equal(r.status, 422); assert(b.errors.studentsCsv.includes('grade')); });
  await t('S5 non-CSV -> 415', async () => assert.equal((await post(admin, { schoolName: 'T', city: 'X' }, { name: 'a.txt', data: S('S5_not_a_csv.txt') })).status, 415));
  await t('S5 large file -> 413', async () => assert.equal((await post(admin, { schoolName: 'L', city: 'X' }, { name: 'big.csv', data: S('S5_too_large_over_1MB.csv') })).status, 413));
  await t('S6 duplicate school name (case-insensitive) -> 409', async () => assert.equal((await post(admin, { schoolName: 'GREENFIELD', city: 'X' }, valid)).status, 409));
  await t('S7 UI page denies teacher (403) and admin page works', async () => {
    const ck = (token) => ({ headers: { cookie: 'sid=' + token }, redirect: 'manual' });
    assert.equal((await fetch(base + '/onboarding', ck(teacher))).status, 403);
    assert.equal((await fetch(base + '/onboarding', ck(admin))).status, 200);
  });

  log('\nSeeded defects present (expected, see BUGS.md)');
  await t('API-1 duplicate IDs are reported but still imported (4 instead of 3)', async () => {
    const r = await post(admin, { schoolName: 'DupIds', city: 'X' }, { name: 'd.csv', data: S('S4_duplicate_student_ids.csv') });
    const b = await r.json();
    assert.deepEqual(b.duplicates, ['ST001']);
    assert.equal(b.imported, 4, 'expected the defect: 4 imported');
    const students = (await (await fetch(`${base}/api/schools/${b.school.id}`, { headers: { authorization: 'Bearer ' + admin } })).json()).students;
    assert.equal(students.filter((s) => s.studentId === 'ST001').length, 2);
  });
  await t('API-2 teacher can POST /api/schools (should be 403, is 201)', async () => assert.equal((await post(teacher, { schoolName: 'By Teacher', city: 'X' }, valid)).status, 201));

  log('\nOther');
  await t('list returns studentCount (UI-1 reads the wrong field)', async () => { const l = (await (await fetch(base + '/api/schools', { headers: { authorization: 'Bearer ' + admin } })).json()).schools; assert.equal(l.find((s) => s.name === 'Greenfield').studentCount, 5); });
  await t('X-Request-Id header and /api/logs correlate', async () => {
    const r = await fetch(base + '/api/schools', { headers: { authorization: 'Bearer ' + admin, 'x-request-id': 'trace-123' } });
    assert.equal(r.headers.get('x-request-id'), 'trace-123');
    const logs = (await (await fetch(base + '/api/logs', { headers: { authorization: 'Bearer ' + admin } })).json()).logs;
    assert(logs.some((l) => l.requestId === 'trace-123'));
    assert.equal((await fetch(base + '/api/logs', { headers: { authorization: 'Bearer ' + teacher } })).status, 403);
  });
  await t('OpenAPI spec served', async () => assert((await (await fetch(base + '/api/openapi.json')).json()).paths['/api/schools']));

  server.close();
  log(`\n${n} checks passed${process.exitCode ? ' — with failures' : ''}`);
})();
