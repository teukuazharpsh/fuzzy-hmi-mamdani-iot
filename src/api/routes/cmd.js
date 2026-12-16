import express from 'express';
import { z } from 'zod';

const modeSchema = z.object({
  mode: z.enum(['auto', 'manual', 'failsafe']),
});

const setpointSchema = z.object({
  setpoint: z.number().finite().min(20).max(40),
});

const outputManualSchema = z.object({
  pwm: z.number().finite().min(0).max(100),
});

/**
 * Rute perintah kontrol menuju ESP32 via MQTT QoS 1:
 * periksa JWT & peran -> validasi rentang -> batasi laju -> audit_log + events -> publish MQTT.
 */
export function createCmdRouter({ authMiddleware, mqttClient, auditRepo, eventsRepo, topicRoot }) {
  const router = express.Router();
  const deviceId = topicRoot.split('/').filter(Boolean).pop() || 'fuzzy01';

  // Pembatas laju perintah: maks 20 perintah/menit per pengguna
  const cmdHistory = new Map();
  function checkRateLimit(username) {
    const now = Date.now();
    const list = (cmdHistory.get(username) || []).filter((ts) => now - ts < 60_000);
    if (list.length >= 20) return false;
    list.push(now);
    cmdHistory.set(username, list);
    return true;
  }

  async function dispatchCommand({ req, res, subtopic, payload, eventType, auditAction }) {
    if (!checkRateLimit(req.user.username)) {
      res.status(429).json({ error: 'Terlalu banyak perintah dalam 1 menit' });
      return;
    }

    const now = new Date().toISOString();
    try {
      await mqttClient.publishCommand(subtopic, payload);
      auditRepo.record({
        ts: now,
        user: req.user.username,
        aksi: auditAction,
        detail: payload,
        alamat_ip: req.ip || '-',
      });
      if (eventType) {
        eventsRepo.record({
          ts: now,
          device_id: deviceId,
          jenis: eventType,
          detail: { ...payload, by: req.user.username },
        });
      }
      res.json({ ok: true, subtopic, payload });
    } catch (err) {
      res.status(503).json({ error: err.message || 'Gagal mengirim perintah ke MQTT' });
    }
  }

  const guard = [authMiddleware.requireAuth, authMiddleware.requireRole('operator', 'engineer')];

  router.post('/cmd/mode', ...guard, async (req, res) => {
    const parsed = modeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Mode harus auto, manual, atau failsafe' });
      return;
    }
    await dispatchCommand({
      req,
      res,
      subtopic: 'mode',
      payload: parsed.data,
      eventType: 'mode_change',
      auditAction: 'cmd_mode',
    });
  });

  router.post('/cmd/setpoint', ...guard, async (req, res) => {
    const parsed = setpointSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Setpoint suhu harus di antara 20 dan 40 °C' });
      return;
    }
    await dispatchCommand({
      req,
      res,
      subtopic: 'setpoint',
      payload: parsed.data,
      eventType: 'setpoint_change',
      auditAction: 'cmd_setpoint',
    });
  });

  router.post('/cmd/output-manual', ...guard, async (req, res) => {
    const parsed = outputManualSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Nilai PWM manual harus di antara 0 dan 100 %' });
      return;
    }
    await dispatchCommand({
      req,
      res,
      subtopic: 'output_manual',
      payload: parsed.data,
      eventType: null,
      auditAction: 'cmd_output_manual',
    });
  });

  return router;
}
