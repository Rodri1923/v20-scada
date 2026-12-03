# V20 SCADA

> Mini SCADA web **seguro** para un PLC Siemens LOGO! y un variador SINAMICS V20: entre el operador y los equipos hay un gateway con login, roles, validación de comandos y auditoría.

[![CI](https://github.com/Rodri1923/v20-scada/actions/workflows/ci.yml/badge.svg)](https://github.com/Rodri1923/v20-scada/actions/workflows/ci.yml)
![Node 22+](https://img.shields.io/badge/node-22%2B-3c873a)
[![Licencia MIT](https://img.shields.io/badge/licencia-MIT-blue)](LICENSE)

> **Estado:** el simulador y el gateway están listos y probados (42 tests). **La conexión a los equipos reales (Modbus TCP al LOGO!, Modbus RTU al V20) está pendiente**: se prueba en el tablero físico en el verano. Hasta entonces todo corre contra un simulador que imita al LOGO!, al V20 y al motor.

![Demo: arranque del motor y cambio de velocidad](docs/img/demo.gif)

| Oscuro | Claro | Celular |
|---|---|---|
| ![Dashboard oscuro](docs/img/dashboard-oscuro.png) | ![Dashboard claro](docs/img/dashboard-claro.png) | <img src="docs/img/celular.png" width="220" alt="Vista en celular"> |

El foco del proyecto es la **ciberseguridad del gateway**: nadie habla Modbus directo con los equipos, todo pasa por una API con login, roles, validación y auditoría. Las decisiones de diseño y sus límites están en [docs/decisiones.md](docs/decisiones.md).

El panel tiene estilo macOS: barra lateral (Dashboard, Alarmas, Controles, Auditoría, Configuración), tarjetas KPI, medidores de arco, interruptores tipo iOS y tema claro/oscuro. Las RPM se estiman con 4 polos y el deslizamiento de la placa (1360 RPM a 50 Hz), que crece con la carga (`public/app.js`).

La capa de equipos es intercambiable por los reales (ver [docs/hardware.md](docs/hardware.md)).

## Cómo funciona

```
 Navegador (HTTPS)                 Gateway (Node.js + TypeScript)                  Equipos
┌──────────────┐   login / JWT   ┌──────────────────────────────────┐
│  visor       │ ──────────────► │ 1. Auth + roles (viewer/operator)│
│  (solo mira) │                 │ 2. Validación de comandos        │   Modbus TCP   ┌─────────┐
│  operador    │ ◄────────────── │ 3. Auditoría (SQLite)            │ ─────────────► │ LOGO!   │
│  (manda)     │   estado vivo   │ 4. Historial (SQLite)            │                └────┬────┘
└──────────────┘                 │                                  │                     │ entradas
                                 │  Puertos: LogoPort / DrivePort   │   Modbus RTU        ▼ digitales
                                 │  (simulador ⇄ hardware real)     │ ─────────────► ┌─────────┐
                                 └──────────────────────────────────┘  (USB-RS485)   │ V20 + 🔧│
                                                                        solo lectura └─────────┘
```

- **El LOGO! tiene la lógica** (marcha, parada, emergencia, consigna) y comanda al V20.
- **El gateway lee el V20** (frecuencia, corriente, fallas) y **comanda al LOGO!**; el V20 nunca se escribe desde la web.
- **Ningún cliente habla Modbus**: el gateway solo expone HTTP(S). Modbus corre en la red del tablero.

## Seguridad implementada

| Medida | Dónde |
|---|---|
| Login con clave hasheada (bcrypt) y token JWT de 1 h | `src/security/auth.ts` |
| Bloqueo de IP tras 5 logins fallidos en 1 min | `src/security/auth.ts` |
| Roles: **viewer** solo mira, **operator** manda | `src/security/policy.ts` |
| Validación de comandos (tipos, rango de velocidad 5–50 Hz) | `src/security/policy.ts` |
| Auditoría de todo: quién, qué, cuándo, IP y resultado (`ok` / `denied` / `invalid` / `error`), incluidos los intentos sin token | `src/gateway.ts`, `src/db.ts` |
| HTTPS (TLS), cabeceras de seguridad y CSP estricta (sin scripts ni estilos inline) | `src/server.ts`, `src/gateway.ts` |
| Token JWT solo HS256; claves y secreto por variables de entorno; en producción son obligatorios y el secreto debe tener 32+ caracteres | `src/server.ts` |

Límites conocidos (a mejorar): el rate limit es en memoria (se pierde al reiniciar), no hay renovación de token (a la hora hay que volver a entrar) y el certificado de prueba es autofirmado.

### Demo: comando no autorizado bloqueado

```bash
npm run demo:seguridad
```

Muestra cuatro intentos: sin login (401), viewer intentando arrancar (403), operador pidiendo 500 Hz (400) y un intento de conectar Modbus TCP directo al gateway (rechazado). Al final imprime la auditoría y el estado real del motor, que **no cambió**.

## Cómo correrlo

Requiere Node.js 22.5 o superior. Para los tests e2e hace falta Chromium (`npx playwright install chromium`); si no está, esos tests se saltean.

```bash
npm install
npm test          # 42 tests (unitarios, API y e2e con navegador)
npm run dev       # http://localhost:8443  (modo simulador)
```

Usuarios de desarrollo: `viewer` / `viewer123` y `operator` / `operator123`.

Con HTTPS (certificado autofirmado de prueba):

```bash
npm run gen-cert
TLS_KEY=certs/key.pem TLS_CERT=certs/cert.pem npm run dev
```

Variables de entorno: `PORT`, `DEVICE_MODE` (`sim`), `DB_PATH`, `TLS_KEY`, `TLS_CERT`, `VIEWER_PASSWORD`, `OPERATOR_PASSWORD`, `JWT_SECRET`.
Con `NODE_ENV=production` las claves y el secreto son obligatorios.

## API

| Método y ruta | Rol | Qué hace |
|---|---|---|
| `POST /api/login` | — | `{user, password}` → `{token}` |
| `GET /api/status` | cualquiera | Estado del LOGO! y del V20 |
| `GET /api/history` | cualquiera | Últimas muestras guardadas |
| `POST /api/command` | operator | `start`, `stop`, `emergency`, `reset`, `{type:"setpoint", hz}` |
| `GET /api/audit` | operator | Últimos eventos auditados |

## Estructura

```
src/devices/types.ts       interfaces LogoPort / DrivePort (el contrato)
src/devices/simulator.ts   LOGO! + V20 + motor simulados (rampa, emergencia, fallas)
src/devices/index.ts       acá se cambia simulador por hardware real
src/security/              auth, roles y validación
src/gateway.ts             rutas de la API
src/db.ts                  historial y auditoría (SQLite)
public/index.html          panel web
test/                      tests (simulador, política, API, base de datos, e2e)
.github/workflows/ci.yml   CI: tipos, tests y npm audit
```

## Pendiente

- Implementar `LogoPort` (Modbus TCP) y `DrivePort` (Modbus RTU) reales.
