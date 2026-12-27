import test from "node:test";
import assert from "node:assert/strict";
import worker, { aggregateOrderItems, generateOrderNumber, getCorsHeaders, getPublicImageHeaders, hashSessionToken, canTransitionOrderStatus, parseDigipayAccessToken, parseDigipayCallback, readBoundedRequestBytes, readBoundedRequestText, readBoundedText, readDigipayJsonResponse } from "../worker.js";

test("merges duplicate product variants before stock validation", () => {
  const result = aggregateOrderItems([
    { productId: 7, qty: 2, color: "مشکی", size: "L" },
    { productId: 7, qty: 3, color: "مشکی", size: "L" },
    { productId: 7, qty: 1, color: "سفید", size: "L" }
  ]);
  assert.deepEqual(result, [
    { productId: 7, qty: 5, color: "مشکی", size: "L", name: "" },
    { productId: 7, qty: 1, color: "سفید", size: "L", name: "" }
  ]);
});

test("rejects malformed lines and aggregate quantities above the per-variant cap", () => {
  assert.equal(aggregateOrderItems([{ productId: 1, qty: 0, color: "مشکی", size: "M" }]), null);
  assert.equal(aggregateOrderItems([{ productId: 1, qty: 12, color: "مشکی", size: "M" }, { productId: 1, qty: 9, color: "مشکی", size: "M" }]), null);
  assert.equal(aggregateOrderItems([{ productId: "1x", qty: 1, color: "مشکی", size: "M" }]), null);
  assert.equal(aggregateOrderItems([]), null);
});

test("blocks unconfigured cross-origin access", () => {
  const request = new Request("https://api.example.test/api/orders", { headers: { Origin: "https://attacker.example" } });
  assert.equal(getCorsHeaders(request, {})["Access-Control-Allow-Origin"], undefined);
});

test("allows same-origin access by default", () => {
  const request = new Request("https://shop.example.test/api/orders", { headers: { Origin: "https://shop.example.test" } });
  assert.equal(getCorsHeaders(request, {})["Access-Control-Allow-Origin"], "https://shop.example.test");
});

test("honors an explicit CORS allowlist", () => {
  const request = new Request("https://api.example.test/api/orders", { headers: { Origin: "https://shop.example.test" } });
  assert.equal(getCorsHeaders(request, { ALLOWED_ORIGINS: "https://shop.example.test" })["Access-Control-Allow-Origin"], "https://shop.example.test");
  assert.equal(getCorsHeaders(request, { ALLOWED_ORIGINS: "https://trusted.example" })["Access-Control-Allow-Origin"], undefined);
});

test("never treats a wildcard as a cross-origin CORS grant", () => {
  const crossOrigin = new Request("https://api.example.test/api/orders", {
    headers: { Origin: "https://attacker.example" }
  });
  assert.equal(getCorsHeaders(crossOrigin, { ALLOWED_ORIGINS: "*" })["Access-Control-Allow-Origin"], undefined);

  const sameOrigin = new Request("https://shop.example.test/api/orders", {
    headers: { Origin: "https://shop.example.test" }
  });
  assert.equal(getCorsHeaders(sameOrigin, { ALLOWED_ORIGINS: "*" })["Access-Control-Allow-Origin"], "https://shop.example.test");
});

test("parses Digipay access tokens without exposing provider error bodies", () => {
  assert.equal(parseDigipayAccessToken(JSON.stringify({ access_token: "valid-token" })), "valid-token");
  const marker = "provider-response-must-not-be-logged";
  assert.throws(() => parseDigipayAccessToken(`not-json-${marker}`), error => !error.message.includes(marker));
  assert.throws(() => parseDigipayAccessToken(JSON.stringify({ error_description: marker })), error => !error.message.includes(marker));
});


test("parses DigiPay callbacks using provider order ID, tracking code, amount, and payment type", () => {
  assert.deepEqual(parseDigipayCallback({
    providerId: "GS-ORDER-123",
    trackingCode: "19259313601650191846745",
    result: "SUCCESS",
    amount: "2500000",
    type: "0"
  }), {
    providerId: "GS-ORDER-123",
    trackingCode: "19259313601650191846745",
    result: "SUCCESS",
    amount: 2500000,
    type: 0
  });
  assert.equal(parseDigipayCallback({
    providerId: "GS-ORDER-123",
    trackingCode: "track",
    result: "success",
    amount: 2500000,
    type: 11
  }).result, "SUCCESS");
});

