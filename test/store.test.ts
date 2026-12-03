import { test } from "node:test";
import assert from "node:assert/strict";
import { Store } from "../src/db.js";

test("la auditoría devuelve primero lo más nuevo y respeta el límite", () => {
  const s = new Store();
  for (let i = 0; i < 5; i++) s.addAudit({ user: "u", role: "operator", action: `a${i}`, result: "ok", detail: "", ip: "1.1.1.1" });
  const rows = s.audit(3);
  assert.equal(rows.length, 3);
  assert.equal(rows[0].action, "a4");
});

test("guarda el historial con falla y estado del LOGO!", () => {
  const s = new Store();
  s.addHistory(
    { run: true, emergency: false, setpointHz: 30, lights: { running: true, fault: false } },
    { frequencyHz: 12.5, currentA: 0.11, fault: "F1" },
  );
  const h = s.history()[0];
  assert.equal(h.frequencyHz, 12.5);
  assert.equal(h.fault, "F1");
  assert.equal(h.run, 1);
});

test("el SQL no se rompe con comillas en los datos (consultas parametrizadas)", () => {
  const s = new Store();
  s.addAudit({ user: "x'); DROP TABLE audit;--", role: "-", action: "login", result: "denied", detail: "", ip: "1.1.1.1" });
  assert.equal(s.audit().length, 1);
});

test("cuenta los segundos de marcha", () => {
  const s = new Store();
  const logo = (run: boolean) => ({ run, emergency: false, setpointHz: 30, lights: { running: run, fault: false } });
  const drive = { frequencyHz: 0, currentA: 0, fault: null };
  s.addHistory(logo(true), drive); s.addHistory(logo(true), drive); s.addHistory(logo(false), drive);
  assert.equal(s.runSeconds(), 2);
});
