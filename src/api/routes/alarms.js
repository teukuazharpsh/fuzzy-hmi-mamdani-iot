import express from 'express';
import { z } from 'zod';

const listQuerySchema = z.object({
  status: z.enum(['', 'active', 'acknowledged', 'cleared']).optional().default(''),
  priority: z.enum(['', 'low', 'medium', 'high', 'critical']).optional().default(''),
  search: z.string().max(100).optional().default(''),
});

/**
 * Rute REST manajemen alarm: daftar, statistik 12 jam, dan pengakuan operator/engineer.
 */
export function createAlarmsRouter({ alarmManager, authMiddleware, auditRepo }) {
  const router = express.Router();

  router.get('/alarms', (req, res) => {
    const parsed = listQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({ error: 'Parameter kueri alarm tidak valid' });
      return;
    }
    const alarms = alarmManager.list(parsed.data);
    const summary = alarmManager.getSummary();
    res.json({ alarms, summary });
  });

  router.get('/alarms/stats', (req, res) => {
    const hours = Math.min(48, Math.max(1, Number(req.query.hours) || 12));
    res.json(alarmManager.getHourlyStats(hours));
  });

  router.post(
    '/alarms/:id/ack',
    authMiddleware.requireAuth,
    authMiddleware.requireRole('operator', 'engineer'),
    (req, res) => {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'ID alarm tidak valid' });
        return;
      }

      const result = alarmManager.acknowledge(id, req.user.username);
      if (!result.ok) {
        res.status(result.status || 400).json({ error: result.reason });
        return;
      }

      if (auditRepo) {
        auditRepo.record({
          user: req.user.username,
          aksi: 'alarm_ack',
          detail: { alarm_id: id, kode: result.alarm.kode },
          alamat_ip: req.ip || '-',
        });
      }

      res.json({ ok: true, alarm: result.alarm });
    }
  );

  return router;
}
