import dgram from 'dgram';
import dns from 'dns';
import net from 'net';
import type { NetfixStore } from '@/lib/db/store';

const dnsPromises = dns.promises;

export interface DiscoveredLanDevice {
  ip: string;
  mac?: string;
  vendor: string;
  hostname?: string;
  friendlyName: string;
  deviceType: string;
  category: 'infrastructure' | 'media_compute' | 'iot_camera';
  openPorts: number[];
  latencyMs: number;
  services: string[];
  isMeshOrAp?: boolean;
  isSwitchOrBridge?: boolean;
}

// Standard IEEE OUI prefixes for fast offline resolution before querying api.maclookup.app
const BUILTIN_OUI_VENDORS: Record<string, { vendor: string }> = {
  '84:d8:1b': { vendor: 'TP-Link Systems' },
  'cc:32:e5': { vendor: 'TP-Link Systems' },
  'd8:07:b6': { vendor: 'TP-Link Systems' },
  'e4:fa:c4': { vendor: 'TP-Link Systems' },
  '50:c7:bf': { vendor: 'TP-Link Systems' },
  'b0:be:76': { vendor: 'TP-Link Systems' },
  'c0:d2:f3': { vendor: 'Gaoshengda Wireless (Smart TV)' },
  'c4:98:5c': { vendor: 'Gaoshengda Wireless (Smart TV)' },
  'd8:31:34': { vendor: 'Roku, Inc.' },
  'b0:ee:7b': { vendor: 'Roku, Inc.' },
  '10:2c:b1': { vendor: 'Smart Innovation LLC' },
  '04:17:b6': { vendor: 'Smart Innovation LLC' },
  '2c:aa:8e': { vendor: 'Wyze Labs' },
  '7c:78:b2': { vendor: 'Wyze Labs' },
  'cc:22:93': { vendor: 'Amazon Technologies' },
  '20:10:b1': { vendor: 'Amazon Technologies' },
  '88:29:bf': { vendor: 'Amazon Technologies' },
  '44:65:0d': { vendor: 'Amazon Technologies' },
  'f0:f0:a4': { vendor: 'Amazon Technologies' },
  '04:4e:af': { vendor: 'LG Innotek' },
  '64:bc:0c': { vendor: 'LG Electronics' },
  '48:a2:e6': { vendor: 'Resideo Technologies' },
  '00:d0:2d': { vendor: 'Resideo / Honeywell' },
  '30:c6:f7': { vendor: 'Espressif Inc.' },
  '24:6f:28': { vendor: 'Espressif Inc.' },
  'a0:20:a6': { vendor: 'Espressif Inc.' },
  '5c:aa:fd': { vendor: 'Sonos, Inc.' },
  '78:28:ca': { vendor: 'Sonos, Inc.' },
  '48:a6:b8': { vendor: 'Sonos, Inc.' },
  'c4:38:75': { vendor: 'Sonos, Inc.' },
  '94:9f:3e': { vendor: 'Sonos, Inc.' },
  '34:7e:5c': { vendor: 'Sonos, Inc.' },
  'f0:f6:c1': { vendor: 'Sonos, Inc.' },
  '70:a8:d3': { vendor: 'Intel Corporate' },
  '3c:e9:f7': { vendor: 'Intel Corporate' },
  '00:1f:e1': { vendor: 'Brother Industries' },
  'd8:74:ef': { vendor: 'Shiyuan Electronic' },
  'bc:24:11': { vendor: 'Proxmox Server Solutions' },
  'dc:a6:32': { vendor: 'Raspberry Pi Foundation' },
  '00:11:32': { vendor: 'Synology Inc.' },
  'f0:9f:c2': { vendor: 'Ubiquiti Inc.' },
  '74:83:c2': { vendor: 'Ubiquiti Inc.' },
  '3c:22:fb': { vendor: 'Apple, Inc.' },
  '04:d4:c4': { vendor: 'ASUSTek Computer' },
};

export function isRandomizedMac(mac?: string): boolean {
  if (!mac) return false;
  const firstByte = parseInt(mac.slice(0, 2), 16);
  if (Number.isNaN(firstByte)) return false;
  // Bit 1 of first octet = locally administered (randomized/private MAC on iOS/Android/Windows)
  return (firstByte & 0x02) !== 0 && (firstByte & 0x01) === 0;
}

