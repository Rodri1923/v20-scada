import type { DrivePort, LogoPort } from "./types.js";
import { SimPlant } from "./simulator.js";

export interface Devices {
  logo: LogoPort;
  drive: DrivePort;
  // Solo existe en modo simulador (para avanzar el tiempo e inyectar fallas).
  sim?: SimPlant;
}

// Punto de intercambio simulador <-> hardware real.
export function createDevices(mode: string): Devices {
  if (mode === "sim") {
    const sim = new SimPlant();
    return { logo: sim.logoPort, drive: sim.drivePort, sim };
  }
  // TODO modo "real": LogoModbusTcp (Ethernet) y V20ModbusRtu (USB-RS485)
  // implementando LogoPort / DrivePort. Ver docs/hardware.md.
  throw new Error(`DEVICE_MODE="${mode}" todavía no implementado (usá "sim")`);
}
