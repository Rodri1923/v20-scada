import { test } from "node:test";
import assert from "node:assert/strict";
import { canSend, validateCommand } from "../src/security/policy.js";

test("acepta comandos válidos", () => {
  assert.deepEqual(validateCommand({ type: "start" }), { ok: true, cmd: { type: "start" } });
  assert.deepEqual(validateCommand({ type: "setpoint", hz: 40 }), { ok: true, cmd: { type: "setpoint", hz: 40 } });
});

test("rechaza velocidad fuera de rango o con tipo raro", () => {
  assert.equal(validateCommand({ type: "setpoint", hz: 80 }).ok, false);
  assert.equal(validateCommand({ type: "setpoint", hz: 1 }).ok, false);
  assert.equal(validateCommand({ type: "setpoint", hz: "50" }).ok, false);
  assert.equal(validateCommand({ type: "setpoint", hz: NaN }).ok, false);
});

test("rechaza comandos desconocidos y basura", () => {
  assert.equal(validateCommand({ type: "formatear" }).ok, false);
  assert.equal(validateCommand(null).ok, false);
  assert.equal(validateCommand("start").ok, false);
});

test("solo el operador manda", () => {
  assert.equal(canSend("operator"), true);
  assert.equal(canSend("viewer"), false);
});

test("los límites de velocidad son inclusivos", () => {
  assert.equal(validateCommand({ type: "setpoint", hz: 5 }).ok, true);
  assert.equal(validateCommand({ type: "setpoint", hz: 50 }).ok, true);
  assert.equal(validateCommand({ type: "setpoint", hz: 4.99 }).ok, false);
  assert.equal(validateCommand({ type: "setpoint", hz: 50.01 }).ok, false);
});

test("rechaza Infinity, negativos y setpoint sin hz", () => {
  assert.equal(validateCommand({ type: "setpoint", hz: Infinity }).ok, false);
  assert.equal(validateCommand({ type: "setpoint", hz: -10 }).ok, false);
  assert.equal(validateCommand({ type: "setpoint" }).ok, false);
});

test("ignora campos extra: el comando validado solo lleva lo permitido", () => {
  const v = validateCommand({ type: "start", hz: 999, admin: true });
  assert.deepEqual(v, { ok: true, cmd: { type: "start" } });
});

test("respeta límites configurados", () => {
  assert.equal(validateCommand({ type: "setpoint", hz: 40 }, { minHz: 10, maxHz: 30 }).ok, false);
});
