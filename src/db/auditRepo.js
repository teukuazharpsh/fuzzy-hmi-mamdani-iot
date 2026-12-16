/**
 * Repositori audit_log (hanya boleh ditambah / append-only).
 */
export class AuditRepository {
  constructor(db) {
    this.db = db;
    this.insertStmt = this.db.prepare(`
      INSERT INTO audit_log (ts, user, aksi, detail, alamat_ip)
      VALUES (?, ?, ?, ?, ?)
    `);
  }

  record({ ts = new Date().toISOString(), user, aksi, detail = {}, alamat_ip = '-' }) {
    const detailJson = typeof detail === 'string' ? detail : JSON.stringify(detail);
    this.insertStmt.run(ts, user, aksi, detailJson, alamat_ip);
  }

  list({ user = null, aksi = null, limit = 100 } = {}) {
    const clauses = [];
    const params = [];
    if (user) {
      clauses.push('user = ?');
      params.push(user);
    }
    if (aksi) {
      clauses.push('aksi LIKE ?');
      params.push(`%${aksi}%`);
    }
    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    params.push(Math.min(500, Math.max(1, limit)));

    return this.db
      .prepare(`SELECT id, ts, user, aksi, detail, alamat_ip FROM audit_log ${where} ORDER BY id DESC LIMIT ?`)
      .all(...params)
      .map((r) => ({ ...r, detail: JSON.parse(r.detail) }));
  }
}
