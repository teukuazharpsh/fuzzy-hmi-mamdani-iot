import { confirmDialog } from '../components/modals.js';

/**
 * Halaman Overview sesuai desain mockup neo-brutalist:
 * - Diagram proses SVG 3 kotak pastel berbayangan keras
 * - Tren 10 menit terakhir (uPlot lokal) & Alarm aktif
 * - Kekuatan penyulutan 9 aturan & Panel Kontrol
 */
export function renderOverviewPage(container, getCurrentUser = () => null) {
  container.innerHTML = `
    <section class="card">
      <div class="card-header">
        <h2 class="card-title">Diagram proses</h2>
        <span id="ov-quality-badge" class="badge badge-stale">Menunggu data</span>
      </div>
      <div id="ov-process-diagram"></div>
    </section>

    <div class="grid-2">
      <section class="card">
        <div class="card-header">
          <h2 class="card-title">Tren 10 menit terakhir</h2>
          <span id="ov-trend-updated" class="meta-time">Belum ada pembaruan</span>
        </div>
        <div id="ov-trend-chart" class="uplot-wrap uplot-cream"></div>
        <div class="toolbar-group" style="margin-top:8px;font-size:0.84rem;">
          <span style="color:#5B5BF0;font-weight:700;">Suhu</span>
          <span style="color:#F97316;font-weight:700;">PWM</span>
          <span style="color:var(--text);">Setpoint (putus-putus)</span>
        </div>
      </section>

      <section class="card">
        <div class="card-header">
          <h2 class="card-title">Alarm aktif</h2>
          <span id="ov-alarm-count" class="badge badge-neutral">0</span>
        </div>
        <div id="ov-alarm-body">
          <p class="meta-time">Tidak ada alarm aktif.</p>
        </div>
      </section>
    </div>

    <div class="grid-2-equal">
      <section class="card">
        <div class="card-header">
          <h2 class="card-title">Kekuatan penyulutan aturan</h2>
          <span id="ov-centroid-badge" class="meta-time">Centroid: - %</span>
        </div>
        <div id="ov-rule-bars" class="rule-bars"></div>
      </section>

      <section class="card">
        <div class="card-header">
          <h2 class="card-title">Kontrol</h2>
          <span id="ov-ctrl-role-badge" class="badge badge-neutral">Hanya baca</span>
        </div>
        <div id="ov-control-readonly">
          <p class="meta-time">Mode: <strong id="ov-ctrl-mode">-</strong> · Setpoint: <strong id="ov-ctrl-setpoint">-</strong> °C · Kontroler: <strong id="ov-ctrl-method">-</strong></p>
        </div>
        <div id="ov-control-interactive" class="hidden" style="margin-top:10px;">
          <div class="seg-group">
            <button class="seg-btn mode-pick" data-mode="auto" type="button">Auto</button>
            <button class="seg-btn mode-pick" data-mode="manual" type="button">Manual</button>
            <button class="seg-btn mode-pick" data-mode="failsafe" type="button">Fail-safe</button>
          </div>
          <div class="ctrl-row" style="justify-content:space-between;">
            <button id="ov-sp-dec" class="btn btn-sm" type="button" style="width:42px;">−</button>
            <input id="ov-sp-input" class="input-std" type="number" min="20" max="40" step="0.5" value="27.0" style="flex:1;text-align:center;font-weight:800;font-size:1rem;" />
            <button id="ov-sp-inc" class="btn btn-sm" type="button" style="width:42px;">+</button>
          </div>
          <div id="ov-manual-pwm-row" class="ctrl-row hidden">
            <span class="meta-time">PWM manual (%):</span>
            <input id="ov-pwm-input" class="input-std" type="number" min="0" max="100" step="1" value="50" style="width:90px;" />
          </div>
          <button id="ov-send-cmd" class="btn btn-black btn-block" type="button">Kirim perintah</button>
          <div id="ov-cmd-msg" class="meta-time" style="margin-top:8px;">Meminta konfirmasi sebelum dikirim.</div>
        </div>
      </section>
    </div>
  `;

  const diagramEl = document.getElementById('ov-process-diagram');
  const qualityBadge = document.getElementById('ov-quality-badge');
  const trendUpdatedEl = document.getElementById('ov-trend-updated');
  const chartWrap = document.getElementById('ov-trend-chart');
  const alarmCountEl = document.getElementById('ov-alarm-count');
  const alarmBodyEl = document.getElementById('ov-alarm-body');
  const ruleBarsEl = document.getElementById('ov-rule-bars');
  const centroidBadge = document.getElementById('ov-centroid-badge');
  const ctrlModeEl = document.getElementById('ov-ctrl-mode');
  const ctrlSetpointEl = document.getElementById('ov-ctrl-setpoint');
  const ctrlMethodEl = document.getElementById('ov-ctrl-method');
  const ctrlRoleBadge = document.getElementById('ov-ctrl-role-badge');
  const ctrlInteractive = document.getElementById('ov-control-interactive');
  const spInput = document.getElementById('ov-sp-input');
  const pwmRow = document.getElementById('ov-manual-pwm-row');
  const pwmInput = document.getElementById('ov-pwm-input');
  const sendBtn = document.getElementById('ov-send-cmd');
  const cmdMsg = document.getElementById('ov-cmd-msg');

  let plot = null;
  let selectedMode = 'auto';
  let ctrlInitializedFromTelemetry = false;
  const trendData = { ts: [], suhu: [], setpoint: [], pwm: [] };

  function syncControlPermissions() {
    const user = getCurrentUser();
    const canControl = user && (user.role === 'operator' || user.role === 'engineer');
    ctrlInteractive.classList.toggle('hidden', !canControl);
    ctrlRoleBadge.textContent = canControl ? user.role : 'Hanya baca';
    ctrlRoleBadge.className = `badge ${canControl ? 'badge-purple' : 'badge-neutral'}`;
  }

  function highlightModeBtn(mode) {
    selectedMode = mode;
    container.querySelectorAll('.mode-pick').forEach((b) => {
      b.classList.toggle('active', b.dataset.mode === mode);
    });
    pwmRow.classList.toggle('hidden', mode !== 'manual');
  }

  container.querySelectorAll('.mode-pick').forEach((btn) => {
    btn.addEventListener('click', () => highlightModeBtn(btn.dataset.mode));
  });

  document.getElementById('ov-sp-dec').addEventListener('click', () => {
    spInput.value = Math.max(20, Number(spInput.value) - 0.5).toFixed(1);
  });

  document.getElementById('ov-sp-inc').addEventListener('click', () => {
    spInput.value = Math.min(40, Number(spInput.value) + 0.5).toFixed(1);
  });

  sendBtn.addEventListener('click', async () => {
    const sp = Number(spInput.value);
    const pwm = Number(pwmInput.value);
    const summary =
      selectedMode === 'manual'
        ? `Mode: ${selectedMode}, Setpoint: ${sp} °C, PWM manual: ${pwm}%`
        : `Mode: ${selectedMode}, Setpoint: ${sp} °C`;

    const ok = await confirmDialog({
      title: 'Konfirmasi kirim perintah',
      message: `Kirim perintah berikut ke perangkat ESP32? (${summary})`,
      confirmLabel: 'Kirim perintah',
    });
    if (!ok) return;

    cmdMsg.textContent = 'Mengirim...';
    try {
      const rMode = await fetch('/api/cmd/mode', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: selectedMode }),
      });
      if (!rMode.ok) throw new Error((await rMode.json()).error || 'Gagal kirim mode');

      const rSp = await fetch('/api/cmd/setpoint', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ setpoint: sp }),
      });
      if (!rSp.ok) throw new Error((await rSp.json()).error || 'Gagal kirim setpoint');

      if (selectedMode === 'manual') {
        const rPwm = await fetch('/api/cmd/output-manual', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ pwm }),
        });
        if (!rPwm.ok) throw new Error((await rPwm.json()).error || 'Gagal kirim PWM manual');
      }
      cmdMsg.textContent = 'Perintah terkirim.';
    } catch (err) {
      cmdMsg.textContent = err.message;
    }
  });

  function initPlot() {
    if (plot || typeof window.uPlot !== 'function') return;
    const width = Math.max(240, chartWrap.clientWidth || 320);
    plot = new window.uPlot(
      {
        width,
        height: 190,
        legend: { show: false },
        scales: { x: { time: true }, y: { auto: true }, pct: { range: [0, 100] } },
        axes: [{ show: false }, { show: false }, { show: false, scale: 'pct' }],
        series: [
          {},
          { label: 'Suhu', stroke: '#5B5BF0', width: 3, scale: 'y' },
          { label: 'Setpoint', stroke: '#111111', width: 2, dash: [6, 5], scale: 'y' },
          { label: 'PWM', stroke: '#F97316', width: 3, scale: 'pct' },
        ],
      },
      [trendData.ts, trendData.suhu, trendData.setpoint, trendData.pwm],
      chartWrap
    );
  }

  const resizeObs =
    typeof ResizeObserver === 'function'
      ? new ResizeObserver(() => {
          if (plot && chartWrap.clientWidth > 0) {
            plot.setSize({ width: chartWrap.clientWidth, height: 190 });
          }
        })
      : null;
  if (resizeObs) resizeObs.observe(chartWrap);

  function renderDiagram(telemetry) {
    const stale = !telemetry || telemetry.stale || telemetry.quality === 'stale';
    const textFill = stale ? '#8a8a8a' : '#111111';
    const suhuTxt = telemetry ? `${telemetry.suhu.toFixed(1)} °C` : '-- °C';
    const humTxt = telemetry ? `${telemetry.kelembapan.toFixed(1)} %` : '-- %';
    const pwmTxt = telemetry ? `${telemetry.pwm_kipas.toFixed(1)} %` : '-- %';
    const spTxt = telemetry ? `${telemetry.setpoint_suhu.toFixed(1)} °C` : '-- °C';
    const qualTxt = telemetry ? (stale ? 'stale' : telemetry.quality) : 'offline';

    const isAlert = !stale && (telemetry.quality === 'bad' || telemetry.mode === 'failsafe');
    const brainCls = stale ? 'brain-stale' : isAlert ? 'brain-alert' : 'brain-active';
    const brainFill = stale ? '#D1D5DB' : isAlert ? '#FDE68A' : '#C7C4FC';
    const nodeFill = stale ? '#9CA3AF' : isAlert ? '#DC2626' : '#5B5BF0';
    const brainLabel = stale ? 'Offline (stale)' : isAlert ? 'Processing (alert)' : 'Processing...';

    diagramEl.innerHTML = `
      <div class="process-flow" role="region" aria-label="Diagram proses Mamdani">
        <div class="process-box process-box-sensor">
          <div style="font-size:0.85rem;font-weight:600;">Sensor DHT22</div>
          <div style="font-size:1.6rem;font-weight:800;color:${stale ? '#8a8a8a' : '#4338CA'};">${suhuTxt}</div>
          <div style="font-size:1rem;font-weight:700;color:${stale ? '#8a8a8a' : '#15803D'};">${humTxt}</div>
        </div>

        <div class="process-arrow" aria-hidden="true"></div>

        <div class="process-box process-box-fuzzy" title="Inferensi Mamdani (9 aturan, centroid · kualitas: ${qualTxt})">
          <svg class="brain-svg ${brainCls}" viewBox="0 0 80 80" role="img" aria-label="Otak inferensi Mamdani">
            <g class="brain-body">
              <!-- Bayangan keras neo-brutalist -->
              <path transform="translate(3,3)" fill="#111111"
                d="M39 14 C28 14, 21 20, 20 29 C13 31, 10 39, 13 47 C11 55, 17 64, 27 65 C31 68, 37 67, 39 63
                   C41 67, 47 68, 51 65 C61 64, 67 55, 65 47 C68 39, 65 31, 58 29 C57 20, 50 14, 39 14 Z" />
              <!-- Siluet otak utama -->
              <path fill="${brainFill}" stroke="#111111" stroke-width="2.5" stroke-linejoin="round"
                d="M39 14 C28 14, 21 20, 20 29 C13 31, 10 39, 13 47 C11 55, 17 64, 27 65 C31 68, 37 67, 39 63
                   C41 67, 47 68, 51 65 C61 64, 67 55, 65 47 C68 39, 65 31, 58 29 C57 20, 50 14, 39 14 Z" />
              <!-- Belahan tengah & lipatan otak -->
              <line x1="39" y1="15" x2="39" y2="63" stroke="#111111" stroke-width="2.2" />
              <path d="M23 30 Q30 33 27 40" fill="none" stroke="#111111" stroke-width="2" stroke-linecap="round" />
              <path d="M55 30 Q48 33 51 40" fill="none" stroke="#111111" stroke-width="2" stroke-linecap="round" />
              <path d="M20 48 Q28 45 32 52" fill="none" stroke="#111111" stroke-width="2" stroke-linecap="round" />
              <path d="M58 48 Q50 45 46 52" fill="none" stroke="#111111" stroke-width="2" stroke-linecap="round" />
              <!-- Jalur & simpul saraf -->
              <line x1="27" y1="27" x2="51" y2="27" stroke="#111111" stroke-width="1.5" stroke-dasharray="2,2" />
              <line x1="25" y1="52" x2="53" y2="52" stroke="#111111" stroke-width="1.5" stroke-dasharray="2,2" />
              <circle class="brain-node-1" cx="27" cy="27" r="3.6" fill="${nodeFill}" stroke="#111111" stroke-width="1.5" />
              <circle class="brain-node-2" cx="51" cy="27" r="3.6" fill="${nodeFill}" stroke="#111111" stroke-width="1.5" />
              <circle class="brain-node-3" cx="25" cy="52" r="3.6" fill="${nodeFill}" stroke="#111111" stroke-width="1.5" />
              <circle class="brain-node-4" cx="53" cy="52" r="3.6" fill="${nodeFill}" stroke="#111111" stroke-width="1.5" />
            </g>
          </svg>
          <div class="brain-status-label" style="color:${stale ? '#6B7280' : '#111111'};">${brainLabel}</div>
        </div>

        <div class="process-arrow" aria-hidden="true"></div>

        <div class="process-box process-box-pwm">
          <div style="font-size:0.85rem;font-weight:600;">Kipas PWM</div>
          <div style="font-size:1.6rem;font-weight:800;color:${stale ? '#8a8a8a' : '#4338CA'};">${pwmTxt}</div>
          <div style="font-size:0.85rem;font-weight:600;color:${textFill};">setpoint ${spTxt}</div>
        </div>
      </div>
    `;
  }

  function cap(s) {
    return s.charAt(0).toUpperCase() + s.slice(1);
  }

  function renderRules(shadowFuzzy) {
    if (!shadowFuzzy?.firing) {
      ruleBarsEl.innerHTML = '<p class="meta-time">Menunggu data untuk evaluasi aturan.</p>';
      centroidBadge.textContent = 'Centroid: - %';
      return;
    }

    centroidBadge.textContent = `Centroid: ${shadowFuzzy.centroid.toFixed(1)} %`;
    ruleBarsEl.innerHTML = shadowFuzzy.firing
      .map((rule) => {
        const pct = Math.round(rule.strength * 100);
        const cls = rule.strength > 0 ? 'active' : 'dim';
        return `
          <div class="rule-row ${cls}">
            <span>${cap(rule.suhu)}, ${rule.kelembapan}</span>
            <div class="rule-track">
              <div class="rule-fill" style="width:${pct}%"></div>
            </div>
            <span class="rule-val">${rule.strength.toFixed(2)}</span>
          </div>
        `;
      })
      .join('');
  }

  function update(data) {
    syncControlPermissions();
    const { telemetry, shadowFuzzy, recentTrend, topAlarm, activeAlarmCount } = data;

    if (telemetry) {
      if (!ctrlInitializedFromTelemetry) {
        ctrlInitializedFromTelemetry = true;
        highlightModeBtn(telemetry.mode);
        spInput.value = telemetry.setpoint_suhu.toFixed(1);
        pwmInput.value = Math.round(telemetry.pwm_kipas);
      }
      const isStale = Boolean(telemetry.stale || telemetry.quality === 'stale');
      qualityBadge.textContent = isStale ? 'stale' : telemetry.quality;
      qualityBadge.className = `badge ${isStale ? 'badge-stale' : telemetry.quality === 'good' ? 'badge-green' : 'badge-red'}`;
      const timeLabel = new Date(telemetry.ts_server || telemetry.ts_device).toLocaleTimeString('id-ID', { hour12: false });
      trendUpdatedEl.textContent = `${timeLabel}${isStale ? ' (stale)' : ''}`;
      ctrlModeEl.textContent = telemetry.mode;
      ctrlSetpointEl.textContent = telemetry.setpoint_suhu.toFixed(1);
      ctrlMethodEl.textContent = telemetry.controller;
    }

    renderDiagram(telemetry);
    renderRules(shadowFuzzy);

    if (Array.isArray(recentTrend)) {
      trendData.ts = recentTrend.map((p) => Math.floor(Date.parse(p.ts) / 1000));
      trendData.suhu = recentTrend.map((p) => p.suhu);
      trendData.setpoint = recentTrend.map((p) => p.setpoint_suhu);
      trendData.pwm = recentTrend.map((p) => p.pwm_kipas);
      initPlot();
      if (plot && trendData.ts.length > 0) {
        plot.setData([trendData.ts, trendData.suhu, trendData.setpoint, trendData.pwm]);
      }
    } else if (telemetry) {
      const sec = Math.floor(Date.parse(telemetry.ts_server || new Date().toISOString()) / 1000);
      trendData.ts.push(sec);
      trendData.suhu.push(telemetry.suhu);
      trendData.setpoint.push(telemetry.setpoint_suhu);
      trendData.pwm.push(telemetry.pwm_kipas);
      if (trendData.ts.length > 600) {
        trendData.ts.shift();
        trendData.suhu.shift();
        trendData.setpoint.shift();
        trendData.pwm.shift();
      }
      initPlot();
      if (plot) {
        plot.setData([trendData.ts, trendData.suhu, trendData.setpoint, trendData.pwm]);
      }
    }

    if (typeof activeAlarmCount === 'number') {
      alarmCountEl.textContent = String(activeAlarmCount);
      alarmCountEl.className = `badge ${activeAlarmCount > 0 ? 'badge-yellow' : 'badge-neutral'}`;
    }

    if (topAlarm) {
      const user = getCurrentUser();
      const canAck = user && (user.role === 'operator' || user.role === 'engineer') && topAlarm.status === 'active';
      const raisedAt = new Date(topAlarm.ts_raised).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', hour12: false });
      alarmBodyEl.innerHTML = `
        <div class="alarm-highlight-box">
          <strong>${topAlarm.pesan}</strong>
          <div style="font-size:0.86rem;margin-top:2px;">${topAlarm.nilai_pemicu ?? '-'} dari batas ${topAlarm.batas ?? '-'} °C</div>
          <div class="meta-time" style="margin-top:2px;">Prioritas ${topAlarm.prioritas}, ${raisedAt}</div>
        </div>
        ${canAck ? `<button id="ov-ack-top" class="btn btn-amber btn-block" type="button">Akui alarm</button>` : ''}
        <p class="meta-time" style="margin-top:10px;">Warna mencolok hanya muncul saat ada kondisi abnormal.</p>
      `;
      const ackBtn = document.getElementById('ov-ack-top');
      if (ackBtn) {
        ackBtn.addEventListener('click', async () => {
          const ok = await confirmDialog({
            title: 'Konfirmasi akui alarm',
            message: `Akui alarm "${topAlarm.pesan}"?`,
            confirmLabel: 'Akui alarm',
          });
          if (!ok) return;
          await fetch(`/api/alarms/${topAlarm.id}/ack`, { method: 'POST' });
        });
      }
    } else if (topAlarm === null) {
      alarmBodyEl.innerHTML = '<p class="meta-time">Tidak ada alarm aktif. Warna mencolok hanya muncul saat ada kondisi abnormal.</p>';
    }
  }

  syncControlPermissions();
  highlightModeBtn('auto');
  renderDiagram(null);
  initPlot();

  return {
    update,
    destroy() {
      if (resizeObs) resizeObs.disconnect();
      if (plot) {
        plot.destroy();
        plot = null;
      }
    },
  };
}
