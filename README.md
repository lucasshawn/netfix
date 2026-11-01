# Netfix — Powerhouse PNW Network Diagnostics & Topology Hub

[![Powerhouse PNW](https://img.shields.io/badge/Powered%20By-powerhousepnw.com-0ea5e9?style=for-the-badge)](https://powerhousepnw.com)
![Runtime](https://img.shields.io/badge/Runtime-Podman%20%2B%20Next.js%2015-10b981?style=for-the-badge)
![Security](https://img.shields.io/badge/Vault-AES--256--GCM%20Local%20Only-8b5cf6?style=for-the-badge)

**Netfix** is a self-hosted, real-time residential & prosumer network topology, stream telemetry, and automated bottleneck remediation platform engineered for **[powerhousepnw.com](https://powerhousepnw.com)**.

Designed to run continuously inside a local **Podman** container on your host machine (`Hub`) with zero cloud dependencies, Netfix dynamically discovers whatever network it is connected to—mapping your upstream ISP trunk, main WAN gateway, core router, any switches/mesh access points, and all active LAN client devices to give desktop and mobile users on your Wi-Fi an instant, plain-English X-ray of where bandwidth is going and why lag happens.

![Netfix Live Dashboard](docs/images/netfix-dashboard.png)

---

## ✨ Key Capabilities

### 1. Dynamic Discovery-Driven Parent → Child Network Hierarchy Tree
Unlike flat device scanners or static topology templates, Netfix builds the network hierarchy entirely from live discovery on any subnet:
- **Level 1 • Upstream ISP Trunk**: Auto-discovered via Traceroute Hop #2 and UPnP IGD External WAN IP queries.
- **Levels 2 & 3 • Main WAN Gateway & Core Router**: Discovered via the OS default routing table, Traceroute LAN hops (including automatic Double-NAT multi-router detection), and SSDP/UPnP IGD XML descriptors.
- **Level 4 • Discovered Infrastructure (Switches / Mesh APs)**: Automatically surfaces standalone wireless mesh access points, bridges, or switches when discovered on the LAN via UPnP device descriptors, mesh control ports, and IEEE MAC OUI fingerprinting.
- **Level 5 • Connected Clients with Live Sparklines**: Every active device discovered by the built-in LAN scanner (ARP neighbor sweep, SSDP `M-SEARCH`, TCP service fingerprinting, reverse DNS, and OUI lookup) hangs underneath its parent router or switch, complete with a live dual-series SVG stream activity line graph (`↓ Mbps` download in sky-blue, `↑ Mbps` upload in emerald).

### 2. Gateway Bottleneck & Bufferbloat Engine
Your gateway is the single choke point for all internet traffic. Netfix computes a live **0–100% Gateway Stress Score** every 3 seconds by combining:
- **WAN Bandwidth Saturation (45% weight)**: Live download/upload throughput vs. plan capacity via UPnP `WANCommonInterfaceConfig` byte counters.
- **Bufferbloat Queue Lag (40% weight)**: Real-time ICMP ping delta under load compared against your idle baseline latency.
- **NAT Connection Table & Packet Loss (15% weight)**: Tracks active socket pressure and dropped packets, surfacing 1-click automated fixes (CAKE SQM / QoS traffic prioritization and Double-NAT bridge detection).

### 3. Deep Stream Inspection (`Top Streams` • `All` • `Node↔Node` • `Via Gateway`)
- **Top Streams**: Groups active connections by application process and reverse-DNS destination service, showing session megabytes transferred and share of total bandwidth.
- **Node ↔ Node (Local LAN)**: Surfaces east-west traffic across your local subnet—such as RTSP camera streams (`:554`), Smart TV ECP/AirPlay media sessions (`:8060` / `:7000`), UPnP audio streams (`:1400`), and LAN peer connections.
- **Via Gateway (Outbound WAN)**: Lists every active outbound socket routing through your discovered gateway with process name, PID, source/target IP:port, and 1-click client inspection.

### 4. Built for Desktop & Mobile Companion (`http://netfix.local`)
- **Desktop View (`>= 1024px`)**: Two-column layout pairing the interactive **Discovered Network Hierarchy Tree** on the left with a 3-card **Live Inspector Sidebar** on the right.
- **Mobile Companion (`< 1024px`)**: Touch-optimized 4-tab bottom navigation bar (**Map**, **Traffic**, **Fixes**, **Devices**) with a sticky Gateway Bottleneck header bar.
- **Zero-Config LAN Naming**: Includes a lightweight host-side mDNS (`UDP 5353`) + LLMNR (`UDP 5355`) responder and TCP proxy (`scripts/lan-proxy.mjs`) so phones, tablets, and laptops on your Wi-Fi can open **`http://netfix.local`** or **`http://hub.local`** directly.

---

## 🔒 Local-Only Security & Credential Vault

Netfix is built with a strict **zero-secrets-in-repo** architecture:
- All optional hardware login credentials (`SNMP v2c/v3`, `SSH`, `HTTP API`, `UPnP`) are encrypted at rest using **AES-256-GCM** (`src/lib/crypto/vault.ts`) before being written to the local SQLite database (`/data/netfix.db` inside the persistent `netfix_data` Podman volume).
- The 256-bit master encryption key is generated outside the repository at **`%LOCALAPPDATA%\Netfix\master.key`** and injected into the container at runtime via `--env-file %LOCALAPPDATA%\Netfix\netfix.env`.
- API endpoints (`/api/snapshot`, `/api/credentials`) **never** return plaintext secrets—only masked summaries (`CredentialSummary`).

---

## 🚀 Quick Start & Auto-Start on Reboot

### Provision or Update the Podman Container
From an elevated PowerShell prompt on your host machine (`Hub`):

```powershell
powershell -ExecutionPolicy Bypass -File scripts/provision-podman.ps1
```

This script:
1. Ensures the Podman machine is running and generates your local-only `%LOCALAPPDATA%\Netfix\master.key` if not already present.
2. Builds `localhost/netfix:latest` from `Containerfile` and starts `netfix-hub` with `--restart=always` and the persistent `netfix_data` volume.
3. Configures Windows Firewall rules for LAN access and launches `scripts/lan-proxy.mjs` so `http://netfix.local` is immediately reachable from any phone or PC on your network.

### Automatic Startup on Windows Reboot
To ensure Netfix starts automatically every time the PC reboots (even before logging in), register the startup task pointing to `scripts/start-netfix.ps1`:

```powershell
powershell -ExecutionPolicy Bypass -File scripts/start-netfix.ps1
```

---

## 🧪 Development & Testing

Run the unit and integration test suite (covering AES-256-GCM encryption, SQLite persistence, bottleneck scoring, hardware adapters, and API routes) with **Vitest**:

```bash
npx vitest run
npm run build
```
