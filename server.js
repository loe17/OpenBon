// Kontrollierte Fehlerbehandlung: Unbehandelte Ablehnungen loggen;
// bei schweren uncaughtExceptions kontrolliert neu starten (systemd / Docker).
process.on('unhandledRejection', (reason) => {
  console.error('[SERVER] Unhandled Rejection:', reason);
});

const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');

try {
  require('dotenv').config();
} catch {}

if (!process.env.DATABASE_URL) {
  process.env.DATABASE_URL = 'file:./dev.db';
}

// First-Boot-Fix: SESSION_SECRET synchron VOR dem Next.js-/Middleware-Start
// sicherstellen, damit die Edge-Middleware sofort Signaturen pruefen kann.
(function ensureBootstrapSessionSecret() {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 16) {
    global.__OPENBON_JWT_SECRET__ = process.env.SESSION_SECRET.trim();
    return;
  }
  try {
    const envPath = path.join(__dirname, '.env');
    let content = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf8') : '';
    const match = content.match(/^SESSION_SECRET=["']?([^"'\r\n]+)["']?/m);
    if (match && match[1] && match[1].trim().length >= 16) {
      process.env.SESSION_SECRET = match[1].trim();
      global.__OPENBON_JWT_SECRET__ = process.env.SESSION_SECRET;
      return;
    }
    const generated = crypto.randomBytes(32).toString('hex');
    process.env.SESSION_SECRET = generated;
    global.__OPENBON_JWT_SECRET__ = generated;
    if (content.length > 0 && !content.endsWith('\n')) content += '\n';
    content += `SESSION_SECRET="${generated}"\n`;
    fs.writeFileSync(envPath, content, { encoding: 'utf8', mode: 0o600 });
    console.log('[AUTH] Neues SESSION_SECRET beim Boot erzeugt und in .env gesichert.');
  } catch (err) {
    console.warn('[AUTH] Konnte SESSION_SECRET nicht in .env schreiben:', err.message);
  }
})();

const { createServer } = require('http');
const next = require('next');
const { Server } = require('socket.io');

const dev = process.env.NODE_ENV !== 'production';
const hostname = process.env.HOST || '0.0.0.0';
const port = parseInt(process.env.PORT || '3000', 10);
const httpsPort = parseInt(process.env.HTTPS_PORT || '3443', 10);

function getLocalIpv4Addresses() {
  const ips = [];
  const ifaces = os.networkInterfaces();
  for (const name of Object.keys(ifaces)) {
    for (const iface of ifaces[name] || []) {
      if (!iface.internal && iface.family === 'IPv4') {
        ips.push(iface.address);
      }
    }
  }
  return ips;
}

/**
 * Automatisches SSL-Zertifikat fuer Festzelt-WLAN und lokale Netze.
 * Root-CA 10 Jahre, Server-Zertifikat 365 Tage (Apple Safari / Chrome konform).
 */
