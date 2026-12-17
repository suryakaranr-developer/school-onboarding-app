// Data layer. Uses Supabase (PostgREST) when SUPABASE_URL + SUPABASE_SERVICE_KEY are set,
// otherwise an in-memory store so the app still runs locally.
const crypto = require('crypto');

function memoryStore() {
  const users = new Map();
  const schools = [];
  const students = [];
  return {
    kind: 'memory',
    async ensureUser(username, password_hash, role) {
      if (!users.has(username)) users.set(username, { username, password_hash, role });
    },
    async getUser(username) {
      return users.get(username) || null;
    },
    async listSchools() {
      return schools
        .map((s) => ({ ...s, studentCount: students.filter((x) => x.school_id === s.id).length }))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },
    async getSchool(id) {
      const s = schools.find((x) => x.id === id);
      return s ? { ...s, studentCount: students.filter((x) => x.school_id === id).length } : null;
    },
    async findSchoolByKey(key) {
      return schools.find((s) => s.nameKey === key) || null;
    },
    async createSchool({ name, city, nameKey }) {
      const s = { id: crypto.randomUUID(), name, city, nameKey, createdAt: new Date().toISOString() };
      schools.push(s);
      return s;
    },
    async addStudents(schoolId, rows) {
      rows.forEach((r) => students.push({ school_id: schoolId, studentId: r.studentId, name: r.name, grade: r.grade }));
    },
    async listStudents(schoolId) {
      return students.filter((x) => x.school_id === schoolId).map(({ studentId, name, grade }) => ({ studentId, name, grade }));
    },
    async reset() {
      schools.length = 0;
      students.length = 0;
    },
  };
}

function supabaseStore(url, key) {
  const base = url.replace(/\/$/, '') + '/rest/v1';
  // Legacy service_role keys are JWTs (start with eyJ) and go in both headers; new sb_secret_ keys go in `apikey` only.
  const headers = { apikey: key, 'content-type': 'application/json' };
  if (key.startsWith('eyJ')) headers.Authorization = `Bearer ${key}`;

  async function rest(method, path, body, extra = {}) {
    const res = await fetch(base + path, { method, headers: { ...headers, ...extra }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(10000) });
    const text = await res.text();
    if (!res.ok) throw new Error(`Supabase ${method} ${path.split('?')[0]} failed (${res.status}): ${text.slice(0, 200)}`);
    return text ? JSON.parse(text) : null;
  }
  const mapSchool = (r) => ({ id: r.id, name: r.name, city: r.city, nameKey: r.name_key, createdAt: r.created_at, studentCount: r.students ? r.students[0].count : undefined });

  return {
    kind: 'supabase',
    async ensureUser(username, password_hash, role) {
      await rest('POST', '/app_users?on_conflict=username', { username, password_hash, role }, { Prefer: 'resolution=ignore-duplicates,return=minimal' });
    },
    async getUser(username) {
      const r = await rest('GET', `/app_users?username=eq.${encodeURIComponent(username)}&select=username,password_hash,role&limit=1`);
      return r[0] || null;
    },
    async listSchools() {
      const r = await rest('GET', '/schools?select=id,name,city,name_key,created_at,students(count)&order=created_at.desc');
      return r.map(mapSchool);
    },
    async getSchool(id) {
      if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
      const r = await rest('GET', `/schools?id=eq.${id}&select=id,name,city,name_key,created_at,students(count)&limit=1`);
      return r[0] ? mapSchool(r[0]) : null;
    },
    async findSchoolByKey(k) {
      const r = await rest('GET', `/schools?name_key=eq.${encodeURIComponent(k)}&select=id,name,city,name_key,created_at&limit=1`);
      return r[0] ? mapSchool(r[0]) : null;
    },
    async createSchool({ name, city, nameKey }) {
      const r = await rest('POST', '/schools', { name, city, name_key: nameKey }, { Prefer: 'return=representation' });
      return mapSchool(r[0]);
    },
    async addStudents(schoolId, rows) {
      if (!rows.length) return;
      await rest('POST', '/students', rows.map((r) => ({ school_id: schoolId, student_id: r.studentId, name: r.name, grade: r.grade })), { Prefer: 'return=minimal' });
    },
    async listStudents(schoolId) {
      const r = await rest('GET', `/students?school_id=eq.${schoolId}&select=student_id,name,grade&order=created_at.asc`);
      return r.map((x) => ({ studentId: x.student_id, name: x.name, grade: x.grade }));
    },
    async reset() {
      await rest('DELETE', '/schools?id=not.is.null', null, { Prefer: 'return=minimal' });
    },
  };
}

function createStore(env = process.env) {
  if (env.SUPABASE_URL && env.SUPABASE_SERVICE_KEY) return supabaseStore(env.SUPABASE_URL, env.SUPABASE_SERVICE_KEY);
  return memoryStore();
}

module.exports = { createStore };
