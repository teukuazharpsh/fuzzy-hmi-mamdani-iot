import { fileURLToPath } from 'node:url';
import { config } from '../config/index.js';
import { logger } from '../utils/logger.js';
import { openDatabase } from './connection.js';
import { migration001 } from './migrations/001_initial.js';

const MIGRATIONS = [migration001];

/**
 * Menjalankan seluruh migrasi database yang belum diterapkan secara berurutan.
 * @returns {number[]} Daftar versi migrasi yang baru diterapkan
 */
export function runMigrations(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_version (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);

  const appliedRows = db.prepare('SELECT version FROM schema_version').all();
  const appliedVersions = new Set(appliedRows.map((row) => row.version));
  const newlyApplied = [];

  for (const migration of MIGRATIONS) {
    if (appliedVersions.has(migration.version)) {
      continue;
    }

    db.exec('BEGIN');
    try {
      migration.up(db);
      db.prepare(
        'INSERT INTO schema_version (version, name, applied_at) VALUES (?, ?, ?)'
      ).run(migration.version, migration.name, new Date().toISOString());
      db.exec('COMMIT');
      newlyApplied.push(migration.version);
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }

  return newlyApplied;
}

// Jalankan langsung bila dipanggil sebagai skrip CLI
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const db = openDatabase(config.DB_PATH);
  try {
    const applied = runMigrations(db);
    logger.info({ applied, dbPath: config.DB_PATH }, 'Migrasi database selesai');
  } finally {
    db.close();
  }
}
