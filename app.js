// PayGrid Tap v5 (Round 2 final) — QR checkout + OTP unlock + timed relay + pro-rata refund + telemetry + fail-safe queue + HTTP bridge
// All payments, telemetry and hardware are SIMULATED (see README).

const STORAGE_KEY = "paygrid_tap_ledger_v4";
const QUEUE_KEY = "paygrid_tap_offline_queue_v4";
const OTP_CACHE_KEY = "paygrid_tap_otp_cache_v4";

const DEVICES = [
  { id: "EV-01", name: "EV Fast Charger #1", location: "Hostel Parking", kw: 3.3, online: true },
  { id: "WM-02", name: "Shared Washing Machine", location: "Floor 2 Utility", kw: 0.5, online: true },
  { id: "AC-03", name: "Study Pod AC Unit", location: "Co-Working Zone", kw: 1.5, online: true },
  { id: "RO-04", name: "Smart Water Dispenser", location: "Ground Lobby", kw: 0.2, online: true }
];

const PLANS = [
  { id: "P1", label: "Quick Demo (15 sec)", seconds: 15, amount: 10 },
  { id: "P2", label: "Standard (30 sec)", seconds: 30, amount: 20 },
  { id: "P3", label: "Extended (60 sec)", seconds: 60, amount: 35 }
];

let selectedDevice = DEVICES[0];
let selectedPlan = PLANS[0];
let pendingAuth = null;
let activeSession = null;
let timerInterval = null;
let ledger = loadJson(STORAGE_KEY, []);
let offlineQueue = loadJson(QUEUE_KEY, []);
// A page reload during a session leaves an ACTIVE row behind: mark it honestly.
ledger = ledger.map(r => r.status === "ACTIVE" ? { ...r, status: "INTERRUPTED", remainingSeconds: 0 } : r);
const twins = {};
let voiceAlertsEnabled = true;
const telLabels = [];
const telPowerData = [];
const telCurrentData = [];

// DOM refs
const autoDemoBtn = document.getElementById("autoDemoBtn");
const netBadge = document.getElementById("netBadge");
const deviceGrid = document.getElementById("deviceGrid");
const tariffRow = document.getElementById("tariffRow");
const selectedDeviceName = document.getElementById("selectedDeviceName");
const selectedPlanLabel = document.getElementById("selectedPlanLabel");
const selectedAmount = document.getElementById("selectedAmount");
const upiStringPreview = document.getElementById("upiStringPreview");
const payBtn = document.getElementById("payBtn");
const issuedOtpDisplay = document.getElementById("issuedOtpDisplay");
const signedTokenDisplay = document.getElementById("signedTokenDisplay");
const otpInput = document.getElementById("otpInput");
const verifyOtpBtn = document.getElementById("verifyOtpBtn");
const otpStatusNote = document.getElementById("otpStatusNote");

const statusDot = document.getElementById("statusDot");
const relayStatusText = document.getElementById("relayStatusText");
const timerDisplay = document.getElementById("timerDisplay");
const progressBar = document.getElementById("progressBar");
const activeTxnId = document.getElementById("activeTxnId");
const activeBalance = document.getElementById("activeBalance");
const stopBtn = document.getElementById("stopBtn");
const powerCutBtn = document.getElementById("powerCutBtn");
const receiptBtn = document.getElementById("receiptBtn");

const telVoltage = document.getElementById("telVoltage");
const telCurrent = document.getElementById("telCurrent");
const telPower = document.getElementById("telPower");
const telBalance = document.getElementById("telBalance");
const telemetryStateBadge = document.getElementById("telemetryStateBadge");

const ledgerBody = document.getElementById("ledgerBody");
const kpiRevenue = document.getElementById("kpiRevenue");
const kpiTxns = document.getElementById("kpiTxns");
const kpiRefunds = document.getElementById("kpiRefunds");
const adminDeviceGrid = document.getElementById("adminDeviceGrid");
const syncQueueBtn = document.getElementById("syncQueueBtn");
const exportCsvBtn = document.getElementById("exportCsvBtn");
const clearLedgerBtn = document.getElementById("clearLedgerBtn");

