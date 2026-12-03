# Decisiones de diseño

Cada decisión dice qué se hizo, por qué, qué se pierde y qué preguntaría alguien en una entrevista.

## 1. Un gateway en el medio; nadie habla Modbus directo

- **Qué:** el navegador solo habla HTTP(S) con el gateway. Modbus corre en la red del tablero y solo el gateway tiene acceso.
- **Por qué:** Modbus no tiene autenticación ni cifrado. Cualquiera con acceso a la red puede escribir un registro. El gateway es el único punto donde se pueden poner login, roles, validación y auditoría.
- **Trade-off:** el gateway pasa a ser un punto único de falla y un blanco. Hay que mantenerlo parcheado y no exponerlo más de lo necesario.
- **Pregunta típica:** "¿Qué pasa si alguien ya está dentro de la red del tablero?" → El gateway no lo protege de eso. Hace falta segmentar la red (el LOGO! y el V20 solo accesibles desde el gateway) y que el PLC tenga sus propias protecciones.

## 2. El V20 es solo lectura desde el gateway

- **Qué:** el gateway lee frecuencia, corriente y fallas del V20, pero el V20 se comanda desde el LOGO! (entradas digitales/analógica). El gateway solo le habla al LOGO!.
- **Por qué:** la lógica de seguridad (emergencia, enclavamientos) vive en el PLC. Si el gateway se compromete, no puede saltearse esa lógica escribiendo directo en el variador.
- **Trade-off:** un camino más (web → LOGO! → V20), más latencia y más cosas que configurar en el LOGO!.
- **Importante:** la emergencia por software **no es una función de seguridad**. En un equipo real debe existir un paro de emergencia físico que corte la energía.

## 3. JWT con vencimiento de 1 hora

- **Qué:** al hacer login se devuelve un JWT firmado con HS256 que dura 1 hora. Solo se aceptan tokens HS256 (se rechaza `alg: none`). El token vive en memoria del navegador, no en `localStorage`.
- **Por qué:** es simple, no hace falta guardar sesiones en el servidor y alcanza para una API con dos roles.
- **Trade-off:** no hay revocación. Si se roba un token, sirve hasta que vence, y "cerrar sesión" solo lo descarta del lado del cliente. Tampoco hay renovación: a la hora hay que volver a entrar.
- **Alternativa:** sesiones en servidor con cookie `HttpOnly` y `SameSite`. Permiten revocar, pero obligan a guardar estado y a pensar en CSRF.
- **Pregunta típica:** "¿Por qué no `localStorage`?" → Un XSS se lleva el token. En memoria también es robable con XSS, pero dura menos y la CSP estricta (sin scripts inline) reduce la superficie.

## 4. Roles: viewer y operator

- **Qué:** el viewer mira el estado; el operator manda comandos y ve la auditoría. La verificación se hace **en el servidor** (`canSend`); ocultar botones en la interfaz es solo comodidad.
- **Por qué:** mínimo privilegio. Quien solo necesita mirar no debería poder mover un motor.
- **Trade-off:** dos roles fijos, sin administración de usuarios. Los usuarios y claves se cargan al arrancar desde variables de entorno.

## 5. Validación de comandos con lista cerrada

- **Qué:** solo se aceptan `start`, `stop`, `emergency`, `reset` y `setpoint` con `hz` numérico entre 5 y 50. Cualquier otro campo se ignora y el comando validado solo lleva lo permitido.
- **Por qué:** no se confía en nada que venga de afuera. Una consigna de 500 Hz no debe llegar al equipo aunque el operador esté autenticado.
- **Trade-off:** los límites están en el gateway, pero **no reemplazan** los límites configurados en el variador y el LOGO!. Con hardware real hay que configurarlos también ahí.

## 6. Auditoría de todo, incluso lo bloqueado

- **Qué:** cada intento queda en SQLite con hora, usuario, rol, acción, IP y resultado (`ok`, `denied`, `invalid`, `error`). También los intentos sin token.
- **Por qué:** los intentos bloqueados son lo más interesante para detectar a alguien probando. Un registro que solo guarda lo exitoso sirve poco.
- **Trade-off:** la tabla crece sin límite y no hay rotación ni exportación. El campo `user` del login lo escribe el cliente, por eso se acota a 64 caracteres y la interfaz escapa el HTML al mostrarlo.

## 7. Concurrencia entre operadores

- **Qué hay hoy:** Node procesa los pedidos de a uno y cada comando se manda al LOGO! en el orden que llega. **Gana el último** y no hay bloqueo de control ni aviso de que otro operador está mandando.
- **Por qué es aceptable por ahora:** es un tablero demo con pocos usuarios.
- **Qué haría falta:** un "operador en control" con toma y cesión explícita, o al menos mostrar quién mandó el último comando. Los comandos de emergencia deberían poder mandarse siempre.

## 8. Simulador detrás de interfaces

- **Qué:** el gateway usa `LogoPort` y `DrivePort`. El simulador las implementa y el hardware real las implementará igual.
- **Por qué:** permite desarrollar, probar y mostrar el proyecto sin el tablero, y cambiar a los equipos reales tocando un solo lugar (`src/devices/index.ts`).
- **Trade-off:** el simulador es una aproximación: rampa lineal, corriente proporcional a la frecuencia y RPM con deslizamiento de la placa. No reproduce latencias, timeouts ni errores reales de Modbus, que son justo lo que más cuesta con hardware.

## 9. Pocas dependencias

- **Qué:** Express, JWT, bcryptjs, y `node:sqlite` (incluido en Node). Sin frameworks de interfaz: HTML, CSS y JavaScript simple.
- **Por qué:** menos superficie de ataque, menos que actualizar y código que se puede leer entero.
- **Trade-off:** `node:sqlite` todavía es experimental en Node 22 y requiere 22.5 o más. El panel hecho a mano no escala si crece mucho.

## Qué falta para producción

- Conectar los equipos reales: Modbus TCP al LOGO! y Modbus RTU al V20, con timeouts, reintentos y reconexión.
- Renovar y revocar tokens; administración de usuarios con cambio de clave.
- Rate limit persistente (hoy es en memoria y se pierde al reiniciar) y por usuario además de por IP.
- Certificado TLS real (el de prueba es autofirmado) y reverse proxy.
- Rotación y exportación de la auditoría y del historial.
- Control de concurrencia entre operadores.
- Segmentación de red y paro de emergencia físico.

## Preguntas para practicar

1. ¿Qué ataque evita el gateway y cuál no?
2. ¿Por qué el V20 no se escribe desde la web?
3. ¿Qué pasa si se roba un token? ¿Cómo lo mitigarías?
4. ¿Qué hace tu validación con `{"type":"start","hz":999}`?
5. ¿Cómo probaste esto sin hardware y qué no te dice el simulador?
6. Dos operadores mandan comandos opuestos a la vez, ¿qué pasa?
7. ¿Cómo agregarías un tercer rol, por ejemplo "mantenimiento"?
