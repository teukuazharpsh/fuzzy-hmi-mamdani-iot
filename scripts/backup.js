import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from '../src/config/index.js';
import { logger } from '../src/utils/logger.js';
import { openDatabase } from '../src/db/connection.js';

/**
 * Mencadangkan database SQLite menggunakan VACUUM INTO dan merotasi maksimal N salinan.
 */
export function runBackup({ dbPath, backupDir = './backups', keepCopies = 7, timestamp = null } = {}) {
  const absDir = path.resolve(backupDir);
  fs.mkdirSync(absDir, { recursive: true });

  const stamp =
    timestamp ||
    new Date()
      .toISOString()
      .replace(/[-:]/g, '')
      .replace('T', '-')
      .slice(0, 15);
  const targetFile = path.join(absDir, `fuzzy_hmi-${stamp}.db`);
  // Escape tanda kutip tunggal untuk perintah SQL VACUUM INTO
  const escapedTarget = targetFile.replace(/'/g, "''");

  const db = openDatabase(dbPath);
  try {
    db.exec(`VACUUM INTO '${escapedTarget}';`);
  } finally {
    db.close();
  }

  // Rotasi: pertahankan salinan terbaru sebanyak keepCopies
  const files = fs
    .readdirSync(absDir)
    .filter((f) => f.startsWith('fuzzy_hmi-') && f.endsWith('.db'))
    .sort()
    .reverse();

  const removed = [];
  for (const oldFile of files.slice(keepCopies)) {
    fs.unlinkSync(path.join(absDir, oldFile));
    removed.push(oldFile);
  }

  return { targetFile, kept: Math.min(files.length, keepCopies), removed };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = runBackup({
    dbPath: config.DB_PATH,
    backupDir: process.env.BACKUP_DIR || './backups',
    keepCopies: 7,
  });
  logger.info(result, 'Cadangan database selesai');
}