async function getOrCreateSslCertificate() {
  const sslDir = path.join(__dirname, 'ssl');
  const certPath = path.join(sslDir, 'server.crt');
  const keyPath = path.join(sslDir, 'server.key');
  const caCertPath = path.join(sslDir, 'ca.crt');
  const caKeyPath = path.join(sslDir, 'ca.key');

  if (fs.existsSync(certPath) && fs.existsSync(keyPath) && fs.existsSync(caCertPath)) {
    try {
      return {
        cert: fs.readFileSync(certPath, 'utf8'),
        key: fs.readFileSync(keyPath, 'utf8'),
        ca: fs.readFileSync(caCertPath, 'utf8'),
      };
    } catch (e) {
      console.warn('[SSL] Bestehende Zertifikatsdateien konnten nicht gelesen werden:', e.message);
    }
  }

  try {
    const selfsigned = require('selfsigned');
    if (!fs.existsSync(sslDir)) {
      fs.mkdirSync(sslDir, { recursive: true });
    }

    const caAttrs = [{ name: 'commonName', value: 'OpenBon Kassen-Stammzertifikat (CA)' }];
    const caPems = await selfsigned.generate(caAttrs, {
      algorithm: 'sha256',
      days: 3650, // 10 Jahre Root-CA
      keySize: 2048,
      extensions: [
        { name: 'basicConstraints', cA: true, critical: true },
        { name: 'keyUsage', keyCertSign: true, cRLSign: true, critical: true },
      ],
    });

    fs.writeFileSync(caCertPath, caPems.cert, 'utf8');
    fs.writeFileSync(caKeyPath, caPems.private, { encoding: 'utf8', mode: 0o600 });

    const serverAttrs = [{ name: 'commonName', value: 'OpenBon Kasse' }];
    const altNames = [
      { type: 2, value: 'localhost' },
      { type: 2, value: 'openbon.local' },
      { type: 7, ip: '127.0.0.1' },
    ];
    for (const ip of getLocalIpv4Addresses()) {
      altNames.push({ type: 7, ip });
    }

    const serverPems = await selfsigned.generate(serverAttrs, {
      algorithm: 'sha256',
      days: 365, // <= 398 Tage (Safari/iOS & Chrome konform)
      keySize: 2048,
      ca: { key: caPems.private, cert: caPems.cert },
      extensions: [
        { name: 'basicConstraints', cA: false },
        { name: 'keyUsage', digitalSignature: true, keyEncipherment: true },
        { name: 'extKeyUsage', serverAuth: true },
        { name: 'subjectAltName', altNames },
      ],
    });

    fs.writeFileSync(certPath, serverPems.cert, 'utf8');
    fs.writeFileSync(keyPath, serverPems.private, { encoding: 'utf8', mode: 0o600 });

    console.log('[SSL] Neues Festzelt-Zertifikat (Root-CA 10J + Server 365T) erzeugt in /ssl');
    return { cert: serverPems.cert, key: serverPems.private, ca: caPems.cert };
  } catch (err) {
    console.warn('[SSL] Automatische Zertifikatserstellung nicht verfuegbar:', err.message);
    return null;
  }
}

/**
 * Dynamische WebSocket-CORS-Pruefung: erlaubt localhost, openbon.local,
 * alle aktuellen eigenen LAN-IPs (auch nach DHCP-Wechsel) und OPENBON_EXTRA_ORIGINS.
 */
function isAllowedSocketOrigin(origin) {
  if (!origin) return true; // Nicht-Browser / Same-Origin
  if (process.env.OPENBON_SOCKET_ORIGIN === '*') return true;

  const extra = String(process.env.OPENBON_EXTRA_ORIGINS || '')
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  if (extra.includes(origin.replace(/\/+$/, ''))) return true;

  try {
    const parsed = new URL(origin);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (host === 'localhost' || host === '127.0.0.1' || host === 'openbon.local') return true;
    const localIps = getLocalIpv4Addresses();
    if (localIps.includes(host)) return true;
    return false;
  } catch {
    return false;
  }
}

const app = next({ dev, hostname, port });
const handle = app.getRequestHandler();

global.virtualPrinterHistory = global.virtualPrinterHistory || [];
global.connectedDevices = global.connectedDevices || new Map();

// Lazy Prisma-Instanz fuer Socket-Revocation-Pruefung & Graceful WAL-Checkpoint
let _serverPrisma = null;
function getServerPrisma() {
  if (!_serverPrisma) {
    try {
      const { PrismaClient } = require('@prisma/client');
      _serverPrisma = globalThis.prisma || new PrismaClient({ log: ['error'] });
      globalThis.prisma = _serverPrisma;
    } catch {}
  }
  return _serverPrisma;
}

// Periodische Bereinigung alter Offline-Geraete (verhindert RAM-Leak)
const DEVICE_TTL_MS = 15 * 60 * 1000;
const MAX_TRACKED_DEVICES = 500;
const devicePruneTimer = setInterval(() => {
  const now = Date.now();
  let removed = false;
  for (const [id, devInfo] of global.connectedDevices.entries()) {
    const last = Date.parse(devInfo.lastSeenAt || '') || 0;
    if (devInfo.status === 'OFFLINE' && now - last > DEVICE_TTL_MS) {
      global.connectedDevices.delete(id);
      removed = true;
    }
  }
  if (removed && global.io) {
    global.io.to('admin_room').emit('device:update', Array.from(global.connectedDevices.values()));
  }
}, 5 * 60 * 1000);
devicePruneTimer.unref?.();

