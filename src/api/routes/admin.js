import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import express from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';

const execFileAsync = promisify(execFile);

const createUserSchema = z.object({
  username: z.string().min(3).max(40).regex(/^[a-zA-Z0-9_.-]+$/),
  password: z.string().min(6).max(128),
  role: z.enum(['viewer', 'operator', 'engineer']),
});

const patchUserSchema = z.object({
  role: z.enum(['viewer', 'operator', 'engineer']).optional(),
  aktif: z.boolean().optional(),
  password: z.string().min(6).max(128).optional(),
});

/**
 * Rute administrasi pengguna, audit log, dan daftar perangkat.
 */
export function createAdminRouter({ db, deviceRepo, authMiddleware, auditRepo, onRestart = null }) {
  const router = express.Router();
  const engineerOnly = [authMiddleware.requireAuth, authMiddleware.requireRole('engineer')];

  router.get('/users', ...engineerOnly, (_req, res) => {
    const users = db
      .prepare('SELECT id, username, role, aktif, dibuat_pada FROM users ORDER BY id ASC')
      .all()
      .map((u) => ({ ...u, aktif: u.aktif === 1 }));
    res.json({ users });
  });

  router.post('/users', ...engineerOnly, (req, res) => {
    const parsed = createUserSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Data pengguna tidak valid', issues: parsed.error.issues });
      return;
    }

    const exists = db.prepare('SELECT id FROM users WHERE username = ?').get(parsed.data.username);
    if (exists) {
      res.status(409).json({ error: 'Username sudah terdaftar' });
      return;
    }

    const now = new Date().toISOString();
    const hash = bcrypt.hashSync(parsed.data.password, 10);
    const info = db
      .prepare('INSERT INTO users (username, password_hash, role, aktif, dibuat_pada) VALUES (?, ?, ?, 1, ?)')
      .run(parsed.data.username, hash, parsed.data.role, now);

    auditRepo.record({
      ts: now,
      user: req.user.username,
      aksi: 'user_create',
      detail: { target: parsed.data.username, role: parsed.data.role },
      alamat_ip: req.ip || '-',
    });

    res.status(201).json({
      user: {
        id: Number(info.lastInsertRowid),
        username: parsed.data.username,
        role: parsed.data.role,
        aktif: true,
        dibuat_pada: now,
      },
    });
  });

  router.patch('/users/:id', ...engineerOnly, (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID pengguna tidak valid' });
      return;
    }

    const parsed = patchUserSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Pembaruan pengguna tidak valid', issues: parsed.error.issues });
      return;
    }

    const existing = db
      .prepare('SELECT id, username, role, aktif FROM users WHERE id = ?')
      .get(id);
    if (!existing) {
      res.status(404).json({ error: 'Pengguna tidak ditemukan' });
      return;
    }

    const nextRole = parsed.data.role ?? existing.role;
    const nextAktif = parsed.data.aktif !== undefined ? (parsed.data.aktif ? 1 : 0) : existing.aktif;

    if (parsed.data.password) {
      const hash = bcrypt.hashSync(parsed.data.password, 10);
      db.prepare('UPDATE users SET role = ?, aktif = ?, password_hash = ? WHERE id = ?').run(
        nextRole,
        nextAktif,
        hash,
        id
      );
    } else {
      db.prepare('UPDATE users SET role = ?, aktif = ? WHERE id = ?').run(nextRole, nextAktif, id);
    }

    auditRepo.record({
      user: req.user.username,
      aksi: 'user_update',
      detail: {
        target: existing.username,
        role: nextRole,
        aktif: nextAktif === 1,
        passwordReset: Boolean(parsed.data.password),
      },
      alamat_ip: req.ip || '-',
    });

    res.json({
      user: {
        id,
        username: existing.username,
        role: nextRole,
        aktif: nextAktif === 1,
      },
    });
  });

  router.get('/audit', ...engineerOnly, (req, res) => {
    const user = req.query.user ? String(req.query.user).trim() : null;
    const aksi = req.query.aksi ? String(req.query.aksi).trim() : null;
    const limit = Number(req.query.limit) || 100;
    res.json({ logs: auditRepo.list({ user, aksi, limit }) });
  });

  router.get('/devices', (_req, res) => {
    res.json({ devices: deviceRepo.list() });
  });

  router.post('/system/git-pull', ...engineerOnly, async (req, res) => {
    try {
      const { stdout, stderr } = await execFileAsync('git', ['pull', 'origin', 'main'], {
        cwd: process.cwd(),
        timeout: 30_000,
      });
      const output = [stdout, stderr].filter(Boolean).join('\n').trim() || 'Already up to date.';
      const hasChanges = !output.includes('Already up to date');
      const restarting = Boolean(onRestart && hasChanges);

      auditRepo.record({
        user: req.user.username,
        aksi: 'git_pull',
        detail: { ok: true, hasChanges, restarting, output: output.slice(0, 300) },
        alamat_ip: req.ip || '-',
      });
      res.json({ ok: true, output, restarting });

      if (restarting) {
        setTimeout(() => onRestart(), 400);
      }
    } catch (err) {
      const output = [err.stdout, err.stderr, err.message].filter(Boolean).join('\n').trim();
      auditRepo.record({
        user: req.user.username,
        aksi: 'git_pull_failed',
        detail: { ok: false, error: output.slice(0, 300) },
        alamat_ip: req.ip || '-',
      });
      res.status(500).json({ ok: false, error: 'Gagal menjalankan git pull', output });
    }
  });

  return router;
}
