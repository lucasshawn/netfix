# Netfix Privacy Policy

**Effective Date:** December 17, 2026  
**Publisher:** Powerhouse PNW (powerhousepnw.com)

Netfix is designed with a **100% local-first** architecture. Your network diagnostics, device inventory, and optional hardware credentials remain on your own computer.

## 1. Data Collected & Processed Locally
When you run Netfix on Windows, the app reads local network diagnostics exclusively on your machine to render your real-time LAN topology and gateway health dashboard:
- Local IPv4/IPv6 interface addresses, default gateway routes, and ARP/neighbor tables.
- Local SSDP/UPnP/mDNS service descriptors and active local TCP/UDP socket telemetry.
- Optional router/switch credentials (`SNMP`, `SSH`, `HTTP`, `UPnP`) and an optional Google Gemini API key, if you choose to enter them.

All local data is stored exclusively on your device under `%LOCALAPPDATA%\Netfix\data\`. Sensitive credentials and API keys are encrypted at rest using **AES-256-GCM** with a machine-local key generated on your device.

## 2. Data Shared with Third Parties
- **No Telemetry or Analytics:** Powerhouse PNW does **not** collect, transmit, sell, or share any analytics, device lists, IP addresses, or usage telemetry to Powerhouse PNW servers or third-party trackers.
- **Optional Google Gemini AI Assistant:** Only if you explicitly provide your own Google Gemini API key and submit a question in the *Ask Netfix AI* prompt bar will Netfix send your question and current local network summary directly from your machine to Google's Gemini API (`generativelanguage.googleapis.com`) to generate an answer. Without an API key, the prompt bar operates entirely offline using local telemetry analysis.
- **Optional Public OUI Vendor Lookup:** Netfix may look up public IEEE MAC address vendor prefixes (the first 6 hex characters of a hardware MAC address) and cache the vendor name locally.

## 3. Data Retention & Deletion
Because all data is stored locally under `%LOCALAPPDATA%\Netfix\data\`, you have complete control over it. You can clear stored credentials or API keys inside the app at any time, or uninstall Netfix through Windows Settings to remove the application and its local package data.

## 4. Contact
For privacy questions or support, please visit [powerhousepnw.com](https://powerhousepnw.com) or open an issue at [github.com/lucasshawn/netfix](https://github.com/lucasshawn/netfix).
