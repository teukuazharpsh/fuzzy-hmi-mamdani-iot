import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrate.js';
import { TelemetryBuffer } from '../src/db/telemetryBuffer.js';
import { DeviceRepository } from '../src/db/deviceRepo.js';
import { parseTelemetryPayload } from '../src/mqtt/schemas.js';
import { createMqttPipeline } from '../src/mqtt/pipeline.js';

const TOPIC_ROOT = 'polindo/lab1/zona1/fuzzy01';

function makeValidPayload(overrides = {}) {
  return {
    ts: '2026-12-16T08:00:00.000Z',
    input: { suhu: 29.5, kelembapan: 65.0 },
    output: { pwm_kipas: 55.2 },
    setpoint: { suhu: 27.0 },
    mode: 'auto',
    quality: 'good',
    controller: 'fuzzy',
    ...overrides,
  };
}

describe('Validasi Payload MQTT & Buffer Penulisan Batch', () => {
  it('menerima payload telemetri valid dan menolak payload cacat tanpa crash', () => {
    const valid = parseTelemetryPayload(JSON.stringify(makeValidPayload()), 'fuzzy01');
    assert.equal(valid.ok, true);
    assert.equal(valid.data.device_id, 'fuzzy01');

    const badJson = parseTelemetryPayload('{bukan json');
    assert.equal(badJson.ok, false);

    const outOfRange = parseTelemetryPayload(
      JSON.stringify(makeValidPayload({ output: { pwm_kipas: 150 } }))
    );
    assert.equal(outOfRange.ok, false);

    const badMode = parseTelemetryPayload(
      JSON.stringify(makeValidPayload({ mode: 'turbolag' }))
    );
    assert.equal(badMode.ok, false);
  });

  it('menulis batch ke SQLite saat mencapai maxRows atau saat stop() dipanggil', () => {
    const db = openDatabase(':memory:');
    try {
      runMigrations(db);
      const buffer = new TelemetryBuffer(db, { flushIntervalMs: 60_000, maxRows: 3 });

      const baseRow = {
        ts_device: '2026-12-16T08:00:00.000Z',
        ts_server: '2026-12-16T08:00:00.100Z',
        suhu: 28,
        kelembapan: 60,
        pwm_kipas: 40,
        setpoint_suhu: 27,
        mode: 'auto',
        quality: 'good',
        controller: 'fuzzy',
        device_id: 'fuzzy01',
      };

      buffer.push(baseRow);
      buffer.push(baseRow);
      assert.equal(buffer.getStats().bufferedCount, 2);
      assert.equal(db.prepare('SELECT COUNT(*) AS c FROM telemetry').get().c, 0);

      // Baris ke-3 memicu flush otomatis
      buffer.push(baseRow);
      assert.equal(buffer.getStats().bufferedCount, 0);
      assert.equal(db.prepare('SELECT COUNT(*) AS c FROM telemetry').get().c, 3);

      // Baris ke-4 tersimpan saat stop() / SIGTERM
      buffer.push(baseRow);
      assert.equal(buffer.getStats().bufferedCount, 1);
      buffer.stop();
      assert.equal(db.prepare('SELECT COUNT(*) AS c FROM telemetry').get().c, 4);
    } finally {
      db.close();
    }
  });

  it('integrasi alur MQTT pipeline -> buffer -> SQLite telemetry & devices', () => {
    const db = openDatabase(':memory:');
    try {
      runMigrations(db);
      const buffer = new TelemetryBuffer(db, { flushIntervalMs: 60_000, maxRows: 10 });
      const deviceRepo = new DeviceRepository(db);
      const pipeline = createMqttPipeline({
        topicRoot: TOPIC_ROOT,
        telemetryBuffer: buffer,
        deviceRepo,
      });

      // 1. Status LWT online
      const stRes = pipeline.handleMessage(`${TOPIC_ROOT}/status`, Buffer.from('online'));
      assert.equal(stRes.accepted, true);

      // 2. Telemetri tidak valid ditolak
      const badRes = pipeline.handleMessage(`${TOPIC_ROOT}/telemetry`, Buffer.from('{"bad":true}'));
      assert.equal(badRes.accepted, false);

      // 3. Telemetri valid masuk buffer dan memperbarui perangkat
      const goodRes = pipeline.handleMessage(
        `${TOPIC_ROOT}/telemetry`,
        Buffer.from(JSON.stringify(makeValidPayload({ rssi: -61, firmware: 'sim-1.0.0' })))
      );
      assert.equal(goodRes.accepted, true);

      buffer.flush();

      const rows = db.prepare('SELECT * FROM telemetry').all();
      assert.equal(rows.length, 1);
      assert.equal(rows[0].suhu, 29.5);
      assert.equal(rows[0].device_id, 'fuzzy01');

      const device = deviceRepo.getById('fuzzy01');
      assert.ok(device);
      assert.equal(device.status, 'online');
      assert.equal(device.rssi_terakhir, -61);
      assert.equal(device.firmware, 'sim-1.0.0');

      const stats = pipeline.getStats();
      assert.equal(stats.validCount, 1);
      assert.equal(stats.rejectedCount, 1);
    } finally {
      db.close();
    }
  });
});
