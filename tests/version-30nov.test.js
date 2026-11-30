// 30-nov-2026 (Roberto): la pantalla pregunta la versión publicada para recargarse sola si cambió.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const TEST_DB = path.join(__dirname, '..', 'data', 'test-version-30nov.db');
for(const f of [TEST_DB, TEST_DB + '-wal', TEST_DB + '-shm']) if(fs.existsSync(f)) fs.unlinkSync(f);
process.env.TEST_DB_PATH = TEST_DB;
const app = require('../server/index');
let server;
test.before(async () => { await new Promise(r => { server = app.listen(3976, r); }); });
test.after(() => server.close());
test('VER-1: /api/version responde sin sesión y sin caché', async () => {
  const r = await fetch('http://localhost:3976/api/version');
  assert.equal(r.status, 200);
  assert.match(r.headers.get('cache-control') || '', /no-store/);
  const d = await r.json(); assert.ok(d.version);
  const d2 = await (await fetch('http://localhost:3976/api/version')).json();
  assert.equal(d2.version, d.version, 'estable mientras no se publique otra');
});
