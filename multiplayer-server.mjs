import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { WebSocket, WebSocketServer } from 'ws';

const port = Number(process.env.PORT) || 3100;
const allowedOrigins = new Set(
  (process.env.GAME_ORIGINS || 'http://localhost:5173,http://localhost:3000')
    .split(',').map((origin) => origin.trim()).filter(Boolean),
);
const rooms = new Map();
const maxRooms = 256;
const roomTtlMs = 60 * 60 * 1000;
const roomCode = () => randomBytes(4).toString('hex').slice(0, 6).toUpperCase();

function send(socket, message) {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
}

function sendRoom(room, message, except = null) {
  for (const peer of [room.host, room.guest]) {
    if (peer && peer !== except) send(peer, message);
  }
}

function cleanupRoom(code, room) {
  if (room.cleanupTimer) clearTimeout(room.cleanupTimer);
  room.cleanupTimer = setTimeout(() => {
    if (rooms.get(code) === room) {
      sendRoom(room, { type: 'room-closed', reason: 'Room expired.' });
      rooms.delete(code);
    }
  }, roomTtlMs);
  room.cleanupTimer.unref?.();
}

function parseMessage(raw) {
  try {
    const value = JSON.parse(raw.toString());
    return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}

const server = createServer((req, res) => {
  if (req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ ok: true, rooms: rooms.size }));
    return;
  }
  res.writeHead(404, { 'Content-Type': 'text/plain' });
  res.end('Not found');
});

const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024, perMessageDeflate: false });
server.on('upgrade', (req, socket, head) => {
  const origin = req.headers.origin;
  if (req.url !== '/multiplayer' || (origin && !allowedOrigins.has(origin))) {
    socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, (websocket) => wss.emit('connection', websocket, req));
});

wss.on('connection', (socket) => {
  socket.isAlive = true;
  socket.roomCode = null;
  socket.role = null;
  socket.on('pong', () => { socket.isAlive = true; });

  socket.on('message', (raw) => {
    const message = parseMessage(raw);
    if (!message || typeof message.type !== 'string') return;

    if (message.type === 'create-room') {
      if (rooms.size >= maxRooms) {
        send(socket, { type: 'error', message: 'Rooms are full right now.' });
        return;
      }
      let code = roomCode();
      while (rooms.has(code)) code = roomCode();
      const name = typeof message.name === 'string' ? message.name.trim().slice(0, 20) || 'Player 1' : 'Player 1';
      const room = { host: socket, guest: null, hostName: name, guestName: '', started: false, createdAt: Date.now(), cleanupTimer: null };
      rooms.set(code, room);
      socket.roomCode = code;
      socket.role = 'host';
      send(socket, { type: 'room-created', code, role: 'host', hostName: name });
      return;
    }

    if (message.type === 'join-room') {
      const code = typeof message.code === 'string' ? message.code.trim().toUpperCase() : '';
      const room = rooms.get(code);
      if (!room) {
        send(socket, { type: 'error', message: 'Room not found. Check the code and try again.' });
        return;
      }
      if (room.guest && room.guest.readyState === WebSocket.OPEN) {
        send(socket, { type: 'error', message: 'That room is full.' });
        return;
      }
      const name = typeof message.name === 'string' ? message.name.trim().slice(0, 20) || 'Player 2' : 'Player 2';
      room.guest = socket;
      room.guestName = name;
      socket.roomCode = code;
      socket.role = 'guest';
      if (room.cleanupTimer) clearTimeout(room.cleanupTimer);
      room.cleanupTimer = null;
      send(socket, { type: 'room-joined', code, role: 'guest', hostName: room.hostName, guestName: name, started: room.started });
      send(room.host, { type: 'player-joined', code, guestName: name, started: room.started });
      return;
    }

    const room = socket.roomCode ? rooms.get(socket.roomCode) : null;
    if (!room || !socket.role) {
      send(socket, { type: 'error', message: 'Join a room first.' });
      return;
    }
    if (message.type === 'start-match' && socket.role === 'host') {
      if (!room.guest || room.guest.readyState !== WebSocket.OPEN) {
        send(socket, { type: 'error', message: 'Waiting for your friend to join.' });
        return;
      }
      room.started = true;
      const settings = {
        type: 'match-started',
        code: socket.roomCode,
        hostName: room.hostName,
        guestName: room.guestName,
        targetScore: 11,
        courtMap: message.courtMap === 'vice_city' || message.courtMap === 'block_party' ? message.courtMap : 'courtside',
      };
      sendRoom(room, settings);
      return;
    }
    if (message.type === 'leave-room') {
      const code = socket.roomCode;
      sendRoom(room, { type: 'player-left', role: socket.role }, socket);
      if (socket.role === 'host') room.host = null;
      else room.guest = null;
      socket.roomCode = null;
      socket.role = null;
      if (!room.host && !room.guest) rooms.delete(code);
      else cleanupRoom(code, room);
      return;
    }

    // Host is authoritative: guests send controls; hosts send game snapshots.
    if (message.type === 'action' && socket.role === 'guest') {
      send(room.host, { type: 'remote-action', action: message.action }, socket);
      return;
    }
    if (message.type === 'snapshot' && socket.role === 'host') {
      send(room.guest, { type: 'snapshot', state: message.state }, socket);
      return;
    }
    if (message.type === 'voice-signal') {
      send(socket.role === 'host' ? room.guest : room.host, { type: 'voice-signal', signal: message.signal }, socket);
    }
  });

  socket.on('close', () => {
    const code = socket.roomCode;
    const room = code ? rooms.get(code) : null;
    if (!room) return;
    sendRoom(room, { type: 'player-disconnected', role: socket.role }, socket);
    if (socket.role === 'host') room.host = null;
    if (socket.role === 'guest') room.guest = null;
    if (!room.host && !room.guest) rooms.delete(code);
    else cleanupRoom(code, room);
  });
});

const heartbeat = setInterval(() => {
  for (const socket of wss.clients) {
    if (!socket.isAlive) {
      socket.terminate();
      continue;
    }
    socket.isAlive = false;
    socket.ping();
  }
}, 25_000);
heartbeat.unref?.();

server.listen(port, '0.0.0.0', () => {
  console.log(`Courtline multiplayer server listening on port ${port}`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    clearInterval(heartbeat);
    for (const socket of wss.clients) socket.close(1001, 'Server restarting');
    server.close(() => process.exit(0));
  });
}
