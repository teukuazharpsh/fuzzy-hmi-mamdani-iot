import { confirmDialog } from '../components/modals.js';

const METHOD_COLORS = {
  fuzzy: '#5B5BF0',
  onoff: '#F97316',
  pid: '#22A55E',
};

/**
 * Halaman Evaluasi sesuai mockup:
 * - Bilah atas: pemilih uji tersimpan, kotak warna metode, tombol hitam "Mulai uji baru"
 * - Grafik respons step berlatar krem + pita penetapan 2% abu-abu + setpoint putus-putus
 * - Tabel metrik dengan sel terbaik disorot hijau lembut + keterangan versi + tombol "Ekspor laporan"
 */
export function renderEvaluasiPage(container, getCurrentUser = () => null) {
  let plot = null;
  let allRuns = [];
  let selectedIds = new Set();

  container.innerHTML = `
    <section class="card">
      <div class="toolbar">
        <div id="ev-run-picker" class="toolbar-group"></div>
        <div class="toolbar-group">
          <span class="legend-toggle"><span class="swatch" style="background:#5B5BF0;"></span>Fuzzy</span>
          <span class="legend-toggle"><span class="swatch" style="background:#F97316;"></span>ON/OFF</span>
          <span class="legend-toggle"><span class="swatch" style="background:#22A55E;"></span>PID</span>
        </div>
        <div class="toolbar-group">
          <button id="ev-new-run" class="btn btn-sm btn-black hidden" type="button">▷ Mulai uji baru</button>
          <button id="ev-refresh" class="btn btn-sm" type="button">Muat ulang</button>
        </div>
      </div>

      <div id="ev-running-banner" class="hidden" style="margin-top:10px;padding:10px;border:2px solid var(--border);background:var(--surface-muted);display:flex;justify-content:space-between;align-items:center;">
        <span id="ev-running-text">Uji step sedang berjalan...</span>
        <button id="ev-stop-run" class="btn btn-sm" type="button">Hentikan uji</button>
      </div>
    </section>

    <section class="card">
      <div class="card-header">
        <h2 class="card-title">Respons step pada skala yang sama</h2>
      </div>
      <div id="ev-chart" class="uplot-wrap uplot-cream"></div>
      <p class="meta-time" style="margin-top:8px;">Pita abu-abu adalah batas penetapan (settling band), garis putus-putus adalah setpoint</p>
    </section>

    <section class="card">
      <div class="card-header">
        <h2 class="card-title">Metrik kinerja, sel hijau adalah yang terbaik</h2>
      </div>
      <div style="overflow-x:auto;">
        <table class="table-hmi" id="ev-metrics-table"></table>
      </div>
      <div class="toolbar" style="margin-top:12px;">
        <span id="ev-meta-note" class="meta-time">Data berkualitas good saja.</span>
        <div id="ev-export-wrap" class="toolbar-group"></div>
      </div>
    </section>
  `;

  const newRunBtn = document.getElementById('ev-new-run');
  const refreshBtn = document.getElementById('ev-refresh');
  const runningBanner = document.getElementById('ev-running-banner');
  const runningText = document.getElementById('ev-running-text');
  const stopRunBtn = document.getElementById('ev-stop-run');
  const pickerEl = document.getElementById('ev-run-picker');
  const chartEl = document.getElementById('ev-chart');
  const tableEl = document.getElementById('ev-metrics-table');
  const metaNote = document.getElementById('ev-meta-note');
  const exportWrap = document.getElementById('ev-export-wrap');

  function syncPermissions() {
    const user = getCurrentUser();
    newRunBtn.classList.toggle('hidden', user?.role !== 'engineer');
  }

  function openNewRunModal() {
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    backdrop.innerHTML = `
      <div class="modal-box" role="dialog" aria-modal="true">
        <h3 class="card-title">Mulai uji step baru</h3>
        <form id="ev-form" style="display:flex;flex-direction:column;gap:10px;margin-top:12px;">
          <label>
            <div class="meta-time">Nama uji</div>
            <input id="ev-f-nama" class="input-std" style="width:100%;" value="Uji Step ${new Date().toLocaleTimeString('id-ID', { hour12: false })}" required />
          </label>
          <label>
            <div class="meta-time">Metode kontrol</div>
            <select id="ev-f-metode" class="input-std" style="width:100%;">
              <option value="fuzzy">Fuzzy Mamdani</option>
              <option value="onoff">ON/OFF</option>
              <option value="pid">PID</option>
            </select>
          </label>
          <div class="grid-2-equal">
            <label>
              <div class="meta-time">Setpoint awal (°C)</div>
              <input id="ev-f-sp1" class="input-std" style="width:100%;" type="number" min="20" max="40" step="0.5" value="30" required />
            </label>
            <label>
              <div class="meta-time">Setpoint akhir (°C)</div>
              <input id="ev-f-sp2" class="input-std" style="width:100%;" type="number" min="20" max="40" step="0.5" value="26" required />
            </label>
          </div>
          <label>
            <div class="meta-time">Durasi perekaman (detik, 10–600)</div>
            <input id="ev-f-dur" class="input-std" style="width:100%;" type="number" min="10" max="600" value="60" required />
          </label>
          <div id="ev-f-err" class="meta-time hidden" style="color:var(--red);font-weight:700;"></div>
          <div class="modal-actions">
            <button id="ev-f-cancel" class="btn btn-sm" type="button">Batal</button>
            <button class="btn btn-sm btn-black" type="submit">Mulai uji</button>
          </div>
        </form>
      </div>
    `;
    document.body.appendChild(backdrop);

    backdrop.querySelector('#ev-f-cancel').addEventListener('click', () => backdrop.remove());
    backdrop.querySelector('#ev-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const body = {
        nama: backdrop.querySelector('#ev-f-nama').value.trim(),
        metode: backdrop.querySelector('#ev-f-metode').value,
        setpointAwal: Number(backdrop.querySelector('#ev-f-sp1').value),
        setpointAkhir: Number(backdrop.querySelector('#ev-f-sp2').value),
        durationSec: Number(backdrop.querySelector('#ev-f-dur').value),
      };

      const ok = await confirmDialog({
        title: 'Konfirmasi mulai uji step',
        message: `Jalankan uji "${body.nama}" (${body.metode}) ke setpoint ${body.setpointAkhir} °C selama ${body.durationSec} detik?`,
        confirmLabel: 'Ya, mulai',
      });
      if (!ok) return;

      const res = await fetch('/api/test-runs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) {
        const errEl = backdrop.querySelector('#ev-f-err');
        errEl.textContent = data.error || 'Gagal memulai uji';
        errEl.classList.remove('hidden');
        return;
      }
      backdrop.remove();
      selectedIds.add(data.run.id);
      loadRuns();
    });
  }

  function renderComparisonChart(runs) {
    if (plot) {
      plot.destroy();
      plot = null;
    }
    chartEl.innerHTML = '';

    const withSamples = runs.filter((r) => Array.isArray(r.samples) && r.samples.length > 0);
    if (typeof window.uPlot !== 'function' || withSamples.length === 0) {
      chartEl.innerHTML = '<p class="meta-time">Pilih minimal satu uji yang memiliki data sampel untuk ditampilkan.</p>';
      return;
    }

    const timeSet = new Set();
    withSamples.forEach((r) => r.samples.forEach((s) => timeSet.add(Math.round(s.tSec))));
    const times = Array.from(timeSet).sort((a, b) => a - b);

    const dataSeries = [times];
    const uPlotSeries = [{}];

    withSamples.forEach((r) => {
      const map = new Map(r.samples.map((s) => [Math.round(s.tSec), s.suhu]));
      dataSeries.push(times.map((t) => (map.has(t) ? map.get(t) : null)));
      uPlotSeries.push({
        label: `${r.nama} (${r.metode})`,
        stroke: METHOD_COLORS[r.metode] || '#111111',
        width: 2.5,
        spanGaps: true,
      });
    });

    const refRun = withSamples[0];
    const spTarget = refRun.setpoint_akhir;
    const band = Math.abs(refRun.setpoint_akhir - refRun.setpoint_awal) * 0.02 || 0.02;

    const width = Math.max(240, chartEl.clientWidth || 320);
    plot = new window.uPlot(
      {
        width,
        height: 250,
        legend: { show: false },
        scales: { x: { time: false }, y: { auto: true } },
        axes: [
          { values: (_u, vals) => vals.map((v) => `${v} s`) },
          { label: '°C' },
        ],
        series: uPlotSeries,
        hooks: {
          draw: [
            (u) => {
              const ctx = u.ctx;
              const yTop = u.valToPos(spTarget + band, 'y', true);
              const yBot = u.valToPos(spTarget - band, 'y', true);
              const ySp = u.valToPos(spTarget, 'y', true);
              ctx.save();
              ctx.fillStyle = 'rgba(138, 138, 138, 0.22)';
              ctx.fillRect(u.bbox.left, Math.min(yTop, yBot), u.bbox.width, Math.abs(yBot - yTop));

              ctx.strokeStyle = '#111111';
              ctx.lineWidth = 2;
              ctx.setLineDash([6, 4]);
              ctx.beginPath();
              ctx.moveTo(u.bbox.left, ySp);
              ctx.lineTo(u.bbox.left + u.bbox.width, ySp);
              ctx.stroke();
              ctx.restore();
            },
          ],
        },
      },
      dataSeries,
      chartEl
    );
  }

  function renderMetricsTable(runs) {
    if (runs.length === 0) {
      tableEl.innerHTML = '<tbody><tr><td class="meta-time">Belum ada uji dipilih.</td></tr></tbody>';
      exportWrap.innerHTML = '';
      metaNote.textContent = 'Data berkualitas good saja.';
      return;
    }

    const metricsSpec = [
      { key: 'iae', label: 'IAE' },
      { key: 'ise', label: 'ISE' },
      { key: 'overshootPct', label: 'Overshoot (%)' },
      { key: 'riseTimeSec', label: 'Rise time (s)' },
      { key: 'settlingTimeSec', label: 'Settling time (s)' },
    ];

    const headers = runs.map((r) => `<th>${r.nama} (${r.metode.toUpperCase()})</th>`).join('');
    const rowsHtml = metricsSpec
      .map((spec) => {
        const vals = runs.map((r) => r.metrik?.[spec.key] ?? null);
        const validNums = vals.filter((v) => typeof v === 'number');
        const bestVal = validNums.length > 0 ? Math.min(...validNums) : null;

        const cells = vals
          .map((v) => {
            if (v === null) return '<td>-</td>';
            const isBest = bestVal !== null && v === bestVal && validNums.length > 1;
            const style = isBest ? 'background:#bbf7d0;color:#111;font-weight:800;' : '';
            return `<td style="${style}">${v}</td>`;
          })
          .join('');
        return `<tr><td>${spec.label}</td>${cells}</tr>`;
      })
      .join('');

    tableEl.innerHTML = `
      <thead><tr><th>Metrik</th>${headers}</tr></thead>
      <tbody>${rowsHtml}</tbody>
    `;

    const versions = Array.from(new Set(runs.map((r) => `v${r.versi_config ?? '-'}`))).join(', ');
    metaNote.textContent = `Konfigurasi fuzzy ${versions}, data berkualitas good saja.`;
    exportWrap.innerHTML = runs
      .map((r) => `<a class="btn btn-sm" href="/api/test-runs/${r.id}/export" download="test-run-${r.id}.csv">Ekspor laporan (#${r.id})</a>`)
      .join('');
  }

  async function loadComparison() {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) {
      renderComparisonChart([]);
      renderMetricsTable([]);
      return;
    }
    const res = await fetch(`/api/test-runs/compare?ids=${ids.join(',')}`);
    if (!res.ok) return;
    const data = await res.json();
    renderComparisonChart(data.runs);
    renderMetricsTable(data.runs);
  }

  async function loadRuns() {
    syncPermissions();
    const res = await fetch('/api/test-runs');
    if (!res.ok) return;
    const data = await res.json();
    allRuns = data.runs || [];

    const running = allRuns.find((r) => r.running);
    const isEngineer = getCurrentUser()?.role === 'engineer';
    runningBanner.classList.toggle('hidden', !running);
    if (running) {
      runningText.textContent = `Uji "${running.nama}" (${running.metode}) sedang berjalan...`;
      stopRunBtn.classList.toggle('hidden', !isEngineer);
      stopRunBtn.onclick = async () => {
        const ok = await confirmDialog({
          title: 'Konfirmasi hentikan uji',
          message: `Hentikan uji "${running.nama}" sekarang dan hitung metriknya?`,
          confirmLabel: 'Hentikan',
        });
        if (!ok) return;
        await fetch(`/api/test-runs/${running.id}/stop`, { method: 'POST' });
        loadRuns();
      };
    }

    if (selectedIds.size === 0 && allRuns.length > 0) {
      allRuns.slice(0, 3).forEach((r) => selectedIds.add(r.id));
    }

    pickerEl.innerHTML =
      allRuns.length === 0
        ? '<span class="meta-time">Belum ada catatan uji step.</span>'
        : allRuns
            .map((r) => {
              const checked = selectedIds.has(r.id) ? 'checked' : '';
              return `
                <label class="legend-toggle" style="border:1.5px solid var(--border);padding:4px 8px;border-radius:4px;background:var(--surface);">
                  <input type="checkbox" class="ev-pick-cb" value="${r.id}" ${checked} />
                  <span>Uji ${r.id}: ${r.nama} (${r.metode})</span>
                </label>
              `;
            })
            .join('');

    pickerEl.querySelectorAll('.ev-pick-cb').forEach((cb) => {
      cb.addEventListener('change', () => {
        const id = Number(cb.value);
        if (cb.checked) selectedIds.add(id);
        else selectedIds.delete(id);
        loadComparison();
      });
    });

    loadComparison();
  }

  const resizeObs =
    typeof ResizeObserver === 'function'
      ? new ResizeObserver(() => {
          if (plot && chartEl.clientWidth > 0) {
            plot.setSize({ width: chartEl.clientWidth, height: 250 });
          }
        })
      : null;
  if (resizeObs) resizeObs.observe(chartEl);

  newRunBtn.addEventListener('click', openNewRunModal);
  refreshBtn.addEventListener('click', loadRuns);
  loadRuns();

  return {
    update() {
      syncPermissions();
    },
    destroy() {
      if (resizeObs) resizeObs.disconnect();
      if (plot) {
        plot.destroy();
        plot = null;
      }
    },
  };
}
