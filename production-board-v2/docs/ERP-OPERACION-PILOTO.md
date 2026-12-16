# Operación del piloto: desastre, réplica, límites y alertas

Hoja de ruta previa a producción (hoja «Correcciones», filas 21, 22, 26, 32, 34, 35 y 36), 2026-11-18. Complementa
`ERP-PRODUCCION.md`: §4.5 (registro y salud), §4.6 (proceso), §4.7 (despliegue y vuelta atrás) y §4.8 (respaldos).
Aquí no se repite lo que ya está allí.

## 1. Variable nueva obligatoria: `ERP_ARCHIVOS_PROVEEDOR` (fila 21)

Con `APP_ENV=produccion`, la API **no arranca** si falta `ERP_ARCHIVOS_PROVEEDOR`, y lo dice en su línea
`arranque_fallido`. Antes, al omitirla se elegía `bytea` sin avisar.

| Valor | Cuándo |
|---|---|
| `s3` | Lo que usa hoy Railway «production» (leído el 2026-11-18): bucket de pruebas `inovatech-erp-archivos-pruebas-…` en mx-central-1, AES256. Para producción hace falta un bucket propio, versionado y cifrado (fila 31; `ERP-ARCHIVOS-ALMACENAMIENTO.md`). |
| `bytea` | Archivos dentro de la base. Sigue admitido, pero hay que declararlo. |
| `disco` | Volumen del servidor; el respaldo queda a cargo de la operación. |

Railway «production» ya declara `ERP_ARCHIVOS_PROVEEDOR=s3`, así que este cambio no le impide arrancar. Cualquier
instalación nueva en producción (por ejemplo, la de Amazon) debe declararla; si falta, la API no arranca y Railway
conserva el despliegue anterior. `desarrollo` sigue con `bytea` de fábrica.

## 2. Una sola réplica de la API (fila 36)

La API debe correr con **una réplica** en Railway (Settings › Deploy › Replicas = 1). Esto no depende del tamaño de la
máquina: en el plan Pro puede crecer en memoria y CPU sin tope (decisión de David, 2026-11-18). Con dos réplicas
pasaría esto:
- las cachés de lectura del proceso (`salud-cache`, `instantanea-cache`, refrescadores del tablero y de lecturas) no se
  comparten, y cada réplica las calcularía por su cuenta;
- el despachador del outbox y el planificador correrían dos veces; sus bloqueos en la base evitan el daño, pero duplican
  la carga;
- las conexiones a PostgreSQL se duplican: 20 por réplica (`DB_POOL_MAX`).

Pasar a varias réplicas es un cambio de diseño, no de configuración: antes hay que mover esas cachés a la base o a un
servicio compartido. Queda como «después del piloto» si la medición lo pide.

## 3. Limpieza de listados vencidos (fila 26)

Cada listado paginado guarda un corte de 5 minutos (`read_queries` y `read_query_items`). Con el proceso servidor, un
temporizador borra cada minuto los cortes vencidos, en tandas de 1 000 y hasta 20 tandas por pasada. Lo hace aunque
nadie abra listados. El registro lleva `consultas_vencidas_borradas` (con el número de filas) o
`limpieza_consultas_fallo`. Las pruebas en proceso conservan la limpieza dentro del comando.

## 4. Límites por IP del proxy (filas 34 y 35)

`deploy/railway/web/default.conf.template` responde 429 al pasar estos límites:

| Ruta | Límite |
|---|---|
| `/auth/login` | 10/min, ráfaga 5 |
| `POST /api/v1/archivos` y `POST /api/v1/captura/preparaciones/:id/archivos` (76 MB; misma zona) | 2/min, ráfaga 3 |
| `POST /auth/invitacion` | 5/min, ráfaga 3 |
| `POST` de importación desde Excel (clientes y doctores, revisar y confirmar) y `POST /api/v1/captura/exocad/workparams` (8 MB; misma zona) | 10/min, ráfaga 10 |

El resto de `/api` no tiene límite en el proxy. `node dev/erp/probar-limites-nginx.mjs` lo comprueba con la misma
imagen de nginx (14/14 el 2026-12-15).

