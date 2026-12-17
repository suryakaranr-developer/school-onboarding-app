// Structured JSON logs to stdout plus an in-memory ring buffer exposed at GET /api/logs (admin only),
// so a QA agent can correlate failed requests with server logs through X-Request-Id.
const crypto = require('crypto');

const buffer = [];
const MAX = 500;

function write(level, msg, meta = {}) {
  const entry = { ts: new Date().toISOString(), level, msg, ...meta };
  buffer.push(entry);
  if (buffer.length > MAX) buffer.shift();
  console.log(JSON.stringify(entry));
}

function requestLogger(req, res, next) {
  const requestId = req.headers['x-request-id'] || crypto.randomUUID();
  req.requestId = requestId;
  res.setHeader('X-Request-Id', requestId);
  const t0 = Date.now();
  res.on('finish', () => {
    if (req.path.startsWith('/static') || req.path === '/healthz' || req.path === '/api/logs') return;
    write(res.statusCode >= 500 ? 'error' : 'info', 'request', {
      requestId,
      method: req.method,
      path: req.path,
      status: res.statusCode,
      ms: Date.now() - t0,
      user: req.user ? req.user.username : undefined,
    });
  });
  next();
}

module.exports = { log: write, requestLogger, recent: (n = 200) => buffer.slice(-n) };
