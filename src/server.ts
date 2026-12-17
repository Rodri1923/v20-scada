import { mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import http from "node:http";
import https from "node:https";
import { randomBytes } from "node:crypto";
import { createDevices } from "./devices/index.js";
import { Store } from "./db.js";
import { Auth } from "./security/auth.js";
import { createApp } from "./gateway.js";

const prod = process.env.NODE_ENV === "production";
const need = (name: string, devDefault: string): string => {
  const v = process.env[name];
  if (v) return v;
  if (prod) throw new Error(`Falta la variable ${name}`);
  console.warn(`[dev] ${name} no definida, usando valor de desarrollo`);
  return devDefault;
};

const devices = createDevices(process.env.DEVICE_MODE ?? "sim");
const dbPath = process.env.DB_PATH ?? "data/scada.db";
mkdirSync(dirname(dbPath), { recursive: true }); // la carpeta data/ no viene en git
const store = new Store(dbPath, process.env.AUDIT_LOG); // AUDIT_LOG: ruta del log JSON (una línea por evento) para un SIEM
const jwtSecret = process.env.JWT_SECRET ?? (prod ? need("JWT_SECRET", "") : randomBytes(32).toString("hex"));
if (prod && jwtSecret.length < 32) throw new Error("JWT_SECRET debe tener al menos 32 caracteres");
const auth = new Auth(
  [
    Auth.makeUser("viewer", "viewer", need("VIEWER_PASSWORD", "viewer123")),
    Auth.makeUser("operator", "operator", need("OPERATOR_PASSWORD", "operator123")),
  ],
  jwtSecret,
);
const app = createApp({ devices, store, auth });

// Avanza el simulador y guarda historial.
setInterval(() => devices.sim?.tick(0.2), 200);
setInterval(async () => {
  try {
    store.addHistory(await devices.logo.read(), await devices.drive.read());
  } catch (e) {
    console.error("no se pudo leer los equipos:", (e as Error).message);
  }
}, 1000);

const port = Number(process.env.PORT ?? 8443);
const server =
  process.env.TLS_KEY && process.env.TLS_CERT
    ? https.createServer({ key: readFileSync(process.env.TLS_KEY), cert: readFileSync(process.env.TLS_CERT) }, app)
    : http.createServer(app);
if (!(process.env.TLS_KEY && process.env.TLS_CERT)) console.warn("[dev] sin TLS: usá npm run gen-cert y TLS_KEY/TLS_CERT");
server.listen(port, () => console.log(`SCADA gateway en puerto ${port} (modo ${process.env.DEVICE_MODE ?? "sim"})`));
