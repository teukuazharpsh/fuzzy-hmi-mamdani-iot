import { renderMembershipSvg } from '../components/fuzzySvg.js';
import { confirmDialog } from '../components/modals.js';

const SUHU_ORDER = ['dingin', 'normal', 'panas'];
const HUM_ORDER = ['kering', 'normal', 'lembap'];

function cap(s) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/**
 * Halaman Konfigurasi & Diagnostik sesuai mockup (khusus engineer):
 * - Kartu editor fungsi keanggotaan (tabel kiri + SVG kanan) + editor rule 3x3
 * - Baris 2 kolom: Ambang alarm (kiri) + Versi konfigurasi (kanan)
 * - Pengguna dan peran + Diagnostik & audit log
 */
export function renderKonfigurasiPage(container, getCurrentUser = () => null) {
  const user = getCurrentUser();
  if (user?.role !== 'engineer') {
    container.innerHTML = `
      <section class="card">
        <h2 class="card-title">Akses ditolak</h2>
        <p>Halaman Konfigurasi hanya tersedia untuk peran <strong>engineer</strong>.</p>
      </section>
    `;
    return { update() {}, destroy() {} };
  }

  let draftDef = null;
  let activeVer = 1;
  let selectedVar = 'suhu';

  container.innerHTML = `
    <section class="card">
      <div class="card-header">
        <h2 id="cfg-fuzzy-title" class="card-title">Fungsi keanggotaan suhu, draf berdasarkan v1</h2>
        <select id="cfg-var-select" class="input-std">
          <option value="suhu">Suhu (°C)</option>
          <option value="kelembapan">Kelembapan (%)</option>
          <option value="pwm_kipas">PWM kipas (%)</option>
        </select>
      </div>

      <div class="grid-2">
        <div style="overflow-x:auto;min-width:0;">
          <table class="table-hmi cfg-points-table">
            <thead>
              <tr><th>Himpunan</th><th>a</th><th>b</th><th>c</th><th>d</th></tr>
            </thead>
            <tbody id="cfg-points-tbody"></tbody>
          </table>
        </div>
        <div id="cfg-live-svg" style="min-width:0;"></div>
      </div>

      <div class="toolbar" style="margin-top:12px;">
        <div>
          <span id="cfg-fuzzy-valid" style="font-size:0.86rem;font-weight:600;"></span>
          <div id="cfg-preview-out" class="meta-time"></div>
        </div>
        <div class="toolbar-group">
          <button id="cfg-preview-btn" class="btn btn-sm" type="button">Pratinjau</button>
          <button id="cfg-save-fuzzy" class="btn btn-sm btn-black" type="button">Terapkan sebagai v2</button>
        </div>
      </div>

      <details style="margin-top:12px;">
        <summary style="cursor:pointer;font-weight:700;font-size:0.88rem;">Editor rule base (3 × 3)</summary>
        <div id="cfg-rule-matrix" style="margin-top:10px;"></div>
      </details>
    </section>

    <div class="grid-2-equal">
      <section class="card">
        <div class="card-header">
          <h2 class="card-title">Ambang alarm</h2>
          <button id="cfg-save-alarm" class="btn btn-sm btn-black" type="button">Simpan</button>
        </div>
        <div id="cfg-alarm-rows"></div>
        <div id="cfg-alarm-msg" class="meta-time" style="margin-top:8px;"></div>
      </section>

      <section class="card">
        <div class="card-header">
          <h2 class="card-title">Versi konfigurasi</h2>
        </div>
        <div id="cfg-versions-list"></div>
        <p class="meta-time" style="margin-top:10px;">Versi lama tidak pernah ditimpa, setiap perubahan tercatat di audit log.</p>
      </section>
    </div>

    <section class="card">
      <div class="card-header">
        <h2 class="card-title">Pengguna dan peran</h2>
        <button id="cfg-add-user-btn" class="btn btn-sm btn-black" type="button">Tambah pengguna</button>
      </div>
      <div style="overflow-x:auto;">
        <table class="table-hmi">
          <thead><tr><th>Nama pengguna</th><th>Peran</th><th>Status</th><th></th></tr></thead>
          <tbody id="cfg-users-tbody"></tbody>
        </table>
      </div>
    </section>

    <section class="card">
      <div class="card-header">
        <h2 class="card-title">Diagnostik &amp; audit log</h2>
        <div class="toolbar-group">
          <button id="cfg-git-pull-btn" class="btn btn-sm btn-black" type="button">Perbarui dari GitHub</button>
          <button id="cfg-refresh-diag" class="btn btn-sm" type="button">Segarkan</button>
        </div>
      </div>
      <div id="cfg-git-pull-out" class="meta-time hidden" style="margin-bottom:10px;padding:8px;border:1.5px solid var(--border);background:var(--surface-muted);white-space:pre-wrap;"></div>
      <div id="cfg-diag-cards" class="grid-4" style="margin-bottom:14px;"></div>

      <div style="overflow-x:auto;margin-bottom:14px;">
        <table class="table-hmi">
          <thead><tr><th>Perangkat</th><th>Firmware</th><th>RSSI</th><th>Status</th><th>Terlihat terakhir</th></tr></thead>
          <tbody id="cfg-devices-tbody"></tbody>
        </table>
      </div>

      <div class="toolbar" style="margin-bottom:8px;">
        <strong>Audit log</strong>
        <div class="toolbar-group">
          <input id="cfg-audit-user" class="input-std" placeholder="Filter user..." />
          <input id="cfg-audit-aksi" class="input-std" placeholder="Filter aksi..." />
          <button id="cfg-audit-filter-btn" class="btn btn-sm" type="button">Saring</button>
        </div>
      </div>
      <div style="overflow-x:auto;">
        <table class="table-hmi">
          <thead><tr><th>Waktu</th><th>User</th><th>Aksi</th><th>Detail</th><th>IP</th></tr></thead>
          <tbody id="cfg-audit-tbody"></tbody>
        </table>
      </div>
    </section>
  `;

  const fuzzyTitleEl = document.getElementById('cfg-fuzzy-title');
  const varSelect = document.getElementById('cfg-var-select');
  const pointsTbody = document.getElementById('cfg-points-tbody');
  const liveSvgEl = document.getElementById('cfg-live-svg');
  const fuzzyValidEl = document.getElementById('cfg-fuzzy-valid');
  const previewOutEl = document.getElementById('cfg-preview-out');
  const saveFuzzyBtn = document.getElementById('cfg-save-fuzzy');
  const ruleMatrixEl = document.getElementById('cfg-rule-matrix');
  const versionsListEl = document.getElementById('cfg-versions-list');
  const alarmRowsEl = document.getElementById('cfg-alarm-rows');
  const alarmMsg = document.getElementById('cfg-alarm-msg');
  const usersTbody = document.getElementById('cfg-users-tbody');
  const diagCards = document.getElementById('cfg-diag-cards');
  const devicesTbody = document.getElementById('cfg-devices-tbody');
  const auditTbody = document.getElementById('cfg-audit-tbody');

  function validateDraftClient() {
    if (!draftDef) return false;
    const issues = [];
    for (const [varName, v] of Object.entries(draftDef.variables)) {
      const [uMin, uMax] = v.universe;
      for (const [setName, s] of Object.entries(v.sets)) {
        const [a, b, c, d] = s.points;
        if (!(a <= b && b <= c && c <= d)) {
          issues.push(`${varName}.${setName}: urutan a≤b≤c≤d tidak valid`);
        }
        if ([a, b, c, d].some((p) => p < uMin || p > uMax)) {
          issues.push(`${varName}.${setName}: titik di luar universe [${uMin}, ${uMax}]`);
        }
      }
    }
    if (draftDef.rules.length !== 9) issues.push('Rule base harus tepat 9 aturan');

    if (issues.length > 0) {
      fuzzyValidEl.style.color = 'var(--red)';
      fuzzyValidEl.textContent = `✕ ${issues[0]}`;
      return false;
    }
    fuzzyValidEl.style.color = 'var(--green)';
    fuzzyValidEl.textContent = '✓ Urutan titik valid, 9 aturan lengkap';
    return true;
  }

  function renderFuzzyEditor() {
    if (!draftDef) return;
    fuzzyTitleEl.textContent = `Fungsi keanggotaan ${selectedVar.replace('_', ' ')}, draf berdasarkan v${activeVer}`;
    const varDef = draftDef.variables[selectedVar];
    liveSvgEl.innerHTML = renderMembershipSvg(varDef, null, null, false);

    pointsTbody.innerHTML = Object.entries(varDef.sets)
      .map(
        ([setName, s]) => `
        <tr>
          <td>${cap(setName)}</td>
          ${s.points
            .map(
              (pt, idx) => `
              <td>
                <input class="input-inline cfg-pt-input" data-set="${setName}" data-idx="${idx}" type="number" step="0.5" value="${pt}" />
              </td>`
            )
            .join('')}
        </tr>
      `
      )
      .join('');

    pointsTbody.querySelectorAll('.cfg-pt-input').forEach((inp) => {
      inp.addEventListener('input', () => {
        const val = Number(inp.value);
        if (Number.isFinite(val)) {
          draftDef.variables[selectedVar].sets[inp.dataset.set].points[Number(inp.dataset.idx)] = val;
          liveSvgEl.innerHTML = renderMembershipSvg(draftDef.variables[selectedVar], null, null, false);
          validateDraftClient();
        }
      });
    });

    const headerHtml = `<div></div>` + HUM_ORDER.map((h) => `<div class="matrix-hdr">${cap(h)}</div>`).join('');
    const rowsHtml = SUHU_ORDER.map((s) => {
      const cells = HUM_ORDER.map((h) => {
        const rule = draftDef.rules.find((r) => r.suhu === s && r.kelembapan === h);
        const cur = rule?.output || 'sedang';
        return `
          <div>
            <select class="input-std cfg-rule-sel" data-suhu="${s}" data-hum="${h}" style="width:100%;">
              <option value="rendah" ${cur === 'rendah' ? 'selected' : ''}>Rendah</option>
              <option value="sedang" ${cur === 'sedang' ? 'selected' : ''}>Sedang</option>
              <option value="tinggi" ${cur === 'tinggi' ? 'selected' : ''}>Tinggi</option>
            </select>
          </div>
        `;
      }).join('');
      return `<div class="matrix-row-lbl">${cap(s)}</div>${cells}`;
    }).join('');

    ruleMatrixEl.innerHTML = `<div class="matrix-grid">${headerHtml}${rowsHtml}</div>`;
    ruleMatrixEl.querySelectorAll('.cfg-rule-sel').forEach((sel) => {
      sel.addEventListener('change', () => {
        const r = draftDef.rules.find((x) => x.suhu === sel.dataset.suhu && x.kelembapan === sel.dataset.hum);
        if (r) r.output = sel.value;
        validateDraftClient();
      });
    });

    validateDraftClient();
  }

  varSelect.addEventListener('change', () => {
    selectedVar = varSelect.value;
    renderFuzzyEditor();
  });

  document.getElementById('cfg-preview-btn').addEventListener('click', async () => {
    const res = await fetch('/api/fuzzy/evaluate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ suhu: 29, kelembapan: 65, definisi: draftDef }),
    });
    const data = await res.json();
    previewOutEl.textContent = res.ok
      ? `Pratinjau (29 °C, 65 %): Centroid = ${data.result.centroid}%`
      : data.error || 'Gagal pratinjau';
  });

  saveFuzzyBtn.addEventListener('click', async () => {
    if (!validateDraftClient()) return;
    const ok = await confirmDialog({
      title: 'Terapkan konfigurasi fuzzy',
      message: 'Simpan perubahan sebagai versi konfigurasi fuzzy baru?',
      confirmLabel: 'Terapkan versi baru',
    });
    if (!ok) return;

    const res = await fetch('/api/fuzzy/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ definisi: draftDef }),
    });
    const data = await res.json();
    if (res.ok) {
      activeVer = data.config.versi;
      previewOutEl.textContent = `Versi ${activeVer} diterapkan.`;
      loadVersions();
      renderFuzzyEditor();
    } else {
      previewOutEl.textContent = data.error || 'Gagal menyimpan';
    }
  });

  async function loadFuzzyConfig() {
    const res = await fetch('/api/fuzzy/config');
    if (res.ok) {
      const data = await res.json();
      activeVer = data.config.versi;
      draftDef = structuredClone(data.config.definisi);
      renderFuzzyEditor();
    }
  }

  async function loadVersions() {
    const res = await fetch('/api/fuzzy/versions');
    if (!res.ok) return;
    const data = await res.json();
    const maxVer = data.versions.reduce((m, v) => Math.max(m, v.versi), 1);
    saveFuzzyBtn.textContent = `Terapkan sebagai v${maxVer + 1}`;

    versionsListEl.innerHTML = data.versions
      .map(
        (v) => `
        <div style="display:flex;justify-content:space-between;align-items:center;padding:8px 0;border-bottom:1.5px solid #e5e0d5;">
          <span><strong>v${v.versi}</strong> oleh ${v.dibuat_oleh}, ${new Date(v.ts).toLocaleDateString('id-ID', { day: '2-digit', month: 'short' })}</span>
          ${
            v.aktif
              ? '<span class="badge badge-green">Aktif</span>'
              : `<button class="btn btn-sm restore-ver-btn" data-id="${v.id}" data-ver="${v.versi}" type="button">Pulihkan</button>`
          }
        </div>
      `
      )
      .join('');

    versionsListEl.querySelectorAll('.restore-ver-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const ok = await confirmDialog({
          title: 'Pulihkan versi fuzzy',
          message: `Aktifkan kembali konfigurasi fuzzy versi ${btn.dataset.ver}?`,
          confirmLabel: 'Pulihkan',
        });
        if (!ok) return;
        const r = await fetch(`/api/fuzzy/versions/${btn.dataset.id}/restore`, { method: 'POST' });
        if (r.ok) {
          loadFuzzyConfig();
          loadVersions();
        }
      });
    });
  }

  async function loadAlarmConfig() {
    const res = await fetch('/api/alarm-config');
    if (!res.ok) return;
    const { config: cfg } = await res.json();
    const fields = [
      { key: 'suhu_high_limit', label: 'Batas atas suhu (°C)', step: '0.5' },
      { key: 'suhu_low_limit', label: 'Batas bawah suhu (°C)', step: '0.5' },
      { key: 'suhu_approaching_margin', label: 'Margin mendekati batas (°C)', step: '0.5' },
      { key: 'deadband', label: 'Deadband (°C)', step: '0.1' },
      { key: 'on_delay_sec', label: 'Penundaan alarm (s)', step: '1' },
      { key: 'stale_threshold_sec', label: 'Batas data basi (s)', step: '1' },
      { key: 'alarms_per_hour_ref', label: 'Acuan alarm/jam', step: '1' },
      { key: 'saturation_delay_sec', label: 'Delay saturasi PWM (s)', step: '1' },
    ];
    alarmRowsEl.innerHTML = fields
      .map(
        (f) => `
        <div style="display:flex;justify-content:space-between;align-items:center;padding:6px 0;border-bottom:1.5px solid #e5e0d5;">
          <span>${f.label}</span>
          <input class="input-inline alarm-cfg-in" name="${f.key}" type="number" step="${f.step}" value="${cfg[f.key] ?? ''}" style="width:84px;" />
        </div>
      `
      )
      .join('');
  }

  document.getElementById('cfg-save-alarm').addEventListener('click', async () => {
    const payload = {};
    alarmRowsEl.querySelectorAll('.alarm-cfg-in').forEach((inp) => {
      payload[inp.name] = Number(inp.value);
    });
    const ok = await confirmDialog({
      title: 'Simpan ambang alarm',
      message: 'Terapkan perubahan ambang alarm sekarang?',
      confirmLabel: 'Simpan',
    });
    if (!ok) return;
    const res = await fetch('/api/alarm-config', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    alarmMsg.textContent = res.ok ? `Tersimpan (versi ${data.versi}).` : data.error || 'Gagal menyimpan';
  });

  function openUserModal(existing = null) {
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    backdrop.innerHTML = `
      <div class="modal-box" role="dialog" aria-modal="true">
        <h3 class="card-title">${existing ? `Ubah pengguna: ${existing.username}` : 'Tambah pengguna baru'}</h3>
        <form id="u-form" style="display:flex;flex-direction:column;gap:10px;margin-top:12px;">
          ${existing ? '' : `<label><div class="meta-time">Username</div><input id="u-name" class="input-std" style="width:100%;" required /></label>`}
          <label>
            <div class="meta-time">Peran</div>
            <select id="u-role" class="input-std" style="width:100%;">
              <option value="viewer" ${existing?.role === 'viewer' ? 'selected' : ''}>viewer</option>
              <option value="operator" ${existing?.role === 'operator' ? 'selected' : ''}>operator</option>
              <option value="engineer" ${existing?.role === 'engineer' ? 'selected' : ''}>engineer</option>
            </select>
          </label>
          ${existing ? `<label class="legend-toggle"><input id="u-aktif" type="checkbox" ${existing.aktif ? 'checked' : ''} /> Akun aktif</label>` : ''}
          <label>
            <div class="meta-time">${existing ? 'Atur ulang kata sandi (opsional)' : 'Kata sandi (min 6 karakter)'}</div>
            <input id="u-pass" class="input-std" style="width:100%;" type="password" ${existing ? '' : 'required minlength="6"'} />
          </label>
          <div id="u-err" class="meta-time hidden" style="color:var(--red);"></div>
          <div class="modal-actions">
            <button id="u-cancel" class="btn btn-sm" type="button">Batal</button>
            <button class="btn btn-sm btn-black" type="submit">Simpan</button>
          </div>
        </form>
      </div>
    `;
    document.body.appendChild(backdrop);
    backdrop.querySelector('#u-cancel').addEventListener('click', () => backdrop.remove());
    backdrop.querySelector('#u-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const role = backdrop.querySelector('#u-role').value;
      const password = backdrop.querySelector('#u-pass').value;
      const ok = await confirmDialog({
        title: 'Konfirmasi pengguna',
        message: existing ? `Simpan perubahan pengguna ${existing.username}?` : 'Buat pengguna baru ini?',
        confirmLabel: 'Simpan',
      });
      if (!ok) return;

      let res;
      if (existing) {
        const aktif = backdrop.querySelector('#u-aktif').checked;
        const body = { role, aktif };
        if (password) body.password = password;
        res = await fetch(`/api/users/${existing.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
      } else {
        const username = backdrop.querySelector('#u-name').value.trim();
        res = await fetch('/api/users', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username, password, role }),
        });
      }
      if (res.ok) {
        backdrop.remove();
        loadUsers();
      } else {
        const d = await res.json();
        const errEl = backdrop.querySelector('#u-err');
        errEl.textContent = d.error || 'Gagal menyimpan';
        errEl.classList.remove('hidden');
      }
    });
  }

  document.getElementById('cfg-add-user-btn').addEventListener('click', () => openUserModal(null));

  async function loadUsers() {
    const res = await fetch('/api/users');
    if (!res.ok) return;
    const data = await res.json();
    usersTbody.innerHTML = data.users
      .map(
        (u) => `
        <tr>
          <td>${u.username}</td>
          <td>${cap(u.role)}</td>
          <td>${u.aktif ? 'Aktif' : 'Nonaktif'}</td>
          <td style="text-align:right;"><button class="btn btn-sm edit-user-btn" data-id="${u.id}" type="button">Ubah</button></td>
        </tr>
      `
      )
      .join('');
    usersTbody.querySelectorAll('.edit-user-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = data.users.find((x) => x.id === Number(btn.dataset.id));
        if (target) openUserModal(target);
      });
    });
  }

  async function loadDiagnostics() {
    const [hRes, dRes] = await Promise.all([fetch('/api/health'), fetch('/api/devices')]);
    if (hRes.ok) {
      const h = await hRes.json();
      const diskTxt = h.disk ? `${h.disk.usedPct}% (${h.disk.freeMB} MB bebas)` : '-';
      diagCards.innerHTML = `
        <div class="card"><div class="card-title">Latensi pesan</div><div class="metric-big">${h.mqtt.lastLatencyMs ?? '-'} <span class="unit">ms</span></div></div>
        <div class="card"><div class="card-title">Pesan / menit</div><div class="metric-big">${h.mqtt.messagesPerMin}</div><div class="meta-time">Ditolak: ${h.mqtt.rejectedMessages}</div></div>
        <div class="card"><div class="card-title">Memori STB (RSS)</div><div class="metric-big">${h.memoryMB.rss} <span class="unit">MB</span></div><div class="meta-time">Heap: ${h.memoryMB.heapUsed} MB</div></div>
        <div class="card"><div class="card-title">Disk STB</div><div class="metric-big" style="font-size:1.3rem;">${diskTxt}</div><div class="meta-time">Uptime: ${h.uptimeSec}s</div></div>
      `;
    }
    if (dRes.ok) {
      const { devices } = await dRes.json();
      devicesTbody.innerHTML =
        devices.length === 0
          ? '<tr><td colspan="5" class="meta-time">Belum ada perangkat terdaftar.</td></tr>'
          : devices
              .map(
                (d) => `
                <tr>
                  <td><strong>${d.device_id}</strong></td>
                  <td>${d.firmware ?? '-'}</td>
                  <td>${d.rssi_terakhir !== null ? `${d.rssi_terakhir} dBm` : '-'}</td>
                  <td><span class="badge ${d.status === 'online' ? 'badge-green' : 'badge-red'}">${d.status}</span></td>
                  <td>${d.ts_terlihat_terakhir ? new Date(d.ts_terlihat_terakhir).toLocaleString('id-ID', { hour12: false }) : '-'}</td>
                </tr>
              `
              )
              .join('');
    }
  }

  async function loadAudit() {
    const u = document.getElementById('cfg-audit-user').value.trim();
    const a = document.getElementById('cfg-audit-aksi').value.trim();
    const qs = new URLSearchParams({ user: u, aksi: a, limit: '50' }).toString();
    const res = await fetch(`/api/audit?${qs}`);
    if (!res.ok) return;
    const { logs } = await res.json();
    auditTbody.innerHTML = logs
      .map(
        (l) => `
        <tr>
          <td>${new Date(l.ts).toLocaleString('id-ID', { hour12: false })}</td>
          <td>${l.user}</td>
          <td><strong>${l.aksi}</strong></td>
          <td class="meta-time">${JSON.stringify(l.detail)}</td>
          <td>${l.alamat_ip}</td>
        </tr>
      `
      )
      .join('');
  }

  document.getElementById('cfg-git-pull-btn').addEventListener('click', async () => {
    const ok = await confirmDialog({
      title: 'Konfirmasi pembaruan GitHub',
      message: 'Jalankan "git pull origin main" di server untuk memperbarui kode dari GitHub?',
      confirmLabel: 'Perbarui sekarang',
    });
    if (!ok) return;

    const outEl = document.getElementById('cfg-git-pull-out');
    outEl.classList.remove('hidden');
    outEl.textContent = 'Menjalankan git pull origin main...';
    try {
      const res = await fetch('/api/system/git-pull', { method: 'POST' });
      const data = await res.json();
      if (res.ok) {
        if (data.restarting) {
          outEl.textContent = `Berhasil:\n${data.output}\n\nServer sedang restart otomatis oleh systemd... Halaman akan dimuat ulang dalam 5 detik.`;
          setTimeout(() => window.location.reload(), 5000);
        } else {
          outEl.textContent = `Berhasil:\n${data.output}`;
        }
      } else {
        outEl.textContent = `Gagal:\n${data.output || data.error}`;
      }
      loadAudit();
    } catch (err) {
      outEl.textContent = `Kesalahan jaringan: ${err.message}`;
    }
  });

  document.getElementById('cfg-refresh-diag').addEventListener('click', () => {
    loadDiagnostics();
    loadAudit();
  });
  document.getElementById('cfg-audit-filter-btn').addEventListener('click', loadAudit);

  loadFuzzyConfig();
  loadVersions();
  loadAlarmConfig();
  loadUsers();
  loadDiagnostics();
  loadAudit();

  return { update() {}, destroy() {} };
}