test("rejects incomplete or malformed DigiPay callback identifiers and amounts", () => {
  assert.equal(parseDigipayCallback({ trackingCode: "track", result: "SUCCESS", amount: 1000, type: 11 }), null);
  assert.equal(parseDigipayCallback({ providerId: "GS-1", result: "SUCCESS", amount: 1000, type: 11 }), null);
  assert.equal(parseDigipayCallback({ providerId: "GS-1", trackingCode: "track", result: "SUCCESS", amount: 0, type: 11 }), null);
  assert.equal(parseDigipayCallback({ providerId: "GS-1", trackingCode: "track", result: "SUCCESS", amount: 1000.5, type: 11 }), null);
  assert.equal(parseDigipayCallback({ providerId: "GS-1", trackingCode: "track", result: "SUCCESS", amount: 1000, type: 999 }), null);
});

test("bounds Digipay authentication response bodies", async () => {
  const response = new Response("x".repeat(64 * 1024 + 1));
  await assert.rejects(readBoundedText(response), /بیش از حد مجاز/);
});

test("sanitizes Digipay JSON API errors and bounds provider responses", async () => {
  const marker = "provider-private-error-marker";
  await assert.rejects(
    readDigipayJsonResponse(new Response(JSON.stringify({ error_description: marker }), { status: 502 })),
    error => !error.message.includes(marker)
  );
  await assert.rejects(
    readDigipayJsonResponse(new Response(`invalid-json-${marker}`)),
    error => !error.message.includes(marker)
  );
  const payload = await readDigipayJsonResponse(new Response(JSON.stringify({ result: { status: 0 } })));
  assert.deepEqual(payload, { result: { status: 0 } });
});

test("generates order references with 64 bits of random entropy", () => {
  const first = generateOrderNumber(123456789);
  assert.match(first, /^GS-23456789[A-F0-9]{16}$/);
  const generated = new Set(Array.from({ length: 100 }, () => generateOrderNumber(123456789)));
  assert.equal(generated.size, 100);
});


test("detects JPEG, PNG, GIF, and WebP by file signature", async () => {
  const { detectImageContentType } = await import("../worker.js");
  assert.equal(detectImageContentType(Uint8Array.from([0xff, 0xd8, 0xff, 0x00])), "image/jpeg");
  assert.equal(detectImageContentType(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), "image/png");
  assert.equal(detectImageContentType(new TextEncoder().encode("GIF89a")), "image/gif");
  assert.equal(detectImageContentType(new TextEncoder().encode("RIFF0000WEBP")), "image/webp");
});

test("rejects unsupported or truncated image signatures", async () => {
  const { detectImageContentType } = await import("../worker.js");
  assert.equal(detectImageContentType(new TextEncoder().encode("<html>not an image</html>")), null);
  assert.equal(detectImageContentType(Uint8Array.from([0xff, 0xd8])), null);
  assert.equal(detectImageContentType(new Uint8Array()), null);
});


function makeSessionDatabase(initialToken = null, initialExpiry = Date.now() + 60_000) {
  let storedToken = initialToken;
  let expiresAt = initialExpiry;
  return {
    prepare(sql) {
      let values = [];
      return {
        bind(...args) { values = args; return this; },
        async first() {
          if (sql.includes("SELECT * FROM sessions")) {
            return storedToken === values[0] && expiresAt > values[1]
              ? { token: storedToken, expires_at: expiresAt }
              : null;
          }
          return null;
        },
        async run() {
          if (sql.startsWith("INSERT INTO sessions")) {
            storedToken = values[0];
            expiresAt = values[5];
            return { meta: { changes: 1 } };
          }
          if (sql.startsWith("UPDATE sessions SET token")) {
            if (storedToken === values[1]) {
              storedToken = values[0];
              return { meta: { changes: 1 } };
            }
            return { meta: { changes: 0 } };
          }
          if (sql.startsWith("DELETE FROM sessions")) {
            if (storedToken === values[0] || storedToken === values[1]) {
              storedToken = null;
              return { meta: { changes: 1 } };
            }
            return { meta: { changes: 0 } };
          }
          return { meta: { changes: 1 } };
        }
      };
    },
    getStoredToken() { return storedToken; }
  };
}

