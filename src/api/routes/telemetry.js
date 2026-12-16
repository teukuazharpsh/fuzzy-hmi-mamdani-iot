import express from 'express';
import { z } from 'zod';

const rangeQuerySchema = z.object({
  from: z.string().datetime({ offset: true }).optional(),
  to: z.string().datetime({ offset: true }).optional(),
  resolution: z.enum(['auto', 'raw', '1m']).optional().default('auto'),
});

function resolveRange(query) {
  const to = query.to ?? new Date().toISOString();
  const from = query.from ?? new Date(Date.parse(to) - 3600 * 1000).toISOString();
  return { from, to, resolution: query.resolution };
}

/**
 * Rute REST untuk data historis telemetri, statistik, events, dan ekspor CSV.
 */
export function createTelemetryRouter({ telemetryRepo, eventsRepo }) {
  const router = express.Router();

  router.get('/telemetry', (req, res) => {
    const parsed = rangeQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({ error: 'Parameter rentang waktu tidak valid', issues: parsed.error.issues });
      return;
    }
    const { from, to, resolution } = resolveRange(parsed.data);
    const result = telemetryRepo.query({ from, to, resolution, maxPoints: 2000 });
    res.json({ from, to, ...result });
  });

  router.get('/telemetry/stats', (req, res) => {
    const parsed = rangeQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({ error: 'Parameter rentang waktu tidak valid' });
      return;
    }
    const { from, to } = resolveRange(parsed.data);
    const stats = telemetryRepo.getStats({ from, to });
    res.json({ from, to, ...stats });
  });

  router.get('/events', (req, res) => {
    const parsed = rangeQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({ error: 'Parameter rentang waktu tidak valid' });
      return;
    }
    const { from, to } = resolveRange(parsed.data);
    const events = eventsRepo.list({ from, to });
    res.json({ from, to, events });
  });

  router.get('/export/telemetry.csv', (req, res) => {
    const parsed = rangeQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({ error: 'Parameter rentang waktu tidak valid' });
      return;
    }
    const { from, to } = resolveRange(parsed.data);
    const csv = telemetryRepo.exportCsv({ from, to });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="telemetry.csv"');
    res.send(csv);
  });

  return router;
}
