import { Server } from 'socket.io';

/**
 * Mengelola server Socket.IO dengan pembatasan emisi telemetri
 * maksimal 1 kali per detik per klien.
 */
export function createRealtimeServer(httpServer, { runtimeState, deviceRepo, mqttClient, logger }) {
  const io = new Server(httpServer, {
    serveClient: false, // Klien disajikan lokal dari public/js/lib/
  });

  const lastSentPerSocket = new Map();

  io.on('connection', (socket) => {
    lastSentPerSocket.set(socket.id, 0);

    // Kirim snapshot awal saat klien terhubung
    const snapshot = runtimeState.getLatestSnapshot();
    socket.emit('init:state', {
      ...snapshot,
      devices: deviceRepo.list(),
      mqttConnected: mqttClient.isConnected(),
    });

    socket.on('disconnect', () => {
      lastSentPerSocket.delete(socket.id);
    });
  });

  function emitTelemetry(payload) {
    const now = Date.now();
    for (const [socketId, socket] of io.sockets.sockets) {
      const lastSent = lastSentPerSocket.get(socketId) ?? 0;
      if (now - lastSent >= 1000) {
        lastSentPerSocket.set(socketId, now);
        socket.emit('telemetry:update', payload);
      }
    }
  }

  function emitDeviceStatus(statusPayload) {
    io.emit('device:status', statusPayload);
  }

  function emitMqttStatus(connected) {
    io.emit('mqtt:status', { connected });
  }

  function emitAlarmUpdate(alarmPayload) {
    io.emit('alarm:update', alarmPayload);
  }

  if (logger) {
    logger.debug('Server realtime Socket.IO siap');
  }

  return {
    io,
    emitTelemetry,
    emitDeviceStatus,
    emitMqttStatus,
    emitAlarmUpdate,
  };
}
