/* PayGrid Tap - JavaScript twin of sketch.ino command handling.
 * Same serial protocol as the ESP32 firmware: OTP:<4 digits>, UNLOCK:<otp>:<seconds>, RELAY_OFF.
 * Used by the browser app (virtual serial console) and by bridge-server.js.
 * It is an emulation for demos/tests, NOT the firmware itself. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.PGTwin = factory();
})(this, function () {
  function create() {
    const s = { relay: false, remaining: 0, cachedOtp: "" };
    function handle(raw) {
      const cmd = String(raw == null ? "" : raw).trim();
      if (cmd.indexOf("OTP:") === 0) {
        s.cachedOtp = cmd.slice(4);
        return { status: "OTP_CACHED" };
      }
      if (cmd.indexOf("UNLOCK:") === 0) {
        const rest = cmd.slice(7);
        const i = rest.indexOf(":");
        if (i <= 0) return { status: "BAD_COMMAND" };
        const otp = rest.slice(0, i);
        const sec = parseInt(rest.slice(i + 1), 10) || 0;
        if (s.cachedOtp.length === 4 && otp === s.cachedOtp && sec > 0) {
          s.cachedOtp = ""; s.relay = true; s.remaining = sec;
          return { status: "RELAY_ON", seconds: sec };
        }
        s.relay = false; s.remaining = 0;
        return { status: "OTP_REJECTED" };
      }
      if (cmd === "RELAY_OFF") { s.relay = false; s.remaining = 0; return { status: "RELAY_OFF" }; }
      return { status: "UNKNOWN_COMMAND" };
    }
    return { handle: handle, state: function () { return { relay: s.relay, remaining: s.remaining }; } };
  }
  return { create: create };
});
