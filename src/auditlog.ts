import { appendFileSync } from "node:fs";
import type { AuditRow } from "./db.js";

// Registro lógico de cada comando (convención del lab SOC, no son direcciones reales del LOGO!).
const REGISTER: Record<string, string> = { setpoint: "40001", start: "40002", stop: "40002", emergency: "40003", reset: "40003" };

const normIp = (ip: string): string => (ip === "::1" ? "127.0.0.1" : ip.replace(/^::ffff:/, ""));

// Una línea JSON por evento de auditoría, pensada para que la lea un agente de Wazuh.
// Los comandos hacia el LOGO! salen como "modbus_write"; el resto (login, sin-token) como "scada_auth".
export function auditLine(row: Omit<AuditRow, "ts">, ts = new Date().toISOString()): string {
  const base = { ts, user: row.user, role: row.role, src_ip: normIp(row.ip), result: row.result };
  const reg = REGISTER[row.action];
  if (!reg) return JSON.stringify({ ...base, event: "scada_auth", action: row.action, detail: row.detail });
  let value: unknown = row.action;
  try {
    const body = JSON.parse(row.detail.split(" -> ")[0]);
    if (row.action === "setpoint") value = body.hz;
  } catch {
    /* detalle no JSON: se deja la acción como valor */
  }
  const outOfRange = row.result === "invalid" && row.action === "setpoint";
  return JSON.stringify({
    ...base,
    event: "modbus_write",
    action: row.action,
    register: reg,
    value,
    setpoint_status: row.action === "setpoint" ? (outOfRange ? "out_of_range" : "ok") : "n/a",
  });
}

export function appendAudit(path: string, row: Omit<AuditRow, "ts">): void {
  try {
    appendFileSync(path, auditLine(row) + "\n");
  } catch (e) {
    console.error("no se pudo escribir el log de auditoría:", (e as Error).message);
  }
}