export async function resolveMacVendor(
  mac: string | undefined,
  store?: NetfixStore
): Promise<{ vendor: string; hint?: string }> {
  if (!mac) return { vendor: 'LAN Network Device' };
  const prefix = mac.slice(0, 8).toLowerCase();

  if (BUILTIN_OUI_VENDORS[prefix]) {
    return BUILTIN_OUI_VENDORS[prefix];
  }

  if (isRandomizedMac(mac)) {
    return {
      vendor: 'Locally Administered / Private MAC',
      hint: 'Wi-Fi Client Device',
    };
  }

  const cached = store?.getCachedVendor(prefix);
  if (cached) {
    return { vendor: cached };
  }

  if (process.env.VITEST) {
    return { vendor: `IEEE OUI (${prefix.toUpperCase()})` };
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 650);
    const res = await fetch(`https://api.maclookup.app/v2/macs/${prefix}`, {
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (res.ok) {
      const data = (await res.json()) as { company?: string };
      if (data.company && data.company.trim()) {
        const clean = data.company.trim();
        store?.setCachedVendor(prefix, clean);
        return { vendor: clean };
      }
    }
  } catch {
    // Offline or rate-limited; fall back to OUI prefix
  }

  return { vendor: `LAN Device (${prefix.toUpperCase()})` };
}

function checkTcpPort(
  ip: string,
  port: number,
  timeoutMs = 350
): Promise<{ open: boolean; rttMs: number }> {
  return new Promise((resolve) => {
    const start = Date.now();
    const socket = net.connect({ host: ip, port, timeout: timeoutMs }, () => {
      const rttMs = Math.max(0.8, Date.now() - start);
      socket.destroy();
      resolve({ open: true, rttMs });
    });
    socket.on('error', (err: NodeJS.ErrnoException) => {
      const rttMs = Math.max(0.8, Date.now() - start);
      socket.destroy();
      // ECONNREFUSED proves the IP is alive on the LAN with measured RTT
      resolve({
        open: false,
        rttMs: err.code === 'ECONNREFUSED' ? rttMs : -1,
      });
    });
    socket.on('timeout', () => {
      socket.destroy();
      resolve({ open: false, rttMs: -1 });
    });
  });
}

export interface SsdpDeviceHint {
  location?: string;
  server?: string;
  st?: string;
  usn?: string;
}

export async function triggerUdpAndSsdpDiscovery(
  subnetPrefix: string
): Promise<Map<string, SsdpDeviceHint>> {
  const ssdpMap = new Map<string, SsdpDeviceHint>();
  if (process.env.VITEST) return ssdpMap;

  return new Promise((resolve) => {
    const sock = dgram.createSocket('udp4');
    sock.on('error', () => {});
    sock.on('message', (msg, rinfo) => {
      const txt = msg.toString();
      const loc = txt.match(/LOCATION:\s*(.+)/i)?.[1]?.trim();
      const srv = txt.match(/SERVER:\s*(.+)/i)?.[1]?.trim();
      const st = txt.match(/ST:\s*(.+)/i)?.[1]?.trim();
      const usn = txt.match(/USN:\s*(.+)/i)?.[1]?.trim();
      const prev = ssdpMap.get(rinfo.address) || {};
      ssdpMap.set(rinfo.address, {
        location: loc || prev.location,
        server: srv || prev.server,
        st: st || prev.st,
        usn: usn || prev.usn,
      });
    });

    sock.bind(0, () => {
      try {
        const targets = [
          'ssdp:all',
          'upnp:rootdevice',
          'urn:schemas-upnp-org:device:InternetGatewayDevice:1',
          'urn:schemas-upnp-org:device:WLANAccessPointDevice:1',
        ];
        for (const st of targets) {
          const msearch = Buffer.from(
            `M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: "ssdp:discover"\r\nMX: 1\r\nST: ${st}\r\n\r\n`
          );
          sock.send(msearch, 0, msearch.length, 1900, '239.255.255.250');
        }

        // Send lightweight UDP neighbor wakeup packets across the /24 subnet to populate OS ARP table
        const probePayload = Buffer.from('nf');
        for (let i = 1; i <= 254; i++) {
          sock.send(
            probePayload,
            0,
            probePayload.length,
            9,
            `${subnetPrefix}.${i}`
          );
        }
      } catch {
        // Ignore send errors
      }
    });

    setTimeout(() => {
      try {
        sock.close();
      } catch {
        // Ignore
      }
      resolve(ssdpMap);
    }, 650);
  });
}

async function fetchTextWithTimeout(
  url: string,
  timeoutMs = 500
): Promise<{ text: string; serverHeader?: string } | null> {
  if (process.env.VITEST) return null;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    const serverHeader = res.headers.get('server') || undefined;
    const text = await res.text();
    return { text, serverHeader };
  } catch {
    return null;
  }
}

