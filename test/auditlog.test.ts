import test from "node:test";
import assert from "node:assert/strict";
import { auditLine } from "../src/auditlog.js";

const T = "2026-01-01T00:00:00.000Z";

test("comando válido -> modbus_write ok", () => {
  const o = JSON.parse(auditLine({ user: "operator", role: "operator", action: "setpoint", result: "ok", detail: '{"type":"setpoint","hz":30}', ip: "::ffff:10.0.0.5" }, T));
  assert.equal(o.event, "modbus_write");
  assert.equal(o.src_ip, "10.0.0.5");
  assert.equal(o.register, "40001");
  assert.equal(o.value, 30);
  assert.equal(o.setpoint_status, "ok");
});

test("consigna fuera de rango -> out_of_range", () => {
  const o = JSON.parse(auditLine({ user: "operator", role: "operator", action: "setpoint", result: "invalid", detail: '{"type":"setpoint","hz":500} -> hz fuera de rango (5-50)', ip: "::1" }, T));
  assert.equal(o.setpoint_status, "out_of_range");
  assert.equal(o.value, 500);
  assert.equal(o.src_ip, "127.0.0.1");
});

test("login -> scada_auth, no modbus_write", () => {
  const o = JSON.parse(auditLine({ user: "x", role: "-", action: "login", result: "denied", detail: "", ip: "1.2.3.4" }, T));
  assert.equal(o.event, "scada_auth");
});
