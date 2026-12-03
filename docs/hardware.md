# Pasar del simulador al hardware real

El gateway solo usa dos interfaces (`src/devices/types.ts`):

- `LogoPort`: `read()` estado del LOGO!, `send(cmd)` comandos.
- `DrivePort`: `read()` frecuencia, corriente y falla del V20.

Para usar los equipos reales:

1. Crear `src/devices/logo-modbus-tcp.ts` que implemente `LogoPort` (por ejemplo con la librería `modbus-serial`).
2. Crear `src/devices/v20-modbus-rtu.ts` que implemente `DrivePort` por el puerto serie USB-RS485.
3. Agregar el modo `real` en `createDevices` (`src/devices/index.ts`) leyendo host, puerto serie y baudrate de variables de entorno.

## Mapa de registros

Completar con los manuales oficiales antes de escribir código, y verificar con una lectura de prueba:

| Dato | Equipo | Registro / dirección | Notas |
|---|---|---|---|
| Frecuencia de salida | V20 | _por completar (manual V20)_ | Modbus RTU, parámetros del V20 para RS485 |
| Corriente de salida | V20 | _por completar_ | |
| Código de falla | V20 | _por completar_ | |
| Marcha / emergencia / consigna | LOGO! | _por completar (manual LOGO!)_ | Modbus TCP, mapeo de bloques de red en LOGO!Soft |

## Seguridad en la planta real

- El gateway es el único equipo con acceso al LOGO! y al V20; que la red del tablero no tenga ruta desde afuera.
- No exponer el puerto 502 (Modbus TCP) fuera de esa red.
- Con hardware real, la validación de rangos del gateway no reemplaza las protecciones del variador y del LOGO!: dejar configurados los límites también ahí.
