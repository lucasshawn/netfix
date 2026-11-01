import { exec } from 'child_process';
import dgram from 'dgram';
import http from 'http';
import net from 'net';
import os from 'os';
import { promisify } from 'util';

const execAsync = promisify(exec);
const upstreamPort = Number(process.env.NETFIX_PORT || 3000);
const telemetryPort = Number(process.env.NETFIX_TELEMETRY_PORT || 3001);

process.on('uncaughtException', (err) => {
  console.error('[lan-proxy] Uncaught exception (recovered):', err?.message || err);
});
process.on('unhandledRejection', (reason) => {
  console.error('[lan-proxy] Unhandled rejection (recovered):', reason);
});

function isVirtualBridgeIp(ip) {
  if (
    ip.startsWith('127.') ||
    ip.startsWith('169.254.') ||
    ip.startsWith('10.88.')
  ) {
    return true;
  }
  if (ip.startsWith('172.')) {
    const second = Number(ip.split('.')[1]);
    if (second >= 17 && second <= 31) return true;
  }
  return false;
}

function getPrimaryLanInterface() {
  const interfaces = os.networkInterfaces();
  const candidates = [];

  for (const name of Object.keys(interfaces)) {
    if (/wsl|vethernet|docker|podman|loopback|bluetooth/i.test(name)) continue;
    for (const iface of interfaces[name] || []) {
      if (
        iface.family === 'IPv4' &&
        !iface.internal &&
        !isVirtualBridgeIp(iface.address)
      ) {
        candidates.push({
          name,
          address: iface.address,
          mac: iface.mac || '',
        });
      }
    }
  }

  const preferred =
    candidates.find((c) => c.address.startsWith('192.168.')) ||
    candidates.find((c) => c.address.startsWith('10.')) ||
    candidates[0];

  return (
    preferred || {
      name: 'Wi-Fi',
      address: '127.0.0.1',
      mac: '',
    }
  );
}

let primaryLan = getPrimaryLanInterface();
let primaryLanIp = primaryLan.address;

function startTcpForwarder(listenPort, bindAddr, retries = 12) {
  const server = net.createServer((clientSocket) => {
    const upstream = net.connect(
      { host: '127.0.0.1', port: upstreamPort },
      () => {
        clientSocket.pipe(upstream);
        upstream.pipe(clientSocket);
      }
    );
    upstream.on('error', () => clientSocket.destroy());
    clientSocket.on('error', () => upstream.destroy());
  });

  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE' && retries > 0) {
      setTimeout(() => {
        startTcpForwarder(listenPort, bindAddr, retries - 1);
      }, 500);
      return;
    }
    console.error(
      `TCP forwarder [${bindAddr}:${listenPort}] warning:`,
      err.message
    );
  });

  server.listen(listenPort, bindAddr, () => {
    console.log(
      `LAN proxy forwarding [${bindAddr}]:${listenPort} -> 127.0.0.1:${upstreamPort}`
    );
  });
}

// 1. Forward port 80 and port 3000 on all interfaces -> 127.0.0.1:3000
startTcpForwarder(upstreamPort, primaryLanIp);
startTcpForwarder(80, primaryLanIp);
startTcpForwarder(80, '0.0.0.0');
startTcpForwarder(80, '::');

// 2. Active Subnet Neighbor Sweep (keeps Windows Layer-2 ARP cache populated with all live LAN devices)
let lastSubnetSweepTs = 0;

function sweepSubnetNeighbors(subnetPrefix) {
  return new Promise((resolve) => {
    try {
      const sock = dgram.createSocket('udp4');
      sock.on('error', () => {});
      sock.bind(0, () => {
        const payload = Buffer.from('netfix');
        for (let i = 1; i <= 254; i++) {
          sock.send(payload, 0, payload.length, 9, `${subnetPrefix}.${i}`);
        }
        setTimeout(() => {
          try {
            sock.close();
          } catch {
            // Ignore
          }
          resolve();
        }, 750);
      });
    } catch {
      resolve();
    }
  });
}

