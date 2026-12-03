import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import type { Request } from "express";
import type { Role } from "./policy.js";

export interface User {
  name: string;
  role: Role;
  passwordHash: string;
}

export interface Session {
  user: string;
  role: Role;
}

declare module "express-serve-static-core" {
  interface Request {
    session?: Session;
  }
}

export class Auth {
  private fails = new Map<string, { count: number; since: number }>();

  constructor(
    private users: User[],
    private secret: string,
  ) {}

  static makeUser(name: string, role: Role, password: string): User {
    return { name, role, passwordHash: bcrypt.hashSync(password, 10) };
  }

  // Borra registros de fallos viejos para que el mapa no crezca sin límite.
  private prune(): void {
    for (const [ip, f] of this.fails) if (Date.now() - f.since >= 60_000) this.fails.delete(ip);
  }

  // Devuelve un token o null. Bloquea una IP tras 5 fallos en 1 minuto.
  login(name: string, password: string, ip: string): string | null | "locked" {
    this.prune();
    const f = this.fails.get(ip);
    if (f && Date.now() - f.since < 60_000 && f.count >= 5) return "locked";
    const u = this.users.find((x) => x.name === name);
    // bcrypt siempre se ejecuta para no filtrar por tiempo si el usuario existe
    const ok = bcrypt.compareSync(password, u?.passwordHash ?? "$2a$10$invalidinvalidinvalidinvalidinvalidinvalidinvalidinvali");
    if (!u || !ok) {
      const fresh = !f || Date.now() - f.since >= 60_000;
      this.fails.set(ip, { count: fresh ? 1 : f.count + 1, since: fresh ? Date.now() : f.since });
      return null;
    }
    this.fails.delete(ip);
    const session: Session = { user: u.name, role: u.role };
    return jwt.sign(session, this.secret, { algorithm: "HS256", expiresIn: "1h" });
  }

  // Lee el token del header. Solo acepta HS256 (nunca "alg: none").
  verify(req: Request): Session | null {
    const token = req.headers.authorization?.replace(/^Bearer /, "");
    try {
      const p = jwt.verify(token ?? "", this.secret, { algorithms: ["HS256"] }) as Session;
      return { user: p.user, role: p.role };
    } catch {
      return null;
    }
  }
}
