import type { Command, DrivePort, DriveState, LogoPort, LogoState } from "./types.js";

const RAMP_HZ_PER_S = 10; // rampa del variador
const NOMINAL_CURRENT_A = 0.45; // corriente a 50 Hz (motor chico de 0,12 kW)

// Planta simulada: LOGO! + V20 + motor. Imita el comportamiento que importa:
// la lógica vive en el LOGO!, el V20 sigue lo que el LOGO! le pide con rampa.
export class SimPlant {
  private logo: LogoState = {
    run: false,
    emergency: false,
    setpointHz: 30,
    lights: { running: false, fault: false },
  };
  private freq = 0;
  private fault: string | null = null;

  // Lógica del LOGO!: se ejecuta cuando llega un comando.
  applyCommand(cmd: Command): void {
    const l = this.logo;
    switch (cmd.type) {
      case "start":
        if (!l.emergency && !this.fault) l.run = true; // no arranca con emergencia ni falla
        break;
      case "stop":
        l.run = false;
        break;
      case "emergency":
        l.emergency = true;
        l.run = false;
        break;
      case "reset":
        l.emergency = false;
        this.fault = null;
        break;
      case "setpoint":
        l.setpointHz = cmd.hz;
        break;
    }
    this.refreshLights();
  }

  // Avanza el tiempo dt segundos (el servidor llama esto cada 200 ms).
  tick(dt: number): void {
    const target = this.logo.run && !this.logo.emergency && !this.fault ? this.logo.setpointHz : 0;
    // emergencia / falla: corte inmediato; si no, rampa
    if (this.logo.emergency || this.fault) {
      this.freq = 0;
    } else {
      const step = RAMP_HZ_PER_S * dt;
      this.freq += Math.max(-step, Math.min(step, target - this.freq));
    }
    this.refreshLights();
  }

  // Solo para demos/tests: simula una falla del variador.
  injectFault(code = "F1"): void {
    this.fault = code;
    this.logo.run = false;
    this.refreshLights();
  }

  private refreshLights(): void {
    this.logo.lights = { running: this.freq > 0.1, fault: this.logo.emergency || this.fault !== null };
  }

  logoPort: LogoPort = {
    read: async () => structuredClone(this.logo),
    send: async (cmd) => this.applyCommand(cmd),
  };

  drivePort: DrivePort = {
    read: async (): Promise<DriveState> => ({
      frequencyHz: round(this.freq),
      currentA: round((this.freq / 50) * NOMINAL_CURRENT_A),
      fault: this.fault,
    }),
  };
}

const round = (n: number) => Math.round(n * 100) / 100;
