# Netfix — Powerhouse PNW Network Diagnostics & Topology Hub

[![Powerhouse PNW](https://img.shields.io/badge/Powered%20By-powerhousepnw.com-0ea5e9?style=for-the-badge)](https://powerhousepnw.com)
![Runtime](https://img.shields.io/badge/Runtime-Windows%2011%20%7C%20Podman%20%7C%20Next.js%2015-10b981?style=for-the-badge)
![Security](https://img.shields.io/badge/Vault-AES--256--GCM%20Local%20Only-8b5cf6?style=for-the-badge)

**Netfix** is a self-hosted, real-time residential & prosumer network topology, stream telemetry, and automated bottleneck remediation platform engineered for **[powerhousepnw.com](https://powerhousepnw.com)**.

Available both as a **native Windows 10/11 desktop application** (ready for the **Microsoft Windows Store**) and as a self-hosted **Podman** container, Netfix dynamically discovers whatever network it is connected to—mapping your upstream ISP trunk, main WAN gateway, core router, any switches/mesh access points, and all active LAN client devices to give desktop and mobile users on your Wi-Fi an instant, plain-English X-ray of where bandwidth is going and why lag happens.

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

## 🪟 Microsoft Windows Store & Native Desktop Application

Netfix includes a complete native Windows desktop wrapper (`windows/src/NetfixLauncher.cs`), Microsoft Store MSIX Desktop Bridge manifest (`windows/AppxManifest.xml`), Store tile/icon generator (`windows/scripts/generate-assets.ps1`), and silent-capable Win32 Store installer (`windows/src/NetfixSetup.cs`).

### Build the Windows Store Package & Installer
```powershell
npm run build:windows
```
Or directly via PowerShell:
```powershell
powershell -ExecutionPolicy Bypass -File scripts/build-windows-store.ps1
```

### Build Outputs (`dist/windows-store/`)
- **`NetfixSetup-x64.exe`**: Standalone self-extracting Win32 installer ready for **Microsoft Partner Center (Win32 Store App)** submission and `winget`. Supports interactive GUI setup as well as silent installation (`NetfixSetup-x64.exe /S` or `/silent`).
- **`PackageLayout/Netfix.exe`**: Native Windows GUI & System Tray application (`Windows.FullTrustApplication`) with single-instance mutex, splash screen, automatic local server lifecycle management, and Edge WebView/App Mode window integration.
- **`PackageLayout/AppxManifest.xml` & `Assets/`**: Complete MSIX package layout (and `Netfix-1.0.0.0-x64.msix` when `makeappx.exe` from the Windows 10/11 SDK is installed).
- **Store Sandbox Compliance**: All mutable application data (`netfix.db`, `.netfix-master.key`, and runtime logs) are automatically stored under `%LOCALAPPDATA%\Netfix\data\` so the installation directory under `Program Files\WindowsApps` remains strictly read-only.

---

## 🔒 Local-Only Security & Credential Vault

Netfix is built with a strict **zero-secrets-in-repo** architecture:
- All optional hardware login credentials (`SNMP v2c/v3`, `SSH`, `HTTP API`, `UPnP`) are encrypted at rest using **AES-256-GCM** (`src/lib/crypto/vault.ts`) before being written to the local SQLite database (`%LOCALAPPDATA%\Netfix\data\netfix.db` on Windows or `/data/netfix.db` inside the persistent `netfix_data` Podman volume).
- The 256-bit master encryption key is generated outside the repository at **`%LOCALAPPDATA%\Netfix\`** and never exposed via any API.
- API endpoints (`/api/snapshot`, `/api/credentials`) **never** return plaintext secrets—only masked summaries (`CredentialSummary`).

---

## 🚀 Container Deployment (Podman) & Auto-Start on Reboot

### Provision or Update the Podman Container
From an elevated PowerShell prompt on your host machine (`Hub`):

```powershell
powershell -ExecutionPolicy Bypass -File scripts/provision-podman.ps1
```

### Automatic Startup on Windows Reboot
To ensure Netfix starts automatically every time the PC reboots, run:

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
