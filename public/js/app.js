import { io } from '/js/lib/socket.io.esm.min.js';
import { initShell } from './components/shell.js';
import { openLoginDialog } from './components/modals.js';
import { renderOverviewPage } from './pages/overview.js';
import { renderFuzzyPage } from './pages/fuzzy.js';
import { renderTrenPage } from './pages/tren.js';
import { renderAlarmPage } from './pages/alarm.js';
import { renderEvaluasiPage } from './pages/evaluasi.js';
import { renderKonfigurasiPage } from './pages/konfigurasi.js';

const shell = initShell();
const pageRoot = document.getElementById('page-root');

let activeController = null;
let currentUser = null;
let latestOverviewData = {
  telemetry: null,
  fuzzyConfig: null,
  shadowFuzzy: null,
  recentTrend: [],
  devices: [],
  mqttConnected: false,
  topAlarm: null,
  activeAlarmCount: 0,
};

function getRoute() {
  const hash = window.location.hash.replace(/^#\/?/, '').trim();
  return hash || 'overview';
}

function renderRoute() {
  const route = getRoute();
  shell.setActiveRoute(route);

  if (activeController?.destroy) {
    activeController.destroy();
    activeController = null;
  }

  if (route === 'overview') {
    activeController = renderOverviewPage(pageRoot, () => currentUser);
    activeController.update(latestOverviewData);
    return;
  }

  if (route === 'fuzzy') {
    activeController = renderFuzzyPage(pageRoot);
    activeController.update(latestOverviewData);
    fetchFuzzyState();
    return;
  }

  if (route === 'tren') {
    activeController = renderTrenPage(pageRoot);
    return;
  }

  if (route === 'alarm') {
    activeController = renderAlarmPage(pageRoot, () => currentUser);
    return;
  }

  if (route === 'evaluasi') {
    activeController = renderEvaluasiPage(pageRoot, () => currentUser);
    return;
  }

  if (route === 'konfigurasi') {
    activeController = renderKonfigurasiPage(pageRoot, () => currentUser);
    return;
  }

  pageRoot.innerHTML = `
    <section class="card">
      <div class="card-header">
        <h2 class="card-title">Halaman tidak ditemukan</h2>
      </div>
      <p>Rute yang diminta tidak tersedia.</p>
    </section>
  `;
}

async function fetchInitialOverview() {
  try {
    const res = await fetch('/api/overview');
    if (!res.ok) return;
    const data = await res.json();
    latestOverviewData = { ...latestOverviewData, ...data };
    shell.updateStatus(latestOverviewData);
    if (activeController?.update) {
      activeController.update(latestOverviewData);
    }
  } catch (err) {
    console.error('Gagal memuat /api/overview:', err);
  }
}

async function fetchFuzzyState() {
  try {
    const res = await fetch('/api/fuzzy/state');
    if (!res.ok) return;
    const data = await res.json();
    latestOverviewData = { ...latestOverviewData, ...data };
    if (getRoute() === 'fuzzy' && activeController?.update) {
      activeController.update(latestOverviewData);
    }
  } catch (err) {
    console.error('Gagal memuat /api/fuzzy/state:', err);
  }
}

const socket = io();

socket.on('init:state', (data) => {
  latestOverviewData = { ...latestOverviewData, ...data };
  shell.updateStatus(latestOverviewData);
  if (activeController?.update) {
    activeController.update(latestOverviewData);
  }
});

socket.on('telemetry:update', (data) => {
  latestOverviewData = {
    ...latestOverviewData,
    telemetry: data.telemetry,
    shadowFuzzy: data.shadowFuzzy,
    devices: data.devices ?? latestOverviewData.devices,
  };
  shell.updateStatus(latestOverviewData);
  if (activeController?.update) {
    activeController.update(latestOverviewData);
  }
});

socket.on('device:status', (data) => {
  latestOverviewData.devices = data.devices ?? latestOverviewData.devices;
  shell.updateStatus(latestOverviewData);
});

socket.on('mqtt:status', ({ connected }) => {
  latestOverviewData.mqttConnected = connected;
  shell.updateStatus(latestOverviewData);
});

socket.on('alarm:update', (data) => {
  if (typeof data.activeAlarmCount === 'number') {
    latestOverviewData.activeAlarmCount = data.activeAlarmCount;
  }
  shell.updateStatus(latestOverviewData);
  fetchInitialOverview();
  if (getRoute() === 'alarm' && activeController?.update) {
    activeController.update(data);
  }
});

async function fetchAuthMe() {
  try {
    const res = await fetch('/api/auth/me');
    if (res.ok) {
      const data = await res.json();
      currentUser = data.user;
    } else {
      currentUser = null;
    }
  } catch {
    currentUser = null;
  }
  shell.setUser(currentUser);
  if (activeController?.update) {
    activeController.update(latestOverviewData);
  }
}

shell.authBtn.addEventListener('click', async () => {
  if (currentUser) {
    await fetch('/api/auth/logout', { method: 'POST' });
    currentUser = null;
    shell.setUser(null);
    if (getRoute() === 'konfigurasi') {
      window.location.hash = '#/overview';
    }
    if (activeController?.update) activeController.update(latestOverviewData);
  } else {
    const user = await openLoginDialog();
    if (user) {
      currentUser = user;
      shell.setUser(user);
      if (activeController?.update) activeController.update(latestOverviewData);
    }
  }
});

window.addEventListener('hashchange', renderRoute);
renderRoute();
fetchAuthMe();
fetchInitialOverview();
