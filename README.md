# PayGrid Tap — Scan. Pay. Use.

**Baloon National Hackathon 2.0 · Round 2 submission**
**Participant:** Anoop Mishra (individual)
**Theme:** Smartify the Physical World

> Round 1 idea name was *PayPlug*. The working prototype is named *PayGrid Tap*. It is the same idea.

## Links (fill these before submitting)

| Item | Link |
|---|---|
| GitHub repo | `TODO: https://github.com/<your-username>/paygrid-tap` |
| Hosted demo | `TODO: https://<your-username>.github.io/paygrid-tap/` |
| Wokwi project | `TODO: https://wokwi.com/projects/<id>` |
| Demo video | `TODO: video link` |

## Problem

Shared physical machines (washing machines, EV chargers, water dispensers, coworking sockets) need a human, a coin box or a card reader to charge for use. That is expensive to install and breaks when the network is down.

## Solution

A user scans a QR code on the machine, picks a time plan and pays. A one-time code (OTP) is generated and sent to a small ESP32 controller. The controller switches a relay ON for the paid time only and cuts power automatically when the time ends. If the user stops early, a pro-rata refund is calculated. The controller keeps working if the internet drops, because the OTP is cached on the device and commands are queued and synced later (fail-safe).

## What the prototype does (working core features)

1. Machine and plan selection with a **QR code generated offline** (encodes a demo UPI deep link).
2. Payment step produces a 4-digit OTP. A wrong OTP is rejected and the relay stays locked.
3. Correct OTP turns the relay ON with a countdown. Power cuts off automatically at the end.
4. Stop early gives a **pro-rata refund** and a receipt.
5. Live telemetry chart (power W and current A).
6. Admin dashboard and ledger with CSV export.
7. **Virtual ESP32 serial console** in the browser, with the same command protocol as the firmware: `OTP:<4 digits>`, `UNLOCK:<otp>:<seconds>`, `RELAY_OFF`.
8. Offline fail-safe: unlock works with the cached OTP while offline, commands are QUEUED, and they sync when back online.
9. Optional Node.js bridge (`bridge-server.js`) that receives the app's commands over HTTP.
10. Voice commands (browser Web Speech API): say *demo*, *stop*, *refund* or *export CSV*.

## Architecture

```
Browser app (index.html + app.js)
   │  OTP / UNLOCK / RELAY_OFF commands
   ├─► firmware-twin.js (in-browser emulation of the ESP32 command logic)
   └─► HTTP webhook ─► bridge-server.js (Node) ─► firmware-twin.js ─► bridge-events.jsonl
                                      (or forward to the real ESP32 serial / Wokwi)

sketch.ino + diagram.json + libraries.txt = ESP32 firmware and wiring for Wokwi
(relay GPIO26, LED GPIO2, SSD1306 OLED)
```

## Files (all in one flat folder)

| File | Purpose |
|---|---|
| `index.html`, `app.js`, `styles.css` | The web app (vanilla JS, no build step) |
| `qr.js` | Offline QR generator (see THIRD_PARTY_NOTICES.md) |
| `firmware-twin.js` | JavaScript twin of the firmware command logic |
| `bridge-server.js` | Optional zero-dependency Node HTTP bridge |
| `sketch.ino`, `diagram.json`, `libraries.txt` | Wokwi ESP32 project files |
| `LICENSE-qrcode-terminal.txt` | License text of the QR library |
| `THIRD_PARTY_NOTICES.md` | Attribution and disclosure |
| `DEMO_SCRIPT.md` | Script for the Round 3 live demo |

## How to run

**Web app (no install, no internet needed):** open `index.html` in a browser, or host the folder on any static host (GitHub Pages works).

**With the bridge (optional, needs Node 18+):**
```
node bridge-server.js
```
Then in the app open the *Wokwi / Bridge* tab, paste `http://localhost:8787/relay` as the webhook URL and run a session. The ledger will show **DELIVERED**. Events are written to `bridge-events.jsonl`.

**Wokwi:**
1. Create a new ESP32 project on wokwi.com.
2. Replace the contents of `sketch.ino`, `diagram.json` and `libraries.txt` with the files in this folder.
3. Start the simulation. In the serial monitor type `OTP:1234`, press Enter, then `UNLOCK:1234:15`. The relay turns ON for 15 seconds. `RELAY_OFF` cuts it early. A wrong OTP replies `OTP_REJECTED`.

## What was tested

Automated browser test (headless Chromium, mobile 390×844 and desktop 1280×800), 30 of 30 checks passed. It covers: no sideways scrolling, the QR decoding back to the exact payment link, wrong OTP rejected, correct OTP unlocks, auto cut-off, pro-rata refund (checked numerically), reload mid-session marked INTERRUPTED, cached OTP surviving a reload, offline unlock with queue, queue syncing after reconnect, bridge delivery, and no console errors.

## Honest limits (simulated / not implemented)

- **Payment is a demo.** The QR carries a demo UPI link (`paygrid@demo`). No real money moves and there is no Razorpay/UPI gateway or server-side payment verification. A real version needs a payment gateway webhook before an OTP is issued.
- **The session token is not a cryptographic signature.** It is labelled "Session Token (demo)".
- **Hardware is simulated.** The firmware is written for ESP32 and meant for Wokwi. It has not been run on physical hardware by me. The in-browser console is an emulation of the command protocol, not the real firmware.
- **No MQTT.** The topic field is only metadata. Transport is HTTP via the bridge.
- **Telemetry is simulated data**, not from a real sensor.
- Voice commands depend on browser support for the Web Speech API.

## Disclosures

- Open-source components: see `THIRD_PARTY_NOTICES.md`.
- Written by Anoop Mishra for this hackathon. AI assistance (Claude by Anthropic) was used for code review, bug fixes and documentation. The participant can explain the implementation.
