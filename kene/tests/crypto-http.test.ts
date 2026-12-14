import assert from "node:assert/strict";
import test from "node:test";
import {
  createRecoveryCode,
  createSalt,
  hashAccessCode,
  verifyAccessCode,
} from "../lib/server/crypto";
import {
  clientKey,
  isSameOrigin,
  isValidPhone,
  rawTrimmed,
  readJson,
} from "../lib/server/http";
import { rateLimit } from "../lib/server/rate-limit";

test("hashAccessCode et verifyAccessCode valident les codes avec sel", () => {
  const salt1 = createSalt();
  const salt2 = createSalt();
  const hash1 = hashAccessCode("ROND-1024", salt1);
  const hash2 = hashAccessCode("ROND-1024", salt2);

  assert.notEqual(hash1, hash2);
  assert.equal(verifyAccessCode("ROND-1024", salt1, hash1), true);
  assert.equal(verifyAccessCode("MAUVAIS-CODE", salt1, hash1), false);
});

test("createRecoveryCode génère un code KNR-XXXX-XXXX sans caractères ambigus", () => {
  for (let i = 0; i < 25; i += 1) {
    const code = createRecoveryCode();
    assert.match(
      code,
      /^KNR-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}$/,
    );
  }
});

test("rawTrimmed ne tronque pas les codes dépassant 72 caractères", () => {
  const longCode = `  ${"A".repeat(80)}  `;
  assert.equal(rawTrimmed(longCode).length, 80);
});

test("isSameOrigin contrôle Origin, Sec-Fetch-Site et Referer", () => {
  const makeReq = (headers: Record<string, string>) =>
    new Request("http://localhost:3000/api/actions", {
      method: "POST",
      headers,
    });

  assert.equal(
    isSameOrigin(makeReq({ host: "localhost:3000", origin: "http://localhost:3000" })),
    true,
  );
  assert.equal(
    isSameOrigin(makeReq({ host: "localhost:3000", origin: "https://evil.example" })),
    false,
  );
  assert.equal(
    isSameOrigin(makeReq({ host: "localhost:3000", "sec-fetch-site": "cross-site" })),
    false,
  );
  assert.equal(
    isSameOrigin(makeReq({ host: "localhost:3000", "sec-fetch-site": "same-origin" })),
    true,
  );
  assert.equal(
    isSameOrigin(makeReq({ host: "localhost:3000", referer: "https://evil.example/form" })),
    false,
  );
  assert.equal(
    isSameOrigin(makeReq({ host: "localhost:3000", referer: "http://localhost:3000/app" })),
    true,
  );
  assert.equal(isSameOrigin(makeReq({ host: "localhost:3000" })), true);
});

test("readJson contrôle le content-type et plafonne la taille du payload", async () => {
  const jsonReq = new Request("http://localhost:3000/api/actions", {
    method: "POST",
    headers: { "content-type": "Application/JSON; charset=utf-8" },
    body: JSON.stringify({ ok: true }),
  });
  assert.deepEqual(await readJson(jsonReq), { ok: true });

  // Compatibilité sans en-tête content-type (ex. mock de test)
  const noContentTypeReq = {
    headers: new Headers(),
    text: async () => JSON.stringify({ fromTest: 1 }),
  } as unknown as Request;
  assert.deepEqual(await readJson(noContentTypeReq), { fromTest: 1 });

  // Bloque CSRF formulaire / content-type non JSON
  const formReq = new Request("http://localhost:3000/api/actions", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: JSON.stringify({ ok: true }),
  });
  assert.equal(await readJson(formReq), null);

  const textReq = new Request("http://localhost:3000/api/actions", {
    method: "POST",
    headers: { "content-type": "text/plain" },
    body: JSON.stringify({ ok: true }),
  });
  assert.equal(await readJson(textReq), null);

  // Bloque via Content-Length > maxBytes
  const tooBigHeaderReq = {
    headers: new Headers({
      "content-type": "application/json",
      "content-length": "100",
    }),
    text: async () => '{"ok":true}',
  } as unknown as Request;
  assert.equal(await readJson(tooBigHeaderReq, 50), null);

  // Bloque via taille réelle du corps > maxBytes
  const tooBigBodyReq = new Request("http://localhost:3000/api/actions", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ data: "x".repeat(100) }),
  });
  assert.equal(await readJson(tooBigBodyReq, 50), null);

  // Refuse corps vide ou tableau JSON
  const emptyReq = new Request("http://localhost:3000/api/actions", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "",
  });
  assert.equal(await readJson(emptyReq), null);

  const arrayReq = new Request("http://localhost:3000/api/actions", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "[1, 2, 3]",
  });
  assert.equal(await readJson(arrayReq), null);
});

