// Load .env for local runs (Node 20.12+). Hosted platforms set real environment variables instead.
try { process.loadEnvFile(require('path').join(__dirname, '.env')); } catch { /* no .env file */ }

const express = require('express');
const multer = require('multer');
const path = require('path');
const { createStore } = require('./lib/store');
const { hashPassword, verifyPassword, issueToken, userFromRequest } = require('./lib/auth');
const { requestLogger, log, recent } = require('./lib/logger');
const { parseCsv } = require('./lib/csv');
const openapi = require('./lib/openapi');

const MAX_BYTES = 1024 * 1024;
const PAGES = path.join(__dirname, 'public');

function createApp(store = createStore()) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use((req, res, next) => {
    req.user = userFromRequest(req);
    next();
  });
  app.use(requestLogger);
  app.use(express.json());
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_BYTES, files: 1 } });

  const requireUser = (req, res, next) =>
    req.user ? next() : res.status(401).json({ error: 'Authentication required' });
  const requireAdmin = (req, res, next) =>
    !req.user
      ? res.status(401).json({ error: 'Authentication required' })
      : req.user.role !== 'admin'
        ? res.status(403).json({ error: 'Access denied: administrators only' })
        : next();
  const wrap = (fn) => (req, res) =>
    fn(req, res).catch((e) => {
      log('error', 'unhandled error', { requestId: req.requestId, path: req.path, error: e.message, stack: e.stack.split('\n').slice(0, 4).join(' | ') });
      res.status(500).json({ error: 'Internal server error', requestId: req.requestId });
    });

  // ---------------- Auth API ----------------
  app.post('/api/auth/login', wrap(async (req, res) => {
    const { username = '', password = '' } = req.body || {};
    const user = username && (await store.getUser(String(username)));
    if (!user || !verifyPassword(String(password), user.password_hash)) {
      log('warn', 'login failed', { requestId: req.requestId, username: String(username).slice(0, 40) });
      return res.status(401).json({ error: 'Invalid username or password' });
    }
    const token = issueToken(user);
    res.cookie('sid', token, { httpOnly: true, sameSite: 'lax', secure: req.secure, maxAge: 8 * 3600 * 1000, path: '/' });
    res.json({ token, user: { username: user.username, role: user.role } });
  }));
  app.post('/api/auth/logout', (req, res) => res.clearCookie('sid', { path: '/' }).json({ ok: true }));
  app.get('/api/auth/me', requireUser, (req, res) => res.json({ user: req.user }));

  // ---------------- Schools API ----------------
  app.get('/api/schools', requireUser, wrap(async (req, res) => {
    res.json({ schools: await store.listSchools() });
  }));

  app.get('/api/schools/:id', requireUser, wrap(async (req, res) => {
    const school = await store.getSchool(req.params.id);
    if (!school) return res.status(404).json({ error: 'School not found' });
    res.json({ school, students: await store.listStudents(school.id) });
  }));

  app.post(
    '/api/schools',
    requireUser,
    (req, res, next) =>
      upload.single('studentsCsv')(req, res, (err) => {
        if (err && err.code === 'LIMIT_FILE_SIZE')
          return res.status(413).json({ error: 'Validation failed', saved: false, errors: { studentsCsv: 'File too large. Maximum size is 1 MB.' } });
        if (err) return res.status(400).json({ error: 'Upload failed', saved: false, errors: { studentsCsv: err.message } });
        next();
      }),
    wrap(async (req, res) => {
      const { schoolName = '', city = '' } = req.body || {};
      const errors = {};
      if (!schoolName.trim()) errors.schoolName = 'School name is required';
      if (!city.trim()) errors.city = 'City is required';
      if (!req.file) errors.studentsCsv = 'A students CSV file is required';
      if (Object.keys(errors).length) return res.status(400).json({ error: 'Validation failed', saved: false, errors });

      if (!/\.csv$/i.test(req.file.originalname))
        return res.status(415).json({ error: 'Validation failed', saved: false, errors: { studentsCsv: 'Only .csv files are accepted' } });

      const { rows, missing } = parseCsv(req.file.buffer);
      if (missing.length)
        return res.status(422).json({ error: 'Validation failed', saved: false, missingColumns: missing, errors: { studentsCsv: `Missing required column(s): ${missing.join(', ')}` } });

      const nameKey = schoolName.trim().toLowerCase();
      if (await store.findSchoolByKey(nameKey))
        return res.status(409).json({ error: 'Validation failed', saved: false, errors: { schoolName: 'A school with this name already exists' } });

      const seen = new Set();
      const duplicates = [];
      for (const r of rows) {
        if (seen.has(r.studentId)) duplicates.push(r.studentId);
        seen.add(r.studentId);
      }
      const valid = rows.filter((r) => r.studentId && r.name);

      const school = await store.createSchool({ name: schoolName.trim(), city: city.trim(), nameKey });
      await store.addStudents(school.id, valid);
      log('info', 'school onboarded', { requestId: req.requestId, schoolId: school.id, imported: valid.length, duplicates: duplicates.length });
      res.status(201).json({
        saved: true,
        school: { id: school.id, name: school.name, city: school.city },
        imported: valid.length,
        duplicates,
        invalidRows: rows.length - valid.length,
        message: `School created; ${valid.length} student(s) imported` + (duplicates.length ? `; duplicate student ID(s) reported: ${duplicates.join(', ')}` : ''),
      });
    }),
  );

  // ---------------- Ops / docs ----------------
  app.get('/api/logs', requireAdmin, (req, res) => res.json({ logs: recent(Number(req.query.limit) || 200) }));
  app.get('/api/openapi.json', (req, res) => res.json(openapi));
  app.get('/healthz', (req, res) => res.json({ ok: true, store: store.kind }));
  app.post('/api/test-support/reset', requireAdmin, wrap(async (req, res) => {
    await store.reset();
    res.json({ ok: true });
  }));

  // ---------------- UI pages ----------------
  const page = (file) => (req, res) => res.sendFile(path.join(PAGES, file));
  const guarded = (file, { admin = false } = {}) => (req, res) => {
    if (!req.user) return res.redirect('/login');
    if (admin && req.user.role !== 'admin') return res.status(403).sendFile(path.join(PAGES, 'denied.html'));
    res.sendFile(path.join(PAGES, file));
  };
  app.get('/', (req, res) => res.redirect(req.user ? '/dashboard' : '/login'));
  app.get('/login', page('login.html'));
  app.get('/dashboard', guarded('dashboard.html'));
  app.get('/schools', guarded('schools.html'));
  app.get('/schools/:id', guarded('school.html'));
  app.get('/onboarding', guarded('onboarding.html', { admin: true }));
  app.use('/static', express.static(PAGES));

  return app;
}

async function seedUsers(store) {
  await store.ensureUser('admin', hashPassword(process.env.SEED_ADMIN_PASSWORD || 'Admin@123'), 'admin');
  await store.ensureUser('teacher', hashPassword(process.env.SEED_TEACHER_PASSWORD || 'Teacher@123'), 'teacher');
}

if (require.main === module) {
  (async () => {
    const store = createStore();
    try {
      await seedUsers(store);
    } catch (e) {
      log('error', 'startup: could not reach the data store', { store: store.kind, error: e.message });
      console.error('\nHint: run supabase/schema.sql in the Supabase SQL editor and check SUPABASE_URL / SUPABASE_SERVICE_KEY.\n');
      process.exit(1);
    }
    const port = process.env.PORT || 4000;
    createApp(store).listen(port, '0.0.0.0', () => log('info', `School Onboarding app on port ${port}`, { store: store.kind }));
  })();
}

module.exports = { createApp, seedUsers };