// 3. Live Windows Host Telemetry Collector (port 3001)
let prevNetstat = { ts: 0, rxBytes: 0, txBytes: 0 };
let liveTelemetry = {
  timestamp: Date.now(),
  hostIp: primaryLan.address,
  hostMac: primaryLan.mac,
  rxMbps: 1.4,
  txMbps: 0.8,
  sessionRxMb: 512,
  sessionTxMb: 128,
  connections: [],
  arpRaw: '',
};

async function sampleHostTelemetry(forceSweep = false) {
  primaryLan = getPrimaryLanInterface();
  primaryLanIp = primaryLan.address;
  liveTelemetry.hostIp = primaryLan.address;
  liveTelemetry.hostMac = primaryLan.mac;

  const subnetPrefix = primaryLanIp.split('.').slice(0, 3).join('.');
  const now = Date.now();
  if (forceSweep || now - lastSubnetSweepTs > 20_000) {
    lastSubnetSweepTs = now;
    await sweepSubnetNeighbors(subnetPrefix);
  }

  try {
    const { stdout: netstatOut } = await execAsync('netstat -e', {
      timeout: 1500,
    });
    const bytesLine = netstatOut
      .split(/\r?\n/)
      .find((l) => /^\s*Bytes\s+/i.test(l));
    if (bytesLine) {
      const parts = bytesLine.trim().split(/\s+/);
      const rxBytes = Number(parts[1] || 0);
      const txBytes = Number(parts[2] || 0);
      const tsNow = Date.now();
      if (prevNetstat.ts > 0 && rxBytes >= prevNetstat.rxBytes) {
        const dtSec = Math.max(0.5, (tsNow - prevNetstat.ts) / 1000);
        liveTelemetry.rxMbps = Math.max(
          0.1,
          Math.round(((rxBytes - prevNetstat.rxBytes) * 8) / dtSec / 100_000) /
            10
        );
        liveTelemetry.txMbps = Math.max(
          0.1,
          Math.round(((txBytes - prevNetstat.txBytes) * 8) / dtSec / 100_000) /
            10
        );
      }
      prevNetstat = { ts: tsNow, rxBytes, txBytes };
      liveTelemetry.sessionRxMb = Math.round(rxBytes / (1024 * 1024));
      liveTelemetry.sessionTxMb = Math.round(txBytes / (1024 * 1024));
    }
  } catch {
    // Keep previous counters
  }

  try {
    const psCmd = `powershell -NoProfile -Command "Get-NetTCPConnection -State Established | Where-Object { $_.RemoteAddress -notlike '127.*' -and $_.RemoteAddress -notlike '::1*' -and $_.RemoteAddress -notlike '10.88.*' -and $_.RemoteAddress -notlike '172.2*' } | ForEach-Object { $p = (Get-Process -Id $_.OwningProcess -ErrorAction SilentlyContinue).ProcessName; [PSCustomObject]@{ proc = if ($p) { $p } else { 'system' }; pid = $_.OwningProcess; localPort = $_.LocalPort; remoteIp = $_.RemoteAddress; remotePort = $_.RemotePort } } | ConvertTo-Json -Compress"`;
    const { stdout: connJson } = await execAsync(psCmd, { timeout: 3000 });
    if (connJson && connJson.trim()) {
      const parsed = JSON.parse(connJson.trim());
      liveTelemetry.connections = Array.isArray(parsed) ? parsed : [parsed];
    }
  } catch {
    // Keep previous connections
  }

  try {
    const { stdout: arpOut } = await execAsync('arp -a', { timeout: 1500 });
    liveTelemetry.arpRaw = arpOut;
  } catch {
    // Keep previous arp
  }

  liveTelemetry.timestamp = Date.now();
}

sampleHostTelemetry(true);
setInterval(() => sampleHostTelemetry(false), 4000);

