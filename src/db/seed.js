import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import { config } from '../config/index.js';
import { logger } from '../utils/logger.js';
import { openDatabase } from './connection.js';
import { runMigrations } from './migrate.js';

// Konfigurasi awal Fuzzy Mamdani (versi 1) sesuai spesifikasi proyek
export const INITIAL_FUZZY_DEFINITION = {
  variables: {
    suhu: {
      universe: [20, 40],
      unit: '°C',
      sets: {
        dingin: { type: 'trapezoid', points: [20, 20, 22, 28] },
        normal: { type: 'triangle', points: [24, 30, 30, 36] },
        panas: { type: 'trapezoid', points: [29, 36, 40, 40] },
      },
    },
    kelembapan: {
      universe: [30, 90],
      unit: '%',
      sets: {
        kering: { type: 'trapezoid', points: [30, 30, 40, 60] },
        normal: { type: 'triangle', points: [40, 60, 60, 80] },
        lembap: { type: 'trapezoid', points: [60, 80, 90, 90] },
      },
    },
    pwm_kipas: {
      universe: [0, 100],
      unit: '%',
      sets: {
        rendah: { type: 'trapezoid', points: [0, 0, 20, 50] },
        sedang: { type: 'triangle', points: [25, 50, 50, 75] },
        tinggi: { type: 'trapezoid', points: [50, 80, 100, 100] },
      },
    },
  },
  rules: [
    { suhu: 'dingin', kelembapan: 'kering', output: 'rendah' },
    { suhu: 'dingin', kelembapan: 'normal', output: 'rendah' },
    { suhu: 'dingin', kelembapan: 'lembap', output: 'sedang' },
    { suhu: 'normal', kelembapan: 'kering', output: 'rendah' },
    { suhu: 'normal', kelembapan: 'normal', output: 'sedang' },
    { suhu: 'normal', kelembapan: 'lembap', output: 'tinggi' },
    { suhu: 'panas', kelembapan: 'kering', output: 'sedang' },
    { suhu: 'panas', kelembapan: 'normal', output: 'tinggi' },
    { suhu: 'panas', kelembapan: 'lembap', output: 'tinggi' },
  ],
  defuzzification: {
    method: 'centroid',
    resolution: 0.5,
  },
};

export const INITIAL_ALARM_CONFIG = [
  { kunci: 'suhu_high_limit', nilai: 35 },
  { kunci: 'suhu_low_limit', nilai: 22 },
  { kunci: 'suhu_approaching_margin', nilai: 2 },
  { kunci: 'deadband', nilai: 0.5 },
  { kunci: 'on_delay_sec', nilai: 5 },
  { kunci: 'stale_threshold_sec', nilai: 10 },
  { kunci: 'alarms_per_hour_ref', nilai: 5 },
  { kunci: 'saturation_delay_sec', nilai: 60 },
];

/**
 * Mengisi data awal secara idempoten (pengguna awal, fuzzy_config v1, alarm_config awal).
 */
export function seedDatabase(db, seedPasswords = {}) {
  const now = new Date().toISOString();
  const passwords = {
    viewer: seedPasswords.viewer ?? config.SEED_VIEWER_PASS,
    operator: seedPasswords.operator ?? config.SEED_OPERATOR_PASS,
    engineer: seedPasswords.engineer ?? config.SEED_ENGINEER_PASS,
  };

  runMigrations(db);

  db.exec('BEGIN');
  try {
    // 1. Pengguna awal untuk ketiga peran
    const insertUser = db.prepare(`
      INSERT OR IGNORE INTO users (username, password_hash, role, aktif, dibuat_pada)
      VALUES (?, ?, ?, 1, ?)
    `);

    const initialUsers = [
      { username: 'viewer', password: passwords.viewer, role: 'viewer' },
      { username: 'operator', password: passwords.operator, role: 'operator' },
      { username: 'engineer', password: passwords.engineer, role: 'engineer' },
    ];

    for (const user of initialUsers) {
      const hash = bcrypt.hashSync(user.password, 10);
      insertUser.run(user.username, hash, user.role, now);
    }

    // 2. Konfigurasi fuzzy versi 1
    db.prepare(`
      INSERT OR IGNORE INTO fuzzy_config (versi, aktif, definisi, dibuat_oleh, ts)
      VALUES (1, 1, ?, 'system', ?)
    `).run(JSON.stringify(INITIAL_FUZZY_DEFINITION), now);

    // 3. Konfigurasi ambang alarm awal
    const insertAlarmConfig = db.prepare(`
      INSERT OR IGNORE INTO alarm_config (kunci, nilai, versi, diubah_oleh, ts)
      VALUES (?, ?, 1, 'system', ?)
    `);

    for (const item of INITIAL_ALARM_CONFIG) {
      insertAlarmConfig.run(item.kunci, item.nilai, now);
    }

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

// Jalankan langsung bila dipanggil sebagai skrip CLI
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const db = openDatabase(config.DB_PATH);
  try {
    seedDatabase(db);
    logger.info({ dbPath: config.DB_PATH }, 'Seed database selesai');
  } finally {
    db.close();
  }
}