const testContext = { waitUntil(promise) { Promise.resolve(promise).catch(() => {}); } };

test("session tokens are stored as a domain-prefixed SHA-256 digest", async () => {
  assert.equal(
    await hashSessionToken("abc"),
    "sha256:ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
  );
  assert.notEqual(await hashSessionToken("abc"), "abc");
  await assert.rejects(hashSessionToken(""), TypeError);
  await assert.rejects(hashSessionToken("x".repeat(513)), TypeError);
});

test("admin login stores only a hash while raw token remains usable and logout revokes it", async () => {
  const DB = makeSessionDatabase();
  const env = { DB, ADMIN_USERNAME: "admin", ADMIN_PASSWORD: "correct-password" };
  const login = await worker.fetch(new Request("https://shop.example.test/api/admin/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: "admin", password: "correct-password" })
  }), env, testContext);
  assert.equal(login.status, 200);
  const { token } = await login.json();
  assert.match(token, /^[a-f0-9]{64}$/);
  assert.equal(DB.getStoredToken(), await hashSessionToken(token));
  assert.notEqual(DB.getStoredToken(), token);

  const authorized = await worker.fetch(new Request("https://shop.example.test/api/admin/me", {
    headers: { "X-Admin-Token": token }
  }), env, testContext);
  assert.equal(authorized.status, 200);

  const logout = await worker.fetch(new Request("https://shop.example.test/api/admin/logout", {
    method: "POST",
    headers: { "X-Admin-Token": token }
  }), env, testContext);
  assert.equal(logout.status, 200);
  const revoked = await worker.fetch(new Request("https://shop.example.test/api/admin/me", {
    headers: { "X-Admin-Token": token }
  }), env, testContext);
  assert.equal(revoked.status, 401);
});

test("legacy plaintext admin sessions are upgraded without invalidating the token", async () => {
  const legacyToken = "a".repeat(64);
  const DB = makeSessionDatabase(legacyToken);
  const env = { DB };
  const first = await worker.fetch(new Request("https://shop.example.test/api/admin/me", {
    headers: { "X-Admin-Token": legacyToken }
  }), env, testContext);
  assert.equal(first.status, 200);
  assert.equal(DB.getStoredToken(), await hashSessionToken(legacyToken));

  const second = await worker.fetch(new Request("https://shop.example.test/api/admin/me", {
    headers: { "X-Admin-Token": legacyToken }
  }), env, testContext);
  assert.equal(second.status, 200);
});

test("JSON request bodies are bounded and malformed JSON is rejected", async () => {
  const valid = new Request("https://shop.example.test/", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ok: true })
  });
  assert.equal(await readBoundedRequestText(valid, 64), '{"ok":true}');

  const oversized = new Request("https://shop.example.test/", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "x".repeat(128)
  });
  await assert.rejects(readBoundedRequestText(oversized, 32), error => error.status === 413);

  const malformed = await worker.fetch(new Request("https://shop.example.test/api/health", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{invalid"
  }), {}, testContext);
  assert.equal(malformed.status, 400);
});

test("multipart upload request bodies are not consumed by the global JSON parser", async () => {
  const form = new FormData();
  form.append("file", new Blob(["not-an-image"], { type: "image/png" }), "test.png");
  const request = new Request("https://shop.example.test/api/admin/upload", {
    method: "POST",
    headers: { "X-Admin-Token": "invalid-token" },
    body: form
  });
  const response = await worker.fetch(request, {
    DB: { prepare() { return { bind() { return this; }, async first() { return null; } }; } }
  }, testContext);
  assert.equal(response.status, 401);
  assert.equal(request.bodyUsed, false);
});

test("parses product details defensively when stored JSON is malformed", async () => {
  const { parseJsonObject } = await import("../worker.js");
  assert.deepEqual(parseJsonObject('{"material":"cotton"}'), { material: "cotton" });
  assert.deepEqual(parseJsonObject("{broken"), {});
  assert.deepEqual(parseJsonObject("[]"), {});
  assert.deepEqual(parseJsonObject(null), {});
});