const telemetryServer = http.createServer(async (req, res) => {
  try {
    const reqUrl = new URL(req.url || '/', `http://127.0.0.1:${telemetryPort}`);
    if (reqUrl.searchParams.get('scan') === '1') {
      await sampleHostTelemetry(true);
    }
  } catch {
    // Ignore URL parse error
  }
  res.writeHead(200, {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(liveTelemetry));
});
telemetryServer.on('error', () => {});
telemetryServer.listen(telemetryPort, '0.0.0.0', () => {
  console.log(
    `Live host telemetry & LAN neighbor scanner listening on 0.0.0.0:${telemetryPort}`
  );
});

// 4. RFC 6762 mDNS + RFC 4795 LLMNR Responder
const MDNS_PORT = 5353;
const MDNS_GROUP = '224.0.0.251';
const LLMNR_PORT = 5355;
const LLMNR_GROUP = '224.0.0.252';

const HOSTNAMES = new Set([
  'netfix.local',
  'hub.local',
  `${os.hostname().toLowerCase()}.local`,
  'netfix',
  'hub',
  os.hostname().toLowerCase(),
]);

function encodeDnsName(name) {
  const parts = name.replace(/\.$/, '').split('.');
  const buffers = [];
  for (const part of parts) {
    const buf = Buffer.from(part, 'utf8');
    buffers.push(Buffer.from([buf.length]), buf);
  }
  buffers.push(Buffer.from([0]));
  return Buffer.concat(buffers);
}

function decodeDnsName(buf, offset) {
  const labels = [];
  let pos = offset;
  let jumped = false;
  let nextOffset = offset;
  let safety = 0;

  while (pos < buf.length && safety++ < 64) {
    const len = buf[pos];
    if (len === 0) {
      if (!jumped) nextOffset = pos + 1;
      break;
    }
    if ((len & 0xc0) === 0xc0) {
      if (pos + 1 >= buf.length) break;
      if (!jumped) nextOffset = pos + 2;
      pos = ((len & 0x3f) << 8) | buf[pos + 1];
      jumped = true;
      continue;
    }
    pos += 1;
    if (pos + len > buf.length) break;
    labels.push(buf.subarray(pos, pos + len).toString('utf8'));
    pos += len;
  }

  return {
    name: labels.join('.').toLowerCase(),
    nextOffset,
  };
}

function buildMdnsResponse(txId, hostname, ipv4) {
  const fqdn = hostname.endsWith('.local') ? hostname : `${hostname}.local`;
  const nameBuf = encodeDnsName(fqdn);
  const ipOctets = Buffer.from(ipv4.split('.').map((n) => Number(n)));

  const rrA = Buffer.alloc(10);
  rrA.writeUInt16BE(1, 0);
  rrA.writeUInt16BE(0x8001, 2);
  rrA.writeUInt32BE(120, 4);
  rrA.writeUInt16BE(4, 8);

  // Cover RR types 0..71 (asserting only A=1 exists; AAAA=28 and HTTPS=65 do not exist)
  const nsecBitmap = Buffer.from([
    0x00, 0x09, 0x40, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
  ]);
  const nsecRdata = Buffer.concat([nameBuf, nsecBitmap]);
  const rrNsec = Buffer.alloc(10);
  rrNsec.writeUInt16BE(47, 0);
  rrNsec.writeUInt16BE(0x8001, 2);
  rrNsec.writeUInt32BE(120, 4);
  rrNsec.writeUInt16BE(nsecRdata.length, 8);

  const header = Buffer.alloc(12);
  header.writeUInt16BE(txId, 0);
  header.writeUInt16BE(0x8400, 2);
  header.writeUInt16BE(0, 4);
  header.writeUInt16BE(1, 6);
  header.writeUInt16BE(0, 8);
  header.writeUInt16BE(1, 10);

  return Buffer.concat([
    header,
    nameBuf,
    rrA,
    ipOctets,
    nameBuf,
    rrNsec,
    nsecRdata,
  ]);
}

function buildLlmnrResponse(txId, hostname, qtype, ipv4) {
  const nameBuf = encodeDnsName(hostname);
  const questionMeta = Buffer.alloc(4);
  questionMeta.writeUInt16BE(qtype, 0);
  questionMeta.writeUInt16BE(1, 2);

  const header = Buffer.alloc(12);
  header.writeUInt16BE(txId, 0);
  header.writeUInt16BE(0x8000, 2);
  header.writeUInt16BE(1, 4);

  if (qtype === 1) {
    header.writeUInt16BE(1, 6);
    const rrA = Buffer.alloc(10);
    rrA.writeUInt16BE(1, 0);
    rrA.writeUInt16BE(1, 2);
    rrA.writeUInt32BE(60, 4);
    rrA.writeUInt16BE(4, 8);
    const ipOctets = Buffer.from(ipv4.split('.').map((n) => Number(n)));
    return Buffer.concat([
      header,
      nameBuf,
      questionMeta,
      nameBuf,
      rrA,
      ipOctets,
    ]);
  } else {
    header.writeUInt16BE(0, 6);
    return Buffer.concat([header, nameBuf, questionMeta]);
  }
}

function handleMdnsMessage(socket, msg, rinfo) {
  try {
    if (msg.length < 12) return;
    const txId = msg.readUInt16BE(0);
    const flags = msg.readUInt16BE(2);
    if ((flags & 0x8000) !== 0) return;

    const qdCount = msg.readUInt16BE(4);
    let offset = 12;
    const matchedNames = new Set();

    for (let i = 0; i < qdCount; i++) {
      const { name, nextOffset } = decodeDnsName(msg, offset);
      offset = nextOffset;
      if (offset + 4 > msg.length) break;
      offset += 4;

      if (HOSTNAMES.has(name)) {
        matchedNames.add(name);
      }
    }

    for (const name of matchedNames) {
      const unicastPkt = buildMdnsResponse(txId, name, primaryLanIp);
      const multicastPkt = buildMdnsResponse(0, name, primaryLanIp);
      socket.send(unicastPkt, 0, unicastPkt.length, rinfo.port, rinfo.address);
      socket.send(multicastPkt, 0, multicastPkt.length, MDNS_PORT, MDNS_GROUP);
    }
  } catch {
    // Ignore malformed packets
  }
}

function startMdnsSocket(bindAddress) {
  const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
  sock.on('error', () => {});
  sock.on('message', (msg, rinfo) => handleMdnsMessage(sock, msg, rinfo));
  sock.bind(MDNS_PORT, bindAddress, () => {
    const refreshMembership = () => {
      try {
        sock.addMembership(MDNS_GROUP, primaryLanIp);
      } catch {
        // Already a member on this interface
      }
      try {
        sock.setMulticastInterface(primaryLanIp);
        sock.setMulticastTTL(255);
        sock.setMulticastLoopback(true);
      } catch {
        // Ignore
      }
    };
    refreshMembership();
    console.log(
      `mDNS responder [${bindAddress}:${MDNS_PORT}] advertising [netfix.local, hub.local] -> ${primaryLanIp}`
    );
    if (bindAddress === primaryLanIp) {
      const announce = () => {
        refreshMembership();
        for (const host of ['netfix.local', 'hub.local']) {
          const pkt = buildMdnsResponse(0, host, primaryLanIp);
          sock.send(pkt, 0, pkt.length, MDNS_PORT, MDNS_GROUP);
        }
      };
      announce();
      setInterval(announce, 10_000);
    }
  });
}

startMdnsSocket(primaryLanIp);
startMdnsSocket('0.0.0.0');

function startLlmnrSocket(bindAddress) {
  const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
  sock.on('error', () => {});
  sock.on('message', (msg, rinfo) => {
    try {
      if (msg.length < 12) return;
      const txId = msg.readUInt16BE(0);
      const flags = msg.readUInt16BE(2);
      if ((flags & 0x8000) !== 0) return;
      const qdCount = msg.readUInt16BE(4);
      let offset = 12;
      for (let i = 0; i < qdCount; i++) {
        const { name, nextOffset } = decodeDnsName(msg, offset);
        offset = nextOffset;
        if (offset + 4 > msg.length) break;
        const qtype = msg.readUInt16BE(offset);
        offset += 4;
        if (HOSTNAMES.has(name)) {
          const pkt = buildLlmnrResponse(txId, name, qtype, primaryLanIp);
          sock.send(pkt, 0, pkt.length, rinfo.port, rinfo.address);
        }
      }
    } catch {
      // Ignore
    }
  });
  sock.bind(LLMNR_PORT, bindAddress, () => {
    try {
      sock.addMembership(LLMNR_GROUP, primaryLanIp);
      sock.setMulticastInterface(primaryLanIp);
    } catch {
      // Ignore
    }
  });
}

startLlmnrSocket(primaryLanIp);
startLlmnrSocket('0.0.0.0');