**Falta comprobarlo en el portal vivo.** El proxy limita por la cabecera `X-Real-IP` cuando viene en la petición. Si el
borde de Railway **no** reemplaza la que manda el cliente, cambiarla en cada intento evita el límite. Hay dos maneras de
comprobarlo, cualquiera basta:
1. Mandar 8 peticiones a `https://<portal>/auth/login` con la misma `X-Real-IP` inventada y otras 8 con una distinta en
   cada una. Si las segundas nunca reciben 429, Railway deja pasar la cabecera y el mapa `$client_ip_for_limits` debe
   cambiar.
2. Revisar la documentación vigente de Railway sobre `X-Real-IP` y `X-Forwarded-For`.

El bloqueo por intentos fallidos lo hace Keycloak (`ERP-PRODUCCION.md` §4.4). El realm del repositorio lo trae
encendido (`deploy/railway/keycloak/realm.json`: 10 fallos, espera de 1 a 15 minutos). Keycloak importa el realm solo
la primera vez, así que hay que confirmarlo en el Keycloak vivo: Realm settings › Security defenses › Brute force
detection.

## 5. Procedimiento de desastre (fila 32)

Responsable: David o quien designe (AUD-17). Antes de tocar nada:
1. Anotar la hora y lo que se ve.
2. Copiar el `request_id` de un error, si lo hay.
3. Avisar al laboratorio que se captura en papel, con folio a mano, hasta nuevo aviso.

| Síntoma | Primera revisión | Acción |
|---|---|---|
| El portal no abre | Estado de Railway y del servicio `web` | Volver a desplegar el último despliegue sano del servicio (Railway › Deployments › Redeploy). |
| El portal abre pero todo da 503 | `GET /api/v1/salud` y el registro de `api` | Con `BASE_NO_DISPONIBLE`, seguir en la fila «Base caída». Con `arranque_fallido`, leer el motivo: falta una variable o la versión del esquema no coincide (§4.7). |
| Nadie puede iniciar sesión, pero las sesiones abiertas funcionan | `proveedor_identidad_no_disponible` en el registro | Revisar el servicio `keycloak`. Las sesiones abiertas siguen; la API reintenta sola (§4.6). |
| Base caída | Estado del servicio PostgreSQL y de su volumen | Reiniciar el servicio. Si el volumen está lleno, ampliarlo (fila 30) y reiniciar. |
| Datos borrados o dañados por error | Hora del daño y qué módulo | Detener la API. Restaurar a un instante anterior: PITR si está contratado, si no el último respaldo (§4.8). Volver a capturar desde papel lo posterior. |
| Despliegue nuevo rompió algo | Huella del código en el portal (`erp-huella`) | Vuelta atrás según §4.7: redeploy del anterior y, si hubo migración, restaurar la instantánea previa. |
| Secreto expuesto | Cuál y dónde | Rotarlo en Railway (OIDC, base o S3), volver a desplegar y revisar la bitácora del periodo. |
| Railway entero caído | Página de estado de Railway | Esperar. El plan B es restaurar el último respaldo externo en otra nube: requiere el respaldo fuera de Railway (fila 8, decide David). |

Al terminar:
1. Registrar en la bitácora del laboratorio qué pasó, cuánto duró y qué se perdió.
2. Si se restauró, anotar la duración real contra el objetivo de 4 horas.

**Simulacro (fila 33):** restaurar el último respaldo en un entorno aparte de Railway y medir el tiempo. Antes del piloto
y luego cada 3 meses. Requiere el entorno, así que lo autoriza David.

## 6. Alertas (fila 22, decide David)

Desde el 2026-12-15, UptimeRobot (plan gratuito, elegido por David) consulta `GET https://<portal>/api/v1/salud` cada
5 minutos y le avisa por correo a David:
- si el portal o la base no responden bien;
- si la respuesta contiene `no_disponible`, es decir, si el proveedor de identidad está caído.

El aviso se probó con una falla provocada y el correo llegó. Falta, más adelante, alertar sobre el registro por 503
repetidos en otras rutas. Si cambia el dominio del portal, hay que cambiar la dirección en los dos monitores.
