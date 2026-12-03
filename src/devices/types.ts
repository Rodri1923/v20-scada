// Contrato entre el gateway y los equipos. El gateway solo conoce estas
// interfaces; si hay simulador o hardware real lo decide devices/index.ts.

export interface LogoState {
  run: boolean; // salida "marcha" hacia el V20
  emergency: boolean; // emergencia enclavada (hay que hacer reset)
  setpointHz: number; // consigna de velocidad
  lights: { running: boolean; fault: boolean };
}

export interface DriveState {
  frequencyHz: number;
  currentA: number;
  fault: string | null; // ej. "F1"; null si no hay falla
}

export type Command =
  | { type: "start" }
  | { type: "stop" }
  | { type: "emergency" }
  | { type: "reset" }
  | { type: "setpoint"; hz: number };

// El LOGO! se lee y se comanda (Modbus TCP).
export interface LogoPort {
  read(): Promise<LogoState>;
  send(cmd: Command): Promise<void>;
}

// El V20 solo se lee (Modbus RTU). Lo comanda el LOGO! por sus entradas.
export interface DrivePort {
  read(): Promise<DriveState>;
}
