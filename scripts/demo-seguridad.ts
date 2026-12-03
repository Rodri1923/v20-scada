// Demo: intentos de comando no autorizado contra el gateway y qué queda auditado.
// Correr con: npm run demo:seguridad
import type { AddressInfo } from "node:net";
import { createConnection } from "node:net";
import { createDevices } from "../src/devices/index.js";
import { Store } from "../src/db.js";
import { Auth } from "../src/security/auth.js";
import { createApp } from "../src/gateway.js";

const devices = createDevices("sim");
const store = new Store();
const auth = new Auth([Auth.makeUser("visor", "viewer", "v"), Auth.makeUser("op", "operator", "o")], "demo");
const server = createApp({ devices, store, auth }).listen(0);
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

async function post(path: string, body: unknown, token?: string) {
  const r = await fetch(base + path, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
  return `${r.status} ${JSON.stringify(await r.json())}`;
}
const tokenOf = async (user: string, password: string) => JSON.parse((await post("/api/login", { user, password }))
  .slice(4)).token as string;

console.log("\n1) Atacante sin login intenta arrancar el motor:");
console.log("  ", await post("/api/command", { type: "start" }));

console.log("2) Usuario 'visor' (solo lectura) intenta arrancar:");
console.log("  ", await post("/api/command", { type: "start" }, await tokenOf("visor", "v")));

console.log("3) Operador intenta consigna de 500 Hz (el máximo es 50):");
console.log("  ", await post("/api/command", { type: "setpoint", hz: 500 }, await tokenOf("op", "o")));

console.log("4) Intento de hablar Modbus TCP directo al gateway (puerto 502):");
await new Promise<void>((resolve) => {
  const s = createConnection({ host: "127.0.0.1", port: 502, timeout: 1000 });
  s.on("connect", () => { console.log("   conectó (¡mal!)"); s.destroy(); resolve(); });
  s.on("error", (e) => { console.log("   rechazado:", (e as NodeJS.ErrnoException).code); resolve(); });
  s.on("timeout", () => { console.log("   sin respuesta"); s.destroy(); resolve(); });
});

console.log("\nEstado real del motor:", JSON.stringify(await devices.logo.read()));
console.log("\nAuditoría (lo más nuevo primero):");
for (const a of store.audit()) console.log(`   ${a.ts} ${a.user.padEnd(8)} ${a.action.padEnd(9)} ${a.result.padEnd(8)} ${a.detail}`);
server.close();