const webhookUrlInput = document.getElementById("webhookUrlInput");
const mqttTopicInput = document.getElementById("mqttTopicInput");
const testRelayOnBtn = document.getElementById("testRelayOnBtn");
const testRelayOffBtn = document.getElementById("testRelayOffBtn");
const bridgeLog = document.getElementById("bridgeLog");
const serialLog = document.getElementById("serialLog");

const receiptModal = document.getElementById("receiptModal");
const receiptContent = document.getElementById("receiptContent");
const closeModalBtn = document.getElementById("closeModalBtn");
const printReceiptBtn = document.getElementById("printReceiptBtn");
const voiceAssistBtn = document.getElementById("voiceAssistBtn");
const voiceToggleBtn = document.getElementById("voiceToggleBtn");
const voiceBanner = document.getElementById("voiceBanner");

document.querySelectorAll(".tab-btn").forEach(btn => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".tab-btn").forEach(b => b.classList.remove("active"));
    document.querySelectorAll(".tab-panel").forEach(p => p.classList.remove("active"));
    btn.classList.add("active");
    document.getElementById(btn.dataset.tab).classList.add("active");
    if (btn.dataset.tab === "telemetryTab") setTimeout(drawTelemetryChart, 0);
  });
});

function loadJson(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
}
function saveJson(key, val) { localStorage.setItem(key, JSON.stringify(val)); }

function updateNetworkBadge() {
  const online = navigator.onLine;
  netBadge.textContent = `${online ? "ONLINE" : "OFFLINE (FAIL-SAFE)"} • Queue: ${offlineQueue.length}`;
  netBadge.className = "net-pill " + (online ? "online" : "offline");
}

function setVoiceBanner(msg) { if (voiceBanner) voiceBanner.textContent = msg; }
function speak(text) {
  if (!voiceAlertsEnabled || !("speechSynthesis" in window)) return;
  try {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "en-IN";
    window.speechSynthesis.speak(u);
  } catch {}
}

function generateTxnId() { return `PGT-${Date.now().toString().slice(-5)}-${Math.floor(1000 + Math.random() * 9000)}`; }
function generateOtp() { return String(Math.floor(1000 + Math.random() * 9000)); }
function generateSignedToken(txnId, otp) {
  return "TOK-" + btoa(`${txnId}:${otp}:PAYGRID`).replace(/=/g, "").slice(0, 12).toUpperCase();
}
function formatTime(sec) {
  return `${String(Math.floor(sec / 60)).padStart(2, "0")}:${String(sec % 60).padStart(2, "0")}`;
}

function renderQRCode() {
  const upiUri = `upi://pay?pa=paygrid@demo&pn=PayGridTap&tr=${selectedDevice.id}&am=${selectedPlan.amount}&cu=INR&tn=${encodeURIComponent(selectedDevice.name)}`;
  upiStringPreview.textContent = upiUri;
  const el = document.getElementById("qrcode");
  el.innerHTML = "";
  if (window.PGQR) {
    const cv = document.createElement("canvas");
    cv.setAttribute("role", "img");
    cv.setAttribute("aria-label", `Demo UPI QR for ${selectedDevice.name}, Rs ${selectedPlan.amount}`);
    el.appendChild(cv);
    try { window.PGQR.draw(cv, upiUri, 156); } catch { el.textContent = "QR error"; }
  } else {
    el.textContent = "QR unavailable";
  }
}

