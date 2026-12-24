# Round 3 demo script (about 14 minutes)

**0:00–2:00 Intro.** I am Anoop Mishra. PayGrid Tap turns any shared machine into a pay-per-use machine with a QR code and a cheap ESP32.

**2:00–4:00 Problem and solution.** Coin boxes and card readers are costly and need staff. Our flow: scan, pay, get OTP, relay ON for the paid time, auto cut-off, pro-rata refund.

**4:00–9:00 Live demo.**
1. Pick the washing machine and the 30 s plan. Show the QR (offline).
2. Pay, get the OTP. Enter a wrong OTP: rejected, relay stays locked.
3. Enter the right OTP: relay ON, countdown running.
4. Telemetry tab: power and current.
5. Stop early: refund and receipt.
6. Wokwi / Bridge tab: serial console shows `OTP`, `UNLOCK`, `RELAY_OFF`. Show Wokwi with `OTP:1234` then `UNLOCK:1234:15`.
7. Offline switch: unlock still works from the cached OTP, status QUEUED. Go online: queue syncs.
8. Admin dashboard and CSV export.

**9:00–14:00 Q&A.** Be ready to say honestly:
- Payment is a demo; a real build verifies payment through a gateway webhook before issuing the OTP.
- Hardware is simulated in Wokwi.
- Why the OTP is cached on the device: so the machine works through internet drops.
- How the refund is calculated: price × remaining seconds ÷ total seconds.
