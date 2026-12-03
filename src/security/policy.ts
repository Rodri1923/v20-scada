import type { Command } from "../devices/types.js";

export type Role = "viewer" | "operator";

export interface Limits {
  minHz: number;
  maxHz: number;
}

export const DEFAULT_LIMITS: Limits = { minHz: 5, maxHz: 50 };

export type Validation = { ok: true; cmd: Command } | { ok: false; reason: string };

// Valida un comando que viene de afuera (JSON sin confiar en nada).
export function validateCommand(raw: unknown, limits: Limits = DEFAULT_LIMITS): Validation {
  if (typeof raw !== "object" || raw === null) return { ok: false, reason: "comando inválido" };
  const r = raw as Record<string, unknown>;
  switch (r.type) {
    case "start":
    case "stop":
    case "emergency":
    case "reset":
      return { ok: true, cmd: { type: r.type } };
    case "setpoint": {
      const hz = r.hz;
      if (typeof hz !== "number" || !Number.isFinite(hz)) return { ok: false, reason: "hz debe ser un número" };
      if (hz < limits.minHz || hz > limits.maxHz)
        return { ok: false, reason: `hz fuera de rango (${limits.minHz}-${limits.maxHz})` };
      return { ok: true, cmd: { type: "setpoint", hz } };
    }
    default:
      return { ok: false, reason: "tipo de comando desconocido" };
  }
}

// Quién puede qué. El viewer no manda nada.
export function canSend(role: Role): boolean {
  return role === "operator";
}