function renderDevices() {
  deviceGrid.innerHTML = "";
  DEVICES.forEach(dev => {
    const el = document.createElement("div");
    el.className = "device-card" + (selectedDevice.id === dev.id ? " active" : "");
    el.innerHTML = `<div class="device-title">${dev.name}</div><div class="device-meta">${dev.id} • ${dev.location} • ${dev.kw} kW</div>`;
    el.addEventListener("click", () => {
      if (activeSession || pendingAuth) return;
      selectedDevice = dev;
      mqttTopicInput.value = `paygrid/tap/esp32/${dev.id}`;
      renderDevices(); updateSummary();
    });
    deviceGrid.appendChild(el);
  });
}

function renderAdminDevices() {
  adminDeviceGrid.innerHTML = "";
  DEVICES.forEach(dev => {
    const isRunning = activeSession && activeSession.deviceId === dev.id;
    const el = document.createElement("div");
    el.className = "status-tile";
    el.innerHTML = `
      <div class="top"><span>${dev.id}</span><span class="badge ${isRunning ? "active" : "completed"}">${isRunning ? "IN USE" : "ONLINE"}</span></div>
      <div class="device-meta">${dev.name} • ${dev.kw} kW</div>
    `;
    adminDeviceGrid.appendChild(el);
  });
}

function renderPlans() {
  tariffRow.innerHTML = "";
  PLANS.forEach(plan => {
    const btn = document.createElement("button");
    btn.className = "tariff-btn" + (selectedPlan.id === plan.id ? " active" : "");
    btn.textContent = `${plan.label} — ₹${plan.amount}`;
    btn.addEventListener("click", () => {
      if (activeSession || pendingAuth) return;
      selectedPlan = plan;
      renderPlans(); updateSummary();
    });
    tariffRow.appendChild(btn);
  });
}

function updateSummary() {
  selectedDeviceName.textContent = selectedDevice.name;
  selectedPlanLabel.textContent = selectedPlan.label;
  selectedAmount.textContent = `₹${selectedPlan.amount}`;
  renderQRCode();
}

// Virtual ESP32 serial console: same command protocol as sketch.ino (emulation, not the real firmware)
function appendSerial(text) {
  if (!serialLog) return;
  if (serialLog.textContent.startsWith("Waiting")) serialLog.textContent = "";
  const lines = (serialLog.textContent + text + "\n").split("\n");
  serialLog.textContent = lines.slice(-80).join("\n");
  serialLog.scrollTop = serialLog.scrollHeight;
}
function runTwin(deviceId, command) {
  if (!window.PGTwin) return;
  const twin = twins[deviceId] || (twins[deviceId] = window.PGTwin.create());
  appendSerial(`[${deviceId}] > ${command}\n[${deviceId}] < ${JSON.stringify(twin.handle(command))}`);
}

// Fail-Safe Queue: stores payloads locally if offline or webhook fails.
// Returns "DELIVERED" (webhook accepted), "QUEUED" (kept for later) or "LOCAL" (no webhook configured: local demo only).
async function dispatchToEsp32(command, meta = {}) {
  const payload = {
    command,
    topic: mqttTopicInput.value.trim(),
    deviceId: selectedDevice.id,
    timestamp: new Date().toISOString(),
    ...meta
  };
  const url = webhookUrlInput.value.trim();
  runTwin(payload.deviceId, command);

  if (!navigator.onLine) {
    offlineQueue.push(payload);
    saveJson(QUEUE_KEY, offlineQueue);
    updateNetworkBadge();
    bridgeLog.textContent = `Offline Fail-Safe: Queued ${command} (${offlineQueue.length} pending sync).`;
    return "QUEUED";
  }

  if (url) {
    try {
      const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      bridgeLog.textContent = `Webhook accepted: ${command} → ${url}`;
      return "DELIVERED";
    } catch {
      offlineQueue.push(payload);
      saveJson(QUEUE_KEY, offlineQueue);
      updateNetworkBadge();
      bridgeLog.textContent = `Webhook unreachable; queued in Fail-Safe buffer (${command}).`;
      return "QUEUED";
    }
  }
  bridgeLog.textContent = `No webhook set: ${command} handled by the local virtual ESP32 only (nothing sent over the network).`;
  return "LOCAL";
}

