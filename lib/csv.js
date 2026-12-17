const REQUIRED = ['studentId', 'name', 'grade'];

function parseCsv(buffer) {
  const lines = buffer.toString('utf8').replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim());
  const header = (lines.shift() || '').split(',').map((h) => h.trim());
  const rows = lines.map((l) => {
    const cells = l.split(',').map((c) => c.trim());
    return Object.fromEntries(header.map((h, i) => [h, cells[i] || '']));
  });
  return { header, rows, missing: REQUIRED.filter((c) => !header.includes(c)) };
}

module.exports = { parseCsv };
