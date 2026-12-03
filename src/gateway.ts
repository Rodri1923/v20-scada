import express, { type NextFunction, type Request, type Response } from "express";
import { fileURLToPath } from "node:url";
import type { Devices } from "./devices/index.js";
import { Store } from "./db.js";
import { Auth } from "./security/auth.js";
import { canSend, DEFAULT_LIMITS, validateCommand, type Limits } from "./security/policy.js";

export interface GatewayDeps {
  devices: Devices;
  store: Store;
  auth: Auth;
  limits?: Limits;
}

// Toda la API. Los equipos solo se tocan desde acá: ningún cliente habla Modbus.
export function createApp({ devices, store, auth, limits = DEFAULT_LIMITS }: GatewayDeps) {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "2kb" }));
  app.use((_req, res, next) => {
    res.set({
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "Strict-Transport-Security": "max-age=31536000",
      "Content-Security-Policy": "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    });
    next();
  });
  app.use(express.static(fileURLToPath(new URL("../public", import.meta.url))));

  // Exige token válido. Los intentos sin token también quedan auditados.
  const requireAuth = (req: Request, res: Response, next: NextFunction): void => {
    const s = auth.verify(req);
    if (!s) {
      store.addAudit({ user: "-", role: "-", action: "sin-token", result: "denied", detail: `${req.method} ${req.path}`, ip: req.ip ?? "?" });
      return void res.status(401).json({ error: "no autenticado" });
    }
    req.session = s;
    next();
  };

  app.post("/api/login", (req, res) => {
    const { user, password } = req.body ?? {};
    const ip = req.ip ?? "?";
    const name = String(user ?? "").slice(0, 64); // el nombre lo escribe el cliente: se acota
    const out = auth.login(name, String(password ?? ""), ip);
    if (out === "locked") {
      store.addAudit({ user: name, role: "-", action: "login", result: "denied", detail: "IP bloqueada", ip });
      return void res.status(429).json({ error: "demasiados intentos, esperá un minuto" });
    }
    store.addAudit({ user: name, role: "-", action: "login", result: out ? "ok" : "denied", detail: "", ip });
    if (!out) return void res.status(401).json({ error: "usuario o clave incorrectos" });
    res.json({ token: out });
  });

  app.get("/api/status", requireAuth, async (_req, res) => {
    try {
      const [logo, drive] = await Promise.all([devices.logo.read(), devices.drive.read()]);
      res.json({ logo, drive, runSeconds: store.runSeconds(), limits });
    } catch {
      res.status(502).json({ error: "no se pudo leer los equipos" });
    }
  });

  app.get("/api/history", requireAuth, (_req, res) => res.json(store.history()));

  app.post("/api/command", requireAuth, async (req, res) => {
    const { user, role } = req.session!;
    const ip = req.ip ?? "?";
    const detail = JSON.stringify(req.body);
    const action = typeof req.body?.type === "string" ? req.body.type : "?";

    if (!canSend(role)) {
      store.addAudit({ user, role, action, result: "denied", detail, ip });
      return void res.status(403).json({ error: "tu rol no puede enviar comandos" });
    }
    const v = validateCommand(req.body, limits);
    if (!v.ok) {
      store.addAudit({ user, role, action, result: "invalid", detail: `${detail} -> ${v.reason}`, ip });
      return void res.status(400).json({ error: v.reason });
    }
    try {
      await devices.logo.send(v.cmd);
    } catch (e) {
      store.addAudit({ user, role, action, result: "error", detail: `${detail} -> ${(e as Error).message}`, ip });
      return void res.status(502).json({ error: "no se pudo hablar con el LOGO!" });
    }
    store.addAudit({ user, role, action, result: "ok", detail, ip });
    res.json({ ok: true });
  });

  // Auditoría: solo el operador la ve.
  app.get("/api/audit", requireAuth, (req, res) => {
    if (req.session!.role !== "operator") return void res.status(403).json({ error: "sin permiso" });
    res.json(store.audit());
  });

  // JSON mal formado u otro error: respuesta JSON simple, sin detalles internos.
  app.use((err: { status?: number }, _req: Request, res: Response, _next: NextFunction) => {
    const status = err.status && err.status < 500 ? err.status : 500;
    res.status(status).json({ error: status === 500 ? "error interno" : "pedido inválido" });
  });

  return app;
}
