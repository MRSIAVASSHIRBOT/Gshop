import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";

const stateDir = process.env.D1_STATE_DIR;
if (!stateDir) throw new Error("D1_STATE_DIR is required");

const port = 8799;
const baseUrl = "http://127.0.0.1:" + port;
const child = spawn("npx", [
  "--yes", "wrangler@4.177.0", "dev",
  "--test-scheduled",
  "--local",
  "--config", "tests/d1/wrangler.toml",
  "--ip", "127.0.0.1",
  "--port", String(port),
  "--persist-to", stateDir
], { stdio: ["ignore", "pipe", "pipe"], detached: process.platform !== "win32" });

let output = "";
child.stdout.on("data", chunk => { output += chunk.toString(); });
child.stderr.on("data", chunk => { output += chunk.toString(); });

try {
  let ready = false;
  for (let attempt = 0; attempt < 120; attempt++) {
    if (child.exitCode !== null) throw new Error("Wrangler exited before ready:\n" + output);
    try {
      const response = await fetch(baseUrl + "/api/health");
      if (response.ok) {
        ready = true;
        break;
      }
    } catch {}
    await delay(500);
  }
  if (!ready) throw new Error("Local Worker did not become ready:\n" + output);

  const payload = {
    name: "مشتری آزمایشی",
    phone: "09123456789",
    province: "تهران",
    city: "تهران",
    postal_code: "1234567890",
    address: "خیابان آزمایش پلاک ۱۲",
    couponCode: "RACE1",
    items: [{ productId: 100, qty: 1, color: "مشکی", size: "M" }]
  };

  const responses = await Promise.all([
    fetch(baseUrl + "/api/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    }),
    fetch(baseUrl + "/api/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    })
  ]);

  const bodies = await Promise.all(responses.map(response => response.json()));
  assert.equal(responses.filter(response => response.status === 200).length, 1);
  assert.equal(responses.filter(response => [400, 409].includes(response.status)).length, 1);
  assert.ok(bodies.some(body => body.ok === true));

  const scheduledUrl = new URL(baseUrl + "/cdn-cgi/local/scheduled");
  scheduledUrl.search = new URLSearchParams({ cron: "*/5 * * * *", format: "json" }).toString();
  const scheduledResponse = await fetch(scheduledUrl);
  assert.equal(scheduledResponse.status, 200);
  const scheduledResult = await scheduledResponse.json();
  assert.equal(scheduledResult.outcome, "ok");

  process.stdout.write("Local Worker + D1 concurrent checkout and scheduled expiry integration passed.\n");
} finally {
  const signalGroup = (signal) => {
    try {
      if (process.platform === "win32") child.kill(signal);
      else process.kill(-child.pid, signal);
    } catch (error) {
      if (error.code !== "ESRCH") throw error;
    }
  };
  signalGroup("SIGTERM");
  await Promise.race([
    new Promise(resolve => child.once("exit", resolve)),
    delay(5000)
  ]);
  if (child.exitCode === null) signalGroup("SIGKILL");
}
