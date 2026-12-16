import { confirmDialog } from '../components/modals.js';

const PRIORITY_BADGE = {
  critical: 'badge-red',
  high: 'badge-red',
  medium: 'badge-yellow',
  low: 'badge-neutral',
};

const PRIORITY_LABEL = {
  critical: 'Kritis',
  high: 'Tinggi',
  medium: 'Sedang',
  low: 'Rendah',
};

/**
 * Halaman Alarm sesuai mockup:
 * - 4 kartu ringkasan prioritas terpusat
 * - Tabel alarm aktif dengan tombol Akui berwarna kuning-oranye
 * - Baris bawah 2 kolom: Riwayat alarm (kiri) + Alarm per jam 12 jam (kanan)
 */
export function renderAlarmPage(container, getCurrentUser = () => null) {
  let historyFilter = '';
  let searchQuery = '';

  container.innerHTML = `
    <div class="grid-4">
      <section class="card" id="al-card-critical" style="text-align:center;">
        <div id="al-cnt-critical" class="metric-big">0</div>
        <div class="meta-time">Kritis</div>
      </section>
      <section class="card" id="al-card-high" style="text-align:center;">
        <div id="al-cnt-high" class="metric-big">0</div>
        <div class="meta-time">Tinggi</div>
      </section>
      <section class="card" id="al-card-medium" style="text-align:center;">
        <div id="al-cnt-medium" class="metric-big">0</div>
        <div class="meta-time">Sedang</div>
      </section>
      <section class="card" id="al-card-low" style="text-align:center;">
        <div id="al-cnt-low" class="metric-big">0</div>
        <div class="meta-time">Rendah</div>
      </section>
    </div>

    <section class="card">
      <div class="card-header">
        <h2 class="card-title">Alarm aktif</h2>
      </div>
      <div style="overflow-x:auto;">
        <table class="table-hmi">
          <thead>
            <tr>
              <th>Waktu</th>
              <th>Prioritas</th>
              <th>Pesan</th>
              <th>Nilai</th>
              <th>Status</th>
              <th></th>
            </tr>
          </thead>
          <tbody id="al-active-tbody"></tbody>
        </table>
      </div>
    </section>

    <div class="grid-2">
      <section class="card">
        <div class="card-header">
          <h2 class="card-title">Riwayat alarm</h2>
        </div>
        <div class="toolbar" style="margin-bottom:10px;">
          <div class="toolbar-group">
            <button class="btn btn-sm al-flt-btn active-btn" data-flt="" type="button">Semua</button>
            <button class="btn btn-sm al-flt-btn" data-flt="acknowledged" type="button">Diakui</button>
            <button class="btn btn-sm al-flt-btn" data-flt="cleared" type="button">Kembali normal</button>
          </div>
          <input id="al-hist-search" class="input-std" type="search" placeholder="Cari..." style="width:140px;" />
        </div>
        <div style="overflow-x:auto;">
          <table class="table-hmi">
            <thead>
              <tr>
                <th>Waktu</th>
                <th>Prioritas</th>
                <th>Pesan</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody id="al-history-tbody"></tbody>
          </table>
        </div>
      </section>

      <section class="card">
        <div class="card-header">
          <h2 class="card-title">Alarm per jam</h2>
        </div>
        <div id="al-hourly-svg"></div>
      </section>
    </div>
  `;

  const activeTbody = document.getElementById('al-active-tbody');
  const historyTbody = document.getElementById('al-history-tbody');
  const searchInput = document.getElementById('al-hist-search');
  const hourlySvgEl = document.getElementById('al-hourly-svg');

  function formatTime(iso) {
    if (!iso) return '-';
    return new Date(iso).toLocaleTimeString('id-ID', { hour12: false });
  }

  function renderSummary(summary) {
    const colorMap = {
      critical: '#dc2626',
      high: '#f97316',
      medium: '#b45309',
      low: '#5b5bf0',
    };
    for (const p of ['critical', 'high', 'medium', 'low']) {
      const count = summary?.[p] ?? 0;
      const cntEl = document.getElementById(`al-cnt-${p}`);
      const cardEl = document.getElementById(`al-card-${p}`);
      cntEl.textContent = String(count);
      cntEl.style.color = count > 0 ? colorMap[p] : '#9ca3af';
      cardEl.style.background = count > 0 ? '#fef3c7' : 'var(--surface)';
    }
  }

  function renderHourlyChart(stats) {
    const buckets = stats?.buckets || [];
    const ref = stats?.reference ?? 6;
    const W = 340;
    const H = 190;
    const pad = { left: 16, right: 16, top: 28, bottom: 26 };
    const plotW = W - pad.left - pad.right;
    const plotH = H - pad.top - pad.bottom;
    const maxVal = Math.max(ref + 2, ...buckets.map((b) => b.count), 6);
    const barW = buckets.length > 0 ? plotW / buckets.length : 22;
    const refY = pad.top + plotH - (ref / maxVal) * plotH;

    const bars = buckets
      .map((b, i) => {
        const h = (b.count / maxVal) * plotH;
        const x = pad.left + i * barW + 3;
        const y = pad.top + plotH - h;
        const fill = b.count > ref ? '#F59E0B' : '#9393F5';
        return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${Math.max(6, barW - 6).toFixed(1)}" height="${h.toFixed(1)}" fill="${fill}" stroke="#111" stroke-width="1.5" />`;
      })
      .join('');

    hourlySvgEl.innerHTML = `
      <svg class="fuzzy-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Grafik alarm per jam">
        <text x="${pad.left}" y="${refY - 6}" font-size="11.5" font-weight="600" fill="#DC2626">Acuan ${ref} per jam</text>
        <line x1="${pad.left}" y1="${refY.toFixed(1)}" x2="${pad.left + plotW}" y2="${refY.toFixed(1)}" stroke="#DC2626" stroke-width="2" stroke-dasharray="5,4" />
        ${bars}
        <line x1="${pad.left}" y1="${pad.top + plotH}" x2="${pad.left + plotW}" y2="${pad.top + plotH}" stroke="#111" stroke-width="2" />
        <text x="${pad.left}" y="${H - 6}" font-size="11" fill="#555">-12 jam</text>
        <text x="${pad.left + plotW}" y="${H - 6}" text-anchor="end" font-size="11" fill="#555">Kini</text>
      </svg>
    `;
  }

  async function ackAlarm(id, pesan) {
    const ok = await confirmDialog({
      title: 'Konfirmasi akui alarm',
      message: `Akui alarm "${pesan}"?`,
      confirmLabel: 'Akui',
    });
    if (!ok) return;
    const res = await fetch(`/api/alarms/${id}/ack`, { method: 'POST' });
    if (res.ok) loadAlarms();
  }

  async function loadAlarms() {
    const user = getCurrentUser();
    const canAck = user && (user.role === 'operator' || user.role === 'engineer');

    try {
      const qsHist = new URLSearchParams({ status: historyFilter, search: searchQuery }).toString();
      const [allRes, histRes, statsRes] = await Promise.all([
        fetch('/api/alarms'),
        fetch(`/api/alarms?${qsHist}`),
        fetch('/api/alarms/stats?hours=12'),
      ]);

      if (allRes.ok) {
        const data = await allRes.json();
        renderSummary(data.summary);

        const active = data.alarms.filter((a) => a.status === 'active' || a.status === 'acknowledged');
        if (active.length === 0) {
          activeTbody.innerHTML = '<tr><td colspan="6" class="meta-time">Tidak ada alarm aktif.</td></tr>';
        } else {
          activeTbody.innerHTML = active
            .map((a) => {
              const rowCls = a.status === 'active' ? 'alarm-unack-row' : '';
              const ackBtn =
                canAck && a.status === 'active'
                  ? `<button class="btn btn-sm btn-amber ack-btn" data-id="${a.id}" data-msg="${a.pesan}" type="button">Akui</button>`
                  : a.status === 'acknowledged'
                    ? `<span class="meta-time">Diakui (${a.acked_by || '-'})</span>`
                    : '-';
              return `
                <tr class="${rowCls}">
                  <td>${formatTime(a.ts_raised)}</td>
                  <td><span class="badge ${PRIORITY_BADGE[a.prioritas] || 'badge-neutral'}">${PRIORITY_LABEL[a.prioritas] || a.prioritas}</span></td>
                  <td>${a.pesan}</td>
                  <td>${a.nilai_pemicu ?? '-'} / ${a.batas ?? '-'}</td>
                  <td>${a.status === 'active' ? 'Belum diakui' : 'Diakui'}</td>
                  <td>${ackBtn}</td>
                </tr>
              `;
            })
            .join('');

          activeTbody.querySelectorAll('.ack-btn').forEach((btn) => {
            btn.addEventListener('click', () => ackAlarm(Number(btn.dataset.id), btn.dataset.msg));
          });
        }
      }

      if (histRes.ok) {
        const histData = await histRes.json();
        if (histData.alarms.length === 0) {
          historyTbody.innerHTML = '<tr><td colspan="4" class="meta-time">Belum ada riwayat alarm.</td></tr>';
        } else {
          historyTbody.innerHTML = histData.alarms
            .map(
              (a) => `
              <tr>
                <td>${formatTime(a.ts_raised).slice(0, 5)}</td>
                <td><span class="badge ${PRIORITY_BADGE[a.prioritas] || 'badge-neutral'}">${PRIORITY_LABEL[a.prioritas] || a.prioritas}</span></td>
                <td>${a.pesan}</td>
                <td>${a.status === 'cleared' ? 'Kembali normal' : `Diakui ${a.acked_by || ''}`}</td>
              </tr>
            `
            )
            .join('');
        }
      }

      if (statsRes.ok) renderHourlyChart(await statsRes.json());
    } catch (err) {
      console.error('Gagal memuat data alarm:', err);
    }
  }

  container.querySelectorAll('.al-flt-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      container.querySelectorAll('.al-flt-btn').forEach((b) => b.classList.remove('active-btn'));
      btn.classList.add('active-btn');
      historyFilter = btn.dataset.flt;
      loadAlarms();
    });
  });

  searchInput.addEventListener('input', () => {
    searchQuery = searchInput.value.trim();
    loadAlarms();
  });

  loadAlarms();

  return {
    update() {
      loadAlarms();
    },
    destroy() {},
  };
}