test("public catalogue queries exclude inactive product variants and images", async () => {
  const { readFileSync } = await import("node:fs");
  const source = readFileSync(new URL("../worker.js", import.meta.url), "utf8");
  assert.match(source, /INNER JOIN products p ON p\.id = v\.product_id WHERE p\.active = 1/);
  assert.match(source, /INNER JOIN products p ON p\.id = i\.product_id WHERE p\.active = 1/);
  assert.match(source, /Promise\.all\(\[\s*env\.DB\.prepare\("SELECT v\.product_id/);
});

test("order status transitions allow metadata-only updates but reject invalid jumps", async () => {
  assert.equal(canTransitionOrderStatus("shipped", "shipped"), true);
  assert.equal(canTransitionOrderStatus("confirmed", "confirmed"), true);
  assert.equal(canTransitionOrderStatus("pending", "confirmed"), true);
  assert.equal(canTransitionOrderStatus("pending", "delivered"), false);
  assert.equal(canTransitionOrderStatus("delivered", "cancelled"), false);
  assert.equal(canTransitionOrderStatus("cancelled", "pending"), false);
});

test("tracking numbers can be updated without an order status transition", async () => {
  const token = "b".repeat(64);
  const tokenHash = await hashSessionToken(token);
  let batchedSql = [];
  const preparedSql = [];
  const DB = {
    prepare(sql) {
      preparedSql.push(sql);
      let values = [];
      return {
        bind(...args) { values = args; return this; },
        async first() {
          if (sql.includes("SELECT * FROM sessions")) return { token: tokenHash, expires_at: Date.now() + 60_000 };
          if (sql.includes("SELECT id, status FROM orders")) return { id: 7, status: "shipped" };
          return null;
        },
        async all() { return { results: [] }; }
      };
    },
    async batch(statements) {
      batchedSql = preparedSql.slice(-statements.length);
      return statements.map(() => ({ meta: { changes: 1 } }));
    }
  };
  const response = await worker.fetch(new Request("https://shop.example.test/api/admin/orders/GS-TEST", {
    method: "PATCH",
    headers: { "Content-Type": "application/json", "X-Admin-Token": token },
    body: JSON.stringify({ status: "shipped", tracking_no: "1234567890" })
  }), { DB }, testContext);
  assert.equal(response.status, 200);
  assert.equal(batchedSql.length, 1);
  assert.match(batchedSql[0], /^UPDATE orders SET status/);
});

test("admin order CSV reads only items belonging to the exported latest orders", async () => {
  const { readFileSync } = await import("node:fs");
  const source = readFileSync(new URL("../worker.js", import.meta.url), "utf8");
  assert.match(source, /FROM order_items oi INNER JOIN orders o ON o\.id = oi\.order_id WHERE o\.id IN \(SELECT id FROM orders ORDER BY id DESC LIMIT 5000\)/);
});


test("public image responses permit cross-origin embedding without relaxing API defaults", () => {
  const headers = getPublicImageHeaders("image/jpeg", 12345);
  assert.equal(headers["Cross-Origin-Resource-Policy"], "cross-origin");
  assert.equal(headers["Access-Control-Allow-Origin"], "*");
  assert.equal(headers["Content-Type"], "image/jpeg");
  assert.equal(headers["Content-Length"], "12345");
  assert.equal(headers["Cache-Control"], "public, max-age=31536000, immutable");
  assert.equal(headers["X-Content-Type-Options"], "nosniff");

  const apiRequest = new Request("https://api.example.test/api/orders");
  assert.equal(getCorsHeaders(apiRequest, {})["Access-Control-Allow-Origin"], undefined);
});

 
test("unverified negative DigiPay callbacks cannot mark pending payments failed", async () => {
  const statements = [];
  const DB = {
    prepare(sql) {
      let values = [];
      return {
        bind(...args) { values = args; return this; },
        async first() {
          statements.push({ sql, values, operation: "first" });
          if (sql.includes("SELECT * FROM payments WHERE order_no = ?")) {
            return { order_no: "GS-ORDER-123", track_id: "provider-track-123", amount: 250000, status: "pending" };
          }
          return null;
        },
        async run() {
          statements.push({ sql, values, operation: "run" });
          return { meta: { changes: 1 } };
        }
      };
    }
  };

  const response = await worker.fetch(new Request("https://shop.example.test/api/payment/digipay/verify", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      providerId: "GS-ORDER-123",
      trackingCode: "untrusted-track-value",
      result: "FAILED",
      amount: "2500000",
      type: "11"
    })
  }), { DB }, testContext);

  assert.equal(response.status, 302);
  assert.match(response.headers.get("Location"), /payment=failed/);
  assert.equal(
    statements.some(item => item.operation === "run" && item.sql.includes("UPDATE payments SET status=")),
    false,
    "an unauthenticated negative callback must not change payment state"
  );
});


test("binary request bodies are bounded even when Content-Length is absent", async () => {
  const valid = new Request("https://shop.example.test/", { method: "POST", body: new Uint8Array([0, 1, 2, 255]) });
  assert.equal(valid.headers.has("Content-Length"), false);
  assert.deepEqual(Array.from(await readBoundedRequestBytes(valid, 4)), [0, 1, 2, 255]);

  const oversized = new Request("https://shop.example.test/", { method: "POST", body: new Uint8Array([0, 1, 2, 3, 4]) });
  assert.equal(oversized.headers.has("Content-Length"), false);
  await assert.rejects(readBoundedRequestBytes(oversized, 4), error => error.status === 413);
});

test("admin multipart uploads enforce the streaming body limit without Content-Length", async () => {
  const token = "b".repeat(64);
  const DB = makeSessionDatabase(await hashSessionToken(token));
  const boundary = "----gshop-bounded-upload";
  const encoder = new TextEncoder();
  const prefix = encoder.encode(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="large.png"\r\nContent-Type: image/png\r\n\r\n`);
  const fileBytes = new Uint8Array(5 * 1024 * 1024 + 64 * 1024 + 1);
  const suffix = encoder.encode(`\r\n--${boundary}--\r\n`);
  const body = new Uint8Array(prefix.length + fileBytes.length + suffix.length);
  body.set(prefix, 0);
  body.set(fileBytes, prefix.length);
  body.set(suffix, prefix.length + fileBytes.length);

  const request = new Request("https://shop.example.test/api/admin/upload", {
    method: "POST",
    headers: {
      "Content-Type": `multipart/form-data; boundary=${boundary}`,
      "X-Admin-Token": token
    },
    body
  });
  assert.equal(request.headers.has("Content-Length"), false);

  const response = await worker.fetch(request, { DB }, testContext);
  assert.equal(response.status, 413);
  const payload = await response.json();
  assert.match(payload.error, /بیش از حد مجاز/);
});



test("oversized request remains a 413 when stream cancellation fails", async () => {
  const request = new Request("https://shop.example.test/", {
    method: "POST",
    body: new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array([0, 1, 2, 3, 4]));
      },
      cancel() {
        throw new Error("stream cancellation failed");
      }
    }),
    duplex: "half"
  });

  await assert.rejects(
    readBoundedRequestBytes(request, 4),
    error => error.status === 413
  );
});


function makeStockAdjustmentDatabase(tokenHash, { stock = 5, variantExists = true } = {}) {
  let currentStock = stock;
  const statements = [];
  return {
    statements,
    get stock() { return currentStock; },
    prepare(sql) {
      let values = [];
      return {
        bind(...args) { values = args; return this; },
        async first() {
          statements.push({ sql, values, operation: "first" });
          if (sql.includes("SELECT * FROM sessions")) {
            return { token: tokenHash, expires_at: Date.now() + 60_000 };
          }
          if (sql.startsWith("SELECT stock FROM variants")) {
            return variantExists ? { stock: currentStock } : null;
          }
          return null;
        },
        async run() {
          statements.push({ sql, values, operation: "run" });
          if (sql.startsWith("UPDATE variants SET stock = stock + ?")) {
            const [delta, productId, color, size, minimumStock] = values;
            if (!variantExists || (minimumStock !== undefined && currentStock < minimumStock)) {
              return { meta: { changes: 0 } };
            }
            currentStock += delta;
            return { meta: { changes: 1 } };
          }
          return { meta: { changes: 1 } };
        }
      };
    }
  };
}

test("admin stock adjustments reject fractional, zero, and out-of-range deltas", async () => {
  const token = "d".repeat(64);
  const DB = makeStockAdjustmentDatabase(await hashSessionToken(token));
  for (const delta of [1.5, 0, 10001]) {
    const response = await worker.fetch(new Request("https://shop.example.test/api/admin/stock", {
      method: "PATCH",
      headers: { "Content-Type": "application/json", "X-Admin-Token": token },
      body: JSON.stringify({ delta, productId: 7, color: "مشکی", size: "L" })
    }), { DB }, testContext);
    assert.equal(response.status, 400);
  }
  assert.equal(DB.statements.some(item => item.sql.startsWith("UPDATE variants SET stock")), false);
});

test("admin stock decrement is conditional and cannot silently clamp below zero", async () => {
  const token = "e".repeat(64);
  const DB = makeStockAdjustmentDatabase(await hashSessionToken(token), { stock: 2 });
  const response = await worker.fetch(new Request("https://shop.example.test/api/admin/stock", {
    method: "PATCH",
    headers: { "Content-Type": "application/json", "X-Admin-Token": token },
    body: JSON.stringify({ delta: -3, productId: 7, color: "مشکی", size: "L" })
  }), { DB }, testContext);

  assert.equal(response.status, 409);
  assert.equal(DB.stock, 2);
  const update = DB.statements.find(item => item.sql.startsWith("UPDATE variants SET stock"));
  assert.match(update.sql, /AND stock >= \?$/);
  assert.deepEqual(update.values, [-3, 7, "مشکی", "L", 3]);
});

test("admin stock adjustment reports missing variants instead of returning false success", async () => {
  const token = "f".repeat(64);
  const DB = makeStockAdjustmentDatabase(await hashSessionToken(token), { variantExists: false });
  const response = await worker.fetch(new Request("https://shop.example.test/api/admin/stock", {
    method: "PATCH",
    headers: { "Content-Type": "application/json", "X-Admin-Token": token },
    body: JSON.stringify({ delta: 2, productId: 7, color: "مشکی", size: "L" })
  }), { DB }, testContext);

  assert.equal(response.status, 404);
});

test("admin stock increment updates the matching variant", async () => {
  const token = "g".repeat(64);
  const DB = makeStockAdjustmentDatabase(await hashSessionToken(token), { stock: 2 });
  const response = await worker.fetch(new Request("https://shop.example.test/api/admin/stock", {
    method: "PATCH",
    headers: { "Content-Type": "application/json", "X-Admin-Token": token },
    body: JSON.stringify({ delta: 4, productId: 7, color: "مشکی", size: "L" })
  }), { DB }, testContext);

  assert.equal(response.status, 200);
  assert.equal(DB.stock, 6);
});

test("admin stock adjustments reject coerced boolean and string numbers", async () => {
  const token = "h".repeat(64);
  const DB = makeStockAdjustmentDatabase(await hashSessionToken(token));
  const invalidPayloads = [
    { delta: true, productId: 7 },
    { delta: "1", productId: 7 },
    { delta: 1, productId: true },
    { delta: 1, productId: "7" }
  ];

  for (const payload of invalidPayloads) {
    const response = await worker.fetch(new Request("https://shop.example.test/api/admin/stock", {
      method: "PATCH",
      headers: { "Content-Type": "application/json", "X-Admin-Token": token },
      body: JSON.stringify({ ...payload, color: "مشکی", size: "L" })
    }), { DB }, testContext);
    assert.equal(response.status, 400);
  }

  assert.equal(DB.statements.some(item => item.sql.startsWith("UPDATE variants SET stock")), false);
});


test("preserves explicit origins when a wildcard is also configured", () => {
  const trusted = new Request("https://api.example.test/api/orders", {
    headers: { Origin: "https://shop.example.test" }
  });
  const attacker = new Request("https://api.example.test/api/orders", {
    headers: { Origin: "https://attacker.example" }
  });
  const env = { ALLOWED_ORIGINS: "*,https://shop.example.test" };

  assert.equal(getCorsHeaders(trusted, env)["Access-Control-Allow-Origin"], "https://shop.example.test");
  assert.equal(getCorsHeaders(attacker, env)["Access-Control-Allow-Origin"], undefined);
});


test("shipped orders cannot be cancelled before a verified return workflow", () => {
  assert.equal(canTransitionOrderStatus("pending", "cancelled"), true);
  assert.equal(canTransitionOrderStatus("confirmed", "cancelled"), true);
  assert.equal(canTransitionOrderStatus("shipped", "cancelled"), false);
  assert.equal(canTransitionOrderStatus("delivered", "cancelled"), false);
});

test("admin hard-delete endpoint is disabled to preserve payment and inventory history", async () => {
  const { readFileSync } = await import("node:fs");
  const source = readFileSync(new URL("../worker.js", import.meta.url), "utf8");
  const routeStart = source.indexOf('const order = await env.DB.prepare("SELECT id FROM orders WHERE order_no = ?")');
  assert.ok(routeStart >= 0);
  const route = source.slice(routeStart, source.indexOf('if (path === "/api/admin/stock"', routeStart));
  assert.match(route, /return jsonResponse\(\{ error:/);
  assert.match(route, /}, 409, env, request\)/);
  assert.doesNotMatch(route, /DELETE FROM (?:orders|order_items|order_notes|payments)/);
  assert.doesNotMatch(route, /applyStockChange\(env, order\.id, "increment"\)/);
});


test("unverified negative Zibal callbacks do not mutate payment state", async () => {
  const statements = [];
  const DB = {
    prepare(sql) {
      let values = [];
      return {
        bind(...args) { values = args; return this; },
        async first() {
          statements.push({ sql, values, operation: "first" });
          if (sql.includes("SELECT * FROM payments WHERE track_id = ?")) {
            return { track_id: "123456789", order_no: "GS-ZIBAL-1", amount: 250000, status: "pending" };
          }
          return null;
        },
        async run() {
          statements.push({ sql, values, operation: "run" });
          return { meta: { changes: 1 } };
        }
      };
    }
  };
  const response = await worker.fetch(new Request("https://shop.example.test/api/payment/verify?trackId=123456789&success=0"), { DB }, testContext);
  assert.equal(response.status, 302);
  assert.match(response.headers.get("Location"), /payment=failed/);
  assert.equal(statements.some(item => item.operation === "run" && item.sql.includes("UPDATE payments SET status=")), false);
});

test("Zibal already-verified and ambiguous results require manual reconciliation", async () => {
  const originalFetch = globalThis.fetch;
  try {
    for (const result of [201, 104]) {
      const statements = [];
      const DB = {
        prepare(sql) {
          let values = [];
          return {
            bind(...args) { values = args; return this; },
            async first() {
              if (sql.includes("SELECT * FROM payments WHERE track_id = ?")) {
                return { track_id: "123456789", order_no: "GS-ZIBAL-1", amount: 250000, status: "pending" };
              }
              return null;
            },
            async run() {
              statements.push({ sql, values });
              return { meta: { changes: 1 } };
            }
          };
        }
      };
      globalThis.fetch = async () => new Response(JSON.stringify({ result }), { status: 200 });
      const response = await worker.fetch(new Request("https://shop.example.test/api/payment/verify?trackId=123456789&success=1"), { DB, ZIBAL_MERCHANT: "test-merchant" }, testContext);
      assert.equal(response.status, 302);
      assert.match(response.headers.get("Location"), /payment=review/);
      assert.ok(statements.some(item => item.sql.includes("UPDATE payments SET status='review'")));
      assert.equal(statements.some(item => item.sql.includes("UPDATE orders SET status='confirmed'")), false);
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("confirmed Zibal verification failure is terminal but not a paid order", async () => {
  const originalFetch = globalThis.fetch;
  try {
    const statements = [];
    const DB = {
      prepare(sql) {
        let values = [];
        return {
          sql,
          get values() { return values; },
          bind(...args) { values = args; return this; },
          async first() {
            if (sql.includes("SELECT * FROM payments WHERE track_id = ?")) {
              return { track_id: "123456789", order_no: "GS-ZIBAL-1", amount: 250000, status: "pending" };
            }
            if (sql.includes("SELECT state, CASE WHEN expires_at")) return { state: "reserved", expired: 0 };
            return null;
          },
          async run() {
            statements.push({ sql, values });
            return { meta: { changes: 1 } };
          }
        };
      },
      async batch(batchStatements) {
        for (const statement of batchStatements) statements.push({ sql: statement.sql, values: statement.values });
        return batchStatements.map(() => ({ meta: { changes: 1 } }));
      }
    };
    globalThis.fetch = async () => new Response(JSON.stringify({ result: 202 }), { status: 200 });
    const response = await worker.fetch(new Request("https://shop.example.test/api/payment/verify?trackId=123456789&success=1"), { DB, ZIBAL_MERCHANT: "test-merchant" }, testContext);
    assert.equal(response.status, 302);
    assert.match(response.headers.get("Location"), /payment=failed/);
    assert.ok(statements.some(item => item.sql.includes("UPDATE payments SET status='failed'")));
    assert.ok(statements.some(item => item.sql.includes("UPDATE inventory_reservations SET state='released'")));
    assert.ok(statements.some(item => item.sql.includes("UPDATE orders SET status='cancelled'")));
    assert.equal(statements.some(item => item.sql.includes("UPDATE orders SET status='confirmed'")), false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test("checkout batches order, coupon redemption, and all inventory reservation rows atomically", async () => {
  const batches = [];
  const DB = {
    prepare(sql) {
      let values = [];
      return {
        sql,
        get values() { return values; },
        bind(...args) { values = args; return this; },
        async first() {
          if (sql.includes("SELECT id, stock, extra_price FROM variants")) {
            return { id: 44, stock: 5, extra_price: 0 };
          }
          if (sql.includes("SELECT name, price FROM products")) {
            return { name: "نمونه", price: 1200000 };
          }
          if (sql.includes("SELECT * FROM coupons")) {
            return { code: "WELCOME", active: 1, uses: 0, max_uses: 1, min_total: 0, expires_at: null, type: "percent", value: 10 };
          }
          return null;
        },
        async all() { return { results: [] }; },
        async run() { throw new Error("Checkout must not mutate inventory/coupon state outside its batch"); }
      };
    },
    async batch(statements) {
      batches.push(statements.map(statement => ({ sql: statement.sql, values: statement.values })));
      return statements.map(() => ({ meta: { changes: 1 } }));
    }
  };

  const response = await worker.fetch(new Request("https://shop.example.test/api/orders", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: "مشتری آزمایشی",
      phone: "09123456789",
      province: "تهران",
      city: "تهران",
      postal_code: "1234567890",
      address: "خیابان نمونه پلاک ۱۲",
      couponCode: "WELCOME",
      items: [{ productId: 7, qty: 1, color: "مشکی", size: "M" }]
    })
  }), { DB }, testContext);

  assert.equal(response.status, 200);
  assert.equal(batches.length, 1);
  const sql = batches[0].map(statement => statement.sql);
  assert.ok(sql.some(statement => statement.startsWith("INSERT INTO orders")));
  assert.ok(sql.some(statement => statement.startsWith("INSERT INTO order_items")));
  assert.ok(sql.some(statement => statement.startsWith("INSERT INTO coupon_redemptions")));
  assert.ok(sql.some(statement => statement.startsWith("INSERT INTO inventory_reservations")));
  assert.ok(sql.some(statement => statement.startsWith("INSERT INTO inventory_reservation_items")));
  assert.equal(sql.some(statement => statement.includes("UPDATE variants SET stock")), false);
  assert.equal(sql.some(statement => statement.includes("UPDATE coupons SET uses")), false);
  const reservationItem = batches[0].find(statement => statement.sql.startsWith("INSERT INTO inventory_reservation_items"));
  assert.deepEqual(reservationItem.values.slice(1), [44, 1]);
});


test("commerce maintenance mode blocks checkout, payment callbacks and admin mutations", async () => {
  const DB = { prepare() { throw new Error("maintenance gate must run before database access"); } };
  const env = { DB, COMMERCE_MAINTENANCE_MODE: "true" };

  const checkout = await worker.fetch(new Request("https://shop.example.test/api/orders", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ items: [] })
  }), env, testContext);
  assert.equal(checkout.status, 503);
  assert.equal(checkout.headers.get("Retry-After"), "120");

  const callback = await worker.fetch(new Request("https://shop.example.test/api/payment/verify?trackId=123456789&success=1"), env, testContext);
  assert.equal(callback.status, 503);

  const adminMutation = await worker.fetch(new Request("https://shop.example.test/api/admin/orders/GS-OLD", {
    method: "PATCH",
    headers: { "Content-Type": "application/json", "X-Admin-Token": "test-token" },
    body: JSON.stringify({ status: "confirmed" })
  }), env, testContext);
  assert.equal(adminMutation.status, 503);

  const health = await worker.fetch(new Request("https://shop.example.test/api/health"), env, testContext);
  assert.equal(health.status, 200);
});