app.prepare().then(async () => {
  const server = createServer(async (req, res) => {
    try {
      await handle(req, res);
    } catch (err) {
      console.error('Error handling request:', err);
      if (!res.headersSent && !res.writableEnded) {
        try {
          res.statusCode = 500;
          res.end('Internal Server Error');
        } catch {}
      }
    }
  });

  server.on('clientError', (err, socket) => {
    if (err.code === 'ECONNRESET' || !socket.writable) return;
    try {
      socket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
    } catch {}
  });

  server.on('error', (err) => {
    console.error('[HTTP-SERVER] Server-Fehler:', err.message);
  });

  const io = new Server(server, {
    cors: {
      origin: (origin, callback) => {
        if (isAllowedSocketOrigin(origin)) return callback(null, true);
        return callback(new Error('Origin not allowed by Socket.IO CORS'), false);
      },
      methods: ['GET', 'POST'],
      credentials: true,
    },
    pingInterval: 10000,
    pingTimeout: 5000,
  });

  const ssl = await getOrCreateSslCertificate();
  let httpsServer = null;
  if (ssl && ssl.cert && ssl.key) {
    try {
      const https = require('https');
      httpsServer = https.createServer(
        { cert: ssl.cert, key: ssl.key, ca: ssl.ca },
        async (req, res) => {
          try {
            await handle(req, res);
          } catch (err) {
            console.error('Error handling HTTPS request:', err);
            if (!res.headersSent && !res.writableEnded) {
              try {
                res.statusCode = 500;
                res.end('Internal Server Error');
              } catch {}
            }
          }
        }
      );

      httpsServer.on('clientError', (err, socket) => {
        if (err.code === 'ECONNRESET' || !socket.writable) return;
        try {
          socket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
        } catch {}
      });

      httpsServer.on('error', (err) => {
        console.error('[HTTPS-SERVER] SSL-Server-Fehler:', err.message);
      });

      io.attach(httpsServer);
    } catch (e) {
      console.warn('[HTTPS] Konnte HTTPS-Server nicht initialisieren:', e.message);
    }
  }

  global.io = io;

  // Strikte Raum-Trennung (Default-Deny fuer unauthentifizierte Gaeste):
  // Standardmaessig gehen alle Events NUR an verifiziertes Personal (staff_room).
  // Nur explizit oeffentliche Events erreichen unauthentifizierte Sockets.
  const PUBLIC_SOCKET_EVENTS = new Set([
    'config:public_updated',
    'kiosk:catalog_updated',
  ]);
  const _broadcastEmit = io.emit.bind(io);
  io.emit = (event, ...args) => {
    if (event === 'device:update') return io.to('admin_room').emit(event, ...args);
    if (event === 'printer:relay_job') return io.to('relay_printers').emit(event, ...args);
    if (PUBLIC_SOCKET_EVENTS.has(event)) return _broadcastEmit(event, ...args);
    return io.to('staff_room').emit(event, ...args);
  };

  // Handshake-Authentifizierung (HS256 + iss/aud + RevokedSession-Check)
  io.use(async (socket, next) => {
    socket.authenticatedRole = 'GUEST';
    socket.authenticatedUser = null;
    try {
      const cookieHeader = socket.handshake.headers.cookie || '';
      const authHeader = socket.handshake.headers.authorization || socket.handshake.auth?.token || '';
      let token = '';

      if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
        token = authHeader.substring(7).trim();
      } else if (typeof authHeader === 'string' && authHeader.trim()) {
        token = authHeader.trim();
      } else {
        const match = cookieHeader.match(/(?:__Host-)?openbon_session=([^;]+)/);
        if (match) {
          try {
            token = decodeURIComponent(match[1].trim());
          } catch {
            token = match[1].trim();
          }
        }
      }

      if (token) {
        try {
          const { jwtVerify } = require('jose');
          const secretStr = process.env.SESSION_SECRET || global.__OPENBON_JWT_SECRET__ || '';
          if (secretStr && secretStr.length >= 16) {
            const { payload } = await jwtVerify(token, new TextEncoder().encode(secretStr), {
              algorithms: ['HS256'],
              issuer: 'openbon',
              audience: 'station',
            });

            // Pruefen, ob die Session widerrufen (ausgeloggt) wurde
            let isRevoked = false;
            if (payload.jti) {
              const prismaClient = getServerPrisma();
              if (prismaClient?.revokedSession) {
                const rev = await prismaClient.revokedSession
                  .findUnique({ where: { jti: String(payload.jti) } })
                  .catch(() => null);
                if (rev) isRevoked = true;
              }
            }

            if (!isRevoked && typeof payload.role === 'string') {
              const allowed = ['ADMIN', 'POS_CASHIER', 'WAITER', 'KITCHEN'];
              socket.authenticatedRole = allowed.includes(payload.role) ? payload.role : 'GUEST';
              socket.authenticatedUser = payload.waiterName || 'Staff';
            }
          }
        } catch {
          socket.authenticatedRole = 'GUEST';
        }
      }
    } catch {
      socket.authenticatedRole = 'GUEST';
    }
    next();
  });

  io.on('connection', (socket) => {
    const clientIp = socket.handshake.address || socket.conn.remoteAddress || '127.0.0.1';
    const isStaffSocket = () =>
      Boolean(socket.authenticatedRole && socket.authenticatedRole !== 'GUEST');

    // Verifiziertes Personal sofort beim Verbinden in seine Rollenraeume aufnehmen
    if (isStaffSocket()) {
      socket.join('staff_room');
      if (socket.authenticatedRole === 'ADMIN') {
        socket.join('admin_room');
      }
      if (socket.authenticatedRole === 'KITCHEN' || socket.authenticatedRole === 'ADMIN') {
        socket.join('kitchen_room');
      }
    }

    // Device Registration (strikt gegen Room-Injection & Rollen-Spoofing geschuetzt)
    socket.on('device:register', (deviceInfo) => {
      if (!deviceInfo || typeof deviceInfo !== 'object') return;
      // Unauthentifizierte Gaeste duerfen keine Personalgeraete registrieren oder ueberschreiben
      if (!isStaffSocket()) return;

      const rawId = typeof deviceInfo.id === 'string' ? deviceInfo.id : socket.id;
      const safeDeviceId = rawId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || socket.id;

      // Rolle kommt AUSSCHLIESSLICH aus der kryptografisch verifizierten Session
      const role = socket.authenticatedRole;

      if (!global.connectedDevices.has(safeDeviceId) && global.connectedDevices.size >= MAX_TRACKED_DEVICES) {
        const oldestKey = global.connectedDevices.keys().next().value;
        if (oldestKey) global.connectedDevices.delete(oldestKey);
      }

      const safeName = String(deviceInfo.name || 'Station').slice(0, 80).replace(/[<>"']/g, '');
      const rawWaiter = deviceInfo.waiterName
        ? String(deviceInfo.waiterName).slice(0, 60).replace(/[<>"']/g, '').trim()
        : null;

      const data = {
        id: safeDeviceId,
        socketId: socket.id,
        name: safeName,
        waiterName: rawWaiter && rawWaiter !== 'Bedienung' ? rawWaiter : null,
        role,
        ipAddress: String(clientIp).replace(/^.*:/, '') || '127.0.0.1',
        userAgent: String(deviceInfo.userAgent || '').slice(0, 200),
        batteryLevel:
          typeof deviceInfo.batteryLevel === 'number' &&
          deviceInfo.batteryLevel >= 0 &&
          deviceInfo.batteryLevel <= 100
            ? deviceInfo.batteryLevel
            : 100,
        isCharging: Boolean(deviceInfo.isCharging),
        status: 'ONLINE',
        connectedAt:
          typeof deviceInfo.connectedAt === 'string'
            ? deviceInfo.connectedAt
            : new Date().toISOString(),
        lastSeenAt: new Date().toISOString(),
      };

      global.connectedDevices.set(safeDeviceId, data);
      socket.deviceId = safeDeviceId;
      socket.role = role;

      // Namensraum-Praefix `device:` verhindert Room-Injection auf staff_room/admin_room!
      socket.join(`device:${safeDeviceId}`);

      io.to('admin_room').emit('device:update', Array.from(global.connectedDevices.values()));
    });

    socket.on('device:waiter_update', (payload) => {
      if (!isStaffSocket() || !payload || typeof payload !== 'object') return;
      const devId = socket.deviceId;
      if (devId && global.connectedDevices.has(devId)) {
        const device = global.connectedDevices.get(devId);
        const cleanName = payload.waiterName
          ? String(payload.waiterName).slice(0, 60).replace(/[<>"']/g, '').trim()
          : null;
        device.waiterName = cleanName && cleanName !== 'Bedienung' ? cleanName : null;
        device.lastSeenAt = new Date().toISOString();
        global.connectedDevices.set(devId, device);
        io.to('admin_room').emit('device:update', Array.from(global.connectedDevices.values()));
      }
    });

    let lastHeartbeatEmit = 0;
    socket.on('device:heartbeat', (data) => {
      if (!isStaffSocket() || !socket.deviceId) return;
      if (global.connectedDevices.has(socket.deviceId)) {
        const device = global.connectedDevices.get(socket.deviceId);
        device.lastSeenAt = new Date().toISOString();
        if (typeof data?.batteryLevel === 'number' && data.batteryLevel >= 0 && data.batteryLevel <= 100) {
          device.batteryLevel = data.batteryLevel;
        }
        if (typeof data?.isCharging === 'boolean') device.isCharging = data.isCharging;
        if (data?.waiterName !== undefined) {
          const cleanHName = data.waiterName
            ? String(data.waiterName).slice(0, 60).replace(/[<>"']/g, '').trim()
            : null;
          device.waiterName = cleanHName && cleanHName !== 'Bedienung' ? cleanHName : null;
        }
        device.status = 'ONLINE';
        global.connectedDevices.set(socket.deviceId, device);
        const now = Date.now();
        if (now - lastHeartbeatEmit > 60000) {
          lastHeartbeatEmit = now;
          io.to('admin_room').emit('device:update', Array.from(global.connectedDevices.values()));
        }
      }
    });

    socket.on('device:ping_target', (payload) => {
      if (!isStaffSocket() || !payload || typeof payload !== 'object') return;
      const target = typeof payload.targetDeviceId === 'string'
        ? payload.targetDeviceId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64)
        : '';
      if (target) {
        io.to(`device:${target}`).emit('device:play_sound', { targetDeviceId: target });
      }
    });

    socket.on('device:force_logout', (payload) => {
      if (socket.authenticatedRole !== 'ADMIN' || !payload || typeof payload !== 'object') return;
      const target = typeof payload.targetDeviceId === 'string'
        ? payload.targetDeviceId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64)
        : '';
      if (target) {
        io.to(`device:${target}`).emit('device:kicked', { targetDeviceId: target });
        if (global.connectedDevices.has(target)) {
          global.connectedDevices.delete(target);
          io.to('admin_room').emit('device:update', Array.from(global.connectedDevices.values()));
        }
      }
    });

    socket.on('order:created', (orderData) => {
      if (!isStaffSocket()) return;
      socket.to('staff_room').emit('order:new', orderData);
    });

    socket.on('table:updated', (tableData) => {
      if (!isStaffSocket()) return;
      socket.to('staff_room').emit('table:change', tableData);
    });

    socket.on('chat:message', (messageData) => {
      if (!isStaffSocket()) return;
      io.to('staff_room').emit('chat:incoming', messageData);
    });

    socket.on('stock:updated', (stockData) => {
      if (!isStaffSocket()) return;
      io.to('staff_room').emit('stock:change', stockData);
    });

    // Web-Relay fuer USB-Drucker (authentifiziertes Personal)
    socket.on('printer:register_relay', (data) => {
      if (!isStaffSocket()) return;
      const rawStation = typeof data?.station === 'string' ? data.station : 'POS_CASHIER';
      const station = rawStation.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48) || 'POS_CASHIER';
      socket.join(`relay:${station}`);
      socket.join('relay_printers');
      console.log(`[RELAY] Client "${socket.deviceId || socket.id}" als Drucker-Relay registriert (${station})`);
    });

    socket.on('printer:relay_ack', (data) => {
      if (!isStaffSocket()) return;
      if (global.relayAckEmitter && data && typeof data.jobId === 'string') {
        global.relayAckEmitter.emit(`ack:${data.jobId}`, data);
      }
    });

    socket.on('disconnect', () => {
      if (socket.deviceId && global.connectedDevices.has(socket.deviceId)) {
        const device = global.connectedDevices.get(socket.deviceId);
        device.status = 'OFFLINE';
        device.lastSeenAt = new Date().toISOString();
        global.connectedDevices.set(socket.deviceId, device);
        io.to('admin_room').emit('device:update', Array.from(global.connectedDevices.values()));
      }
    });
  });

  let mdnsSocket = null;
  server.listen(port, hostname, (err) => {
    if (err) throw err;
    console.log(`\n==================================================`);
    console.log(`[OPENBON] KASSENSYSTEM SERVER GESTARTET (v0.5.0)`);
    console.log(`[HTTP]    Lokale URL:   http://localhost:${port}`);
    console.log(`[mDNS]    Domain-URL:   http://openbon.local:${port}`);
    console.log(`[NETZ]    Netzwerk-URL: http://${hostname}:${port}`);
    if (httpsServer) {
      httpsServer.listen(httpsPort, hostname, () => {
        console.log(`[HTTPS]   Festzelt-WLAN: https://localhost:${httpsPort}`);
        console.log(`[HTTPS]   Netzwerk-URL:  https://${hostname}:${httpsPort}`);
      });
    }
    console.log(`[MODE]    Modus:        ${dev ? 'Entwicklung' : 'Produktion'}`);
    console.log(`==================================================\n`);

    // Zero-Config mDNS Responder fuer openbon.local (dynamische LAN-IP)
    try {
      const dgram = require('dgram');
      mdnsSocket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
      mdnsSocket.on('error', (e) => {
        console.warn('[mDNS] UDP-Multicast Hinweis (ignoriert):', e.message);
      });

      let lastMdnsReply = 0;
      mdnsSocket.on('message', (msg) => {
        try {
          if (!msg || msg.length < 12 || msg.length > 512) return;
          const flags = msg.readUInt16BE(2);
          const isQuery = (flags & 0x8000) === 0;
          const qdCount = msg.readUInt16BE(4);
          if (!isQuery || qdCount < 1) return;
          const now = Date.now();
          if (now - lastMdnsReply < 1000) return;
          const str = msg.toString('binary');
          if (str.includes('openbon') && str.includes('local')) {
            const ips = getLocalIpv4Addresses();
            const preferredIp =
              ips.find((ip) => ip.startsWith('192.168.') || ip.startsWith('10.')) || ips[0] || '127.0.0.1';
            const ipParts = preferredIp.split('.').map((p) => parseInt(p, 10));
            if (ipParts.length === 4) {
              lastMdnsReply = now;
              const resp = Buffer.from([
                0x00, 0x00, 0x84, 0x00, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00,
                0x07, 0x6f, 0x70, 0x65, 0x6e, 0x62, 0x6f, 0x6e, 0x05, 0x6c, 0x6f, 0x63, 0x61, 0x6c, 0x00,
                0x00, 0x01, 0x80, 0x01, 0x00, 0x00, 0x00, 0x78, 0x00, 0x04,
                ipParts[0], ipParts[1], ipParts[2], ipParts[3],
              ]);
              mdnsSocket.send(resp, 0, resp.length, 5353, '224.0.0.251', () => {});
            }
          }
        } catch {}
      });

      mdnsSocket.bind(5353, () => {
        try {
          mdnsSocket.addMembership('224.0.0.251');
        } catch {}
      });
    } catch {}
  });

  // Graceful Shutdown (schliesst Sockets sauber & fuehrt SQLite WAL-Checkpoint aus)
  let shuttingDown = false;
  async function gracefulShutdown(signal) {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[SERVER] Signal ${signal} empfangen – fahre geordnet herunter...`);
    clearInterval(devicePruneTimer);
    try {
      mdnsSocket?.close();
    } catch {}
    try {
      io.close();
    } catch {}
    try {
      server.close();
    } catch {}
    try {
      httpsServer?.close();
    } catch {}
    try {
      const prismaClient = getServerPrisma();
      if (prismaClient) {
        await prismaClient.$queryRawUnsafe('PRAGMA wal_checkpoint(TRUNCATE);').catch(() => {});
        await prismaClient.$disconnect().catch(() => {});
      }
    } catch {}
    setTimeout(() => process.exit(0), 1500).unref?.();
    process.exit(0);
  }

  process.on('SIGINT', () => gracefulShutdown('SIGINT'));
  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
});