function markDelivery(txnId, delivery) {
  const row = ledger.find(r => r.txnId === txnId);
  if (!row) return;
  row.delivery = delivery;
  row.synced = delivery !== "QUEUED";
  saveJson(STORAGE_KEY, ledger);
  renderLedger();
}

async function syncOfflineQueue() {
  if (offlineQueue.length === 0) {
    bridgeLog.textContent = "Offline queue is empty.";
    return;
  }
  const url = webhookUrlInput.value.trim();
  if (!url) {
    bridgeLog.textContent = "Queue retained. Add a working HTTP webhook URL to deliver queued events; no server sync has occurred.";
    return;
  }
  const pending = [...offlineQueue];
  const delivered = [];
  for (const payload of pending) {
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      delivered.push(payload);
    } catch (error) {
      bridgeLog.textContent = `Sync stopped: ${delivered.length} delivered; ${pending.length - delivered.length} still queued. Check webhook and retry.`;
      break;
    }
  }
  if (delivered.length) {
    const deliveredKeys = new Set(delivered.map(p => `${p.timestamp}|${p.command}|${p.txnId || ""}`));
    offlineQueue = offlineQueue.filter(p => !deliveredKeys.has(`${p.timestamp}|${p.command}|${p.txnId || ""}`));
    const deliveredTxnIds = new Set(delivered.map(p => p.txnId).filter(Boolean));
    ledger = ledger.map(r => deliveredTxnIds.has(r.txnId) ? { ...r, synced: true, delivery: "DELIVERED" } : r);
    saveJson(QUEUE_KEY, offlineQueue);
    saveJson(STORAGE_KEY, ledger);
  }
  updateNetworkBadge();
  renderLedger();
  if (offlineQueue.length === 0) {
    bridgeLog.textContent = `Webhook confirmed delivery of ${delivered.length} queued events.`;
    speak(`Synced ${delivered.length} offline events.`);
  } else if (delivered.length) {
    bridgeLog.textContent = `${delivered.length} delivered; ${offlineQueue.length} remain queued.`;
  }
}

function confirmTestPayment() {
  if (activeSession) return;
  const txnId = generateTxnId();
  const otp = generateOtp();
  const token = generateSignedToken(txnId, otp);

  pendingAuth = { txnId, otp, token, device: selectedDevice, plan: selectedPlan };
  saveJson(OTP_CACHE_KEY, pendingAuth); // Cached OTP for offline unlock

  issuedOtpDisplay.textContent = otp;
  signedTokenDisplay.textContent = token;
  otpInput.value = otp;
  verifyOtpBtn.disabled = false;
  payBtn.disabled = true;
  otpStatusNote.textContent = `Payment confirmed (${txnId}). OTP cached offline; click 'Unlock Relay'.`;
  dispatchToEsp32(`OTP:${otp}`, { txnId });
  speak(`Payment confirmed. OTP ${otp.split("").join(" ")}.`);
}