test("isValidPhone valide les numéros corrects et rejette les entrées invalides", () => {
  assert.equal(isValidPhone("+225 07 08 09 10 11"), true);
  assert.equal(isValidPhone("00225 07 08 09 10 11"), true);
  assert.equal(isValidPhone("0708091011"), true);
  assert.equal(isValidPhone("(+225) 07-08-09-10-11"), true);
  assert.equal(isValidPhone("12345678"), true);
  assert.equal(isValidPhone("123456789012345"), true);

  assert.equal(isValidPhone(""), false);
  assert.equal(isValidPhone("   "), false);
  assert.equal(isValidPhone("1234567"), false);
  assert.equal(isValidPhone("001234567"), false);
  assert.equal(isValidPhone("1234567890123456"), false);
  assert.equal(isValidPhone("07 08 abc 10"), false);
  assert.equal(isValidPhone("javascript:alert(1)"), false);
  assert.equal(isValidPhone("+2250708091011<script>"), false);
  assert.equal(isValidPhone(12345678 as unknown as string), false);
});

test("clientKey extrait x-forwarded-for, sinon x-real-ip, sinon local et tronque à 64 caractères", () => {
  const reqXff = new Request("http://localhost:3000/api/state", {
    headers: {
      "x-forwarded-for": "203.0.113.10, 10.0.0.1",
      "x-real-ip": "198.51.100.2",
    },
  });
  assert.equal(clientKey(reqXff, "state"), "203.0.113.10:state");

  const reqRealIp = new Request("http://localhost:3000/api/state", {
    headers: { "x-real-ip": "198.51.100.2" },
  });
  assert.equal(clientKey(reqRealIp, "state"), "198.51.100.2:state");

  const reqLocal = new Request("http://localhost:3000/api/state");
  assert.equal(clientKey(reqLocal, "state"), "local:state");

  const longIp = "a".repeat(90);
  const reqLong = new Request("http://localhost:3000/api/state", {
    headers: { "x-forwarded-for": longIp },
  });
  assert.equal(clientKey(reqLong, "auth"), `${"a".repeat(64)}:auth`);
});

test("rateLimit bloque au-delà du seuil et borne la mémoire des buckets", () => {
  const key = `test-rl-${Date.now()}`;
  assert.deepEqual(rateLimit(key, 2, 60_000), { allowed: true, retryAfter: 0 });
  assert.deepEqual(rateLimit(key, 2, 60_000), { allowed: true, retryAfter: 0 });
  const blocked = rateLimit(key, 2, 60_000);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfter >= 1);

  // Remplit au-delà de 10 000 buckets pour vérifier la purge/éviction sans erreur
  const prefix = `burst-${Date.now()}-`;
  for (let i = 0; i < 10_050; i += 1) {
    const res = rateLimit(`${prefix}${i}`, 1, 60_000);
    assert.equal(res.allowed, true);
  }
  const oldestEvictedOrFresh = rateLimit(`${prefix}0`, 1, 60_000);
  assert.equal(oldestEvictedOrFresh.allowed, true);
});
