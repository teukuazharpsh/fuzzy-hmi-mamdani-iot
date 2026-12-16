import fs from 'node:fs';
import mqtt from 'mqtt';
import { config } from '../src/config/index.js';
import { INITIAL_FUZZY_DEFINITION } from '../src/db/seed.js';

// Simulator ESP32 dengan model plant termal orde satu untuk uji Fuzzy, ON/OFF, dan PID
const topicRoot = config.TOPIC_ROOT;
const deviceId = topicRoot.split('/').filter(Boolean).pop() || 'fuzzy01';

// Keadaan plant & kontroler
const state = {
  suhu: 31.5,
  kelembapan: 62.0,
  ambientSuhu: 34.0,
  setpoint: 27.0,
  pwm: 45.0,
  manualPwm: 50.0,
  mode: 'auto', // auto | manual | failsafe
  controller: 'fuzzy', // fuzzy | onoff | pid
  quality: 'good',
  pidIntegral: 0,
  pidPrevError: 0,
  onoffActive: false,
};

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function evalMembership(x, points) {
  const [a, b, c, d] = points;
  if (x <= a || x >= d) {
    if (a === b && x === a) return 1;
    if (c === d && x === d) return 1;
    return 0;
  }
  if (x >= b && x <= c) return 1;
  if (x > a && x < b) return (x - a) / (b - a);
  if (x > c && x < d) return (d - x) / (d - c);
  return 0;
}

function computeSimulatorFuzzy(suhu, kelembapan, setpoint) {
  // Geser suhu relatif terhadap deviasi setpoint agar kontroler merespons perubahan setpoint
  const effectiveSuhu = clamp(suhu + (30 - setpoint), 20, 40);
  const vars = INITIAL_FUZZY_DEFINITION.variables;

  const muSuhu = {};
  for (const [name, def] of Object.entries(vars.suhu.sets)) {
    muSuhu[name] = Number(evalMembership(effectiveSuhu, def.points).toFixed(4));
  }

  const muKelembapan = {};
  for (const [name, def] of Object.entries(vars.kelembapan.sets)) {
    muKelembapan[name] = Number(evalMembership(clamp(kelembapan, 30, 90), def.points).toFixed(4));
  }

  const firing = INITIAL_FUZZY_DEFINITION.rules.map((r) =>
    Number(Math.min(muSuhu[r.suhu], muKelembapan[r.kelembapan]).toFixed(4))
  );

  let num = 0;
  let den = 0;
  const res = INITIAL_FUZZY_DEFINITION.defuzzification.resolution;
  for (let y = 0; y <= 100; y += res) {
    let agg = 0;
    INITIAL_FUZZY_DEFINITION.rules.forEach((rule, idx) => {
      const outMu = evalMembership(y, vars.pwm_kipas.sets[rule.output].points);
      agg = Math.max(agg, Math.min(firing[idx], outMu));
    });
    num += y * agg;
    den += agg;
  }

  const pwm = den > 0 ? clamp(num / den, 0, 100) : 50;
  return {
    pwm: Number(pwm.toFixed(2)),
    membership: { suhu: muSuhu, kelembapan: muKelembapan },
    firing,
  };
}

function stepPlant(dtSec = 1) {
  const fuzzyResult = computeSimulatorFuzzy(state.suhu, state.kelembapan, state.setpoint);

  if (state.mode === 'manual') {
    state.pwm = clamp(state.manualPwm, 0, 100);
  } else if (state.mode === 'failsafe') {
    state.pwm = 100;
  } else {
    // Mode auto: pilih kontroler
    const error = state.suhu - state.setpoint; // positif = terlalu panas -> butuh kipas lebih kencang
    if (state.controller === 'fuzzy') {
      state.pwm = fuzzyResult.pwm;
    } else if (state.controller === 'onoff') {
      if (error > 0.5) state.onoffActive = true;
      else if (error < -0.5) state.onoffActive = false;
      state.pwm = state.onoffActive ? 100 : 0;
    } else if (state.controller === 'pid') {
      const kp = 18;
      const ki = 1.2;
      const kd = 6;
      state.pidIntegral = clamp(state.pidIntegral + error * dtSec, -40, 40);
      const deriv = (error - state.pidPrevError) / dtSec;
      state.pidPrevError = error;
      state.pwm = clamp(kp * error + ki * state.pidIntegral + kd * deriv + 30, 0, 100);
    }
  }

  // Dinamika plant termal orde satu: kipas menurunkan suhu menuju kesetimbangan
  const tau = 28;
  const coolingGain = 0.14;
  const dSuhu = ((state.ambientSuhu - state.suhu) / tau - coolingGain * (state.pwm / 100)) * dtSec;
  const noiseSuhu = (Math.random() - 0.5) * 0.08;
  state.suhu = Number(clamp(state.suhu + dSuhu + noiseSuhu, 18, 45).toFixed(2));

  const targetHum = 65 - (state.suhu - 25) * 0.8;
  state.kelembapan = Number(
    clamp(state.kelembapan + (targetHum - state.kelembapan) * 0.05 + (Math.random() - 0.5) * 0.2, 25, 95).toFixed(2)
  );

  return fuzzyResult;
}