function unlockWithOtp() {
  const auth = pendingAuth || loadJson(OTP_CACHE_KEY, null);
  if (!auth) return;
  if (otpInput.value.trim() !== auth.otp) {
    otpStatusNote.textContent = "Invalid OTP! Relay remains locked.";
    return;
  }

  pendingAuth = null;
  localStorage.removeItem(OTP_CACHE_KEY);
  verifyOtpBtn.disabled = true;

  const isQueued = !navigator.onLine;
  activeSession = {
    txnId: auth.txnId,
    timestamp: new Date().toLocaleString("en-IN"),
    deviceId: auth.device.id,
    deviceName: auth.device.name,
    kw: auth.device.kw,
    planLabel: auth.plan.label,
    totalSeconds: auth.plan.seconds,
    remainingSeconds: auth.plan.seconds,
    paid: auth.plan.amount,
    refund: 0,
    token: auth.token,
    synced: true,
    delivery: "PENDING",
    status: "ACTIVE"
  };

  ledger.unshift({ ...activeSession });
  saveJson(STORAGE_KEY, ledger);
  renderLedger();
  renderAdminDevices();

  statusDot.classList.remove("off"); statusDot.classList.add("on");
  relayStatusText.textContent = `ACTIVE — ${auth.device.id} Relay ON`;
  telemetryStateBadge.textContent = "RELAY ON";
  activeTxnId.textContent = auth.txnId;
  stopBtn.disabled = false;
  powerCutBtn.disabled = false;
  otpStatusNote.textContent = `Unlocked via ${isQueued ? "Cached Offline OTP" : "OTP"} (${auth.token}).`;

  dispatchToEsp32(`UNLOCK:${auth.otp}:${auth.plan.seconds}`, { txnId: auth.txnId, token: auth.token, seconds: auth.plan.seconds })
    .then(d => markDelivery(auth.txnId, d));
  telLabels.length = 0; telPowerData.length = 0; telCurrentData.length = 0;
  speak(`${auth.device.name} unlocked.`);

  updateTimerAndTelemetry();
  timerInterval = setInterval(() => {
    activeSession.remainingSeconds -= 1;
    updateTimerAndTelemetry();
    if (activeSession.remainingSeconds <= 0) finishSession("COMPLETED");
  }, 1000);
}

// 1-Click Auto Demo for Judges
function runOneClickAutoDemo() {
  if (activeSession) return;
  pendingAuth = null; localStorage.removeItem(OTP_CACHE_KEY);
  selectedDevice = DEVICES[0];
  selectedPlan = PLANS[0]; // 15 sec demo
  renderDevices(); renderPlans(); updateSummary();
  confirmTestPayment();
  setTimeout(() => {
    unlockWithOtp();
    setVoiceBanner("⚡ 1-Click Auto Demo Running: Payment confirmed, OTP verified, Relay ON, Telemetry live!");
  }, 350);
}

// Lightweight canvas chart (no external library): power (W, left axis) and current (A, right axis)
function drawTelemetryChart() {
  const cv = document.getElementById("telemetryChart");
  if (!cv) return;
  const wrap = cv.parentElement;
  const w = Math.max(280, Math.floor(wrap.clientWidth - 26));
  const h = 240, dpr = window.devicePixelRatio || 1;
  cv.width = w * dpr; cv.height = h * dpr; cv.style.width = w + "px"; cv.style.height = h + "px";
  const c = cv.getContext("2d");
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.clearRect(0, 0, w, h);
  c.font = "12px -apple-system, Segoe UI, Roboto, Arial, sans-serif";
  const L = 52, R = 52, T = 30, B = 26, pw = w - L - R, ph = h - T - B;
  c.fillStyle = "#1d4ed8"; c.fillRect(L, 10, 14, 4); c.fillStyle = "#172033"; c.textAlign = "left"; c.fillText("Power (W)", L + 20, 16);
  c.fillStyle = "#15803d"; c.fillRect(L + 110, 10, 14, 4); c.fillStyle = "#172033"; c.fillText("Current (A)", L + 130, 16);
  const n = telPowerData.length;
  if (n < 2) {
    c.fillStyle = "#5d6a82"; c.textAlign = "center";
    c.fillText("Start a session (1-Click Auto Demo) to see live telemetry", w / 2, T + ph / 2);
    return;
  }
  const amps = telCurrentData.map(v => v / 100);
  const pMax = Math.max(100, Math.ceil(Math.max(...telPowerData) * 1.15 / 100) * 100);
  const aMax = Math.max(1, Math.ceil(Math.max(...amps) * 1.15));
  c.strokeStyle = "#e5e9f2"; c.lineWidth = 1; c.fillStyle = "#5d6a82";
  for (let i = 0; i <= 4; i++) {
    const y = T + ph - (ph * i) / 4;
    c.beginPath(); c.moveTo(L, y); c.lineTo(L + pw, y); c.stroke();
    c.textAlign = "right"; c.fillText(String(Math.round((pMax * i) / 4)), L - 6, y + 4);
    c.textAlign = "left"; c.fillText(((aMax * i) / 4).toFixed(1), L + pw + 6, y + 4);
  }
  const line = (data, max, color) => {
    c.strokeStyle = color; c.lineWidth = 2; c.beginPath();
    data.forEach((v, i) => { const x = L + (pw * i) / (n - 1), y = T + ph - (ph * v) / max; i ? c.lineTo(x, y) : c.moveTo(x, y); });
    c.stroke();
  };
  line(telPowerData, pMax, "#1d4ed8");
  line(amps, aMax, "#15803d");
  c.fillStyle = "#5d6a82"; c.textAlign = "left"; c.fillText(telLabels[0], L, h - 8);
  c.textAlign = "right"; c.fillText(telLabels[n - 1], L + pw, h - 8);
}

