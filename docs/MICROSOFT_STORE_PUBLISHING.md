# Publishing Netfix to the Microsoft Store (MSIX)

This guide walks through registering your app in **Microsoft Partner Center**, stamping your official Store Publisher identity into the MSIX package, and submitting **Netfix** for Microsoft Store certification.

---

## Step 1: Create Your Microsoft Partner Center Account & Reserve App Name

1. Go to **[Microsoft Partner Center — Windows & Xbox](https://partner.microsoft.com/dashboard/windowsoverview)** and sign in with your Microsoft account.
2. Complete developer registration (**Individual** or **Company**).
3. In Partner Center, open **Apps and games** → **+ New product** → **MSIX or PWA app**.
4. Reserve your app name (for example: `Netfix` or `Netfix Network Hub`).
5. Inside your new product, open **Product management → Product Identity** and note these three values:
   - **`Package/Identity/Name`** (e.g. `12345PowerhousePNW.Netfix`)
   - **`Package/Identity/Publisher`** (e.g. `CN=XXXXXXXX-XXXX-XXXX-XXXX-XXXXXXXXXXXX`)
   - **`Package/Properties/PublisherDisplayName`** (your verified developer/company display name)

---

## Step 2: Build Your Store-Signed-Ready `.msix` Package

Save your Partner Center identity into a local-only (gitignored) file `windows/store-identity.local.json` — OR pass the values directly on the command line:

### Option A: One-line PowerShell build
```powershell
powershell -ExecutionPolicy Bypass -File scripts/build-windows-store.ps1 `
  -IdentityName "YOUR_PARTNER_CENTER_NAME" `
  -Publisher "CN=YOUR_PARTNER_CENTER_PUBLISHER_GUID" `
  -PublisherDisplayName "Powerhouse PNW" `
  -DisplayName "YOUR_RESERVED_APP_NAME" `
  -Version "1.0.0.0"
```

### Option B: Persistent `windows/store-identity.local.json` (gitignored)
Create `windows/store-identity.local.json`:
```json
{
  "IdentityName": "YOUR_PARTNER_CENTER_NAME",
  "Publisher": "CN=YOUR_PARTNER_CENTER_PUBLISHER_GUID",
  "PublisherDisplayName": "Powerhouse PNW",
  "DisplayName": "YOUR_RESERVED_APP_NAME",
  "Version": "1.0.0.0"
}
```
Then simply run:
```powershell
npm run build:windows
```

This outputs your upload-ready package at:
- **`dist/windows-store/Netfix-1.0.0.0-x64.msix`**

> **Note on Code Signing:** You do **not** need to purchase a code-signing certificate for Microsoft Store MSIX uploads. Microsoft Store automatically signs your `.msix` package with Microsoft's trusted Store certificate during certification.

---

## Step 3: Complete Your Partner Center Submission

Click **Start your submission** inside Partner Center and fill out each section:

### 1. Pricing and availability
- Choose your markets, pricing (**Free**), and visibility (**Public**).

### 2. Properties
- **Category:** Utilities & tools → Networking (or Developer tools)
- **System requirements:** Windows 10 version 1809 (`17763`) or higher, `x64`.

### 3. Age ratings
- Complete the quick IARC questionnaire (Netfix has no user-generated public content, ads, or restricted media → typically **Everyone / 3+**).

### 4. Packages
- Drag and drop **`dist/windows-store/Netfix-1.0.0.0-x64.msix`** into the Packages drop zone.
- Partner Center will automatically validate the manifest (`x64`, `Windows.Desktop`, `10.0.17763.0`).

### 5. Store listings (English — United States)
- **Description:**
  > Netfix is a 100% local, real-time network topology, stream telemetry, and gateway bottleneck diagnostics hub for Windows.
  >
  > Automatically discover your entire LAN—from upstream ISP hop and main WAN gateway/router to cameras, Smart TVs, speakers, and PCs—with live per-device sparklines, bufferbloat scoring, and an interactive Gemini-powered network AI assistant.
  >
  > Key Features:
  > • Dynamic Parent → Child Network Hierarchy Tree discovered live on any Wi-Fi or Ethernet subnet
  > • Real-Time Gateway Bottleneck & Bufferbloat Score (WAN throughput, latency delta, NAT pressure)
  > • Deep Stream Inspector (Top Streams, East-West Local Node↔Node LAN traffic, and Outbound WAN sockets)
  > • Interactive Network AI Prompt Bar (supports latest Google Gemini models + built-in offline telemetry analyzer)
  > • Mobile Companion Access on your local Wi-Fi at http://netfix.local
  > • Local-only AES-256-GCM encrypted vault for optional SNMP/SSH/UPnP credentials and API keys
- **Screenshots:** Upload `docs/images/netfix-dashboard.png` (already anonymized).
- **Store Logos:** Upload PNGs from `windows/Assets/` (`LargeTile.png`, `Wide310x150Logo.png`, `Square150x150Logo.png`, `StoreLogo.png`).
- **Privacy Policy URL:**
  `https://github.com/lucasshawn/netfix/blob/main/PRIVACY.md`

### 6. Submission options — Notes for Certification (Required for `runFullTrust`)
Paste this into **Notes for certification**:
> Netfix is a local network diagnostics and topology discovery desktop application packaged with Desktop Bridge (`runFullTrust`). It executes standard local Windows network diagnostics (`arp -a`, `netstat -e`, `tracert`, `Get-NetTCPConnection`, and local UDP SSDP/mDNS discovery sockets) and runs a local localhost/LAN web UI (`127.0.0.1:3000` / `http://netfix.local`) with a system tray controller (`Netfix.exe`). All telemetry stays 100% local on the user's machine; optional Gemini AI requests are only sent when the user explicitly provides their own API key. No test credentials are required—launch Netfix and click "Open Netfix Dashboard" or wait for the dashboard window to open automatically.

---

## Step 4: Submit!
Click **Submit to the Store**. Certification typically completes within **24–48 hours**, after which Netfix will be live on the Microsoft Store and installable with one click on Windows 10 & Windows 11.
