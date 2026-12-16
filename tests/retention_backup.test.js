import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDatabase } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrate.js';
import { runRetentionJob } from '../src/jobs/retentionJob.js';
import { runBackup } from '../scripts/backup.js';

describe('Retensi Harian & Cadangan Database (VACUUM INTO)', () => {
  it('meringkas telemetri > 14 hari ke telemetry_1m, menghapus mentah lama, dan membersihkan telemetry_1m > 365 hari', () => {
    const db = openDatabase(':memory:');
    try {
      runMigrations(db);
      const now = new Date('2026-12-16T08:00:00.000Z');
      const oldTs1 = new Date(now.getTime() - 20 * 86400_000).toISOString();
      const oldTs2 = new Date(now.getTime() - 20 * 86400_000 + 15_000).toISOString();
      const recentTs = new Date(now.getTime() - 2 * 86400_000).toISOString();

      const ins = db.prepare(`
        INSERT INTO telemetry (ts_device, ts_server, suhu, kelembapan, pwm_kipas, setpoint_suhu, mode, quality, controller, device_id)
        VALUES (?, ?, ?, ?, ?, ?, 'auto', ?, 'fuzzy', 'fuzzy01')
      `);
      ins.run(oldTs1, oldTs1, 30, 60, 50, 27, 'good');
      ins.run(oldTs2, oldTs2, 32, 64, 70, 27, 'bad');
      ins.run(recentTs, recentTs, 27, 55, 35, 27, 'good');

      // Sisipkan bucket lama (> 365 hari) di telemetry_1m
      const veryOldBucket = new Date(now.getTime() - 400 * 86400_000).toISOString().slice(0, 16) + ':00.000Z';
      db.prepare(`
        INSERT INTO telemetry_1m (bucket_ts, device_id, suhu_avg, suhu_min, suhu_max, kelembapan_avg, kelembapan_min, kelembapan_max, pwm_avg, pwm_min, pwm_max, sample_count, bad_count)
        VALUES (?, 'fuzzy01', 28, 28, 28, 60, 60, 60, 40, 40, 40, 1, 0)
      `).run(veryOldBucket);

      const summary = runRetentionJob(db, {
        rawRetentionDays: 14,
        aggRetentionDays: 365,
        now,
      });

      assert.equal(summary.aggregatedBuckets, 1);
      assert.equal(summary.deletedRaw, 2);
      assert.equal(summary.deletedAgg, 1);

      const remainingRaw = db.prepare('SELECT COUNT(*) AS c FROM telemetry').get().c;
      assert.equal(remainingRaw, 1);

      const aggRows = db.prepare('SELECT * FROM telemetry_1m').all();
      assert.equal(aggRows.length, 1);
      assert.equal(aggRows[0].suhu_avg, 31);
      assert.equal(aggRows[0].sample_count, 2);
      assert.equal(aggRows[0].bad_count, 1);
    } finally {
      db.close();
    }
  });

  it('mencadangkan database dengan VACUUM INTO dan merotasi maksimal 7 salinan', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fuzzy-hmi-backup-'));
    const dbPath = path.join(tmpDir, 'main.db');
    const backupDir = path.join(tmpDir, 'backups');

    try {
      const db = openDatabase(dbPath);
      runMigrations(db);
      db.close();

      for (let i = 1; i <= 9; i++) {
        runBackup({
          dbPath,
          backupDir,
          keepCopies: 7,
          timestamp: `20261216-00000${i}`,
        });
      }

      const files = fs.readdirSync(backupDir).sort();
      assert.equal(files.length, 7);
      assert.equal(files[0], 'fuzzy_hmi-20261216-000003.db');
      assert.equal(files[6], 'fuzzy_hmi-20261216-000009.db');

      // Pastikan berkas cadangan valid saat dibuka
      const bdb = openDatabase(path.join(backupDir, files[6]));
      const row = bdb.prepare('SELECT COUNT(*) AS c FROM schema_version').get();
      bdb.close();
      assert.equal(row.c, 1);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
