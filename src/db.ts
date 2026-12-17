import { DatabaseSync } from "node:sqlite";
import { appendAudit } from "./auditlog.js";
import type { DriveState, LogoState } from "./devices/types.js";

export interface AuditRow {
  ts: string;
  user: string;
  role: string;
  action: string;
  result: "ok" | "denied" | "invalid" | "error";
  detail: string;
  ip: string;
}

export interface HistoryRow {
  ts: string;
  frequencyHz: number;
  currentA: number;
  fault: string | null;
  run: number;
  emergency: number;
}

export class Store {
  private db: DatabaseSync;

  constructor(path = ":memory:", private auditLogPath?: string) {
    this.db = new DatabaseSync(path);
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS history (
        ts TEXT, frequencyHz REAL, currentA REAL, fault TEXT, run INTEGER, emergency INTEGER);
      CREATE TABLE IF NOT EXISTS audit (
        ts TEXT, user TEXT, role TEXT, action TEXT, result TEXT, detail TEXT, ip TEXT);
    `);
  }

  addHistory(logo: LogoState, drive: DriveState): void {
    this.db
      .prepare("INSERT INTO history VALUES (?,?,?,?,?,?)")
      .run(new Date().toISOString(), drive.frequencyHz, drive.currentA, drive.fault, +logo.run, +logo.emergency);
  }

  // Segundos de marcha acumulados (una fila de historial por segundo).
  runSeconds(): number {
    const r = this.db.prepare("SELECT COUNT(*) AS n FROM history WHERE run = 1").get() as { n: number };
    return r.n;
  }

  history(limit = 200): HistoryRow[] {
    return this.db.prepare("SELECT * FROM history ORDER BY rowid DESC LIMIT ?").all(limit) as unknown as HistoryRow[];
  }

  addAudit(row: Omit<AuditRow, "ts">): void {
    this.db
      .prepare("INSERT INTO audit VALUES (?,?,?,?,?,?,?)")
      .run(new Date().toISOString(), row.user, row.role, row.action, row.result, row.detail, row.ip);
    if (this.auditLogPath) appendAudit(this.auditLogPath, row);
  }

  audit(limit = 100): AuditRow[] {
    return this.db.prepare("SELECT * FROM audit ORDER BY rowid DESC LIMIT ?").all(limit) as unknown as AuditRow[];
  }
}
