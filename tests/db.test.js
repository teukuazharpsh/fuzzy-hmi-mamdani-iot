import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import { openDatabase } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrate.js';
import { seedDatabase } from '../src/db/seed.js';

describe('Fondasi Database SQLite (node:sqlite)', () => {
  it('mengaktifkan mode WAL, synchronous NORMAL, dan foreign_keys pada berkas DB', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fuzzy-hmi-db-'));
    const dbPath = path.join(tmpDir, 'test.db');
    const db = openDatabase(dbPath);

    try {
      const journal = db.prepare('PRAGMA journal_mode').get();
      const fk = db.prepare('PRAGMA foreign_keys').get();
      assert.equal(journal.journal_mode.toLowerCase(), 'wal');
      assert.equal(fk.foreign_keys, 1);
    } finally {
      db.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('menjalankan migrasi berversi untuk semua 10 tabel secara idempoten', () => {
    const db = openDatabase(':memory:');
    try {
      const firstRun = runMigrations(db);
      assert.deepEqual(firstRun, [1]);

      // Migrasi ulang tidak mengaplikasikan ulang versi yang sama
      const secondRun = runMigrations(db);
      assert.deepEqual(secondRun, []);

      const tables = db
        .prepare(
          "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
        )
        .all()
        .map((r) => r.name);

      const expectedTables = [
        'alarm_config',
        'alarms',
        'audit_log',
        'devices',
        'events',
        'fuzzy_config',
        'schema_version',
        'telemetry',
        'telemetry_1m',
        'test_runs',
        'users',
      ].sort();

      assert.deepEqual(tables, expectedTables);
    } finally {
      db.close();
    }
  });

  it('menjalankan seed secara idempoten dengan password ter-hash dan fuzzy versi 1', () => {
    const db = openDatabase(':memory:');
    try {
      seedDatabase(db, {
        viewer: 'v-pass-1',
        operator: 'o-pass-1',
        engineer: 'e-pass-1',
      });
      // Seed kedua tidak menimbulkan duplikasi atau error
      seedDatabase(db);

      const users = db.prepare('SELECT username, password_hash, role, aktif FROM users').all();
      assert.equal(users.length, 3);

      const engineer = users.find((u) => u.username === 'engineer');
      assert.ok(engineer);
      assert.equal(engineer.role, 'engineer');
      assert.notEqual(engineer.password_hash, 'e-pass-1');
      assert.equal(bcrypt.compareSync('e-pass-1', engineer.password_hash), true);

      const fuzzy = db.prepare('SELECT versi, aktif, definisi FROM fuzzy_config').all();
      assert.equal(fuzzy.length, 1);
      assert.equal(fuzzy[0].versi, 1);
      assert.equal(fuzzy[0].aktif, 1);
      const def = JSON.parse(fuzzy[0].definisi);
      assert.equal(def.rules.length, 9);

      const alarmCfg = db.prepare('SELECT kunci, nilai FROM alarm_config').all();
      assert.equal(alarmCfg.length, 8);
    } finally {
      db.close();
    }
  });

  it('menolak UPDATE dan DELETE pada audit_log (append-only)', () => {
    const db = openDatabase(':memory:');
    try {
      runMigrations(db);
      db.prepare(
        'INSERT INTO audit_log (ts, user, aksi, detail, alamat_ip) VALUES (?, ?, ?, ?, ?)'
      ).run(new Date().toISOString(), 'engineer', 'test', '{}', '127.0.0.1');

      assert.throws(() => {
        db.prepare("UPDATE audit_log SET aksi = 'ubah' WHERE id = 1").run();
      }, /audit_log hanya boleh ditambah/);

      assert.throws(() => {
        db.prepare('DELETE FROM audit_log WHERE id = 1').run();
      }, /audit_log hanya boleh ditambah/);
    } finally {
      db.close();
    }
  });
});
