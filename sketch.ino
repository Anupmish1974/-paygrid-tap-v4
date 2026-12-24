// PayGrid Tap v5 — Wokwi ESP32 + Relay + LED + OLED
// Simulation only. No mains-voltage hardware or real payment processing.
#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>

#define RELAY_PIN 26
#define LED_PIN 2
#define SCREEN_WIDTH 128
#define SCREEN_HEIGHT 64

Adafruit_SSD1306 display(SCREEN_WIDTH, SCREEN_HEIGHT, &Wire, -1);

bool relayState = false;
unsigned long remainingSec = 0;
unsigned long lastTick = 0;
String cachedOtp = "";

void updateOLED(const char* statusLine) {
  display.clearDisplay();
  display.setTextSize(1);
  display.setTextColor(SSD1306_WHITE);
  display.setCursor(0, 0);
  display.println("PayGrid Tap ESP32");
  display.println("--------------------");
  display.print("Relay: ");
  display.println(relayState ? "ON (ACTIVE)" : "OFF (LOCKED)");
  display.print("Time: ");
  display.print(remainingSec);
  display.println(" sec");
  display.println(statusLine);
  display.display();
}

void setRelay(bool on, unsigned long seconds = 0) {
  relayState = on;
  remainingSec = on ? seconds : 0;
  lastTick = millis();
  digitalWrite(RELAY_PIN, on ? HIGH : LOW);
  digitalWrite(LED_PIN, on ? HIGH : LOW);
  updateOLED(on ? "OTP verified" : "Relay locked");
}

void setup() {
  Serial.begin(115200);
  pinMode(RELAY_PIN, OUTPUT);
  pinMode(LED_PIN, OUTPUT);
  digitalWrite(RELAY_PIN, LOW);
  digitalWrite(LED_PIN, LOW);
  if (!display.begin(SSD1306_SWITCHCAPVCC, 0x3C)) {
    Serial.println("OLED init failed");
  }
  updateOLED("Fail-safe ready");
  Serial.println("{\"status\":\"READY\"}");
}

void loop() {
  if (Serial.available()) {
    String cmd = Serial.readStringUntil('\n');
    cmd.trim();

    if (cmd.startsWith("OTP:")) {
      cachedOtp = cmd.substring(4);
      Serial.println("{\"status\":\"OTP_CACHED\"}");
    } else if (cmd.startsWith("UNLOCK:")) {
      int firstColon = cmd.indexOf(':', 7);
      if (firstColon > 7) {
        String suppliedOtp = cmd.substring(7, firstColon);
        unsigned long seconds = cmd.substring(firstColon + 1).toInt();
        if (cachedOtp.length() == 4 && suppliedOtp == cachedOtp && seconds > 0) {
          cachedOtp = "";
          setRelay(true, seconds);
          Serial.println("{\"status\":\"RELAY_ON\"}");
        } else {
          setRelay(false, 0);
          Serial.println("{\"status\":\"OTP_REJECTED\"}");
        }
      }
    } else if (cmd == "RELAY_OFF") {
      setRelay(false, 0);
      Serial.println("{\"status\":\"RELAY_OFF\"}");
    }
  }

  if (relayState && millis() - lastTick >= 1000) {
    lastTick += 1000;
    if (remainingSec > 0) remainingSec--;
    updateOLED("Telemetry active");
    if (remainingSec == 0) {
      setRelay(false, 0);
      Serial.println("{\"status\":\"AUTO_CUTOFF\"}");
    }
  }
}
