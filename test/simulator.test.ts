import { test } from "node:test";
import assert from "node:assert/strict";
import { SimPlant } from "../src/devices/simulator.js";

const run = (p: SimPlant, seconds: number) => { for (let i = 0; i < seconds * 5; i++) p.tick(0.2); };

test("arranca y sube con rampa hasta la consigna", async () => {
  const p = new SimPlant();
  p.applyCommand({ type: "setpoint", hz: 30 });
  p.applyCommand({ type: "start" });
  run(p, 1);
  const mid = (await p.drivePort.read()).frequencyHz;
  assert.ok(mid > 0 && mid < 30, "a 1 s todavía está subiendo");
  run(p, 5);
  assert.equal((await p.drivePort.read()).frequencyHz, 30);
});

test("emergencia corta de inmediato y bloquea el arranque hasta el reset", async () => {
  const p = new SimPlant();
  p.applyCommand({ type: "start" });
  run(p, 5);
  p.applyCommand({ type: "emergency" });
  p.tick(0.2);
  assert.equal((await p.drivePort.read()).frequencyHz, 0);
  p.applyCommand({ type: "start" });
  assert.equal((await p.logoPort.read()).run, false);
  p.applyCommand({ type: "reset" });
  p.applyCommand({ type: "start" });
  assert.equal((await p.logoPort.read()).run, true);
});

test("una falla del V20 detiene el motor y se limpia con reset", async () => {
  const p = new SimPlant();
  p.applyCommand({ type: "start" });
  run(p, 5);
  p.injectFault("F1");
  p.tick(0.2);
  const d = await p.drivePort.read();
  assert.equal(d.frequencyHz, 0);
  assert.equal(d.fault, "F1");
  p.applyCommand({ type: "reset" });
  assert.equal((await p.drivePort.read()).fault, null);
});

test("la parada baja con rampa, no de golpe", async () => {
  const p = new SimPlant();
  p.applyCommand({ type: "start" });
  run(p, 5);
  p.applyCommand({ type: "stop" });
  run(p, 1);
  const f = (await p.drivePort.read()).frequencyHz;
  assert.ok(f > 0 && f < 30, `a 1 s de parar quedan ${f} Hz`);
  run(p, 5);
  assert.equal((await p.drivePort.read()).frequencyHz, 0);
});

test("cambiar la consigna en marcha sube o baja con rampa y sin pasarse", async () => {
  const p = new SimPlant();
  p.applyCommand({ type: "setpoint", hz: 20 });
  p.applyCommand({ type: "start" });
  run(p, 5);
  p.applyCommand({ type: "setpoint", hz: 45 });
  p.tick(0.2);
  assert.equal((await p.drivePort.read()).frequencyHz, 22);
  run(p, 10);
  assert.equal((await p.drivePort.read()).frequencyHz, 45);
  p.applyCommand({ type: "setpoint", hz: 10 });
  run(p, 10);
  assert.equal((await p.drivePort.read()).frequencyHz, 10);
});

test("con un paso de tiempo enorme no se pasa de la consigna", async () => {
  const p = new SimPlant();
  p.applyCommand({ type: "start" });
  p.tick(100);
  assert.equal((await p.drivePort.read()).frequencyHz, 30);
});

test("la corriente es proporcional a la frecuencia", async () => {
  const p = new SimPlant();
  assert.equal((await p.drivePort.read()).currentA, 0);
  p.applyCommand({ type: "setpoint", hz: 50 });
  p.applyCommand({ type: "start" });
  run(p, 10);
  assert.equal((await p.drivePort.read()).currentA, 0.45);
});

test("no arranca con una falla activa hasta hacer reset", async () => {
  const p = new SimPlant();
  p.injectFault("F7");
  p.applyCommand({ type: "start" });
  assert.equal((await p.logoPort.read()).run, false);
  assert.equal((await p.logoPort.read()).lights.fault, true);
  p.applyCommand({ type: "reset" });
  p.applyCommand({ type: "start" });
  assert.equal((await p.logoPort.read()).run, true);
});

test("la emergencia con el motor parado enclava igual, y la consigna se conserva", async () => {
  const p = new SimPlant();
  p.applyCommand({ type: "setpoint", hz: 42 });
  p.applyCommand({ type: "emergency" });
  const s = await p.logoPort.read();
  assert.equal(s.emergency, true);
  assert.equal(s.setpointHz, 42);
  assert.equal(s.lights.fault, true);
});

test("las luces reflejan marcha y falla", async () => {
  const p = new SimPlant();
  p.applyCommand({ type: "start" });
  run(p, 1);
  assert.equal((await p.logoPort.read()).lights.running, true);
  p.applyCommand({ type: "stop" });
  run(p, 10);
  assert.equal((await p.logoPort.read()).lights.running, false);
});

test("leer el estado devuelve una copia: modificarla no afecta al LOGO!", async () => {
  const p = new SimPlant();
  const s = await p.logoPort.read();
  s.run = true;
  assert.equal((await p.logoPort.read()).run, false);
});