function updateTimerAndTelemetry() {
  if (!activeSession) {
    timerDisplay.textContent = "00:00"; progressBar.style.width = "0%";
    activeBalance.textContent = "₹0.00";
    telVoltage.textContent = "0.0 V"; telCurrent.textContent = "0.00 A";
    telPower.textContent = "0 W"; telBalance.textContent = "₹0.00";
    return;
  }
  const elapsed = activeSession.totalSeconds - activeSession.remainingSeconds;
  const pct = Math.min(100, (elapsed / activeSession.totalSeconds) * 100);
  const remBal = (activeSession.remainingSeconds / activeSession.totalSeconds) * activeSession.paid;
  const voltage = 228 + (Math.random() * 6 - 3);
  const power = Math.max(0, activeSession.kw * 1000 + (Math.random() * 80 - 40));
  const current = power / voltage;

  timerDisplay.textContent = formatTime(Math.max(0, activeSession.remainingSeconds));
  progressBar.style.width = `${pct}%`;
  activeBalance.textContent = `₹${Math.max(0, remBal).toFixed(2)}`;
  telVoltage.textContent = `${voltage.toFixed(1)} V`;
  telCurrent.textContent = `${current.toFixed(2)} A`;
  telPower.textContent = `${power.toFixed(0)} W`;
  telBalance.textContent = `₹${Math.max(0, remBal).toFixed(2)}`;

  telLabels.push(new Date().toLocaleTimeString("en-IN", { hour12: false }));
  telPowerData.push(Number(power.toFixed(0)));
  telCurrentData.push(Number((current * 100).toFixed(0)));
  if (telLabels.length > 20) { telLabels.shift(); telPowerData.shift(); telCurrentData.shift(); }
  drawTelemetryChart();
}

function finishSession(reason) {
  if (!activeSession) return;
  clearInterval(timerInterval); timerInterval = null;

  let refund = 0;
  if ((reason === "REFUNDED" || reason === "POWER_CUT") && activeSession.remainingSeconds > 0) {
    refund = Number(((activeSession.remainingSeconds / activeSession.totalSeconds) * activeSession.paid).toFixed(2));
  }

  const idx = ledger.findIndex(r => r.txnId === activeSession.txnId);
  if (idx !== -1) {
    ledger[idx].refund = refund;
    ledger[idx].status = reason;
    ledger[idx].remainingSeconds = 0;
  }
  saveJson(STORAGE_KEY, ledger);

  const finished = idx !== -1 ? ledger[idx] : activeSession;
  dispatchToEsp32("RELAY_OFF", { txnId: activeSession.txnId, reason, refund });
  activeSession = null;

  statusDot.classList.remove("on"); statusDot.classList.add("off");
  telemetryStateBadge.textContent = "RELAY OFF";
  relayStatusText.textContent = reason === "COMPLETED"
    ? "AUTO-CUTOFF — Session Completed"
    : reason === "POWER_CUT" ? `POWER CUT — Auto-Refund ₹${refund.toFixed(2)}`
      : `STOPPED EARLY — Auto-Refund ₹${refund.toFixed(2)}`;

  stopBtn.disabled = true; powerCutBtn.disabled = true; payBtn.disabled = false;
  issuedOtpDisplay.textContent = "----"; signedTokenDisplay.textContent = "Not issued"; otpInput.value = "";
  receiptBtn.disabled = ledger.length === 0;
  updateTimerAndTelemetry();

  speak(reason === "COMPLETED" ? "Auto cut off complete." : `Refund of ${refund.toFixed(0)} rupees issued.`);
  renderLedger(); renderAdminDevices(); showReceipt(finished);
}

