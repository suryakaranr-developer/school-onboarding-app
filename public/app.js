const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const page = document.body.dataset.page;

async function api(path, opts) {
  const res = await fetch('/api' + path, opts);
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

async function renderNav() {
  const nav = $('#nav');
  const me = page === 'login' ? null : await api('/auth/me');
  const user = me && me.ok ? me.data.user : null;
  nav.innerHTML = `<a class="brand" href="/">Springfield School Portal</a>` + (user
    ? `<nav><a href="/dashboard">Dashboard</a><a href="/schools">Schools</a>${user.role === 'admin' ? '<a href="/onboarding">Onboard school</a>' : ''}
       <span class="who">${esc(user.username)} (${esc(user.role)})</span><button id="logout" type="button">Sign out</button></nav>` : '');
  const out = $('#logout');
  if (out) out.onclick = async () => { await api('/auth/logout', { method: 'POST' }); location.href = '/login'; };
  return user;
}

const pages = {
  login() {
    $('#login-form').onsubmit = async (e) => {
      e.preventDefault();
      const err = $('#login-error');
      err.textContent = '';
      const r = await api('/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: $('#username').value, password: $('#password').value }) });
      if (r.ok) location.href = '/dashboard';
      else err.textContent = r.data.error || 'Sign in failed';
    };
  },

  async dashboard(user) {
    $('#welcome').textContent = `Signed in as ${user.username} (${user.role}).`;
    if (user.role === 'admin') document.querySelector('.admin-only').hidden = false;
    const r = await api('/schools');
    $('#school-count').textContent = r.ok ? r.data.schools.length : '–';
  },

  async schools() {
    const r = await api('/schools');
    const body = $('#schools-table tbody');
    const list = r.ok ? r.data.schools : [];
    $('#schools-empty').hidden = list.length > 0;
    body.innerHTML = list.map((s) => `<tr>
      <td><a href="/schools/${esc(s.id)}">${esc(s.name)}</a></td>
      <td>${esc(s.city)}</td>
      <td class="student-count">${esc(s.students ?? 0)}</td>
      <td>${new Date(s.createdAt).toLocaleDateString()}</td></tr>`).join('');
  },

  async school() {
    const id = location.pathname.split('/').pop();
    const r = await api('/schools/' + encodeURIComponent(id));
    if (!r.ok) { $('#school-error').textContent = r.data.error || 'Could not load school'; return; }
    $('#school-name').textContent = r.data.school.name;
    $('#school-meta').textContent = `${r.data.school.city} · ${r.data.students.length} student(s)`;
    $('#students-table tbody').innerHTML = r.data.students.map((s) => `<tr><td>${esc(s.studentId)}</td><td>${esc(s.name)}</td><td>${esc(s.grade)}</td></tr>`).join('');
  },

  onboarding() {
    const fields = ['schoolName', 'city', 'studentsCsv'];
    const clear = () => { fields.forEach((f) => { $('#err-' + f).textContent = ''; $('#' + f).removeAttribute('aria-invalid'); }); $('#result').innerHTML = ''; };
    $('#onboarding-form').onsubmit = async (e) => {
      e.preventDefault();
      clear();
      const btn = $('#submit-btn');
      btn.disabled = true;
      try {
        const r = await api('/schools', { method: 'POST', body: new FormData(e.target) });
        if (r.ok) {
          const d = r.data;
          $('#result').innerHTML = `<div class="banner ok" id="success">School created. ${esc(d.imported)} student(s) imported.${d.duplicates.length ? ` Duplicate student IDs reported: ${esc(d.duplicates.join(', '))}.` : ''}
            <a href="/schools/${esc(d.school.id)}">View school</a></div>`;
          e.target.reset();
          return;
        }
        const errors = Object.entries(r.data.errors || {});
        if (!errors.length) {
          $('#result').innerHTML = `<div class="banner bad">${esc(r.data.error || 'Something went wrong')}</div>`;
          return;
        }
        errors.slice(0, 1).forEach(([field, msg]) => {
          const el = $('#err-' + field);
          if (el) el.textContent = msg;
          const input = $('#' + field);
          if (input) input.setAttribute('aria-invalid', 'true');
        });
        $('#result').innerHTML = `<div class="banner bad">Please fix the highlighted fields. Nothing was saved.</div>`;
      } finally {
        btn.disabled = false;
      }
    };
  },

  denied() {},
};

(async () => {
  const user = await renderNav();
  if (page !== 'login' && page !== 'denied' && !user) { location.href = '/login'; return; }
  if (pages[page]) pages[page](user);
})();
