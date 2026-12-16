import express from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { COOKIE_NAME } from '../middleware/auth.js';

const loginSchema = z.object({
  username: z.string().min(1).max(64),
  password: z.string().min(1).max(128),
});

/**
 * Rute autentikasi: login (rate-limited), logout, dan /me.
 */
export function createAuthRouter({ db, config, auditRepo, authMiddleware }) {
  const router = express.Router();
  const findByUsername = db.prepare(
    'SELECT id, username, password_hash, role, aktif FROM users WHERE username = ?'
  );

  // Pembatas percobaan login per IP (maks 10 percobaan per 5 menit)
  const loginAttempts = new Map();
  const WINDOW_MS = 5 * 60 * 1000;
  const MAX_ATTEMPTS = 10;

  function isRateLimited(ip) {
    const now = Date.now();
    const list = (loginAttempts.get(ip) || []).filter((ts) => now - ts < WINDOW_MS);
    loginAttempts.set(ip, list);
    return list.length >= MAX_ATTEMPTS;
  }

  function recordFailedAttempt(ip) {
    const list = loginAttempts.get(ip) || [];
    list.push(Date.now());
    loginAttempts.set(ip, list);
  }

  router.post('/login', (req, res) => {
    const ip = req.ip || req.socket?.remoteAddress || '-';
    if (isRateLimited(ip)) {
      res.status(429).json({ error: 'Terlalu banyak percobaan login. Coba lagi beberapa menit lagi.' });
      return;
    }

    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Username dan kata sandi wajib diisi' });
      return;
    }

    const { username, password } = parsed.data;
    const user = findByUsername.get(username);
    const valid = user && user.aktif === 1 && bcrypt.compareSync(password, user.password_hash);

    if (!valid) {
      recordFailedAttempt(ip);
      auditRepo.record({
        user: username,
        aksi: 'login_failed',
        detail: { reason: 'Kredensial salah atau akun nonaktif' },
        alamat_ip: ip,
      });
      res.status(401).json({ error: 'Username atau kata sandi salah' });
      return;
    }

    loginAttempts.delete(ip);
    const token = jwt.sign(
      { sub: user.id, username: user.username, role: user.role },
      config.JWT_SECRET,
      { expiresIn: config.JWT_EXPIRES_IN }
    );

    res.cookie(COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: config.COOKIE_SECURE,
      maxAge: 8 * 3600 * 1000,
    });

    auditRepo.record({
      user: user.username,
      aksi: 'login_success',
      detail: { role: user.role },
      alamat_ip: ip,
    });

    res.json({
      user: {
        id: user.id,
        username: user.username,
        role: user.role,
      },
    });
  });

  router.post('/logout', (req, res) => {
    const user = authMiddleware.extractUser(req);
    if (user) {
      auditRepo.record({
        user: user.username,
        aksi: 'logout',
        detail: {},
        alamat_ip: req.ip || '-',
      });
    }
    res.clearCookie(COOKIE_NAME);
    res.json({ ok: true });
  });

  router.get('/me', (req, res) => {
    const user = authMiddleware.extractUser(req);
    if (!user) {
      res.status(401).json({ error: 'Belum masuk' });
      return;
    }
    res.json({ user });
  });

  return router;
}