function deliveryBadge(item) {
  const d = item.delivery || (item.synced === false ? "QUEUED" : "LOCAL");
  const cls = d === "DELIVERED" ? "completed" : d === "QUEUED" ? "refunded" : "active";
  const label = d === "LOCAL" ? "LOCAL DEMO" : d === "PENDING" ? "SENDING…" : d;
  return `<span class="badge ${cls}">${label}</span>`;
}

function renderLedger() {
  ledgerBody.innerHTML = "";
  let totalNet = 0, totalRefund = 0;
  ledger.forEach(item => {
    const net = item.paid - item.refund;
    totalNet += net; totalRefund += item.refund;
    const badgeClass = item.status === "COMPLETED" ? "completed" : item.status === "ACTIVE" ? "active" : "refunded";
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td><strong>${item.txnId}</strong></td><td>${item.timestamp}</td><td>${item.deviceName}</td>
      <td>${item.planLabel}</td><td>${item.paid.toFixed(2)}</td><td>${item.refund.toFixed(2)}</td>
      <td><strong>${net.toFixed(2)}</strong></td>
      <td>${deliveryBadge(item)}</td>
      <td><span class="badge ${badgeClass}">${item.status}</span></td>
    `;
    ledgerBody.appendChild(tr);
  });
  if (ledger.length === 0) {
    ledgerBody.innerHTML = `<tr><td colspan="9" style="text-align:center;color:#64748b;">No transactions yet. Click ⚡ 1-Click Auto Demo above.</td></tr>`;
  }
  kpiRevenue.textContent = `₹${totalNet.toFixed(2)}`;
  kpiTxns.textContent = String(ledger.length);
  kpiRefunds.textContent = `₹${totalRefund.toFixed(2)}`;
  receiptBtn.disabled = ledger.length === 0;
}

function showReceipt(item) {
  const net = item.paid - item.refund;
  receiptContent.innerHTML = `
    <div class="receipt-row"><span>Transaction ID</span><strong>${item.txnId}</strong></div>
    <div class="receipt-row"><span>Device</span><strong>${item.deviceName}</strong></div>
    <div class="receipt-row"><span>Plan</span><strong>${item.planLabel}</strong></div>
    <hr class="divider" />
    <div class="receipt-row"><span>Paid</span><strong>₹${item.paid.toFixed(2)}</strong></div>
    <div class="receipt-row"><span>Auto-Refund</span><strong>₹${item.refund.toFixed(2)}</strong></div>
    <div class="receipt-row"><span>Net Settled</span><strong>₹${net.toFixed(2)}</strong></div>
    <div class="receipt-row"><span>Status</span><strong>${item.status}</strong></div>
  `;
  receiptModal.classList.remove("hidden");
}

function exportCSV() {
  if (ledger.length === 0) return;
  const headers = ["TxnID", "Timestamp", "Device", "Plan", "Paid_INR", "Refund_INR", "Net_INR", "Delivery", "Status"];
  const rows = ledger.map(r => [r.txnId, `"${r.timestamp}"`, `"${r.deviceName}"`, `"${r.planLabel}"`, r.paid.toFixed(2), r.refund.toFixed(2), (r.paid - r.refund).toFixed(2), r.delivery || "LOCAL", r.status].join(","));
  const blob = new Blob([[headers.join(","), ...rows].join("\n")], { type: "text/csv;charset=utf-8;" });
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "PayGrid_Tap_Transactions.csv"; a.click();
}

function handleVoiceCommand(transcript) {
  const cmd = transcript.toLowerCase().trim();
  setVoiceBanner(`Heard: "${transcript}"`);
  if (cmd.includes("stop") || cmd.includes("refund")) { if (activeSession) finishSession("REFUNDED"); return; }
  if (cmd.includes("export") || cmd.includes("csv")) { exportCSV(); return; }
  if (cmd.includes("demo")) { runOneClickAutoDemo(); }
}

function setupVoiceRecognition() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) { voiceAssistBtn.disabled = true; return; }
  const rec = new SR(); rec.lang = "en-IN";
  voiceAssistBtn.addEventListener("click", () => { try { voiceAssistBtn.classList.add("listening"); voiceAssistBtn.textContent = "🎙️ Listening..."; rec.start(); } catch {} });
  rec.onresult = e => handleVoiceCommand(e.results[0][0].transcript);
  rec.onend = () => { voiceAssistBtn.classList.remove("listening"); voiceAssistBtn.textContent = "🎙️ Voice Command"; };
}

window.addEventListener("online", () => { updateNetworkBadge(); syncOfflineQueue(); });
window.addEventListener("offline", updateNetworkBadge);
window.addEventListener("resize", drawTelemetryChart);

autoDemoBtn.addEventListener("click", runOneClickAutoDemo);
voiceToggleBtn.addEventListener("click", () => {
  voiceAlertsEnabled = !voiceAlertsEnabled;
  voiceToggleBtn.textContent = voiceAlertsEnabled ? "🔊 Voice Alert: ON" : "🔇 Voice Alert: OFF";
});
payBtn.addEventListener("click", confirmTestPayment);
verifyOtpBtn.addEventListener("click", unlockWithOtp);
stopBtn.addEventListener("click", () => finishSession("REFUNDED"));
powerCutBtn.addEventListener("click", () => finishSession("POWER_CUT"));
receiptBtn.addEventListener("click", () => { if (ledger.length > 0) showReceipt(ledger[0]); });
syncQueueBtn.addEventListener("click", syncOfflineQueue);
exportCsvBtn.addEventListener("click", exportCSV);
clearLedgerBtn.addEventListener("click", () => { if (activeSession) return; ledger = []; saveJson(STORAGE_KEY, ledger); renderLedger(); });
closeModalBtn.addEventListener("click", () => receiptModal.classList.add("hidden"));
printReceiptBtn.addEventListener("click", () => window.print());
testRelayOnBtn.addEventListener("click", async () => { await dispatchToEsp32("OTP:1234", { test: true }); await dispatchToEsp32("UNLOCK:1234:10", { test: true }); });
testRelayOffBtn.addEventListener("click", () => dispatchToEsp32("RELAY_OFF", { test: true }));

function restorePendingAuth() {
  const auth = loadJson(OTP_CACHE_KEY, null);
  if (!auth || !auth.device || !auth.plan) return;
  selectedDevice = DEVICES.find(d => d.id === auth.device.id) || selectedDevice;
  selectedPlan = PLANS.find(p => p.id === auth.plan.id) || selectedPlan;
  pendingAuth = auth;
  issuedOtpDisplay.textContent = auth.otp;
  signedTokenDisplay.textContent = auth.token;
  verifyOtpBtn.disabled = false;
  payBtn.disabled = true;
  otpStatusNote.textContent = `Paid session restored (${auth.txnId}). OTP was cached on the device: enter it and press 'Unlock Relay'.`;
  runTwin(auth.device.id, `OTP:${auth.otp}`);
}

updateNetworkBadge();
renderDevices(); renderPlans(); updateSummary(); renderLedger(); renderAdminDevices(); restorePendingAuth(); renderDevices(); renderPlans(); updateSummary(); drawTelemetryChart(); setupVoiceRecognition();
