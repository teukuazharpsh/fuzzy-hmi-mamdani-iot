import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrate.js';
import { TelemetryBuffer } from '../src/db/telemetryBuffer.js';
import { TelemetryRepository } from '../src/db/telemetryRepo.js';
import { EventsRepository } from '../src/db/eventsRepo.js';

describe('Repositori Telemetri Historis, Events, dan Ekspor CSV', () => {
  it('melakukan downsampling maksimal 2000 titik dan memilih resolusi 1m otomatis pada rentang > 6 jam', () => {
    const db = openDatabase(':memory:');
    try {
      runMigrations(db);
      const buf = new TelemetryBuffer(db, { maxRows: 5000 });

      const baseMs = Date.parse('2026-12-16T00:00:00.000Z');
      for (let i = 0; i < 2500; i++) {
        const ts = new Date(baseMs + i * 1000).toISOString();
        buf.push({
          ts_device: ts,
          ts_server: ts,
          suhu: 28 + (i % 5),
          kelembapan: 60,
          pwm_kipas: 50,
          setpoint_suhu: 27,
          mode: 'auto',
          quality: i % 100 === 0 ? 'bad' : 'good',
          controller: 'fuzzy',
          device_id: 'fuzzy01',
        });
      }
      buf.flush();

      const repo = new TelemetryRepository(db);
      const rawRes = repo.query({
        from: '2026-12-16T00:00:00.000Z',
        to: '2026-12-16T01:00:00.000Z',
        resolution: 'auto',
        maxPoints: 2000,
      });
      assert.equal(rawRes.resolution, 'raw');
      assert.equal(rawRes.points.length, 2000);

      // Rentang > 6 jam otomatis memilih resolusi 1m
      const aggRes = repo.query({
        from: '2026-12-16T00:00:00.000Z',
        to: '2026-12-16T12:00:00.000Z',
        resolution: 'auto',
        maxPoints: 2000,
      });
      assert.equal(aggRes.resolution, '1m');
      assert.ok(aggRes.points.length > 0 && aggRes.points.length < 100);

      const stats = repo.getStats({
        from: '2026-12-16T00:00:00.000Z',
        to: '2026-12-16T01:00:00.000Z',
      });
      assert.equal(stats.sampleCount, 2500);
      assert.equal(stats.badCount, 25);
      assert.equal(stats.suhuMin, 28);
      assert.equal(stats.suhuMax, 32);

      const csv = repo.exportCsv({
        from: '2026-12-16T00:00:00.000Z',
        to: '2026-12-16T00:00:05.000Z',
      });
      const lines = csv.split('\n');
      assert.ok(lines[0].startsWith('ts_device,ts_server,device_id,suhu'));
      assert.equal(lines.length, 7); // header + 6 baris (t=0..5)
    } finally {
      db.close();
    }
  });

  it('mencatat dan mengambil events penanda grafik', () => {
    const db = openDatabase(':memory:');
    try {
      runMigrations(db);
      const eventsRepo = new EventsRepository(db);
      eventsRepo.record({
        ts: '2026-12-16T08:10:00.000Z',
        device_id: 'fuzzy01',
        jenis: 'setpoint_change',
        detail: { from: 27, to: 25 },
      });

      const list = eventsRepo.list({
        from: '2026-12-16T08:00:00.000Z',
        to: '2026-12-16T09:00:00.000Z',
      });
      assert.equal(list.length, 1);
      assert.equal(list[0].jenis, 'setpoint_change');
      assert.equal(list[0].detail.to, 25);
    } finally {
      db.close();
    }
  });
});
