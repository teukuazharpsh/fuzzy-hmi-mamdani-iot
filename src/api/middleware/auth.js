import jwt from 'jsonwebtoken';

export const COOKIE_NAME = 'hmi_token';

/**
 * Mengurai header Cookie tanpa dependensi tambahan.
 */
export function parseCookies(cookieHeader) {
  const cookies = {};
  if (!cookieHeader) return cookies;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = decodeURIComponent(part.slice(idx + 1).trim());
    cookies[key] = val;
  }
  return cookies;
}

/**
 * Middleware pemeriksaan JWT di cookie httpOnly dan status aktif pengguna.
 */
export function createAuthMiddleware({ db, jwtSecret }) {
  const findUserStmt = db.prepare('SELECT id, username, role, aktif FROM users WHERE id = ?');

  function extractUser(req) {
    const cookies = parseCookies(req.headers.cookie);
    const token = cookies[COOKIE_NAME];
    if (!token) return null;

    try {
      const payload = jwt.verify(token, jwtSecret);
      const user = findUserStmt.get(payload.sub);
      if (!user || user.aktif !== 1) return null;
      return { id: user.id, username: user.username, role: user.role };
    } catch {
      return null;
    }
  }

  function requireAuth(req, res, next) {
    const user = extractUser(req);
    if (!user) {
      res.status(401).json({ error: 'Autentikasi diperlukan' });
      return;
    }
    req.user = user;
    next();
  }

  function requireRole(...allowedRoles) {
    return (req, res, next) => {
      if (!req.user) {
        res.status(401).json({ error: 'Autentikasi diperlukan' });
        return;
      }
      if (!allowedRoles.includes(req.user.role)) {
        res.status(403).json({ error: 'Peran Anda tidak memiliki izin untuk aksi ini' });
        return;
      }
      next();
    };
  }

  return {
    extractUser,
    requireAuth,
    requireRole,
  };
}
