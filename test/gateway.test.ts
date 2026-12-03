import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { createDevices } from "../src/devices/index.js";
import { Store } from "../src/db.js";
import { Auth } from "../src/security/auth.js";
import { createApp } from "../src/gateway.js";
import jwt from "jsonwebtoken";

let server: Server, base: string, store: Store, devices: ReturnType<typeof createDevices>;

before(async () => {
  devices = createDevices("sim");
  store = new Store();
  const auth = new Auth(
    [Auth.makeUser("v", "viewer", "vpass"), Auth.makeUser("o", "operator", "opass")],
    "secreto-de-test",
  );
  server = createApp({ devices, store, auth }).listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => server.close());

async function call(path: string, opts: { token?: string; body?: unknown } = {}) {
  const r = await fetch(base + path, {
    method: opts.body ? "POST" : "GET",
    headers: { "Content-Type": "application/json", ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  return { status: r.status, data: (await r.json()) as any };
}
const login = async (user: string, password: string) => (await call("/api/login", { body: { user, password } })).data.token as string;

test("sin token no se ve nada", async () => {
  assert.equal((await call("/api/status")).status, 401);
  assert.equal((await call("/api/command", { body: { type: "start" } })).status, 401);
});

test("login con clave mala falla", async () => {
  assert.equal((await call("/api/login", { body: { user: "o", password: "mala" } })).status, 401);
});

test("el viewer mira pero no manda, y queda auditado", async () => {
  const t = await login("v", "vpass");
  assert.equal((await call("/api/status", { token: t })).status, 200);
  const r = await call("/api/command", { token: t, body: { type: "start" } });
  assert.equal(r.status, 403);
  assert.equal((await devices.logo.read()).run, false, "el comando no llegó al LOGO!");
  assert.equal(store.audit()[0].result, "denied");
  assert.equal((await call("/api/audit", { token: t })).status, 403);
});

test("el operador manda y queda registrado quién y qué", async () => {
  const t = await login("o", "opass");
  assert.equal((await call("/api/command", { token: t, body: { type: "start" } })).status, 200);
  assert.equal((await devices.logo.read()).run, true);
  const a = store.audit()[0];
  assert.equal(a.user, "o");
  assert.equal(a.action, "start");
  assert.equal(a.result, "ok");
});

test("el operador no puede pasarse del rango de velocidad", async () => {
  const t = await login("o", "opass");
  const r = await call("/api/command", { token: t, body: { type: "setpoint", hz: 500 } });
  assert.equal(r.status, 400);
  assert.notEqual((await devices.logo.read()).setpointHz, 500);
  assert.equal(store.audit()[0].result, "invalid");
});

test("un pedido sin token queda auditado", async () => {
  await call("/api/command", { body: { type: "start" } });
  const a = store.audit()[0];
  assert.equal(a.action, "sin-token");
  assert.equal(a.result, "denied");
});

test("rechaza tokens firmados con otra clave o sin firma", async () => {
  const header = Buffer.from('{"alg":"none","typ":"JWT"}').toString("base64url");
  const body = Buffer.from('{"user":"o","role":"operator"}').toString("base64url");
  assert.equal((await call("/api/status", { token: `${header}.${body}.` })).status, 401);
  const otro = jwt.sign({ user: "o", role: "operator" }, "otra-clave", { algorithm: "HS256" });
  assert.equal((await call("/api/status", { token: otro })).status, 401);
});

test("JSON mal formado y cuerpos enormes dan error limpio", async () => {
  const t = await login("o", "opass");
  const headers = { "Content-Type": "application/json", Authorization: `Bearer ${t}` };
  const malo = await fetch(base + "/api/command", { method: "POST", headers, body: "{no es json" });
  assert.equal(malo.status, 400);
  assert.deepEqual(await malo.json(), { error: "pedido inválido" });
  const grande = await fetch(base + "/api/command", { method: "POST", headers, body: JSON.stringify({ type: "x".repeat(5000) }) });
  assert.equal(grande.status, 413);
});

test("usa cabeceras de seguridad", async () => {
  const r = await fetch(base + "/");
  assert.match(r.headers.get("content-security-policy") ?? "", /default-src 'self'/);
  assert.equal(r.headers.get("x-content-type-options"), "nosniff");
  assert.equal(r.headers.get("x-powered-by"), null);
});

test("si el LOGO! no responde, el comando da 502 y queda auditado como error", async () => {
  const roto = createDevices("sim");
  roto.logo.send = async () => { throw new Error("timeout modbus"); };
  const auth = new Auth([Auth.makeUser("o", "operator", "opass")], "secreto-de-test");
  const s2 = new Store();
  const srv = createApp({ devices: roto, store: s2, auth }).listen(0);
  const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  const tk = (await (await fetch(url + "/api/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ user: "o", password: "opass" }) })).json() as any).token;
  const r = await fetch(url + "/api/command", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${tk}` }, body: JSON.stringify({ type: "start" }) });
  assert.equal(r.status, 502);
  assert.equal(s2.audit()[0].result, "error");
  srv.close();
});

test("el estado incluye horas de marcha y límites", async () => {
  const t = await login("v", "vpass");
  const { data } = await call("/api/status", { token: t });
  assert.equal(typeof data.runSeconds, "number");
  assert.deepEqual(data.limits, { minHz: 5, maxHz: 50 });
});

test("5 logins fallidos bloquean la IP", async () => {
  for (let i = 0; i < 5; i++) await call("/api/login", { body: { user: "o", password: "x" } });
  assert.equal((await call("/api/login", { body: { user: "o", password: "opass" } })).status, 429);
});
