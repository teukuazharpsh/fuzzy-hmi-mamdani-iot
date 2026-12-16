import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { openDatabase } from '../src/db/connection.js';
import { seedDatabase } from '../src/db/seed.js';
import { TelemetryBuffer } from '../src/db/telemetryBuffer.js';
import { DeviceRepository } from '../src/db/deviceRepo.js';
import { TelemetryRepository } from '../src/db/telemetryRepo.js';
import { EventsRepository } from '../src/db/eventsRepo.js';
import { AuditRepository } from '../src/db/auditRepo.js';
import { createRuntimeState } from '../src/state/runtimeState.js';
import { createApp } from '../src/api/app.js';

function createTestServer() {
  const db = openDatabase(':memory:');
  seedDatabase(db, {
    viewer: 'viewer-pass',
    operator: 'operator-pass',
    engineer: 'engineer-pass',
  });

  const published = [];
  const mockMqtt = {
    isConnected: () => true,
    publishCommand: async (subtopic, payload) => {
      published.push({ subtopic, payload });
      return { topic: `polindo/lab1/zona1/fuzzy01/cmd/${subtopic}`, body: JSON.stringify(payload) };
    },
  };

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
    mqttClient: mockMqtt,
    pipeline: { getStats: () => ({ validCount: 0, rejectedCount: 0, messagesPerMin: 0, lastLatencyMs: null, lastTelemetryAt: null }) },
    telemetryBuffer: new TelemetryBuffer(db),
    telemetryRepo: new TelemetryRepository(db),
    eventsRepo: new EventsRepository(db),
    auditRepo: new AuditRepository(db),
  });

  const server = http.createServer(app);
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({
        db,
        published,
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

describe('Autentikasi JWT, RBAC & Perintah Terkontrol', () => {
  it('menolak akses /api/cmd tanpa login (401), menolak viewer (403), dan mengizinkan operator (200)', async () => {
    const ctx = await createTestServer();
    try {
      // 1. Tanpa login -> 401
      const unauthRes = await fetch(`${ctx.baseUrl}/api/cmd/setpoint`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ setpoint: 26 }),
      });
      assert.equal(unauthRes.status, 401);

      // 2. Login sebagai viewer -> 403 saat kirim perintah
      const loginViewer = await fetch(`${ctx.baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'viewer', password: 'viewer-pass' }),
      });
      assert.equal(loginViewer.status, 200);
      const viewerCookie = loginViewer.headers.get('set-cookie').split(';')[0];

      const viewerCmd = await fetch(`${ctx.baseUrl}/api/cmd/setpoint`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: viewerCookie },
        body: JSON.stringify({ setpoint: 26 }),
      });
      assert.equal(viewerCmd.status, 403);

      // 3. Login sebagai operator -> 200, publish MQTT, catat audit_log & events
      const loginOp = await fetch(`${ctx.baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'operator', password: 'operator-pass' }),
      });
      assert.equal(loginOp.status, 200);
      const opCookie = loginOp.headers.get('set-cookie').split(';')[0];

      const opCmd = await fetch(`${ctx.baseUrl}/api/cmd/setpoint`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: opCookie },
        body: JSON.stringify({ setpoint: 25.5 }),
      });
      assert.equal(opCmd.status, 200);
      assert.equal(ctx.published.length, 1);
      assert.equal(ctx.published[0].subtopic, 'setpoint');
      assert.equal(ctx.published[0].payload.setpoint, 25.5);

      const audits = ctx.db.prepare("SELECT * FROM audit_log WHERE aksi = 'cmd_setpoint'").all();
      assert.equal(audits.length, 1);
      assert.equal(audits[0].user, 'operator');

      const events = ctx.db.prepare("SELECT * FROM events WHERE jenis = 'setpoint_change'").all();
      assert.equal(events.length, 1);

      // 4. Validasi rentang ditolak (400)
      const badRange = await fetch(`${ctx.baseUrl}/api/cmd/setpoint`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: opCookie },
        body: JSON.stringify({ setpoint: 99 }),
      });
      assert.equal(badRange.status, 400);
    } finally {
      await ctx.close();
    }
  });
});
