import fs from 'node:fs';
import mqtt from 'mqtt';

/**
 * Membuat klien MQTT (mendukung TLS port 8883 dengan CA maupun broker dev non-TLS).
 */
export function createMqttClient({ config, logger, pipeline }) {
  const topicRoot = config.TOPIC_ROOT;
  const topics = [
    `${topicRoot}/telemetry`,
    `${topicRoot}/status`,
    `${topicRoot}/alarm`,
    `${topicRoot}/cmd/ack`,
  ];

  const options = {
    clientId: `fuzzy-hmi-backend-${process.pid}`,
    clean: true,
    reconnectPeriod: 3000,
    connectTimeout: 10000,
  };

  if (config.MQTT_USERNAME) {
    options.username = config.MQTT_USERNAME;
  }
  if (config.MQTT_PASSWORD) {
    options.password = config.MQTT_PASSWORD;
  }
  if (config.MQTT_URL.startsWith('mqtts://')) {
    options.rejectUnauthorized = config.MQTT_REJECT_UNAUTHORIZED;
    if (config.MQTT_CA_PATH && fs.existsSync(config.MQTT_CA_PATH)) {
      options.ca = fs.readFileSync(config.MQTT_CA_PATH);
    }
  }

  const client = mqtt.connect(config.MQTT_URL, options);
  let connected = false;

  client.on('connect', () => {
    connected = true;
    logger.info({ url: config.MQTT_URL, topicRoot }, 'Terhubung ke broker MQTT');
    client.subscribe(topics, { qos: 1 }, (err) => {
      if (err) {
        logger.error({ err }, 'Gagal subscribe topik MQTT');
      }
    });
  });

  client.on('reconnect', () => {
    logger.warn('Mencoba menyambung ulang ke broker MQTT...');
  });

  client.on('close', () => {
    connected = false;
  });

  client.on('error', (err) => {
    logger.error({ err: err.message }, 'Kesalahan koneksi MQTT');
  });

  client.on('message', (topic, payload) => {
    try {
      pipeline.handleMessage(topic, payload);
    } catch (err) {
      logger.error({ err, topic }, 'Kesalahan tak terduga saat memproses pesan MQTT');
    }
  });

  /**
   * Memublikasikan perintah kontrol ke topik cmd/* dengan QoS 1.
   */
  function publishCommand(subtopic, payload) {
    return new Promise((resolve, reject) => {
      if (!connected) {
        reject(new Error('Broker MQTT sedang tidak terhubung'));
        return;
      }
      const topic = `${topicRoot}/cmd/${subtopic}`;
      const body = typeof payload === 'string' ? payload : JSON.stringify(payload);
      client.publish(topic, body, { qos: 1 }, (err) => {
        if (err) reject(err);
        else resolve({ topic, body });
      });
    });
  }

  function close() {
    return new Promise((resolve) => {
      client.end(false, {}, () => resolve());
    });
  }

  return {
    client,
    isConnected: () => connected,
    publishCommand,
    close,
  };
}
