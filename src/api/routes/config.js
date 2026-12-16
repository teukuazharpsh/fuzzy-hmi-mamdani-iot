import express from 'express';
import { z } from 'zod';
import { fuzzyDefinitionSchema } from '../../fuzzy/schema.js';
import { evaluateMamdani } from '../../fuzzy/engine.js';

const evaluateSchema = z.object({
  suhu: z.number().finite(),
  kelembapan: z.number().finite(),
  definisi: fuzzyDefinitionSchema.optional(),
});

const alarmConfigSchema = z.object({
  suhu_high_limit: z.number().finite().min(25).max(45),
  suhu_low_limit: z.number().finite().min(10).max(30),
  suhu_approaching_margin: z.number().finite().min(0.5).max(10),
  deadband: z.number().finite().min(0.1).max(5),
  on_delay_sec: z.number().int().min(0).max(300),
  stale_threshold_sec: z.number().int().min(3).max(120),
  alarms_per_hour_ref: z.number().int().min(1).max(100),
  saturation_delay_sec: z.number().int().min(5).max(600),
});

/**
 * Rute REST konfigurasi Fuzzy Mamdani berversi dan ambang alarm.
 */
export function createConfigRouter({
  db,
  runtimeState,
  alarmManager,
  authMiddleware,
  auditRepo,
  eventsRepo,
  topicRoot,
}) {
  const router = express.Router();
  const deviceId = topicRoot.split('/').filter(Boolean).pop() || 'fuzzy01';
  const engineerOnly = [authMiddleware.requireAuth, authMiddleware.requireRole('engineer')];

  router.get('/fuzzy/config', (_req, res) => {
    res.json({ config: runtimeState.getActiveFuzzyConfig() });
  });

  router.post('/fuzzy/evaluate', (req, res) => {
    const parsed = evaluateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Input pratinjau fuzzy tidak valid', issues: parsed.error.issues });
      return;
    }
    const def = parsed.data.definisi ?? runtimeState.getActiveFuzzyConfig().definisi;
    const result = evaluateMamdani(def, parsed.data.suhu, parsed.data.kelembapan);
    res.json({ result });
  });

  router.post('/fuzzy/config', ...engineerOnly, (req, res) => {
    const parsed = fuzzyDefinitionSchema.safeParse(req.body?.definisi ?? req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Definisi fuzzy tidak lolos validasi',
        issues: parsed.error.issues,
      });
      return;
    }

    const now = new Date().toISOString();
    const maxRow = db.prepare('SELECT COALESCE(MAX(versi), 0) AS max_v FROM fuzzy_config').get();
    const nextVersion = Number(maxRow.max_v) + 1;

    db.exec('BEGIN');
    try {
      db.prepare('UPDATE fuzzy_config SET aktif = 0').run();
      db.prepare(
        'INSERT INTO fuzzy_config (versi, aktif, definisi, dibuat_oleh, ts) VALUES (?, 1, ?, ?, ?)'
      ).run(nextVersion, JSON.stringify(parsed.data), req.user.username, now);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    const active = runtimeState.reloadFuzzyConfig();
    auditRepo.record({
      ts: now,
      user: req.user.username,
      aksi: 'fuzzy_config_create',
      detail: { versi: nextVersion },
      alamat_ip: req.ip || '-',
    });
    if (eventsRepo) {
      eventsRepo.record({
        ts: now,
        device_id: deviceId,
        jenis: 'config_applied',
        detail: { versi: nextVersion, by: req.user.username },
      });
    }

    res.status(201).json({ config: active });
  });

  router.get('/fuzzy/versions', (_req, res) => {
    const versions = db
      .prepare('SELECT id, versi, aktif, dibuat_oleh, ts FROM fuzzy_config ORDER BY versi DESC')
      .all();
    res.json({ versions });
  });

  router.post('/fuzzy/versions/:id/restore', ...engineerOnly, (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID versi tidak valid' });
      return;
    }
    const target = db.prepare('SELECT id, versi FROM fuzzy_config WHERE id = ?').get(id);
    if (!target) {
      res.status(404).json({ error: 'Versi konfigurasi tidak ditemukan' });
      return;
    }

    const now = new Date().toISOString();
    db.exec('BEGIN');
    try {
      db.prepare('UPDATE fuzzy_config SET aktif = 0').run();
      db.prepare('UPDATE fuzzy_config SET aktif = 1 WHERE id = ?').run(id);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    const active = runtimeState.reloadFuzzyConfig();
    auditRepo.record({
      ts: now,
      user: req.user.username,
      aksi: 'fuzzy_config_restore',
      detail: { id, versi: target.versi },
      alamat_ip: req.ip || '-',
    });
    if (eventsRepo) {
      eventsRepo.record({
        ts: now,
        device_id: deviceId,
        jenis: 'config_applied',
        detail: { restored_versi: target.versi, by: req.user.username },
      });
    }

    res.json({ config: active });
  });

  router.get('/alarm-config', (_req, res) => {
    const rows = db.prepare('SELECT kunci, nilai, versi, diubah_oleh, ts FROM alarm_config').all();
    const map = {};
    for (const r of rows) map[r.kunci] = r.nilai;
    res.json({ config: map, rows });
  });

  router.put('/alarm-config', ...engineerOnly, (req, res) => {
    const parsed = alarmConfigSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Ambang alarm tidak valid', issues: parsed.error.issues });
      return;
    }
    if (parsed.data.suhu_low_limit >= parsed.data.suhu_high_limit) {
      res.status(400).json({ error: 'Batas bawah suhu harus lebih kecil dari batas atas suhu' });
      return;
    }

    const now = new Date().toISOString();
    const curVer = db.prepare('SELECT COALESCE(MAX(versi), 1) AS v FROM alarm_config').get().v;
    const nextVer = curVer + 1;

    db.exec('BEGIN');
    try {
      const upsert = db.prepare(`
        INSERT INTO alarm_config (kunci, nilai, versi, diubah_oleh, ts)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(kunci) DO UPDATE SET
          nilai = excluded.nilai,
          versi = excluded.versi,
          diubah_oleh = excluded.diubah_oleh,
          ts = excluded.ts
      `);
      for (const [kunci, nilai] of Object.entries(parsed.data)) {
        upsert.run(kunci, nilai, nextVer, req.user.username, now);
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    if (alarmManager) alarmManager.loadConfig();
    auditRepo.record({
      ts: now,
      user: req.user.username,
      aksi: 'alarm_config_update',
      detail: { versi: nextVer, ...parsed.data },
      alamat_ip: req.ip || '-',
    });

    res.json({ ok: true, versi: nextVer, config: parsed.data });
  });

  return router;
}
