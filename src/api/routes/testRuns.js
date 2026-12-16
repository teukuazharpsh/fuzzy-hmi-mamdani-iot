import express from 'express';
import { z } from 'zod';

const startRunSchema = z.object({
  nama: z.string().min(1).max(80),
  metode: z.enum(['fuzzy', 'onoff', 'pid']),
  setpointAwal: z.number().finite().min(20).max(40),
  setpointAkhir: z.number().finite().min(20).max(40),
  durationSec: z.number().int().min(10).max(600).default(120),
});

/**
 * Rute REST untuk uji step evaluasi metode kontrol (fuzzy, onoff, pid).
 */
export function createTestRunsRouter({ testRunManager, authMiddleware }) {
  const router = express.Router();

  router.get('/test-runs', (_req, res) => {
    res.json({ runs: testRunManager.listRuns() });
  });

  router.get('/test-runs/compare', (req, res) => {
    const rawIds = String(req.query.ids || '')
      .split(',')
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isInteger(n) && n > 0);
    res.json({ runs: testRunManager.compareRuns(rawIds) });
  });

  router.post(
    '/test-runs',
    authMiddleware.requireAuth,
    authMiddleware.requireRole('engineer'),
    async (req, res) => {
      const parsed = startRunSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Parameter uji step tidak valid', issues: parsed.error.issues });
        return;
      }

      try {
        const run = await testRunManager.startRun({
          ...parsed.data,
          user: req.user.username,
          ip: req.ip || '-',
        });
        res.status(201).json({ run });
      } catch (err) {
        res.status(409).json({ error: err.message });
      }
    }
  );

  router.post(
    '/test-runs/:id/stop',
    authMiddleware.requireAuth,
    authMiddleware.requireRole('engineer'),
    (req, res) => {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'ID uji tidak valid' });
        return;
      }
      const run = testRunManager.stopRun(id, req.user.username, req.ip || '-');
      if (!run) {
        res.status(404).json({ error: 'Uji step tidak ditemukan' });
        return;
      }
      res.json({ run });
    }
  );

  router.get('/test-runs/:id/export', (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID uji tidak valid' });
      return;
    }
    const csv = testRunManager.exportRunCsv(id);
    if (!csv) {
      res.status(404).json({ error: 'Uji step tidak ditemukan' });
      return;
    }
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="test-run-${id}.csv"`);
    res.send(csv);
  });

  router.get('/test-runs/:id', (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID uji tidak valid' });
      return;
    }
    const run = testRunManager.getRun(id);
    if (!run) {
      res.status(404).json({ error: 'Uji step tidak ditemukan' });
      return;
    }
    res.json({ run });
  });

  return router;
}