const mqttOpts = {
  clientId: `${deviceId}-sim-${Math.random().toString(16).slice(2, 8)}`,
  clean: true,
  reconnectPeriod: 3000,
  will: {
    topic: `${topicRoot}/status`,
    payload: 'offline',
    qos: 1,
    retain: true,
  },
};

if (config.MQTT_USERNAME) mqttOpts.username = config.MQTT_USERNAME;
if (config.MQTT_PASSWORD) mqttOpts.password = config.MQTT_PASSWORD;
if (config.MQTT_URL.startsWith('mqtts://')) {
  mqttOpts.rejectUnauthorized = config.MQTT_REJECT_UNAUTHORIZED;
  if (config.MQTT_CA_PATH && fs.existsSync(config.MQTT_CA_PATH)) {
    mqttOpts.ca = fs.readFileSync(config.MQTT_CA_PATH);
  }
}

const client = mqtt.connect(config.MQTT_URL, mqttOpts);
let loopTimer = null;

client.on('connect', () => {
  console.log(`[SIM] Terhubung ke ${config.MQTT_URL} sebagai ${deviceId}`);
  client.publish(`${topicRoot}/status`, 'online', { qos: 1, retain: true });
  client.subscribe(
    [
      `${topicRoot}/cmd/setpoint`,
      `${topicRoot}/cmd/mode`,
      `${topicRoot}/cmd/output_manual`,
      `${topicRoot}/cmd/controller`,
    ],
    { qos: 1 }
  );

  if (!loopTimer) {
    loopTimer = setInterval(() => {
      const fuzzyRes = stepPlant(1);
      const payload = {
        ts: new Date().toISOString(),
        device_id: deviceId,
        input: {
          suhu: state.suhu,
          kelembapan: state.kelembapan,
        },
        output: {
          pwm_kipas: Number(state.pwm.toFixed(2)),
        },
        setpoint: {
          suhu: state.setpoint,
        },
        mode: state.mode,
        quality: state.quality,
        controller: state.controller,
        rssi: -58 + Math.round((Math.random() - 0.5) * 4),
        firmware: 'sim-1.0.0',
        fuzzy: {
          membership: fuzzyRes.membership,
          firing: fuzzyRes.firing,
        },
      };

      client.publish(`${topicRoot}/telemetry`, JSON.stringify(payload), { qos: 1 });
    }, 1000);
  }
});

client.on('message', (topic, message) => {
  const raw = message.toString('utf8');
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    parsed = { value: raw };
  }

  const sub = topic.replace(`${topicRoot}/cmd/`, '');
  if (sub === 'setpoint' && typeof parsed.setpoint === 'number') {
    state.setpoint = clamp(parsed.setpoint, 20, 40);
  } else if (sub === 'mode' && ['auto', 'manual', 'failsafe'].includes(parsed.mode)) {
    state.mode = parsed.mode;
  } else if (sub === 'output_manual' && typeof parsed.pwm === 'number') {
    state.manualPwm = clamp(parsed.pwm, 0, 100);
  } else if (sub === 'controller' && ['fuzzy', 'onoff', 'pid'].includes(parsed.controller)) {
    state.controller = parsed.controller;
    state.pidIntegral = 0;
    state.pidPrevError = 0;
  }

  client.publish(
    `${topicRoot}/cmd/ack`,
    JSON.stringify({ ts: new Date().toISOString(), cmd: sub, accepted: true, state }),
    { qos: 1 }
  );
  console.log(`[SIM] Perintah ${sub} diterima:`, parsed);
});

client.on('error', (err) => {
  console.error('[SIM] MQTT error:', err.message);
});

function shutdown() {
  if (loopTimer) clearInterval(loopTimer);
  client.publish(`${topicRoot}/status`, 'offline', { qos: 1, retain: true }, () => {
    client.end(false, {}, () => process.exit(0));
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