const SERVICE_PORTS = [
  22, 53, 80, 443, 445, 554, 1400, 1900, 5000, 7000, 8008, 8060, 8080, 8888,
  9080, 20001, 62078,
];

export async function fingerprintLanDevice(
  ip: string,
  mac: string | undefined,
  ssdpHint: SsdpDeviceHint | undefined,
  store?: NetfixStore
): Promise<DiscoveredLanDevice> {
  const [{ vendor }, portResults, reverseNames, ssdpXmlRes] = await Promise.all(
    [
      resolveMacVendor(mac, store),
      process.env.VITEST
        ? Promise.resolve(
            [] as { port: number; open: boolean; rttMs: number }[]
          )
        : Promise.all(
            SERVICE_PORTS.map(async (port) => {
              const res = await checkTcpPort(ip, port, 320);
              return { port, ...res };
            })
          ),
      process.env.VITEST
        ? Promise.resolve([] as string[])
        : dnsPromises.reverse(ip).catch(() => [] as string[]),
      ssdpHint?.location
        ? fetchTextWithTimeout(ssdpHint.location, 500)
        : Promise.resolve(null),
    ]
  );

  const openPorts = portResults.filter((p) => p.open).map((p) => p.port);
  const measuredRtts = portResults
    .filter((p) => p.rttMs > 0)
    .map((p) => p.rttMs);
  const latencyMs =
    measuredRtts.length > 0
      ? Math.round(Math.min(...measuredRtts) * 10) / 10
      : 2.8;

  const hostname = reverseNames[0]?.replace(/\.$/, '');
  const lastOctet = ip.split('.').pop() || '';
  const services: string[] = [];

  let friendlyName = '';
  let deviceType = vendor;
  let category: DiscoveredLanDevice['category'] = 'media_compute';
  let isMeshOrAp = false;
  let isSwitchOrBridge = false;

  // 1. Parse generic UPnP / SSDP XML descriptor if advertised via LOCATION
  if (ssdpXmlRes?.text) {
    const xml = ssdpXmlRes.text;
    const upnpFriendly = xml
      .match(/<friendlyName>([^<]+)<\/friendlyName>/i)?.[1]
      ?.trim();
    const upnpModel = xml
      .match(/<modelName>([^<]+)<\/modelName>/i)?.[1]
      ?.trim();
    const upnpMfr = xml
      .match(/<manufacturer>([^<]+)<\/manufacturer>/i)?.[1]
      ?.trim();
    const upnpDevType = xml
      .match(/<deviceType>([^<]+)<\/deviceType>/i)?.[1]
      ?.trim();
    const upnpRoom = xml.match(/<roomName>([^<]+)<\/roomName>/i)?.[1]?.trim();

    if (
      /WLANAccessPoint|WFADevice|AccessPoint|Mesh/i.test(upnpDevType || '') ||
      /mesh|access point|ap/i.test(upnpModel || '')
    ) {
      isMeshOrAp = true;
      category = 'infrastructure';
    } else if (/bridge|switch|boost/i.test(upnpModel || '')) {
      isSwitchOrBridge = true;
      category = 'infrastructure';
    }

    if (upnpRoom && upnpModel) {
      friendlyName = `${upnpRoom} • ${upnpModel} (.${lastOctet})`;
      deviceType = `${upnpMfr || vendor} ${upnpModel}`;
    } else if (upnpFriendly) {
      const cleanFriendly = upnpFriendly.replace(/•/g, ' ').trim();
      friendlyName = cleanFriendly.includes(lastOctet)
        ? cleanFriendly
        : `${cleanFriendly} (.${lastOctet})`;
      deviceType = upnpModel ? `${upnpMfr || vendor} ${upnpModel}` : vendor;
    }
  }

  // 2. ECP Media Device (:8060 query/device-info)
  if (openPorts.includes(8060)) {
    const ecpXml = await fetchTextWithTimeout(
      `http://${ip}:8060/query/device-info`,
      500
    );
    const uName = ecpXml?.text.match(/<user-device-name>([^<]+)/)?.[1]?.trim();
    const uLoc = ecpXml?.text
      .match(/<user-device-location>([^<]+)/)?.[1]
      ?.trim();
    const model =
      ecpXml?.text.match(/<friendly-model-name>([^<]+)/)?.[1]?.trim() ||
      ecpXml?.text.match(/<model-name>([^<]+)/)?.[1]?.trim() ||
      'Streaming TV';
    const cleanModel = model.replace(/•/g, ' ');
    if (uName && uLoc && !uName.toLowerCase().includes(uLoc.toLowerCase())) {
      friendlyName = `${uName} • ${uLoc} (${cleanModel} .${lastOctet})`;
    } else if (uName) {
      friendlyName = `${uName} (${cleanModel} .${lastOctet})`;
    } else if (!friendlyName) {
      friendlyName = `${cleanModel} (.${lastOctet})`;
    }
    deviceType = `${cleanModel} (ECP :8060)`;
    category = 'media_compute';
    services.push('ECP :8060');
  }

  // 3. UPnP Media / Speaker Descriptor (:1400)
  if (openPorts.includes(1400)) {
    if (!friendlyName) {
      const upnp1400 = await fetchTextWithTimeout(
        `http://${ip}:1400/xml/device_description.xml`,
        450
      );
      const room = upnp1400?.text.match(/<roomName>([^<]+)/)?.[1]?.trim();
      const model = upnp1400?.text.match(/<modelName>([^<]+)/)?.[1]?.trim();
      if (/boost|bridge/i.test(model || '')) {
        isSwitchOrBridge = true;
        category = 'infrastructure';
        friendlyName = `${room || model || 'Wireless Bridge'} (.${lastOctet})`;
        deviceType = `${vendor} Bridge (${model || ':1400'})`;
      } else {
        friendlyName =
          room && model
            ? `${room} • ${model} (.${lastOctet})`
            : `${room || model || `${vendor} Audio`} (.${lastOctet})`;
        deviceType = `${vendor} (${model || 'UPnP :1400'})`;
        category = 'media_compute';
      }
    }
    services.push('UPnP :1400');
  }

  // 4. Google Cast / Eureka Info (:8008)
  if (openPorts.includes(8008)) {
    services.push('Cast :8008');
    if (!friendlyName) {
      const castRes = await fetchTextWithTimeout(
        `http://${ip}:8008/ssdp/device-desc.xml`,
        400
      );
      const castName = castRes?.text
        .match(/<friendlyName>([^<]+)/i)?.[1]
        ?.trim();
      if (castName) {
        friendlyName = `${castName} (.${lastOctet})`;
      }
    }
  }

  // 5. AirPlay (:7000) & Mobile Sync (:62078)
  if (openPorts.includes(7000)) {
    services.push('AirPlay :7000');
  }
  if (openPorts.includes(62078)) {
    services.push('Mobile Sync :62078');
    if (!friendlyName) {
      friendlyName = `${hostname || `${vendor} Mobile`} (.${lastOctet})`;
      deviceType = `${vendor} Mobile Client (:62078)`;
      category = 'media_compute';
    }
  }

  // 6. RTSP Video / Camera Endpoint (:554)
  if (openPorts.includes(554)) {
    services.push('RTSP :554');
    category = 'iot_camera';
    if (!friendlyName) {
      friendlyName = `${hostname || `${vendor} Camera`} • RTSP (.${lastOctet})`;
    }
    deviceType = `${vendor} RTSP Camera (:554)`;
  }

  // 7. Smart Speaker / Voice Service (:8888)
  if (openPorts.includes(8888)) {
    services.push('Voice Service :8888');
    category = 'iot_camera';
    if (!friendlyName) {
      friendlyName = `${hostname || `${vendor} Smart Speaker`} (.${lastOctet})`;
      deviceType = `${vendor} Connected Speaker (:8888)`;
    }
  }

  // 8. Mesh / AP Control Port (:20001) or DNS Forwarder (:53) on non-gateway LAN peer
  if (openPorts.includes(20001)) {
    isMeshOrAp = true;
    category = 'infrastructure';
    services.push('Mesh Control :20001');
    if (!friendlyName) {
      friendlyName = `${hostname || `${vendor} Mesh AP`} (.${lastOctet})`;
      deviceType = `${vendor} Mesh Access Point (:20001)`;
    }
  }

  // 9. Generic HTTP (:80 / :8080) title & response inspection
  if (openPorts.includes(80) || openPorts.includes(8080)) {
    const httpPort = openPorts.includes(80) ? 80 : 8080;
    services.push(`HTTP :${httpPort}`);
    if (!friendlyName) {
      const httpProbe = await fetchTextWithTimeout(
        `http://${ip}:${httpPort}/`,
        400
      );
      const title = httpProbe?.text
        .match(/<title>([^<]+)<\/title>/i)?.[1]
        ?.trim();
      if (title && !/^(error|404|403|index)$/i.test(title)) {
        friendlyName = `${title.slice(0, 32)} (.${lastOctet})`;
        deviceType = `${vendor} Web Endpoint (:${httpPort})`;
      } else if (httpProbe?.text.includes('error_code')) {
        category = 'iot_camera';
        friendlyName = `${hostname || `${vendor} Smart Device`} (.${lastOctet})`;
        deviceType = `${vendor} Smart Control Endpoint (:${httpPort})`;
      }
    }
  }

  // 10. SMB / Workstation (:445) or SSH (:22) or DNS (:53)
  if (openPorts.includes(445)) {
    services.push('SMB :445');
    category = 'media_compute';
  }
  if (openPorts.includes(22)) {
    services.push('SSH :22');
  }
  if (openPorts.includes(53)) {
    services.push('DNS :53');
  }
  if (openPorts.includes(443)) {
    services.push('HTTPS :443');
  }

  // 11. Fallback naming purely from reverse DNS hostname, SSDP server header, or IEEE OUI vendor
  if (!friendlyName) {
    if (hostname) {
      friendlyName = `${hostname} (.${lastOctet})`;
      deviceType = `${vendor} (${hostname})`;
    } else if (ssdpHint?.server) {
      const cleanSrv = ssdpHint.server.split(/\s+/)[0].slice(0, 28);
      friendlyName = `${cleanSrv} (.${lastOctet})`;
      deviceType = `${vendor} (${cleanSrv})`;
    } else if (isRandomizedMac(mac)) {
      friendlyName = `Wi-Fi Client (.${lastOctet})`;
      deviceType = 'Private MAC Wireless Client';
      category = 'media_compute';
    } else {
      const shortVendor = vendor.split(/[ ,(/]/)[0] || 'LAN';
      friendlyName = `${shortVendor} Device (.${lastOctet})`;
      deviceType = vendor;
    }
  }

  // Categorize remaining IoT/embedded vendors if no high-bandwidth compute/media ports are open
  if (
    category === 'media_compute' &&
    !openPorts.some((p) => [445, 7000, 8008, 8060, 62078].includes(p)) &&
    /espressif|resideo|honeywell|wyze|smart innovation|tuya|shelly|ring|nest/i.test(
      vendor
    )
  ) {
    category = 'iot_camera';
  }

  return {
    ip,
    mac,
    vendor,
    hostname,
    friendlyName,
    deviceType,
    category,
    openPorts,
    latencyMs,
    services,
    isMeshOrAp,
    isSwitchOrBridge,
  };
}

let cachedSubnetScan: {
  subnetPrefix: string;
  timestamp: number;
  devices: DiscoveredLanDevice[];
  ssdpMap: Map<string, SsdpDeviceHint>;
} | null = null;

export function invalidateLanScanCache(): void {
  cachedSubnetScan = null;
}

export async function scanLanNetwork(options: {
  subnetPrefix: string;
  hostIp: string;
  gatewayIp: string;
  arpEntries: { ip: string; mac: string }[];
  store?: NetfixStore;
  forceScan?: boolean;
}): Promise<{
  devices: DiscoveredLanDevice[];
  ssdpMap: Map<string, SsdpDeviceHint>;
}> {
  const { subnetPrefix, hostIp, gatewayIp, arpEntries, store, forceScan } =
    options;

  if (
    !forceScan &&
    cachedSubnetScan &&
    cachedSubnetScan.subnetPrefix === subnetPrefix &&
    Date.now() - cachedSubnetScan.timestamp < 20_000
  ) {
    return {
      devices: cachedSubnetScan.devices,
      ssdpMap: cachedSubnetScan.ssdpMap,
    };
  }

  // 1. Trigger active UDP neighbor sweep + SSDP multicast discovery
  const ssdpMap = await triggerUdpAndSsdpDiscovery(subnetPrefix);

  // 2. Collect all candidate IPs on the current subnet from ARP + SSDP
  const macByIp = new Map<string, string>();
  for (const entry of arpEntries) {
    if (entry.ip.startsWith(`${subnetPrefix}.`)) {
      macByIp.set(entry.ip, entry.mac);
    }
  }
  for (const ssdpIp of ssdpMap.keys()) {
    if (ssdpIp.startsWith(`${subnetPrefix}.`) && !macByIp.has(ssdpIp)) {
      macByIp.set(ssdpIp, '');
    }
  }

  // 3. If ARP has very few entries (e.g. inside an isolated container without host ARP),
  // perform a fast batched TCP probe across the subnet so container-native scanning finds live hosts
  if (!process.env.VITEST && macByIp.size <= 2) {
    const batchSize = 64;
    for (let start = 2; start <= 254; start += batchSize) {
      const batchIps: number[] = [];
      for (let i = start; i < Math.min(255, start + batchSize); i++) {
        const candidateIp = `${subnetPrefix}.${i}`;
        if (
          candidateIp !== hostIp &&
          candidateIp !== gatewayIp &&
          !macByIp.has(candidateIp)
        ) {
          batchIps.push(i);
        }
      }
      await Promise.all(
        batchIps.map(async (octet) => {
          const candidateIp = `${subnetPrefix}.${octet}`;
          const [p80, p443, p8060, p554] = await Promise.all([
            checkTcpPort(candidateIp, 80, 180),
            checkTcpPort(candidateIp, 443, 180),
            checkTcpPort(candidateIp, 8060, 180),
            checkTcpPort(candidateIp, 554, 180),
          ]);
          if (
            p80.open ||
            p80.rttMs > 0 ||
            p443.open ||
            p443.rttMs > 0 ||
            p8060.open ||
            p8060.rttMs > 0 ||
            p554.open ||
            p554.rttMs > 0
          ) {
            macByIp.set(candidateIp, '');
          }
        })
      );
    }
  }

  // Exclude gatewayIp and hostIp from peer list (they have dedicated gateway/router and hub nodes)
  const peerIps = Array.from(macByIp.keys())
    .filter((ip) => ip !== gatewayIp && ip !== hostIp)
    .sort((a, b) => {
      const aOct = Number(a.split('.').pop() || 0);
      const bOct = Number(b.split('.').pop() || 0);
      return aOct - bOct;
    });

  // 4. Fingerprint all discovered peers concurrently
  const devices = await Promise.all(
    peerIps.map((ip) =>
      fingerprintLanDevice(
        ip,
        macByIp.get(ip) || undefined,
        ssdpMap.get(ip),
        store
      )
    )
  );

  cachedSubnetScan = {
    subnetPrefix,
    timestamp: Date.now(),
    devices,
    ssdpMap,
  };

  return { devices, ssdpMap };
}
