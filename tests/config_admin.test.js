import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { openDatabase } from '../src/db/connection.js';
import { seedDatabase, INITIAL_FUZZY_DEFINITION } from '../src/db/seed.js';
import { TelemetryBuffer } from '../src/db/telemetryBuffer.js';
import { DeviceRepository } from '../src/db/deviceRepo.js';
import { TelemetryRepository } from '../src/db/telemetryRepo.js';
import { EventsRepository } from '../src/db/eventsRepo.js';
import { AuditRepository } from '../src/db/auditRepo.js';
import { AlarmManager } from '../src/alarms/alarmManager.js';
import { createRuntimeState } from '../src/state/runtimeState.js';
import { createApp } from '../src/api/app.js';

function createAdminTestServer() {
  const db = openDatabase(':memory:');
  seedDatabase(db, {
    viewer: 'v-pass',
    operator: 'o-pass',
    engineer: 'e-pass',
  });

  const eventsRepo = new EventsRepository(db);
  const app = createApp({
    db,
    config: {
      JWT_SECRET: 'test_secret_minimal_32_karakter_aman',
      JWT_EXPIRES_IN: '1h',
      COOKIE_SECURE: false,
      TOPIC_ROOT: 'polindo/lab1/zona1/fuzzy01',
    },
    runtimeState: createRuntimeState({ db }),
    deviceRepo: new DeviceRepository(db),
    mqttClient: { isConnected: () => true, publishCommand: async () => ({}) },
    pipeline: { getStats: () => ({ validCount: 0, rejectedCount: 0, messagesPerMin: 0, lastLatencyMs: null, lastTelemetryAt: null }) },
    telemetryBuffer: new TelemetryBuffer(db),
    telemetryRepo: new TelemetryRepository(db),
    eventsRepo,
    auditRepo: new AuditRepository(db),
    alarmManager: new AlarmManager({ db, eventsRepo }),
  });

  const server = http.createServer(app);
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({
        db,
        baseUrl: `http://127.0.0.1:${port}`,
        close: () =>
          new Promise((res) => {
            server.close(() => {
              db.close();
              res();
            });
          }),
      });
    });
  });
}

describe('Konfigurasi Fuzzy Berversi, Ambang Alarm & Manajemen Pengguna', () => {
  it('membuat versi baru fuzzy tanpa menimpa versi lama, memulihkan versi 1, dan mengelola pengguna', async () => {
    const ctx = await createAdminTestServer();
    try {
      // Login operator -> ditolak akses /api/users (403)
      const opLogin = await fetch(`${ctx.baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'operator', password: 'o-pass' }),
      });
      const opCookie = opLogin.headers.get('set-cookie').split(';')[0];
      const opUsers = await fetch(`${ctx.baseUrl}/api/users`, { headers: { Cookie: opCookie } });
      assert.equal(opUsers.status, 403);
      const opGitPull = await fetch(`${ctx.baseUrl}/api/system/git-pull`, {
        method: 'POST',
        headers: { Cookie: opCookie },
      });
      assert.equal(opGitPull.status, 403);

      // Login engineer
      const engLogin = await fetch(`${ctx.baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'engineer', password: 'e-pass' }),
      });
      const engCookie = engLogin.headers.get('set-cookie').split(';')[0];

      // Buat versi fuzzy baru (v2)
      const v2Def = structuredClone(INITIAL_FUZZY_DEFINITION);
      v2Def.variables.suhu.sets.dingin.points = [20, 20, 23, 28];
      const postFuzzy = await fetch(`${ctx.baseUrl}/api/fuzzy/config`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: engCookie },
        body: JSON.stringify({ definisi: v2Def }),
      });
      assert.equal(postFuzzy.status, 201);
      const postData = await postFuzzy.json();
      assert.equal(postData.config.versi, 2);

      // Daftar versi memiliki 2 baris (v1 tetap ada)
      const versRes = await fetch(`${ctx.baseUrl}/api/fuzzy/versions`);
      const versData = await versRes.json();
      assert.equal(versData.versions.length, 2);

      // Pulihkan versi 1
      const v1Row = versData.versions.find((v) => v.versi === 1);
      const restoreRes = await fetch(`${ctx.baseUrl}/api/fuzzy/versions/${v1Row.id}/restore`, {
        method: 'POST',
        headers: { Cookie: engCookie },
      });
      assert.equal(restoreRes.status, 200);
      const restored = await restoreRes.json();
      assert.equal(restored.config.versi, 1);

      // Tambah pengguna baru dan pastikan password_hash tidak pernah terekspos
      const newUserRes = await fetch(`${ctx.baseUrl}/api/users`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: engCookie },
        body: JSON.stringify({ username: 'teknisi1', password: 'secret123', role: 'operator' }),
      });
      assert.equal(newUserRes.status, 201);
      const usersList = await (await fetch(`${ctx.baseUrl}/api/users`, { headers: { Cookie: engCookie } })).json();
      assert.equal(usersList.users.length, 4);
      assert.ok(usersList.users.every((u) => u.password_hash === undefined));
    } finally {
      await ctx.close();
    }
  });
});
