/**
 * Komponen kerangka umum: jam langsung, tema terang/gelap, indikator status, dan navigasi aktif.
 */
export function initShell() {
  const clockEl = document.getElementById('topbar-clock');
  const themeBtn = document.getElementById('theme-toggle');
  const dotMqtt = document.getElementById('dot-mqtt');
  const dotEsp32 = document.getElementById('dot-esp32');
  const dotDb = document.getElementById('dot-db');
  const modeEl = document.getElementById('topbar-mode');
  const alarmBadge = document.getElementById('nav-alarm-badge');
  const userEl = document.getElementById('topbar-user');
  const authBtn = document.getElementById('auth-btn');
  const configNav = document.querySelector('.nav-link[data-route="konfigurasi"]');

  // Terapkan tema tersimpan
  const savedTheme = localStorage.getItem('hmi-theme') || 'light';
  document.documentElement.setAttribute('data-theme', savedTheme);

  themeBtn.addEventListener('click', () => {
    const current = document.documentElement.getAttribute('data-theme');
    const next = current === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    localStorage.setItem('hmi-theme', next);
  });

  function updateClock() {
    const now = new Date();
    clockEl.textContent = now.toLocaleTimeString('id-ID', { hour12: false });
  }
  updateClock();
  setInterval(updateClock, 1000);

  function setActiveRoute(route) {
    document.querySelectorAll('.nav-link').forEach((el) => {
      el.classList.toggle('active', el.dataset.route === route);
    });
  }

  function updateStatus({ mqttConnected, devices, telemetry, activeAlarmCount, dbOk = true }) {
    if (typeof mqttConnected === 'boolean') {
      dotMqtt.className = `dot ${mqttConnected ? 'dot-green' : 'dot-red'}`;
    }
    if (Array.isArray(devices)) {
      const anyOnline = devices.some((d) => d.status === 'online');
      dotEsp32.className = `dot ${anyOnline ? 'dot-green' : 'dot-red'}`;
    }
    dotDb.className = `dot ${dbOk ? 'dot-green' : 'dot-red'}`;

    if (telemetry?.mode) {
      modeEl.textContent = `Mode: ${telemetry.mode}`;
    }

    if (typeof activeAlarmCount === 'number') {
      alarmBadge.textContent = String(activeAlarmCount);
      alarmBadge.classList.toggle('hidden', activeAlarmCount === 0);
    }
  }

  function setUser(user) {
    if (user) {
      userEl.textContent = `${user.username} (${user.role})`;
      authBtn.textContent = 'Keluar';
    } else {
      userEl.textContent = 'Tamu (viewer)';
      authBtn.textContent = 'Masuk';
    }
    if (configNav) {
      configNav.classList.toggle('hidden', user?.role !== 'engineer');
    }
  }

  return {
    setActiveRoute,
    updateStatus,
    setUser,
    authBtn,
  };
}
