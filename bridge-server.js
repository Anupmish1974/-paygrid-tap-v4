// PayGrid Tap - optional HTTP bridge (zero dependencies, Node 18+).
// Run:  node bridge-server.js     then paste  http://localhost:8787/relay  into the app's "Wokwi / Bridge" tab.
// It receives the app's JSON commands, runs them through the same protocol as the ESP32 firmware
// (firmware-twin.js), appends every event to bridge-events.jsonl and returns the device status.
// To drive the real Wokwi/ESP32 serial port instead, forward `payload.command` to the serial line here.
const http = require("http");
const fs = require("fs");
const path = require("path");
const { create } = require("./firmware-twin.js");

const PORT = Number(process.env.PORT) || 8787;
const LOG = path.join(__dirname, "bridge-events.jsonl");
const devices = {};

function send(res, code, obj) {
  res.writeHead(code, {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type"
  });
  res.end(JSON.stringify(obj));
}

const server = http.createServer((req, res) => {
  if (req.method === "OPTIONS") return send(res, 204, {});
  if (req.method === "GET" && req.url === "/health") return send(res, 200, { ok: true, service: "paygrid-tap-bridge" });
  if (req.method === "GET" && req.url === "/state") {
    const out = {};
    for (const id of Object.keys(devices)) out[id] = devices[id].state();
    return send(res, 200, out);
  }
  if (req.method === "POST" && req.url === "/relay") {
    let body = "";
    req.on("data", (c) => { body += c; if (body.length > 10000) req.destroy(); });
    req.on("end", () => {
      let p;
      try { p = JSON.parse(body); } catch { return send(res, 400, { ok: false, error: "invalid JSON" }); }
      if (typeof p.command !== "string" || !/^[A-Za-z0-9-]{1,16}$/.test(String(p.deviceId || ""))) {
        return send(res, 400, { ok: false, error: "command and deviceId required" });
      }
      const dev = devices[p.deviceId] || (devices[p.deviceId] = create());
      const result = dev.handle(p.command);
      const ok = result.status !== "UNKNOWN_COMMAND" && result.status !== "BAD_COMMAND";
      fs.appendFile(LOG, JSON.stringify({ at: new Date().toISOString(), deviceId: p.deviceId, txnId: p.txnId || null, command: p.command.split(":")[0], result }) + "\n", () => {});
      send(res, ok ? 200 : 400, { ok, deviceId: p.deviceId, result, state: dev.state() });
    });
    return;
  }
  send(res, 404, { ok: false, error: "not found" });
});

server.listen(PORT, () => console.log("PayGrid Tap bridge listening on http://localhost:" + PORT + "  (POST /relay, GET /state, GET /health)"));
