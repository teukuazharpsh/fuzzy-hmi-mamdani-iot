import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from '../src/db/connection.js';
import { seedDatabase } from '../src/db/seed.js';
import { EventsRepository } from '../src/db/eventsRepo.js';
import { AlarmManager } from '../src/alarms/alarmManager.js';

function makeTel(overrides = {}) {
  return {
    ts_server: '2026-12-16T08:00:00.000Z',
    device_id: 'fuzzy01',
    suhu: 28,
    kelembapan: 60,
    pwm_kipas: 50,
    setpoint_suhu: 27,
    mode: 'auto',
    quality: 'good',
    controller: 'fuzzy',
    ...overrides,
  };
}

describe('Manajemen Alarm (ISA-18.2)', () => {
  it('menerapkan on-delay, anti-duplikat, pengakuan, dan deadband saat kembali normal', () => {
    const db = openDatabase(':memory:');
    try {
      seedDatabase(db);
      const eventsRepo = new EventsRepository(db);
      const mgr = new AlarmManager({ db, eventsRepo });

      const t0 = Date.parse('2026-12-16T08:00:00.000Z');

      // t=0s: suhu 36 >= 35 -> belum memicu karena on_delay_sec = 5
      mgr.evaluateTelemetry(makeTel({ suhu: 36, ts_server: new Date(t0).toISOString() }), t0);
      assert.equal(mgr.list().length, 0);

      // t=3s: masih < 5s -> belum memicu
      mgr.evaluateTelemetry(makeTel({ suhu: 36, ts_server: new Date(t0 + 3000).toISOString() }), t0 + 3000);
      assert.equal(mgr.list().length, 0);

      // t=6s: melewati on_delay 5s -> alarm SUHU_HIGH aktif
      mgr.evaluateTelemetry(makeTel({ suhu: 36, ts_server: new Date(t0 + 6000).toISOString() }), t0 + 6000);
      let active = mgr.list({ status: 'active' });
      assert.equal(active.length, 1);
      assert.equal(active[0].kode, 'SUHU_HIGH');

      // t=10s: kondisi masih tinggi -> tidak boleh duplikat
      mgr.evaluateTelemetry(makeTel({ suhu: 37, ts_server: new Date(t0 + 10000).toISOString() }), t0 + 10000);
      assert.equal(mgr.list().length, 1);

      // Akui alarm oleh operator
      const ackRes = mgr.acknowledge(active[0].id, 'operator');
      assert.equal(ackRes.ok, true);
      assert.equal(ackRes.alarm.status, 'acknowledged');
      assert.equal(ackRes.alarm.acked_by, 'operator');

      // Suhu turun ke 34.7 (> 35 - 0.5 deadband = 34.5) -> tetap belum cleared
      mgr.evaluateTelemetry(makeTel({ suhu: 34.7, ts_server: new Date(t0 + 12000).toISOString() }), t0 + 12000);
      assert.equal(mgr.getActiveByCode('fuzzy01', 'SUHU_HIGH').status, 'acknowledged');

      // Suhu turun ke 34.4 (<= 34.5) -> cleared
      mgr.evaluateTelemetry(makeTel({ suhu: 34.4, ts_server: new Date(t0 + 14000).toISOString() }), t0 + 14000);
      assert.equal(mgr.getActiveByCode('fuzzy01', 'SUHU_HIGH'), null);
      assert.equal(mgr.list({ status: 'cleared' }).length, 1);
    } finally {
      db.close();
    }
  });

  it('memicu alarm COMM_LOST bila telemetri hilang > stale_threshold_sec dan clear saat pulih', () => {
    const db = openDatabase(':memory:');
    try {
      seedDatabase(db);
      const mgr = new AlarmManager({ db });
      const t0 = Date.parse('2026-12-16T08:00:00.000Z');
      mgr.evaluateTelemetry(makeTel({ ts_server: new Date(t0).toISOString() }), t0);

      // 12 detik kemudian -> COMM_LOST critical
      mgr.checkStale('fuzzy01', t0 + 12_000);
      const active = mgr.list({ status: 'active' });
      assert.equal(active.length, 1);
      assert.equal(active[0].kode, 'COMM_LOST');
      assert.equal(active[0].prioritas, 'critical');

      // Telemetri masuk lagi -> COMM_LOST cleared
      mgr.evaluateTelemetry(makeTel({ ts_server: new Date(t0 + 15_000).toISOString() }), t0 + 15_000);
      assert.equal(mgr.getActiveByCode('fuzzy01', 'COMM_LOST'), null);
    } finally {
      db.close();
    }
  });
});
