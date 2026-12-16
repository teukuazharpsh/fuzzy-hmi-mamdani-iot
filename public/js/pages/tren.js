/**
 * Halaman Tren sesuai mockup:
 * - Bilah alat: pilihan rentang (1 mnt, 1 jam, 1 hari, Kustom), swatch seri, tombol hitam Ekspor CSV
 * - Grafik uPlot dual-axis berlatar krem dengan penanda peristiwa berlabel kotak di atas
 * - 4 kartu statistik terpusat di bawah
 */
export function renderTrenPage(container) {
  let activeRange = '1h';
  let customFrom = '';
  let customTo = '';
  let zoomedRange = null;
  let plot = null;
  let currentEvents = [];
  const visibleSeries = {
    suhu: true,
    setpoint: true,
    pwm: true,
    kelembapan: true,
  };

  container.innerHTML = `
    <section class="card">
      <div class="toolbar">
        <div class="toolbar-group">
          <button class="btn btn-sm range-btn" data-range="1m" type="button">1 mnt</button>
          <button class="btn btn-sm range-btn active-btn" data-range="1h" type="button">1 jam</button>
          <button class="btn btn-sm range-btn" data-range="1d" type="button">1 hari</button>
          <button class="btn btn-sm range-btn" data-range="custom" type="button">Kustom</button>
        </div>

        <div class="toolbar-group">
          <label class="legend-toggle"><input type="checkbox" data-series="suhu" checked hidden /><span class="swatch" style="background:#5B5BF0;"></span><span>Suhu</span></label>
          <label class="legend-toggle"><input type="checkbox" data-series="kelembapan" checked hidden /><span class="swatch" style="background:#22A55E;"></span><span>Kelembapan</span></label>
          <label class="legend-toggle"><input type="checkbox" data-series="pwm" checked hidden /><span class="swatch" style="background:#F97316;"></span><span>PWM</span></label>
          <label class="legend-toggle"><input type="checkbox" data-series="setpoint" checked hidden /><span class="swatch" style="background:#ffffff;"></span><span>Setpoint</span></label>
        </div>
      </div>

      <div id="tr-custom-wrap" class="toolbar-group hidden" style="margin-top:10px;">
        <input id="tr-from" class="input-std" type="datetime-local" />
        <span>s.d.</span>
        <input id="tr-to" class="input-std" type="datetime-local" />
        <button id="tr-apply-custom" class="btn btn-sm" type="button">Terapkan</button>
      </div>

      <div class="toolbar" style="margin-top:10px;">
        <div class="toolbar-group">
          <a id="tr-export-csv" class="btn btn-sm btn-black" href="#" download="telemetry.csv">Ekspor CSV</a>
          <button id="tr-zoom-in" class="btn btn-sm" type="button" title="Perbesar (lebih rapat)">Zoom +</button>
          <button id="tr-zoom-out" class="btn btn-sm" type="button" title="Perkecil">Zoom −</button>
          <button id="tr-reset-zoom" class="btn btn-sm hidden" type="button">Reset zoom</button>
        </div>
        <span id="tr-res-badge" class="badge badge-neutral">Resolusi: -</span>
      </div>
    </section>

    <section class="card">
      <div class="card-header">
        <h2 id="tr-chart-title" class="card-title">Suhu, kelembapan, dan PWM</h2>
      </div>
      <div id="tr-chart" class="uplot-wrap uplot-cream"></div>
      <p class="meta-time" style="margin-top:8px;">Sumbu kiri untuk suhu, sumbu kanan untuk PWM dan kelembapan</p>
    </section>

    <div class="grid-4">
      <section class="card" style="text-align:center;">
        <div id="tr-stat-minmax" class="metric-big" style="color:var(--purple);">-- / --</div>
        <div class="meta-time" style="margin-top:4px;">Suhu min / maks (°C)</div>
      </section>
      <section class="card" style="text-align:center;">
        <div id="tr-stat-suhuavg" class="metric-big">--</div>
        <div class="meta-time" style="margin-top:4px;">Suhu rata-rata (°C)</div>
      </section>
      <section class="card" style="text-align:center;">
        <div id="tr-stat-pwmavg" class="metric-big" style="color:var(--orange);">--</div>
        <div class="meta-time" style="margin-top:4px;">PWM rata-rata (%)</div>
      </section>
      <section class="card" style="text-align:center;">
        <div id="tr-stat-count" class="metric-big" style="color:var(--green);">0</div>
        <div id="tr-stat-bad" class="meta-time" style="margin-top:4px;">Sampel, data bad: 0</div>
      </section>
    </div>
  `;

  const customWrap = document.getElementById('tr-custom-wrap');
  const fromInput = document.getElementById('tr-from');
  const toInput = document.getElementById('tr-to');
  const applyCustomBtn = document.getElementById('tr-apply-custom');
  const chartTitle = document.getElementById('tr-chart-title');
  const chartWrap = document.getElementById('tr-chart');
  const resBadge = document.getElementById('tr-res-badge');
  const zoomInBtn = document.getElementById('tr-zoom-in');
  const zoomOutBtn = document.getElementById('tr-zoom-out');
  const resetZoomBtn = document.getElementById('tr-reset-zoom');
  const exportLink = document.getElementById('tr-export-csv');
  chartWrap.style.touchAction = 'none';
  const statMinMax = document.getElementById('tr-stat-minmax');
  const statSuhuAvg = document.getElementById('tr-stat-suhuavg');
  const statPwmAvg = document.getElementById('tr-stat-pwmavg');
  const statCount = document.getElementById('tr-stat-count');
  const statBad = document.getElementById('tr-stat-bad');

  function getRangeIso() {
    if (zoomedRange) {
      return zoomedRange;
    }
    const now = new Date();
    if (activeRange === 'custom' && customFrom && customTo) {
      return {
        from: new Date(customFrom).toISOString(),
        to: new Date(customTo).toISOString(),
      };
    }
    const msMap = { '1m': 60_000, '1h': 3600_000, '1d': 86400_000 };
    const span = msMap[activeRange] ?? 3600_000;
    return {
      from: new Date(now.getTime() - span).toISOString(),
      to: now.toISOString(),
    };
  }

  function eventBoxLabel(ev) {
    if (ev.jenis === 'setpoint_change') return `Setpoint ${ev.detail?.to ?? ev.detail?.setpoint ?? ''}`;
    if (ev.jenis === 'mode_change') return `Mode ${ev.detail?.to ?? ev.detail?.mode ?? ''}`;
    if (ev.jenis === 'alarm_raised') return `Alarm ${ev.detail?.kode ?? ''}`;
    if (ev.jenis === 'controller_change') return `Ctrl ${ev.detail?.controller ?? ev.detail?.to ?? ''}`;
    return ev.jenis;
  }

  function drawChart(points, events) {
    if (plot) {
      plot.destroy();
      plot = null;
    }
    chartWrap.innerHTML = '';
    if (typeof window.uPlot !== 'function' || points.length === 0) {
      chartWrap.innerHTML = '<p class="meta-time">Belum ada data telemetri pada rentang waktu ini.</p>';
      return;
    }

    currentEvents = events || [];
    const ts = points.map((p) => Math.floor(Date.parse(p.ts) / 1000));
    const suhu = points.map((p) => p.suhu);
    const sp = points.map((p) => p.setpoint_suhu);
    const pwm = points.map((p) => p.pwm_kipas);
    const hum = points.map((p) => p.kelembapan);

    const stepped = window.uPlot.paths?.stepped ? window.uPlot.paths.stepped({ align: 1 }) : undefined;
    const width = Math.max(240, chartWrap.clientWidth || 320);

    plot = new window.uPlot(
      {
        width,
        height: 290,
        padding: [28, 12, 8, 12],
        legend: { show: false },
        cursor: { drag: { x: true, y: false, setScale: false } },
        scales: { x: { time: true }, y: { auto: true }, pct: { range: [0, 100] } },
        axes: [
          {},
          { label: '°C', stroke: '#5B5BF0' },
          { side: 1, label: '%', stroke: '#F97316', scale: 'pct', grid: { show: false } },
        ],
        series: [
          {},
          { label: 'Suhu (°C)', stroke: '#5B5BF0', width: 2.5, scale: 'y', show: visibleSeries.suhu },
          {
            label: 'Setpoint (°C)',
            stroke: '#111111',
            width: 1.8,
            dash: [6, 4],
            scale: 'y',
            paths: stepped,
            show: visibleSeries.setpoint,
          },
          { label: 'PWM (%)', stroke: '#F97316', width: 2.5, scale: 'pct', show: visibleSeries.pwm },
          { label: 'Kelembapan (%)', stroke: '#22A55E', width: 2.5, scale: 'pct', show: visibleSeries.kelembapan },
        ],
        hooks: {
          setSelect: [
            (u) => {
              if (u.select.width < 10) return;
              const minSec = u.posToVal(u.select.left, 'x');
              const maxSec = u.posToVal(u.select.left + u.select.width, 'x');
              u.setSelect({ left: 0, width: 0, top: 0, height: 0 }, false);
              if (!Number.isFinite(minSec) || !Number.isFinite(maxSec) || maxSec - minSec < 5) return;
              zoomedRange = {
                from: new Date(minSec * 1000).toISOString(),
                to: new Date(maxSec * 1000).toISOString(),
              };
              loadTrend();
            },
          ],
          draw: [
            (u) => {
              const ctx = u.ctx;
              const { top, height } = u.bbox;
              ctx.save();
              ctx.font = 'bold 11px sans-serif';
              for (const ev of currentEvents) {
                const evSec = Math.floor(Date.parse(ev.ts) / 1000);
                const xPos = u.valToPos(evSec, 'x', true);
                if (xPos >= u.bbox.left && xPos <= u.bbox.left + u.bbox.width) {
                  const isAlarm = ev.jenis.startsWith('alarm');
                  ctx.strokeStyle = isAlarm ? '#c2410c' : '#111111';
                  ctx.lineWidth = 2;
                  ctx.beginPath();
                  ctx.moveTo(xPos, top);
                  ctx.lineTo(xPos, top + height);
                  ctx.stroke();

                  const label = eventBoxLabel(ev);
                  const w = ctx.measureText(label).width + 12;
                  const bx = Math.max(u.bbox.left, Math.min(u.bbox.left + u.bbox.width - w, xPos - w / 2));
                  const by = top - 22;
                  ctx.fillStyle = isAlarm ? '#f59e0b' : '#ffffff';
                  ctx.fillRect(bx, by, w, 18);
                  ctx.strokeStyle = '#111111';
                  ctx.lineWidth = 1.5;
                  ctx.strokeRect(bx, by, w, 18);
                  ctx.fillStyle = '#111111';
                  ctx.fillText(label, bx + 6, by + 13);
                }
              }
              ctx.restore();
            },
          ],
        },
      },
      [ts, suhu, sp, pwm, hum],
      chartWrap
    );
  }

  async function loadTrend() {
    resetZoomBtn.classList.toggle('hidden', !zoomedRange);
    const { from, to } = getRangeIso();
    const tFrom = new Date(from).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', hour12: false });
    const tTo = new Date(to).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', hour12: false });
    chartTitle.textContent = `Suhu, kelembapan, dan PWM, ${tFrom} sampai ${tTo}`;

    const qs = new URLSearchParams({ from, to, resolution: 'auto' }).toString();
    exportLink.href = `/api/export/telemetry.csv?${qs}`;

    try {
      const [telRes, statRes, evRes] = await Promise.all([
        fetch(`/api/telemetry?${qs}`),
        fetch(`/api/telemetry/stats?${qs}`),
        fetch(`/api/events?${qs}`),
      ]);

      if (telRes.ok && statRes.ok && evRes.ok) {
        const tel = await telRes.json();
        const stats = await statRes.json();
        const ev = await evRes.json();

        let avgStepTxt = '';
        if (tel.points.length >= 2) {
          const spanSec = (Date.parse(tel.points[tel.points.length - 1].ts) - Date.parse(tel.points[0].ts)) / 1000;
          const stepSec = Math.max(1, Math.round(spanSec / (tel.points.length - 1)));
          avgStepTxt = ` (~${stepSec} dtk/sampel)`;
        }
        resBadge.textContent = `Resolusi: ${tel.resolution === '1m' ? '1 menit (otomatis)' : 'mentah'}${avgStepTxt}`;
        statMinMax.textContent =
          stats.suhuMin !== null ? `${stats.suhuMin.toFixed(1)} / ${stats.suhuMax.toFixed(1)}` : '-- / --';
        statSuhuAvg.textContent = stats.suhuAvg !== null ? stats.suhuAvg.toFixed(1) : '--';
        statPwmAvg.textContent = stats.pwmAvg !== null ? stats.pwmAvg.toFixed(1) : '--';
        statCount.textContent = stats.sampleCount.toLocaleString('id-ID');
        statBad.textContent = `Sampel, data bad: ${stats.badCount}`;

        drawChart(tel.points, ev.events);
      }
    } catch (err) {
      console.error('Gagal memuat data tren:', err);
    }
  }

  container.querySelectorAll('.range-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      container.querySelectorAll('.range-btn').forEach((b) => b.classList.remove('active-btn'));
      btn.classList.add('active-btn');
      activeRange = btn.dataset.range;
      zoomedRange = null;
      customWrap.classList.toggle('hidden', activeRange !== 'custom');
      if (activeRange !== 'custom') loadTrend();
    });
  });

  resetZoomBtn.addEventListener('click', () => {
    zoomedRange = null;
    loadTrend();
  });

  function applyZoomFactor(factor, centerRatio = 0.5) {
    const { from, to } = getRangeIso();
    const fromMs = Date.parse(from);
    const toMs = Date.parse(to);
    const span = toMs - fromMs;
    if (!Number.isFinite(span) || span <= 0) return;

    const nextSpan = Math.max(10_000, Math.min(7 * 86400_000, span * factor));
    const centerMs = fromMs + span * centerRatio;
    const nextFrom = Math.round(centerMs - nextSpan * centerRatio);
    const nextTo = Math.round(nextFrom + nextSpan);
    zoomedRange = {
      from: new Date(nextFrom).toISOString(),
      to: new Date(nextTo).toISOString(),
    };
    loadTrend();
  }

  zoomInBtn.addEventListener('click', () => applyZoomFactor(0.5, 0.5));
  zoomOutBtn.addEventListener('click', () => applyZoomFactor(2, 0.5));

  let wheelTimer = null;
  chartWrap.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      const rect = chartWrap.getBoundingClientRect();
      const ratio = rect.width > 0 ? Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)) : 0.5;
      const factor = e.deltaY < 0 ? 0.6 : 1.6;
      if (wheelTimer) clearTimeout(wheelTimer);
      wheelTimer = setTimeout(() => applyZoomFactor(factor, ratio), 120);
    },
    { passive: false }
  );

  let pinchStartDist = null;
  chartWrap.addEventListener(
    'touchstart',
    (e) => {
      if (e.touches.length === 2) {
        e.preventDefault();
        pinchStartDist = Math.hypot(
          e.touches[0].clientX - e.touches[1].clientX,
          e.touches[0].clientY - e.touches[1].clientY
        );
      }
    },
    { passive: false }
  );
  chartWrap.addEventListener(
    'touchmove',
    (e) => {
      if (e.touches.length === 2) {
        e.preventDefault();
      }
    },
    { passive: false }
  );
  chartWrap.addEventListener('touchend', (e) => {
    if (pinchStartDist !== null && e.changedTouches.length > 0 && e.touches.length < 2) {
      const endDist =
        e.touches.length === 1
          ? Math.hypot(
              e.touches[0].clientX - e.changedTouches[0].clientX,
              e.touches[0].clientY - e.changedTouches[0].clientY
            )
          : pinchStartDist;
      if (endDist > pinchStartDist * 1.15) applyZoomFactor(0.5, 0.5);
      else if (endDist < pinchStartDist * 0.85) applyZoomFactor(2, 0.5);
      pinchStartDist = null;
    }
  });

  chartWrap.addEventListener('dblclick', () => {
    if (zoomedRange) {
      zoomedRange = null;
      loadTrend();
    }
  });

  applyCustomBtn.addEventListener('click', () => {
    customFrom = fromInput.value;
    customTo = toInput.value;
    zoomedRange = null;
    if (customFrom && customTo) loadTrend();
  });

  container.querySelectorAll('input[data-series]').forEach((cb) => {
    const label = cb.closest('label');
    cb.addEventListener('change', () => {
      const idxMap = { suhu: 1, setpoint: 2, pwm: 3, kelembapan: 4 };
      visibleSeries[cb.dataset.series] = cb.checked;
      if (label) label.style.opacity = cb.checked ? '1' : '0.45';
      if (plot) plot.setSeries(idxMap[cb.dataset.series], { show: cb.checked });
    });
  });

  const resizeObs =
    typeof ResizeObserver === 'function'
      ? new ResizeObserver(() => {
          if (plot && chartWrap.clientWidth > 0) {
            plot.setSize({ width: chartWrap.clientWidth, height: 290 });
          }
        })
      : null;
  if (resizeObs) resizeObs.observe(chartWrap);

  loadTrend();

  return {
    update() {},
    destroy() {
      if (resizeObs) resizeObs.disconnect();
      if (plot) {
        plot.destroy();
        plot = null;
      }
    },
  };
}
