# Instalación real (APP_ENV=produccion)

Qué necesita el sistema para correr con un laboratorio real y en qué orden se prepara. Esta guía describe lo que el
código exige. El desarrollo local está en `ERP-LOCAL-MAC.md`.

Destino decidido por David:
- **Arranque y piloto en Railway** (2026-10-29): portal, API, PostgreSQL y Keycloak propio (servicio `auth`), como en
  `ERP-RAILWAY-PRUEBAS.md`. Piloto: **2027-01-15** (David, 2026-11-18; antes ~2026-11-19). Hasta entonces Railway
  guarda datos de prueba desechables.
- **Destino final en Amazon** (2026-10-22), solo después de pasar las pruebas de implementación: archivos en S3 de
  Querétaro (`mx-central-1`) y lo pendiente de validar en `ERP-AWS-VALIDACION-PENDIENTE.md`. No se agrega nada nuevo atado
  a Railway.
- Falta el dominio. La lista previa a los datos reales está en §6.

## 1. Piezas

| Pieza | Qué es | Notas |
|---|---|---|
| PostgreSQL 18 | Una base para el laboratorio | Dos roles con nombre fijo: `innovatech_owner` (dueño: migra e instala) e `innovatech_api` (la API). TLS hacia la base por omisión (`DB_SSL=require`). La base va en UTF8 y PostgreSQL debe ser 17 o posterior: la migración 064 usa `normalize()` y la colación `pg_c_utf8`. Las migraciones las corre un solo migrador a la vez. |
| Proveedor OIDC | Cuentas de las personas (Keycloak u otro compatible) | Un cliente confidencial con redirección a `https://<origen>/auth/callback`. Lo opera David hasta elegir la nube (AUD-18). Segundo factor y bloqueo por intentos: §4.4. |
| API (Node 22) | `node apps/api/src/server.js` | Atiende `/api` y `/auth`; incluye el despachador de eventos y, desde la 076, el planificador de avisos, apagado de fábrica (§4.23). Escucha en `API_HOST:API_PORT` (por omisión `127.0.0.1:3120`), detrás de un proxy https. |
| Web | `npm run build` → `dist/apps/web` | Archivos estáticos. El mismo origen https sirve la web y reenvía `/api` y `/auth` a la API. Cabeceras y límites del proxy: §5. |

## 2. Variables de entorno de la API

Sin valores por omisión para credenciales: si falta una, la API no arranca y nombra la variable. Los secretos van en
el gestor de secretos del servicio donde corre, nunca en el repositorio ni en un archivo `.env`.

| Variable | Obligatoria | Ejemplo / valor por omisión | Uso |
|---|---|---|---|
| `APP_ENV` | sí | `produccion` | Entorno. `desarrollo` es la pila local. |
| `APP_ORIGIN` | sí | `https://portal.<dominio>` | Origen https del portal (sin ruta). Fija la redirección OIDC, la comprobación CSRF y el enlace de las invitaciones. |
| `OIDC_ISSUER` | sí | `https://<proveedor>/realms/<realm>` | Emisor OIDC (https). |
| `OIDC_CLIENT_ID` | sí | — | Cliente del portal en el proveedor. |
| `OIDC_CLIENT_SECRET` | sí, secreto | — | Secreto de ese cliente. |
| `OIDC_TIMEOUT_SEGUNDOS` | no | `5` | Tiempo de espera del descubrimiento del proveedor (§4.6). |
| `DB_HOST` | sí | — | Servidor de PostgreSQL. |
| `DB_PORT` | no | `5432` | |
| `DB_NAME` | sí | — | Base del laboratorio. |
| `DB_PASSWORD` | sí, secreto | — | Contraseña de `innovatech_api`, solo caracteres ASCII imprimibles. `migrar` le asigna su verificador SCRAM (§4.7). |
| `DB_SSL` | no | `require` | `require` (TLS verificado) o `disable`. |
| `DB_SSL_CA` | no | — | Certificado CA PEM del servidor PostgreSQL cuando usa una CA privada. Con `DB_SSL=require` se verifica el certificado y el nombre de `DB_HOST`; no se desactiva la verificación. |
| `DB_POOL_MAX` | no | `20` | Conexiones de la API (AUD-132). Se abren y se calientan al arrancar; PostgreSQL debe admitir al menos estas más las de respaldo y mantenimiento (de fábrica admite 100). |
| `DB_OWNER_PASSWORD` | solo administración, secreto | — | Contraseña de `innovatech_owner`. La piden `migrar`, `instalar`, `vincular-identidad` y la auditoría; la API no. |
| `API_HOST` / `API_PORT` | no | `127.0.0.1` / `3120` | Dónde escucha la API. |
| `LAB_TIMEZONE` | no | `America/Mexico_City` | Zona horaria del laboratorio (confirmada por el responsable). |

`OIDC_TIMEOUT_SEGUNDOS` la lee `apps/api/src/config.js`; sin ella, la API usa el valor de la tabla. Las variables de
segundo factor (`OIDC_SEGUNDO_FACTOR`, `OIDC_AMR_SEGUNDO_FACTOR`, `OIDC_ACR_SEGUNDO_FACTOR`) se retiraron (§4.4).

Comportamiento en producción:
- las cookies llevan `Secure`, `HttpOnly` y `SameSite=Lax`;
- el origen y el emisor OIDC solo se aceptan por https;
- la semilla de ejemplo y las recetas de referencia se niegan a correr;
- la API envía `Strict-Transport-Security` (§5).

## 3. Primera instalación

Desde `production-board-v2`, con las variables del §2 (incluida `DB_OWNER_PASSWORD`):

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run migrar        # crea el esquema, el rol innovatech_api (si falta) y le asigna DB_PASSWORD (verificador SCRAM)
npm run instalar -- --admin-nombre "Nombre del responsable" --admin-subject "<sub de su cuenta OIDC>" [--admin-correo …]
npm run build         # web estática en dist/apps/web
```

`instalar` corre una sola vez y crea solo lo estructural:

- el laboratorio;
- «Administración del laboratorio» y 9 roles **propuestos**, rotulados «· propuesta» para que el laboratorio los ajuste
  en Configuración;
- el primer administrador, con su cuenta OIDC;
- el almacén predeterminado («Almacén principal», renombrable);
- el modo de incorporación inicial (orden completa);
- una regla de aviso por cada tipo que emite el código (`apps/api/src/avisos-catalogo.js`, AUD-47): panel encendido,
  correo apagado y la audiencia de fábrica. No es un dato del laboratorio: hace visible y ajustable lo que ya pasa. Las
  que falten después las crea cada `npm run migrar` (AUD-64, §4.14);
- su entrada en la bitácora («laboratorio_instalado»). La entrada y la salida del comando dicen cuántas reglas de aviso
  se crearon.

No carga catálogo, precios, clientes, recetas ni ajustes: el administrador los captura en el portal. Mientras falte un
ajuste, la pantalla que lo necesita lo dice (409 `CONFIGURACION_PENDIENTE`).

El «sub» del administrador lo da el proveedor OIDC (en Keycloak: Usuarios › el usuario › ID). El resto del personal se
da de alta por invitación (§4.1): ninguna herramienta del dueño crea usuarios.

## 4. Operación

### 4.1 Alta del personal: por invitación

Decisión de David del 2026-10-06 (AUD-18). El sistema no envía correos. Desde el 2026-10-23 (David), la persona que no
tiene cuenta en el proveedor de identidad la crea desde la invitación: el proveedor debe permitir el registro (en
Keycloak, Realm settings › Login › User registration). Una cuenta registrada sin invitación vigente no entra al ERP: la
API solo abre sesión a cuentas ya vinculadas.

1. Configuración › Usuarios, roles y permisos › «Invitar usuario»: correo de contacto, nombre y roles. Las invitaciones
   vienen encendidas desde la instalación (David, 2026-10-23); se apagan en Configuración › Política de acceso. Un rol con
   «crear órdenes» basta para capturar para cualquier cliente: no hay que asignar nada más.
2. La pantalla muestra **una sola vez** un enlace de un solo uso, `https://<origen>/auth/invitacion#<código>`, que vence a
   las 72 horas. Administración lo copia y lo entrega a la persona por un medio confiable, en persona o por mensaje directo.
3. La persona abre el enlace y pulsa «Entrar con mi cuenta», o «Crear mi cuenta» si no tiene una (la API pide al
   proveedor su registro con `prompt=create`). Al volver, el sistema:
   - crea su usuario y lo vincula a esa cuenta (emisor + `sub`);
   - le asigna los roles de la invitación;
   - marca la invitación «vinculada»;
   - abre su sesión;
   - deja la entrada «invitacion_aceptada» en la bitácora.
4. Si el enlace se perdió, venció o se entregó a quien no era: en la lista de invitaciones, «Enlace nuevo». El anterior
   deja de servir. «Cancelar» invalida la invitación y su enlace.

Seguridad del vínculo:
- la base guarda solo la huella (sha256) del código y su vencimiento; el código no queda en la base, en la bitácora ni en
  el resultado guardado de la operación;
- el código viaja en el fragmento del enlace (`#…`), que el navegador no envía al servidor ni al proxy, así que no queda
  en sus registros;
- el código solo inicia el inicio de sesión: la invitación se consume en el callback, después de validar el token del
  proveedor, una sola vez y bajo bloqueo (función controlada `accept_user_invitation`, migración 057);
- se rechaza si quien invitó ya no administra accesos, si un rol cambió a permisos que solo concede el propietario, si la
  cuenta ya está vinculada a otra persona o si el código venció;

Las cuentas del **portal de clientes** son otro trabajo (A9 / DEC-CAP-39).

### 4.2 Recuperar el acceso de una persona

Si su cuenta del proveedor cambió o la anterior se comprometió (AUD-18, H-54):

```sh
npm run vincular-identidad -- --usuario <id del usuario> --subject <sub nuevo> [--motivo "…"]
```

En una sola transacción:
- reemplaza la cuenta: las anteriores dejan de abrir sesión;
- cierra todas las sesiones abiertas de la persona;
- deja la entrada «identidad_reemplazada» en la bitácora, con la cuenta nueva, las retiradas, las sesiones cerradas,
  el motivo y quién la ejecutó.

No concede permisos. Para quitar el acceso a alguien, se le suspende en Configuración › Usuarios: deshabilitarlo solo en
el proveedor no cierra su sesión del ERP.

### 4.3 Bitácora (Configuración › Auditoría)

Muestra quién, qué y cuándo a quien tiene `auditoria.leer`. Cada importe solo lo ve quien ya lo ve en su módulo
(AUD-03):
- montos de nómina y destajo: con «Pagos y costos» (`nomina.leer`);
- costos de inventario (la referencia de los artículos, los lotes, la valuación): con el permiso de costos
  (`inventario.costos`);
- precios de compra de las solicitudes y órdenes de compra: con el permiso de costos o con el de cuentas por pagar
  (`finanzas.cxp`, AUD-40). De fábrica, Administración, que tiene `finanzas.cxp` y `auditoria.leer`, pasa a verlos; el rol
  Finanzas tiene `finanzas.cxp`, pero no `auditoria.leer`;
- Finanzas, Caja, importes de órdenes y precios de lista: con el permiso de su módulo.

A los demás, la entrada les dice qué importes se ocultan, sin el valor.

La entrada «carga_inicial» dice de dónde salió el costo de cada línea (capturado, referencia o desconocido), sin montos:
la lee cualquiera con `auditoria.leer` (AUD-22).

### 4.4 Sesión y bloqueo por intentos (AUD-18)

Nadie entra con segundo factor y la sesión no vence por tiempo ni por inactividad: dura mientras el navegador siga
abierto, hasta que la computadora o la tablet se apaga o entra en suspensión (David, 2026-10-21, punto 1 de
`docs/tareas/CAPTURA-DECISIONES-CIERRE.md`; SPEC de Captura R-17). La cookie de sesión no tiene `maxAge` y
`sessions.expires_at` se guarda como `infinity`. La sesión se corta al:
- cerrar sesión;
- suspender o dar de baja a la persona (usuario inactivo o usuario del portal suspendido o dado de baja);
- revocar el contexto con el que trabaja (403 en cada petición de ese contexto).

**El proveedor** bloquea los intentos fallidos. En Keycloak: Realm settings › Security defenses › Brute force detection.
Modo temporal, nunca permanente; 10 fallos; espera que crece de 1 a 15 minutos. Son los valores del realm de desarrollo
(`dev/erp/preparar.mjs`). Con otro proveedor, el equivalente.

### 4.5 Registro de operación y salud

- **Salida estándar (una línea JSON por evento):**
  - `peticion`, una por petición: método, ruta (el patrón, sin la consulta), estado, duración y `request_id`;
  - rechazos de seguridad: `sesion_rechazada` (401), `permiso_rechazado` (403), `csrf_rechazado`,
    `inicio_sesion_rechazado` (con su motivo), `invitacion_rechazada` e `invitacion_aceptada`;
  - estado del proveedor: `proveedor_identidad_no_disponible` y `proveedor_identidad_disponible`.
  - Nunca llevan cuerpo, cookies, cabeceras, tokens ni códigos.
- **Salida de errores:** los 503 inesperados y las conexiones cortadas (`{"where":"pg-pool"}`).
- **`request_id`:** un UUID por petición, único entre reinicios y réplicas. Es el que recibe quien ve un 503.
- **Recolección:** el supervisor o la plataforma recoge stdout y stderr. Conviene alertar por 503 repetidos, por
  `proveedor_identidad_no_disponible` y por la salud.
- **Salud:** `GET /api/v1/salud`, sin sesión.
  - Responde 200 `{"estado":"ok","base":"ok","proveedor_identidad":"disponible|no_disponible"}`, o 503
    `BASE_NO_DISPONIBLE` si la base no responde en 2 s.
  - El proveedor de identidad se informa, pero no decide el estado.
- **Arranque fallido:** si la API no puede arrancar (configuración, base o versión del esquema), deja una línea
  `arranque_fallido` con el motivo y termina con código 1. No se queda escuchando.

### 4.6 Proceso de la API y proveedor de identidad

- **Supervisor:** correr la API bajo un supervisor que la reinicie si termina (systemd, el del contenedor o el de la
  plataforma).
- **Conexión cortada:** una conexión que la base corta ya no la tumba. Se descarta, queda la línea en el registro y la
  petición que la usaba responde 503 con su clave intacta. Otro fallo fatal sí termina el proceso.
- **Proveedor caído:** la API arranca aunque el proveedor no responda.
  - Las sesiones abiertas siguen funcionando: solo dependen de la base.
  - «Iniciar sesión» responde 503 `PROVEEDOR_IDENTIDAD_NO_DISPONIBLE` y, en el navegador, una página que lo explica.
  - El descubrimiento se reintenta solo, de 1 s a 30 s entre intentos, con 5 s de espera por intento
    (`OIDC_TIMEOUT_SEGUNDOS`) y 10 s por cada petición posterior al proveedor.
- **«Salir»:** cierra siempre la sesión local y después la del proveedor.

### 4.7 Despliegue, migraciones y vuelta atrás

La API **no arranca** si la base no tiene exactamente las migraciones de su código, con sus huellas (H-29). Cada error
dice qué hacer:
- `ESQUEMA_PENDIENTE`: faltan migraciones; hay que migrar;
- `ESQUEMA_MAS_NUEVO`: es código anterior sobre una base más nueva;
- `ESQUEMA_INCOMPATIBLE`: una migración no coincide.

El runtime solo puede leer esa lista (función `schema_migrations_applied`, migración 058).

Procedimiento de despliegue:
1. Detener la API (y el despachador y el planificador, que corren en el mismo proceso).
2. Tomar una instantánea o un respaldo de la base, y anotar la versión del código que corría.
3. Instalar la versión nueva (`npm ci --ignore-scripts --no-audit --no-fund`, `npm run build`).
4. `npm run migrar`: una sola transacción; si falla, no queda nada a medias. En ella, después de aplicar las migraciones,
   crea las reglas de aviso que falten (AUD-64, §4.14).
5. Arrancar la API y comprobar `GET /api/v1/salud` e iniciar sesión.

Vuelta atrás: detener la API, restaurar la instantánea del paso 2 (§4.8) y desplegar la versión anterior del código.
No hay migraciones de bajada. Una versión anterior sobre la base migrada no arranca (`ESQUEMA_MAS_NUEVO`).

Reglas del migrador:
- **Contraseña del runtime:** `migrar` envía a PostgreSQL el verificador SCRAM-SHA-256 de `DB_PASSWORD`, calculado por
  el propio migrador. La contraseña no viaja ni queda en el texto de la sentencia, que la base puede registrar.
- **Rotar la contraseña:** cambiar `DB_PASSWORD`, ejecutar `npm run migrar` (sin migraciones pendientes solo cambia la
  contraseña) y reiniciar la API.
- **Rol creado por otra persona:** si `innovatech_api` lo creó quien administra la base, el dueño necesita
  `GRANT innovatech_api TO innovatech_owner WITH ADMIN OPTION` (PostgreSQL 16+) para asignarle la contraseña.
- **Un solo migrador a la vez por clúster:** el bloqueo del migrador es por base, pero `innovatech_api` es un rol del
  clúster. Dos `migrar` simultáneos, en dos bases del mismo clúster, chocan con «tuple concurrently updated» al cambiar
  su contraseña. El que pierde se revierte entero; basta con volver a ejecutarlo.
- **Migraciones:** las integradas no se editan; cada cambio es una migración nueva (lo comprueba `npm run verificar`).

### 4.7.1 Railway del piloto: de dev a main y despliegue

Railway es el entorno del piloto (proyecto `inovatech-erp-pruebas`, cuenta del ERP). **Sus datos son de prueba.** Lo
leído el 2026-11-22 sin cambiar nada:

| Entorno | Servicios | Cómo se despliega | `ERP_ARCHIVOS_PROVEEDOR` |
|---|---|---|---|
| `production` | `portal`, `api`, `auth`, `postgres18`. `api` y `portal` con **una réplica** (us-west2). | Ningún servicio tiene repositorio conectado ni disparadores de despliegue: **nada se despliega solo al cambiar main**. Despliega `npm run erp:sincronizar` (`railway up` de `portal` y `api` con el código de `origin/main`). | `s3` en `api` |
| `rendimiento` | `carga` y `pgcarga`, **apagados** (sus despliegues están retirados). No tiene `api` ni `portal`. | Solo a mano, para las pruebas de carga (scripts `dev/erp/railway-carga/` de la rama `docs/produccion-piloto`, todavía no en dev). Tampoco se despliega desde main. | `bytea` en `carga` (declarada el 2026-11-22 con `--skip-deploys`: no desplegó ni encendió nada) |

Quien despliega necesita la autorización de David para ese paso a main y ese despliegue. Las variables y los recursos de
Railway no se cambian sin otra autorización.

**Antes de fusionar en main**
1. Verificación completa en local sobre el commit de `dev` que pasa (David, 2026-12-15): `npm run verificar`,
   `npm run test:api -- --seguir`, `npm run test:db-isolation` y `npm run test:navegador-completo`, según AGENTS.md
   (Infraestructura, PR de `dev` a `main`), incluida la repetición de `test:db-isolation` y `test:api` si después
   entró algo que no sea solo `.md` o `apps/web/`. El PR de `dev` a
   `main` lleva su tabla con el commit y el árbol limpio. GitHub Actions ya no se usa (David,
   2026-12-15).
2. Migraciones: `git diff --name-only origin/main origin/dev -- production-board-v2/apps/api/migrations`. Si `dev` trae
   alguna, la base de Railway se migra aparte, con OK de David, antes de desplegar la API (`erp:sincronizar` no
   despliega la API si la base de Railway no está en la misma migración que main).
3. Réplicas: `api` en `production` con una sola réplica.
4. Variables obligatorias de la API declaradas en `production` (`deploy/railway/README.md`).
5. Que el despliegue no toque `rendimiento`: hoy no se despliega desde main. Si algún día se conecta a main, comprobar
   antes que declare `ERP_ARCHIVOS_PROVEEDOR`.

**Despliegue**
6. Fusionar el PR de `dev` a `main`. En el repositorio principal: `git fetch` y `git merge --ff-only origin/main` en
   `main`. Después, desde `production-board-v2`: `APP_ENV=desarrollo npm run erp:sincronizar`, sin `--sin-railway`. La tabla
   final debe quedar en ✓.

**Comprobación en Railway**
7. `GET /api/v1/salud` responde y la API reporta la huella de main.
8. Se puede iniciar sesión.
9. Cada módulo abre.
10. Se sube un archivo de prueba a una orden y se descarga igual.
11. El límite de 60 s por transacción de la API (A3, `transaction_timeout`) se aplicó. En el registro de la API, desde el
    despliegue, no aparece la línea `pg-limite-transaccion`, que la API escribe cuando no pudo aplicarlo (David, 2026-11-28).
    La API no escribe nada cuando sí lo aplica, y tampoco cuando la base es anterior a PostgreSQL 17, porque ahí lo omite
    sin aviso. Por eso esta comprobación vale con la base en PostgreSQL 17 o más. Lo documentado es el servicio `postgres18`,
    PostgreSQL 18 según `ERP-ARQUITECTURA.md`, y la versión 18.6 evaluada en `ERP-ARCHIVOS-RECUPERACION.md`. La versión no
    se ha leído en vivo.

Si algo falla, no se corrige en caliente: se informa y se vuelve atrás.

**Vuelta atrás**
- **Sin migraciones nuevas** (lo normal): volver a desplegar en `api` y `portal` el despliegue anterior (Railway lo
  conserva; desde el panel, «Redeploy» del despliegue previo de cada servicio), o revertir la fusión en `main` con un PR
  y volver a correr `erp:sincronizar`. La versión anterior arranca sobre la misma base.
- **Con migraciones nuevas**: la versión anterior no arranca sobre la base migrada (`ESQUEMA_MAS_NUEVO`). Restaurar el
  respaldo tomado antes de migrar (§4.8) y desplegar la versión anterior.

**Eliminar «rendimiento»**

«rendimiento» es **desechable**: existe solo para las pruebas de carga y se elimina cuando sus resultados sean favorables
(lo decide David). Para eliminarlo:
1. Bajar los resultados (`bajar-resultados.sh` de esos scripts de carga) y guardarlos fuera del repositorio, junto a los de
   corridas anteriores.
2. Comprobar que ningún servicio de `production` usa variables, dominios ni volúmenes de `rendimiento`.
3. Con la autorización de David, porque borra recursos: `railway environment delete rendimiento` o, desde el panel,
   Settings › Danger › Delete environment. Se van `carga`, `pgcarga` y sus volúmenes. No tiene vuelta atrás.
4. Quitar sus menciones vigentes de este documento, de `deploy/railway/README.md` y de `docs/ERP-RAILWAY-PRUEBAS.md`.
   Los informes históricos no se reescriben.

### 4.8 Respaldos y restauración

Objetivos que decidió David el 2026-10-06 (AUD-17):
- se pierden como máximo 15 minutos de datos, con recuperación a un instante (PITR) del servicio de PostgreSQL;
- respaldos diarios guardados 30 días y uno mensual guardado 12 meses, en otra región;
- se restaura en 4 horas o menos, en horario laboral;
- hay un procedimiento de desastre escrito y un simulacro antes de producción y luego cada 3 meses;
- responsable: David o quien designe;
- el servicio de pago requiere su autorización (D9 y D10).

Restaurar un respaldo lógico (`pg_dump` / `pg_restore`). Así lo hace `npm run erp:restaurar` en desarrollo:
1. Verificar el archivo antes de tocar nada:
   - su huella sha256;
   - que `pg_restore --list` lo lea completo;
   - que sea de esta aplicación (tabla `innovatech_database_identity`).
2. Los roles `innovatech_owner` e `innovatech_api` deben existir antes: `pg_dump` no los guarda.
3. Restaurar en una base nueva y vacía, en una sola transacción (`pg_restore --no-owner --exit-on-error
   --single-transaction`):
   - la base conserva el **mismo nombre** que la original: el marcador lo exige;
   - el laboratorio conserva el mismo entorno (`produccion`).
4. `REVOKE TEMPORARY ON DATABASE <base> FROM PUBLIC`: `pg_dump` no guarda los permisos de la base (H-28). Sin esto el
   runtime podría crear tablas temporales y el migrador rechazaría la base.
5. Verificar con `npm run migrar` (comprueba el marcador, el historial y la frontera de privilegios) y con la auditoría
   de Inventarios (`node apps/api/src/auditar-inventario.js`).
6. Arrancar la API: si la base es de otra versión del código, no arranca (§4.7).

`npm run erp:respaldo` y `erp:restaurar` son solo para la pila local:
- **`erp:respaldo`:** guarda el volcado por flujo, sin tope de tamaño, con su archivo `.sha256`.
- **`erp:restaurar`:**
  - exige la huella;
  - hace un respaldo previo;
  - restaura en una base temporal;
  - intercambia las dos bases en una transacción;
  - verifica la restaurada;
  - si algo falla, deja intacta la base anterior.

Con el proveedor `s3` los adjuntos viven en el bucket, cifrados en el servidor, y el bucket necesita su propia copia
(`docs/ERP-ARCHIVOS-ALMACENAMIENTO.md`). Si no, los adjuntos de hasta 70 MiB (decisión de David, 2026-10-22) viven en la base (`bytea`) o, con el proveedor `disco`, en una carpeta del servidor (volumen) cuyo respaldo es responsabilidad de la operación (`docs/ERP-ARCHIVOS-ALMACENAMIENTO.md`); los de la base dominan el tamaño y el tiempo de respaldo y restauración.

### 4.9 Otras herramientas

- **Auditoría de Inventarios** (solo lectura): `node apps/api/src/auditar-inventario.js`.

### 4.10 Compras, costo de referencia y carga inicial: quién ve y captura precios (AUD-21, AUD-22, AUD-33 a AUD-36)

Decisiones de David del 2026-10-06 y del 2026-10-07. Desde AUD-03, Almacén no ve costos de compra; el permiso de costos
(`inventario.costos`) lo trae el rol «Pagos y costos».

- **Compras (AUD-21, AUD-33, AUD-34, AUD-50, AUD-51, AUD-53, AUD-54, AUD-61, AUD-62, AUD-65 y AUD-66):**
  - quien tiene `inventario.aprobar_compras` (de fábrica, Administración) ve los precios y totales de solicitudes y
    órdenes de compra en Compras, sin registrar cotizaciones ni capturar precios. Los totales de compras de
    Inteligencia › Inventario siguen pidiendo `inventario.costos` (AUD-34);
  - elegir la cotización exige `inventario.costos` o `inventario.aprobar_compras`. Almacén pide, arma la OC sin precio y
    recibe;
  - con «aprobador distinto», no aprueba la solicitud quien la pidió ni quien eligió su cotización (AUD-33). Quien la
    eligió sí puede devolverla o rechazarla; devolverla borra la cotización elegida y quién la eligió;
  - registrar cotizaciones y capturar precios siguen con `inventario.costos`;
  - crear una solicitud de compra, a mano o con «Sugerir compra» desde el reorden, avisa a quien tiene
    `inventario.costos`: «SOL-… espera cotizaciones», sin precios ni cantidades (AUD-50);
  - con «aprobador distinto», el aviso «Solicitud … por aprobar» deja fuera a quien la pidió y a quien eligió la
    cotización (AUD-51). Desde AUD-62, los avisos «OC-… por aprobar» dejan fuera a quien creó la orden de compra y a quien
    hizo su último cambio relevante, que tampoco pueden aprobarla;
  - «Compra por aprobar» (la solicitud o la OC por aprobar) va a quien aprueba compras, y «OC aprobada», a quien compra.
    Cada uno tiene su regla en Configuración › Notificaciones (AUD-61, §4.14);
  - «Pagos y costos» entra a Inventarios › Compras sin `inventario.leer`; Compras es su única pestaña. Si solo tiene ese
    rol, el sistema abre en Finanzas › Nómina productiva (AUD-53), y no ve ningún botón hacia una pestaña o módulo que no
    puede abrir (AUD-54 y AUD-65). En lugar de «← Órdenes», que no ve, cada módulo le muestra «← Inicio», que la regresa a
    Nómina productiva (AUD-66).
- **Costo de referencia (AUD-35 y AUD-36):**
  - lo fija quien tiene `inventario.costos`, sin `inventario.configurar`: en Inventarios › Compras › «Costos de
    referencia», o con «Cambiar» en el catálogo y en el detalle del artículo. Solo cambia ese dato: el resto del artículo
    sigue con `inventario.configurar`;
  - vacío o en cero es «sin referencia»: un lote sin otro costo sale «Sin costo» en la valuación, nunca en $0, y no suma
    al valor.
- **Carga inicial (AUD-22):**
  - Almacén carga cantidades, lotes y caducidades. Un archivo con costos se rechaza (403) si quien lo carga no tiene
    `inventario.costos`;
  - el costo de cada lote lo captura quien tiene `inventario.costos` o sale del costo de referencia del artículo, que
    queda congelado al registrar la carga. Sin referencia, o con referencia cero, el lote queda sin costo;
  - para que la carga de Almacén lleve costo, «Pagos y costos» fija antes la referencia de cada artículo (AUD-35).

### 4.11 Política de nómina y cancelación de un periodo (AUD-23, AUD-29 a AUD-32, AUD-46 y AUD-48; migraciones 065, 066 y 068)

Decisión de David del 2026-10-06. Apagar una regla de cuatro ojos de la nómina (Configuración › Nómina por destajo ›
Política de nómina productiva) exige el permiso «Política de nómina» (`nomina.politica`), además del de editar la
política. Encender una regla o cambiar otro campo no lo exige.

- **Instalación nueva:** lo traen Administración, que no ajusta, ni aprueba ni paga nómina, y Dirección (D6, David,
  2026-11-27, CAP-07). Ningún rol propuesto que ajuste, apruebe o pague lo trae.
- **Instalación existente** (migrada a la 065): nadie lo tiene, y las reglas siguen como estén. Para apagar una,
  Administración crea en Configuración › Usuarios, roles y permisos › Roles y permisos un rol con `nomina.politica` y lo
  asigna a otra persona, la que lo decide. Nadie se asigna roles a sí mismo ni edita un rol del que es miembro, así que
  Administración no puede dárselo a sí misma.
- Desde AUD-32 (2026-10-07), apagar «Quien calcula no aprueba» también lo exige; encenderla, no. No tiene valor de
  fábrica (AUD-45 lo confirma): sin versión guardada cuenta como apagada, así que la primera configuración la puede
  guardar apagada sin el permiso.
- Desde AUD-46 (2026-10-07), con «Quien calcula no aprueba» apagada, aprobar lo que uno calculó o envió a revisión deja
  la excepción en la auditoría, con la versión de la política que la apagó. Nómina productiva la nombra entre las reglas
  de cuatro ojos apagadas, con quién, cuándo y por qué.

**Cancelación de un periodo con ajustes (AUD-23 y AUD-29 a AUD-31).** Si el periodo tiene ajustes que registró otra
persona, o ajustes en la ficha de quien cancela, cancelar deja una solicitud y el periodo queda en pausa:
- la autoriza otra persona con `nomina.aprobar` que no tenga ajustes en su propia ficha en ese periodo (AUD-30). Quien la
  pidió la retira;
- otra persona con `nomina.aprobar` la puede rechazar con motivo (AUD-29). El periodo sale de la pausa y sigue abierto.
  Quien la pidió recibe un aviso dirigido, sin montos ni el motivo, que remite a Finanzas › Nómina productiva; el motivo
  queda en la franja del periodo y en la bitácora;
- al pedirla, se avisa a quienes tienen `nomina.aprobar`, menos a quien la pidió (AUD-31). El aviso se ajusta en
  Configuración › Notificaciones: desde AUD-47, `npm run instalar` crea su regla, con `nomina.aprobar` de fábrica (§4.14);
- al autorizar, rechazar o retirar la solicitud, su aviso queda leído para quienes hoy lo reciben, y sale otro con la
  resolución: «La cancelación de NOM-… se autorizó / se rechazó / se retiró». Va a `nomina.aprobar`, sin quien la pidió
  ni quien la resolvió, y sin montos ni motivos (AUD-48). Desde AUD-96 (migración 071, §4.20), quien reciba el permiso
  después también ve leído el aviso de la solicitud ya resuelta.

### 4.12 Precios de compra en Cuentas por pagar (AUD-40)

Decisión de David del 2026-10-07: quien tiene el permiso de cuentas por pagar ve el precio de lo que paga. Es una
excepción acotada de DEC-5, como AUD-21.
- **Finanzas › Compras y CxP** e **Inteligencia › Finanzas** dan los precios de compra, y lo que sale de ellos, solo con
  `finanzas.cxp` o `inventario.costos`: valor pedido y recibido, costo e importe de cada línea, valor de lo recibido,
  comprometido, recibido sin factura y conciliación.
- Quien solo lee Finanzas los recibe vacíos; la pantalla dice «Restringido» y explica quién los ve. De fábrica, Dirección
  deja de verlos, y Finanzas, que tiene `finanzas.cxp`, los sigue viendo.
- Las facturas del proveedor, los pagos, los saldos y la antigüedad siguen con `finanzas.leer`.
- La bitácora muestra los precios de compra de las solicitudes y OC también con `finanzas.cxp` (§4.3). Los lotes, la
  valuación, el kardex, la referencia de los artículos y la carga inicial siguen solo con `inventario.costos`.

### 4.13 Migrar una instalación existente a la 066 y la 067

- **Orden:** la 066 antes que la 067. El migrador exige que lo aplicado sea el principio de la lista ordenada por
  nombre, y `npm run verificar` rechaza una migración nueva que ordene antes de la última integrada. En `dev` entraron en ese orden.
- **066 (AUD-29 y AUD-31):** no trae extensiones ni requisitos nuevos, y sus columnas nuevas admiten nulo
  (`payroll_cancellation_requests.resolution_reason` y `notifications.audience_except_user_id`). Registra el comando
  `rechazarCancelacionNomina`. Una instalación existente no tiene nada que hacer.
- **AUD-32, al desplegar el código:** si la política vigente trae «Quien calcula no aprueba» encendida, apagarla ya
  exige «Política de nómina» (§4.11). Si no hay versión guardada, o la trae apagada, nada cambia.
- **067 (AUD-33, AUD-35 y AUD-36):**
  - agrega `inventory_purchase_requests.selected_by` y lo rellena desde la bitácora para las solicitudes en aprobación
    (la última «cotización seleccionada»), con su revisión + 1. Las demás quedan sin el dato; una abierta lo toma al
    elegir su cotización;
  - registra el comando `fijarCostoReferencia`;
  - desde ese momento, una referencia cero cuenta como «sin referencia»: el lote de un artículo con referencia cero y sin
    otro costo pasa a «Sin costo» en la valuación y deja de sumar;
  - lo congelado antes no se reescribe: si una referencia cero ya dejó en 0 el promedio de un artículo, sigue así hasta
    otra entrada con costo.
- **AUD-40, al desplegar el código:** Administración (tiene `finanzas.cxp` y `auditoria.leer`) pasa a ver en la
  bitácora los precios de compra de solicitudes y OC. Dirección deja de verlos en Finanzas › Compras y CxP y en
  Inteligencia › Finanzas.

### 4.14 Reglas de aviso de fábrica (AUD-47, AUD-61 y AUD-64)

Decisiones de David del 2026-10-07. `npm run instalar` crea una regla por cada tipo de aviso que emite el código (hoy 58,
en `apps/api/src/avisos-catalogo.js`), con el comportamiento de siempre: panel encendido, correo apagado y la audiencia de
fábrica. El sistema no envía correos: el correo es solo una preferencia.
- Se ajustan en Configuración › Notificaciones › «Eventos que generan aviso»: panel, correo y destinatario (un permiso).
  Cada cambio pide la revisión vigente y queda en la bitácora.
- Los avisos dirigidos a una persona (`nomina.ajustes_descartados` y `nomina.cancelacion_rechazada`) quedan sin audiencia
  en su regla. Van siempre a su persona: la regla solo los enciende o los apaga, y la pantalla muestra su destinatario
  fijo.
- AUD-61: «Compra por aprobar» (`inventario.compra`: la solicitud o la OC por aprobar) va a quien aprueba compras, y «OC
  aprobada» (`inventario.oc_aprobada`), a quien compra. Cada uno tiene su regla. En una instalación anterior, la regla de
  `inventario.compra` que ya existía se conserva y vale para «Compra por aprobar»; si no tiene destinatario, el aviso va a
  quien aprueba compras.
- La regla de `destajo.cuarentena` guarda `destajo.registrar`, pero ese destinatario lo fija la base (025): la regla solo
  enciende o apaga el aviso, y la pantalla lo muestra fijo (AUD-63 lo confirma).
- Sin regla, un aviso sale igual, con la audiencia del código, pero Configuración no lo lista ni lo deja ajustar.
- **Instalación existente (AUD-64):** cada `npm run migrar` crea las reglas que falten según el catálogo, con el
  comportamiento de fábrica, y nunca toca las existentes, ajustadas o no. Lo hace en su misma transacción, después de
  aplicar las migraciones:
  - si crea alguna, lo dice en su salida y deja «reglas_aviso_creadas» en la bitácora, con los tipos, atribuida al primer
    administrador y con el dueño de la base como ejecutor. Si no falta ninguna, no escribe nada;
  - si no encuentra a quién atribuir la entrada, la actualización falla con un mensaje y no aplica nada;
  - una regla nueva no hereda los ajustes de otra: si el laboratorio había apagado `inventario.compra` antes de AUD-61,
    «OC aprobada» llega encendida y sale para quien compra hasta que la apague.

### 4.15 Cartera: la orden cancelada «por decidir» (AUD-56, AUD-57, AUD-59, AUD-67 a AUD-74, AUD-81, AUD-83 y AUD-84)

Decisiones de David del 2026-10-07 y del 2026-10-08.
- **Cancelada antes de producción con un pago aplicado (AUD-59).** Si la orden tenía un pago aplicado, D28 no pone la
  nota de crédito al cancelarla: su cargo conserva saldo hasta que cobranza decida (FIN-04). Hasta que se construya AUD-07
  (etapa 5), entra también el saldo que deja un anticipo que aplicó el sistema. Mientras cobranza decide:
  - la orden sigue fuera de ventas, salvo lo que cobranza decida cobrar (AUD-71, abajo);
  - Finanzas › Aging por vencimiento muestra ese saldo aparte de los tramos, como «Orden cancelada · por decidir», con
    orden, cliente, saldo, vencimiento y fecha de cancelación; también por cliente («Por decidir»), en el Resumen y en el
    panel lateral. Saldo total = tramos + por decidir;
  - Inteligencia › Finanzas lo muestra bajo los rangos de antigüedad, y el DSO lo deja fuera del numerador en cualquier
    corte (AUD-67, abajo);
  - el saldo por cobrar lo sigue contando; los vencidos ya no (AUD-68, abajo);
  - sale de «por decidir» cuando el saldo llega a cero, con una nota de crédito o un pago, o cuando cobranza decide «se
    cobra» (AUD-69, abajo). Vuelve si un reverso de pago le devuelve saldo, salvo que cobranza haya decidido cobrarlo.
    Devolver un pago sigue sin definirse (FIN-04).
- **Vencidos sin lo por decidir (AUD-68):** lo por decidir sale de todos los vencidos de Finanzas (contadores, Resumen,
  Cuentas por cobrar, estado de cuenta «A hoy», Cobranza y el aviso «Saldo vencido», que ya no avisa por él) y de
  Inteligencia (indicador «Saldo vencido», alerta «Cartera vencida» con su hoja y top de clientes). Su parte vencida se
  muestra aparte, también en el panel lateral de Finanzas.
- **Aprobación y Dentistas (AUD-72 y AUD-73):** la política «Bloquear aprobación con saldo vencido» y los cargos vencidos
  de la cotización no cuentan lo por decidir. Dentistas lo saca de sus vencidos y lo muestra aparte; en la vista previa
  del portal, la clínica lo ve dentro de su saldo como «en revisión». Con «se cobra», vuelve a contar.
- **Decisión de cobranza (AUD-69, migración 069):** en Finanzas › Aging por vencimiento o en el cargo marcado de Cuentas
  por cobrar, «Decidir» abre «Decisión de cobranza», con el saldo vigente y motivo obligatorio:
  - «se cobra»: el saldo vuelve a su tramo, a los vencidos y al DSO desde ese instante. El cargo y su vencimiento no
    cambian. Lo decidido es venta desde el día de la decisión, sin tocar periodos anteriores, y se muestra aparte como
    «Cancelada · se cobra (decisión de cobranza)» (AUD-71);
  - **después de «se cobra» (AUD-83):** mientras la decisión siga vigente, una nota de crédito sobre el cargo resta de esa
    venta en la fecha de la nota, y un reverso de pago suma, en la fecha del reverso, lo que ese pago había aplicado antes
    de la decisión. Un pago aplicado después de la decisión ya era venta: si se reversa, no suma. Los periodos anteriores
    no cambian. Todo se ve dentro de «Cancelada · se cobra»;
  - «se acredita»: nota de crédito por todo el saldo, con el mecanismo de las notas. Si después se reversa un pago, el
    saldo vuelve a quedar por decidir;
  - **permiso:** «se cobra» lo registra quien tiene `finanzas.cobranza`. «Se acredita» pide además `finanzas.facturar`
    (AUD-74); sin él, la opción aparece deshabilitada con la explicación. De los roles propuestos, lo traen Finanzas y
    Administración; Dirección ve lo por decidir sin el botón;
  - la decisión no se edita ni se borra. Quién, cuándo y por qué quedan en la bitácora (`por_decidir_se_cobra` o
    `por_decidir_se_acredita`);
  - **un «se cobra» equivocado se revierte (AUD-81, migración 070):** «Revertir decisión», con motivo, en el recuadro
    «Cancelada · se cobra» de Aging o en el cargo de Cuentas por cobrar. El saldo vuelve a «por decidir», la venta deja de
    contar desde la reversión y cobranza decide otra vez. La reversión queda en la bitácora
    (`decision_cobranza_revertida`). Una «se acredita» no se revierte, porque ya emitió su nota;
  - **solo sin movimientos posteriores (AUD-84):** si después de la decisión hubo pagos aplicados, reversos o notas de
    crédito sobre el cargo, «Revertir decisión» aparece deshabilitado con «Ya tiene pagos o notas después de la decisión;
    corrígelos primero», y el servidor responde 409 `MOVIMIENTOS_POSTERIORES` sin escribir nada. Primero se corrigen
    esos movimientos. Lo anterior a la decisión no bloquea.
- **DSO en cualquier corte (AUD-67):** el saldo de cada corte, también el del comparador, deja fuera los cargos de las
  órdenes hoy canceladas antes de producción, aunque se cancelaran después de ese corte, como su venta. Desde «se cobra»
  vuelven el saldo y, desde AUD-71, la venta; desde la reversión, los dos salen.
- **«Cargos del mes» del portal (AUD-56):** la vista previa del portal y Dentistas › Estado de cuenta muestran los cargos
  emitidos al cliente en el mes, con los de órdenes canceladas y sin restar notas, y aparte las notas de crédito del mes.
  Nunca un neto negativo.
- **Costo de órdenes canceladas (AUD-57):** cada costo cuenta en la fecha en que se registra; lo registrado antes de la
  cancelación, en la fecha de la cancelación. Un periodo ya informado no cambia, y una orden cancelada antes puede
  aparecer en un periodo posterior con lo que se le registró en él. Desde AUD-70, el destajo cuenta cuando se calcula la
  nómina, y un recálculo, su diferencia en su propio periodo.
- **Costo posterior de órdenes canceladas en producción (AUD-70):** la fila de una cancelada en producción con cargo lleva
  el costo que se conocía al cancelarse y ya no cambia. Lo que se registra o se conoce después cuenta en esa línea, en el
  periodo en que se conoce (Finanzas › Rentabilidad e Inteligencia › Rentabilidad).

### 4.16 Migrar una instalación existente a la 068

- **Orden:** después de la 067, como exige el migrador.
- **068 (`068_avisos_dos_personas_fuera.sql`; AUD-48 y AUD-51):** agrega `notifications.audience_except_user_id_2`, que
  admite nulo, con su llave foránea a `users` y una regla: solo va junto con `audience_except_user_id` y distinta de
  ella. Los avisos existentes la tienen vacía y nadie la cambia después, porque los avisos no se editan. No trae
  extensiones, comandos ni privilegios nuevos para el runtime. Una instalación existente no tiene nada que hacer.
- **AUD-47, al desplegar el código:** no se crean reglas de aviso en una instalación existente. Desde AUD-64, `migrar`
  crea las que falten (§4.14).
- **AUD-46, al desplegar el código:** si la política vigente trae «Quien calcula no aprueba» apagada, Nómina productiva
  la lista entre las reglas de cuatro ojos apagadas, y aprobar lo que uno calculó o envió a revisión deja la excepción
  en la auditoría (§4.11).
- **AUD-57 y AUD-59, al desplegar el código:** cambian cifras que ya se veían, porque se calculan al leerlas. En el costo
  de órdenes canceladas, lo registrado después de una cancelación pasa del periodo de la cancelación al de su registro.
  En la antigüedad de saldos y en el DSO, el saldo de las canceladas antes de producción sale de los tramos y del
  numerador (§4.15). Hoy no hay instalaciones reales.

### 4.17 Migrar una instalación existente a la 069

- **Orden:** después de la 068, como exige el migrador. En su rama se escribió como 070; entró en `dev` como 069, porque no
  había 069 y lo aplicado debe ser el principio de la lista de archivos.
- **069 (`069_decision_cobranza_por_decidir.sql`; AUD-69):** crea `collection_decisions`, solo de alta: sin UPDATE ni
  DELETE, y `immutable_record` lo repite.
  - La guarda `guard_collection_decision` exige el comando `registrarDecisionCobranza`, el cargo de una orden cancelada
    antes de producción y todo su saldo. En «se acredita» exige además que el cargo no tenga «se cobra» y la nota de
    crédito de esa misma operación. Un índice único impide un segundo «se cobra».
  - Registra el comando y da al runtime SELECT e INSERT (contrato en
    `src/privilegios/069_decision_cobranza_por_decidir.js`).
  - No trae extensiones ni datos: ninguna decisión se crea al migrar.
- **AUD-64, al desplegar el código:** el primer `migrar` con este código crea las reglas de aviso que falten (§4.14); en
  una instalación anterior a AUD-61, la de «OC aprobada», encendida. Si no encuentra a quién atribuir la entrada de la
  bitácora, falla y no aplica nada, tampoco la 069.
- **AUD-61 y AUD-62, al desplegar el código:** «OC aprobada» sale con su tipo nuevo; los avisos ya emitidos conservan
  `inventario.compra`. Con «aprobador distinto», los avisos «OC-… por aprobar» nuevos dejan fuera a quien creó y a quien
  editó la OC; los anteriores no cambian.
- **AUD-65 y AUD-66, al desplegar el código:** solo cambia la web: no se muestran los botones hacia lo que la persona no
  puede abrir, y quien no ve Órdenes tiene «← Inicio». Nada que hacer.
- **AUD-67, AUD-68 y AUD-70, al desplegar el código:** cambian cifras que ya se veían, porque se calculan al leerlas: el
  comparador del DSO, los vencidos (sin lo por decidir) y el costo de las canceladas en producción (su fila se congela al
  cancelarse y lo de después va al costo posterior). Hoy no hay instalaciones reales.

### 4.18 Migrar una instalación existente a la 070

- **Orden:** después de la 069, como exige el migrador.
- **070 (`070_reversion_decision_cobranza.sql`; AUD-81):** crea `collection_decision_reversals`, solo de alta: sin UPDATE
  ni DELETE, y `immutable_record` lo repite.
  - La guarda `guard_collection_decision_reversal` exige el comando `revertirDecisionCobranza` y una decisión «se cobra»;
    una «se acredita» se rechaza (`NO_REVERSIBLE`). Una llave única admite una sola reversión por decisión. El instante lo
    pone la base.
  - Agrega `collection_decisions.decision_round` (1 en las decisiones existentes) y cambia el índice
    `collection_decisions_se_cobra` por `collection_decisions_se_cobra_ronda`: una «se cobra» por cargo y ronda.
  - Reemplaza `guard_collection_decision`: pone la ronda y, con una «se cobra» vigente, no admite otra decisión.
  - Registra el comando y da al runtime SELECT e INSERT sobre la tabla nueva (contrato en
    `src/privilegios/070_reversion_decision_cobranza.js`).
  - No trae extensiones ni datos: ninguna reversión se crea al migrar.
- **AUD-71, al desplegar el código:** cambian cifras que ya se veían, porque se calculan al leerlas. Lo decidido «se
  cobra» entra como venta en el periodo de su decisión: ingreso neto, Rentabilidad, Dentistas › Estadísticas y el
  denominador del DSO. Hoy no hay instalaciones reales.
- **AUD-72 y AUD-73, al desplegar el código:** lo por decidir deja de bloquear aprobaciones y sale de los vencidos de
  Dentistas y del portal. Nada que hacer.
- **AUD-74, al desplegar el código:** quien registra decisiones de cobranza sin `finanzas.facturar` ya no puede elegir
  «se acredita»: la opción aparece deshabilitada con la explicación.
- **AUD-75 y AUD-76, al desplegar el código:** solo cambia la web. Un rol propio con solo comprar o solo aprobar compras
  ve ahora Inventarios con solo Compras. Ningún rol de fábrica cambia.
- **AUD-77, al desplegar el código:** no se marca nada al desplegar. Un «OC-… por aprobar» anterior queda leído cuando
  sale uno nuevo de la misma OC.

### 4.19 Desplegar AUD-83 a AUD-94 (sin migración)

- **Sin migración nueva:** la última sigue siendo la 070. Basta desplegar el código.
- **AUD-83, al desplegar el código:** cambian cifras que ya se veían, porque se calculan al leerlas. Las notas y los
  reversos posteriores a una «se cobra» entran en la venta de su periodo (ingreso neto, Rentabilidad, Dentistas ›
  Estadísticas y DSO). Hoy no hay instalaciones reales.
- **AUD-84, al desplegar el código:** una «se cobra» con pagos o notas posteriores ya no se puede revertir (409
  `MOVIMIENTOS_POSTERIORES`). Lo comprueba el comando con la cuenta del cliente bloqueada; la base no repite la regla.
- **AUD-87 a AUD-90, al desplegar el código:** Órdenes muestra «Por decidir» en lugar de «Vencido» para lo por decidir;
  la revisión y el portal cambian textos. Nada que hacer.
- **AUD-94, al desplegar el código:** «Distribuir automáticamente» deja fuera los cargos por decidir; se les aplica a
  mano.
- **AUD-85, AUD-86, AUD-92 y AUD-93, al desplegar el código:** no se marca nada al desplegar. Los «OC-… por aprobar»
  quedan leídos cuando su OC pasa a «precios por capturar», se aprueba o se cancela. Quien solo aprueba compras ve las evidencias
  de la OC. Ningún rol de fábrica cambia.

### 4.20 Migrar una instalación existente a la 071

- **Orden:** después de la 070, como exige el migrador.
- **071 (`071_avisos_resueltos.sql`; AUD-95 y AUD-96):** crea dos tablas. Los avisos (`notifications`) siguen inmutables
  (019): no se abre ningún UPDATE sobre ellos y ninguno se borra.
  - `notification_resolutions`: un aviso que ya no pide nada. Solo de alta: `immutable_record` impide UPDATE y DELETE. La
    guarda `guard_notification_resolution` pone `resolved_at` con el reloj de la base. La escribe `marcarLeidoParaTodos`
    (`comun.js`), en la misma transacción del comando que resuelve.
  - `notification_unread_marks`: la persona que dejó «no leído» un aviso resuelto. Su llave foránea a
    `notification_resolutions` impide marcar un aviso sin resolver; otra la ata a `users (laboratory_id, id)`.
    `immutable_record` impide UPDATE; se registra y se retira, como la marca de lectura de 019.
  - Da al runtime SELECT e INSERT sobre `notification_resolutions`, y SELECT, INSERT y DELETE sobre
    `notification_unread_marks` (contrato en `src/privilegios/071_avisos_resueltos.js`).
  - No trae extensiones.
- **Avisos anteriores:** la 071 marca como resueltos los que ya lo estaban, a partir del estado actual:
  - «OC-… por aprobar» (`inventario.compra` sobre `orden_compra`): la OC ya no está en borrador, tiene una aprobación
    vigente, tiene líneas sin precio o salió después otro «por aprobar» de ella;
  - `nomina.cancelacion_solicitada`: el periodo no tiene solicitud pendiente o salió después otro aviso del mismo periodo;
  - **límite:** no puede saber lo que AUD-92 dejó leído al editar con la política apagada. Una OC en borrador, sin
    aprobar, con todos sus precios y sin un aviso más nuevo queda sin resolver hasta que se apruebe, se cancele o se
    envíe. Las marcas de lectura por persona que ya existían no cambian;
  - en una instalación nueva no inserta nada. Hoy no hay instalaciones reales.
- **Qué cambia para quien opera, al desplegar el código:**
  - un aviso resuelto sale leído en la campana a cualquiera que lo vea, también a quien recibe después el permiso de
    aprobar compras o de aprobar la nómina, y no suma a «No leídas» ni a los contadores;
  - cada persona puede seguir dejándolo «no leído»; solo cambia para ella. Una resolución nueva del mismo aviso lo deja
    leído otra vez para todos;
  - con «Aprobar solicitudes de compra» apagada, enviar una OC deja leídos sus «OC-… por aprobar» (AUD-95). Encendida,
    nada cambia;
  - AUD-98 y AUD-99 no tienen migración: con el filtro Cobranza › Por decidir, Órdenes trae también las canceladas por
    decidir de hace más de 60 días, solo a quien ve importes, y «Por decidir» lleva borde punteado e icono de pausa.

### 4.21 Migrar una instalación existente a la 072, 073 y 074

- **Orden:** la 072, la 073 y la 074, después de la 071, como exige el migrador. Ninguna trae extensiones ni datos de
  ejemplo.
- **072 (`072_estados_orden.sql`; AUD-04 y AUD-06):**
  - crea `order_terminations`, la marca de que una orden llegó a «Terminada». Solo de alta: `immutable_record` impide
    UPDATE y DELETE. La escribe un disparador de `production_units`; el runtime solo tiene SELECT (contrato en
    `src/privilegios/072_estados_orden.js`);
  - la guarda `guard_order_terminated_cancel` rechaza cancelar una orden con marca;
  - **datos anteriores:** las órdenes que hoy están terminadas o entregadas reciben su marca según su estado actual. Un
    regreso anterior a la 072 desde una orden terminada no se reconstruye: esa orden se puede seguir cancelando hasta que
    vuelva a terminar;
  - agrega el permiso `ordenes.administrar` y registra el comando `regresarRevisionOrden`.
- **073 (`073_dinero_conciliacion_folios_facultades.sql`; AUD-02, AUD-09, AUD-15 y H-88):**
  - agrega `logistics_cash_events.payment_id` y el evento `conciliacion_reabierta`; reemplaza `guard_logistics_cash` y
    agrega `guard_payment_cash_reconciled`;
  - las notas de crédito nuevas salen con «NCR-»; las emitidas conservan su «NC-»;
  - reemplaza `check_application_balances` (pago y cargo del mismo cliente; un pago reversado no conserva aplicaciones
    netas) y agrega `guard_manual_grant_self`;
  - registra `reabrirConciliacionEfectivo` y `guardarReglaAutoconcesionPago`. Sin privilegios nuevos para el runtime;
  - **datos anteriores:** la regla de H-88 no revisa al migrar las aplicaciones que ya existen. Si alguna la rompiera, se
    rechazaría la siguiente aplicación sobre ese pago o ese cargo. Hoy no hay instalaciones reales.
- **074 (`074_conteos_calidad_cxp_excedente.sql`; AUD-09, AUD-10, AUD-14 y AUD-15):**
  - agrega el permiso `inventario.politica_conteos`;
  - crea `quality_folio_counters`. El contador de cada año arranca después del mayor folio NC- o RT- ya emitido ese año:
    ningún folio se repite. Los folios existentes no cambian;
  - cierra solas las no conformidades al cancelar una orden y agrega las columnas de la reapertura;
  - agrega `inventory_demand_differences.return_entry_id`, las columnas de la comparación en `supplier_invoices` y la
    tabla `supplier_invoice_excess_authorizations` (solo de alta), con sus guardas, y el disparador que impide cancelar
    una OC con factura vigente;
  - registra `reabrirNoConformidad` y `autorizarExcedenteFactura`. Da al runtime UPDATE de las columnas de reapertura de
    `nonconformities` y SELECT e INSERT sobre la tabla de autorizaciones (contrato en
    `src/privilegios/074_conteos_calidad_cxp_excedente.js`);
  - **datos anteriores:** las facturas de proveedor anteriores a la 074 no tienen comparación (columnas nulas) y se
    pagan como antes. Las no conformidades abiertas de órdenes ya canceladas no se cierran al migrar: el cierre ocurre al
    cancelar.
- **Permisos que hay que asignar a mano.** Las migraciones crean `ordenes.administrar` e `inventario.politica_conteos`,
  pero no los dan a ningún rol. Una instalación nueva los trae en Administración (`npm run instalar`). En una existente,
  nadie los tiene hasta que se asignen:
  - sin `ordenes.administrar`, nadie puede usar «Regresar a revisión» (T19);
  - sin `inventario.politica_conteos`, nadie puede cambiar la política de conteos, aunque la regla «aprueba otra persona»
    sí se aplica (encendida si la política no dice otra cosa);
  - como con `nomina.politica` (§4.11): Administración crea en Configuración › Usuarios, roles y permisos › Roles y
    permisos un rol con el permiso y lo asigna a la persona que lo usará. Nadie se asigna roles a sí mismo ni edita un rol
    del que es miembro (020), así que Administración no puede dárselo a sí misma.
- **Zona del laboratorio:** `LAB_TIMEZONE` (§2) también decide el año de los folios de Calidad. La API la fija en cada
  comando.
- **Qué cambia para quien opera, al desplegar el código:**
  - **Órdenes:** una orden devuelta ya no se aprueba ni se devuelve otra vez; quien tenga `ordenes.administrar` la
    regresa con «Regresar a revisión», con motivo. Una orden que llegó a «Terminada» ya no se cancela, aunque vuelva a
    producción. Regresar una unidad, en cualquier estado, exige `produccion.supervisar` (CX-04, David 2026-11-30; exento el retrabajo de Calidad con no conformidad, AUD-103), y una unidad en un bulto sellado o en ruta no se
    regresa. Una orden entregada o cancelada ya no recibe notas ni archivos. El motivo de cancelación admite hasta 400
    caracteres;
  - **Caja y Pagos:** un pago cuyo efectivo está conciliado no se reversa. Primero, en Logística › Caja, «Reabrir
    conciliación», con motivo (`finanzas.cobranza`): el efectivo vuelve a «recibido» (o a «diferencia») y después el pago
    se reversa;
  - **Notas de crédito:** las nuevas salen con «NCR-». Los folios internos pueden tener huecos porque no son fiscales;
  - **Facultad de pago manual:** nadie se concede ni se retira a sí mismo la facultad; la regla viene encendida y se
    apaga con motivo en Configuración › Usuarios, roles y permisos › Concesión de pagos manuales;
  - **CxP:** la tolerancia de la factura de proveedor (Configuración › Finanzas) viene vacía, así que toda diferencia
    con lo recibido o con la OC pide autorización. El excedente lo autoriza otra persona con `finanzas.cxp`, con motivo;
    hasta entonces solo se paga lo que cuadra. Una OC con factura vigente no se cancela: primero se anula la factura;
  - **Calidad:** al cancelar una orden, sus no conformidades abiertas se cierran con «Orden cancelada»; Calidad puede
    reabrirlas con motivo. Los folios NC- y RT- reinician cada año;
  - **Inventarios:** devolver material como excedente registra la diferencia «no fue necesario» aceptada. La ficha del
    artículo y Recetas avisan si el rendimiento difiere.

### 4.22 Migrar una instalación existente a la 075

- **Orden:** la 075 después de la 074, como exige el migrador. No trae extensiones ni datos de ejemplo.
- **075 (`075_politica_pagos_manuales_excedente_cxp.sql`; AUD-107 y AUD-110):**
  - agrega el permiso `finanzas.politica_pagos_manuales` («Política de pagos manuales») y no lo da a ningún rol;
  - redefine `guard_supplier_invoice`: una factura vigente con comparación solo cambia lo recibido que ampara y el
    excedente, con el recálculo exacto, que nunca sube. La anulación ya no cambia la comparación;
  - redefine `guard_supplier_invoice_excess_authorization`: con «El excedente lo autoriza otra persona» apagada en la
    versión vigente de `finanzas.cxp`, quien registró la factura también autoriza su excedente;
  - registra el comando `ampararRecepcionesFactura` y da al runtime `UPDATE(received_value, excess)` sobre
    `supplier_invoices` (contrato en `src/privilegios/075_politica_pagos_manuales_excedente_cxp.js`);
  - **datos anteriores:** las facturas anteriores a la 074 no tienen comparación: se les pueden amparar recepciones, sin
    recálculo. Las versiones de `finanzas.cxp` sin la clave nueva cuentan como «lo autoriza otra persona» encendida.
- **Reglas de aviso nuevas:** «Orden regresada a revisión» (`orden.regresada_revision`, AUD-105) y «Conciliación de
  efectivo reabierta» (`logistica.conciliacion_reabierta`, AUD-108). No van en la migración: `npm run migrar` las crea
  con el comportamiento de fábrica, lo dice en su salida y deja «reglas_aviso_creadas» en la bitácora (§4.14, AUD-64).
- **Permiso que hay que asignar a mano.** Una instalación nueva trae `finanzas.politica_pagos_manuales` en Administración
  (`npm run instalar`). En una existente, nadie lo tiene hasta que se asigne:
  - sin él, nadie puede apagar la regla «nadie se concede ni se retira a sí mismo la facultad de pago manual». Sí se puede
    encender, con `configuracion.gestionar`. La regla sigue como esté;
  - como con `nomina.politica` (§4.11): Administración crea en Configuración › Usuarios, roles y permisos › Roles y
    permisos un rol con «Finanzas · Política de pagos manuales (apagar la regla de autoconcesión)» y lo asigna a la
    persona que lo usará. Nadie se asigna roles a sí mismo ni edita un rol del que es miembro (020), así que
    Administración no puede dárselo a sí misma;
  - dar a otra persona la facultad de delegar pagos manuales sigue siendo del propietario: el permiso no la abre.
- **Qué cambia para quien opera, al desplegar el código:**
  - **Calidad y Producción:** Calidad rehace una unidad lista sin supervisión si el retrabajo sale de su no conformidad
    (Producción › No conformidades › Acciones › Crear retrabajo…). Sin no conformidad, y desde el tablero, la regresa
    quien supervisa producción. La orden que llegó a «Terminada» sigue sin cancelarse;
  - **Logística:** una unidad regresada que estaba en un envío abierto sale de él y de su bulto abierto con el motivo del
    regreso; la cadena de custodia del bulto muestra «Partida retirada». Con el bulto sellado o el envío en ruta, el
    regreso sigue rechazado. Lista otra vez, la unidad se vuelve a consolidar;
  - **Órdenes:** «Regresar a revisión» avisa a quien revisa órdenes, con el motivo. La clínica ve «Devuelta» y «Aceptada»
    aparte de «En revisión», en la captura y en el portal; el tablero no cambia;
  - **Caja:** reabrir una conciliación avisa a quien concilia efectivo, sin montos; quien la reabrió no lo recibe;
  - **Configuración:** «Apagar regla» de la concesión de pagos manuales solo sale con el permiso nuevo. Usuarios, roles y
    permisos avisa, sin bloquear, a quien reúne «Política de conteos» y «Ajustar inventario» (de fábrica, Administración);
  - **Inventarios:** devolver como excedente un material sin consumo registrado, con requisito técnico o que no se puede
    medir, deja la diferencia «no fue necesario» en revisión técnica: la cierra Calidad al confirmarla. Si lo devuelto es
    menos que el pendiente, no se registra diferencia y la línea sigue pendiente (desde la 077, sí: §4.24);
  - **CxP:** las recepciones que llegan después se amparan en la factura con «Amparar recepciones» (Finanzas › Compras y
    CxP › Facturas de proveedor), y el excedente baja. «El excedente lo autoriza otra persona» viene encendida; apagarla
    (Configuración › Finanzas y cobranza › Cuentas por pagar) pide motivo, y entonces quien registró la factura autoriza
    su excedente como excepción. Hoy la apaga quien escribe `finanzas.cxp`; AUD-116 decidió que exija «Política de pagos
    manuales» (construida con la 078: §4.24).

### 4.23 Migrar una instalación existente a la 076 (planificador)

- **Orden:** la 076 después de la 075, como exige el migrador. No trae extensiones ni datos de ejemplo.
- **076 (`076_planificador.sql`; AUD-100, TRV-03):**
  - crea `scheduler_settings_versions` (el ajuste: encendido y frecuencia en minutos, versionado, con motivo, quién y su
    operación) y `scheduler_runs` (una fila por ejecución, con el resultado de cada tarea). Las dos son solo de alta
    (`immutable_record`);
  - la ventana de cada ejecución es clave única por laboratorio: dos instancias de la API no la repiten;
  - registra el comando `guardarPlanificador` y da al runtime solo `SELECT` e `INSERT` sobre las dos tablas (contrato en
    `src/privilegios/076_planificador.js`);
  - **datos anteriores:** ninguno. La base queda sin ajuste, es decir, con el planificador apagado.
- **Apagado de fábrica:**
  - sin ninguna versión del ajuste no corre. Encendido sin frecuencia, tampoco. Los avisos siguen saliendo solo con
    «Evaluar y avisar» de cada módulo, como antes;
  - la frecuencia no tiene valor de fábrica: la decide el laboratorio. Los límites, de 5 a 10080 minutos, son técnicos.
- **Cómo se enciende:** en Configuración › Notificaciones › Planificador de avisos, alguien con
  `configuracion.gestionar` activa «Encendido», escribe la frecuencia y un motivo, y guarda. Queda en la bitácora
  (`planificador_guardado`). Quien solo tiene `configuracion.leer` la ve en solo lectura. Para apagarlo, lo mismo con
  «Encendido» desactivado.
- **Sin servicios externos:** corre dentro del proceso de la API, como el despachador. No hay cron del sistema, tarea
  programada, cola ni servicio pagado que configurar o desplegar. Revisa cada minuto si toca una ejecución.
- **Qué corre:** lo mismo que «Evaluar y avisar»: saldos vencidos (Finanzas), alertas de Equipos y alertas de Logística,
  con los mismos comandos, la misma deduplicación y la misma auditoría, que lleva `origen: planificador`. Un módulo sin su
  configuración queda «omitido» en esa ejecución, sin avisos.
- **A nombre de quién:** de quien guardó la revisión vigente del ajuste. Si esa persona se desactiva, el planificador se
  detiene (estado «Detenido») hasta que alguien activo lo vuelva a guardar. AUD-121 decidió un usuario «Sistema
  (planificador)», construido con la 078 (§4.24): desde entonces corre a su nombre y ya no se detiene.
- **Varias instancias de la API:** solo una ejecuta cada ventana (bloqueo consultivo y clave única en `scheduler_runs`).
- **Dónde se ve:** en la misma sección, el estado y las últimas 20 ejecuciones, con el resultado de cada tarea.
- **Qué cambia para quien opera, al desplegar el código (etapa 6, sin migración aparte):**
  - **Direcciones con el lugar:** el tablero anota el módulo y la pestaña en la dirección (`/?modulo=…&pestana=…`).
    Recargar conserva la pantalla, Atrás vuelve al módulo anterior sin salir del sistema y una dirección copiada se puede
    enviar a otra persona. La dirección es solo una petición: se valida con los permisos de quien la abre, y lo que no
    puede abrir cae en su pantalla de inicio. El inicio de sesión regresa a la dirección con su consulta. El proxy debe
    conservar la consulta al responder `index.html` (§5);
  - **Configuración:** las secciones que piden datos del laboratorio muestran el recuadro «Datos que da el laboratorio»
    en lugar del aviso «aún no ha configurado». El aviso de ajustes pendientes del tablero usa los nombres de
    Configuración, con enlace solo para quien puede guardarlos;
  - **Barra ejecutiva:** completa en Producción y Órdenes; compacta y plegable en los demás módulos, recordando la
    preferencia de cada persona en su navegador;
  - **Dentistas:** una cuenta de dentista que entra por la dirección principal llega a su captura de órdenes;
  - **Formularios:** dicen qué falta junto al botón apagado; la sesión vencida a mitad de un formulario se recupera en
    otra pestaña sin perder lo capturado; publicar o cerrar una ruta, cerrar un acuse, descartar un bulto y cancelar o
    archivar una nota piden confirmación.

### 4.24 Migrar una instalación existente a la 077, la 078 y la 079

- **Orden:** la 077, la 078 y la 079, en ese orden y después de la 076, como exige el migrador posicional. No migrar una
  base con la 078 sin la 077. No traen extensiones ni datos de ejemplo. Cada una tiene su contrato de privilegios en
  `src/privilegios/`.
- **077 (`077_excedente_parcial_debajo_requisito.sql`; AUD-118 y AUD-119):**
  - cambia la restricción `inventory_demand_differences_excedente`: una diferencia ligada a una devolución también puede
    ir a revisión técnica, siempre sin consumo y con requisito técnico o material no medible;
  - agrega `below_requirement_reason` (la marca «debajo del requisito técnico»), con su restricción
    `inventory_demand_differences_debajo_requisito`, y da al runtime `UPDATE` solo de esa columna;
  - **datos anteriores:** ninguno cambia; las diferencias guardadas quedan sin marca.
- **078 (`078_usuario_sistema_tareas_excedente_cxp.sql`; AUD-117, AUD-121 y AUD-122):**
  - agrega `users.system_kind` con su índice único por laboratorio, exige que la cuenta del sistema esté inactiva y pone
    guardas que le impiden identidades, sesiones, roles, concesiones, vínculos con dentistas y cambiar su nombre o estado;
  - agrega `scheduler_settings_versions.tasks`, el interruptor de cada tarea;
  - reescribe `guard_supplier_invoice`, `guard_supplier_invoice_excess_authorization` y
    `check_supplier_application_excess`; agrega `authorized_excess` a las autorizaciones (y lo pone en su llave) y da al
    runtime `UPDATE(invoiced_before)` sobre `supplier_invoices`;
  - **datos anteriores:** las autorizaciones existentes se rellenan con el excedente que tenía la factura. Una revisión del
    planificador guardada antes de la 078 no tiene interruptores y sigue corriendo las tres tareas de entonces.
- **079 (`079_factura_pagada_sobre_autorizado.sql`; AUD-127):** crea la tabla de marcas (abajo). Sin datos anteriores.
- **Lo que crea el migrador en una instalación existente:** `npm run migrar`, en la misma transacción y después de las
  migraciones:
  - la cuenta **«Sistema (planificador)»**, si falta (`completarUsuarioSistema`). Lo dice en su salida y deja
    `usuario_sistema_creado` en la bitácora, atribuido al primer administrador (el de `laboratorio_instalado`), como las
    reglas de aviso (§4.14). Si no hay a quién atribuirlo, no actualiza. Es idempotente. Una instalación nueva la trae de
    `npm run instalar` (la bitácora `laboratorio_instalado` lleva `usuario_sistema`);
  - la regla de aviso nueva «Excedente de una factura de proveedor subió (quien autoriza excedentes)»
    (`finanzas.excedente_subio`, AUD-126), con el comportamiento de fábrica y `reglas_aviso_creadas` en la bitácora
    (AUD-64).
- **La cuenta «Sistema (planificador)»:** nace inactiva, no inicia sesión y no tiene roles; no aparece en Usuarios ni en
  Personal. Reactivarla o darle un rol responde 409 `USUARIO_SISTEMA`. El planificador corre a su nombre y la bitácora de
  cada tarea dice quién lo encendió (`encendido_por`). Ya no se detiene si esa persona se desactiva.
- **Tareas del planificador:** cinco (Alertas de Equipos, Saldos vencidos, Pronóstico semanal, Alertas de Logística y
  Órdenes sin avance). Con la 078, cada una se enciende por separado en Configuración › Notificaciones › Planificador de
  avisos y viene apagada. Encendido sin ninguna tarea, no corre.
- **Tabla de marcas de AUD-127 (`supplier_invoice_overpayment_marks`, 079):**

  | Columna | Qué guarda |
  |---|---|
  | `invoice_id` | La factura de proveedor marcada |
  | `excess` | El excedente al marcarse (lo fija la base; una marca por excedente) |
  | `covered` | Lo cubierto por sus autorizaciones al marcarse (lo fija la base) |
  | `applied` | Lo aplicado a la factura al marcarse (lo fija la base) |
  | `rule_active` | Si «El excedente lo autoriza otra persona» estaba encendida (lo fija la base) |
  | `reason` | Por qué se recalculó el excedente |
  | `marked_by`, `operation_id`, `marked_at` | Quién, en qué operación y cuándo |

  - solo de alta (`immutable_record`); su guarda solo marca una factura vigente cuyo aplicado pasa de lo que se paga sin
    autorización; el runtime tiene `SELECT` e `INSERT`;
  - la bitácora registra `factura_pagada_por_encima_de_lo_autorizado`, sin importes. Ningún pago se revierte.
- **Qué cambia para quien opera, al desplegar el código:**
  - **Calidad:** rehacer desde una no conformidad cerrada o que ya tiene retrabajo da 409 con qué hacer. Confirmar una
    diferencia con el consumo debajo del requisito técnico mínimo pide un motivo, que queda como marca;
  - **Inventarios:** la devolución parcial por excedente sin consumo, con requisito técnico o no medible, registra la
    diferencia por lo devuelto en revisión técnica;
  - **CxP:** apagar «El excedente lo autoriza otra persona» exige «Política de pagos manuales» (encenderla, no). El
    excedente se recalcula con lo vigente y puede subir: lo nuevo pide autorización y quien la autoriza recibe «Excedente
    de FP-… subió», sin importes. Una factura ya pagada cuyo excedente sube queda marcada «pagada por encima de lo
    autorizado» y pide una autorización posterior; con la regla apagada y sin saldo, solo la marca y sin aviso;
  - **Avisos:** «Orden … regresada a revisión» y «Conciliación de CJ-… reabierta» quedan leídos al resolverse;
  - **Pantallas:** los avisos de error ya no muestran códigos técnicos; textos grises más oscuros y letra mínima de 10 px;
    la tabla de Órdenes, debajo de 1440 px, con columnas fijas y el botón «Columnas»; en el teléfono, la barra
    ejecutiva va compacta en todos los módulos; Producción restaura su vista al recargar (desde SPEC-PRODUCCION: cuatro
    vistas y «Más»);
  - **Configuración:** la categoría «Identidad y contacto» pasa a «Identidad visual» (colores y tipografía); avisa si el
    color de la marca no llega a 4.5:1, sin impedir guardar.

### 4.25 Migrar una instalación existente a la 080

- **080 (`080_linea_material_en_linea.sql`; volumen en CI, 2026-10-09):** reescribe `inventory_material_line` con los
  mismos cuerpos de sus tres componentes en línea, en lugar de llamar a las funciones. Devuelve lo mismo
  (`test-erp/linea-material.test.js`). No trae tablas, privilegios ni datos de ejemplo, y no cambia datos anteriores. Va
  después de la 079.
- **Qué cambia al desplegar el código:** nada visible. El tablero de órdenes y Producción › Unidades responden más rápido, y
  cada petición con sesión toma dos conexiones del pool en lugar de siete: el refresco de la sesión se hace en una sola
  sentencia.

### 4.26 Migrar a la 081

- **081 (`081_demanda_vigente_por_trabajo.sql`; volumen en CI, 2026-10-09):** guarda ya desplegada la demanda vigente de
  cada trabajo. Antes, cada línea de material la reconstruía desde el evento `orden_enviada` y su JSON. Va después de la 080.
  - **Tablas nuevas:**
    - `inventory_work_demand_current`: una fila por trabajo, con su evento vigente (o ninguno), la versión de la
      resolución autorizada y si esta sustituyó sus líneas;
    - `inventory_work_demand_current_lines`: las líneas de esa demanda, en orden.
  - **Quién escribe:** disparadores, en la misma transacción que cambia la demanda: alta de trabajo, alta de evento
    `orden_enviada` (captura, corrección, material adicional), cambio de la resolución seleccionada y alta de resolución.
    Escriben como dueño (`SECURITY DEFINER`), con la función `inventory_work_demand_refresh`. Una guarda rechaza
    cualquier otra escritura, también la del dueño. El runtime solo tiene `SELECT` (contrato
    `src/privilegios/081_demanda_vigente_por_trabajo.js`).
  - **Funciones:** `inventory_work_demand`, `inventory_estimated_quantity` e `inventory_material_line` leen la tabla y
    devuelven lo mismo que antes (`test-erp/vigente-demanda-por-trabajo.test.js`, contra la definición de la 059).
    `inventory_work_demand_event` no cambia.
  - **Al migrar:** la misma migración llena la tabla con la demanda de cada trabajo existente. El tiempo crece con el
    número de trabajos. No trae datos de ejemplo ni cambia datos anteriores.
- **Comprobar después de migrar** (como dueño, en solo lectura):
  - `SELECT count(*) FROM works` y `SELECT count(*) FROM inventory_work_demand_current` dan lo mismo;
  - el verificador de privilegios del migrador pasa (`SELECT` del runtime sobre las dos tablas y las dos guardas activas).
- **Qué cambia al desplegar el código:** nada visible. El estado de materiales del tablero de órdenes y de Producción ›
  Unidades cuesta menos en la base. Las mismas lecturas de Inventarios, Salud del dato y Diferencias de consumo también
  usan la línea de material.
- **Si hiciera falta recalcular** (por ejemplo, tras restaurar solo parte de las tablas): como dueño,
  `SELECT inventory_work_demand_refresh(laboratory_id, id) FROM works`. Da el mismo resultado que el relleno de la
  migración.

## 5. Pendiente antes de salir a producción

- Nube y proveedor de identidad: decididos (inicio de esta guía). Falta elegir el dominio (con el OK de David).
- Configurar en el proveedor el bloqueo por intentos (§4.4) y probarlo.
- Definir cómo se crean los dos roles en la base administrada. Las migraciones crean `innovatech_api` si el dueño puede
  crear roles; si no, lo crea antes quien administra la base (§4.7). El migrador exige una base **vacía**, sin
  extensiones salvo `plpgsql` y sin privilegios por defecto.
- Montar el proxy https que sirve la web y reenvía `/api` y `/auth`:
  - **Rutas de la web:** las que no son archivos responden `index.html` (la web es de una sola página). La consulta se
    conserva: el tablero guarda ahí el módulo y la pestaña (`/?modulo=…&pestana=…`, H-45; §4.23).
  - **Cabeceras de la web:** las que comprueba `tests/erp-cabeceras.e2e.mjs` sobre la web compilada (H-33):
    ```
    Content-Security-Policy: default-src 'self'; script-src 'self' 'sha256-fsTzI+NGZgNBdbYA141Kyco8/0ktywEpjs005bdTPEo='; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self' https://<origen del proveedor OIDC>; frame-ancestors 'none'
    Strict-Transport-Security: max-age=31536000
    Referrer-Policy: no-referrer
    X-Frame-Options: DENY
    X-Content-Type-Options: nosniff
    ```
    - La huella ampara el único script en línea de la web: el de la ventana de impresión (`impresion.js`). Si ese script
      cambia, la prueba lo detecta y la huella se actualiza.
    - `style-src 'unsafe-inline'` lo necesitan los componentes de la interfaz, que insertan estilos.
    - HSTS sin `includeSubDomains` hasta conocer el dominio.
  - **Cabeceras de la API:** en `/api` y `/auth` las pone la API (su propia CSP, `X-Frame-Options`, `Referrer-Policy`,
    `Cross-Origin-Resource-Policy`, `nosniff` y HSTS en producción). El proxy no debe sobrescribirlas: la página de
    invitación usa `Referrer-Policy: same-origin` para que su formulario conserve el origen.
  - **Tamaño de cuerpo:** al menos 70 MiB para `POST /api/v1/archivos` (nginx de Railway: 76m) y 8 MB para
    `POST /api/v1/dentistas/{clientes,doctores}/importacion` y su `/validacion` (la API corta en 7,5 MB) y para
    `POST /api/v1/captura/exocad/workparams` (la API corta en 3 MiB); el resto, 256 KiB basta.
  - **Límite de frecuencia por IP (H-32):**
    - `POST /api/v1/archivos`: subidas grandes;
    - `GET /auth/login` y `POST /auth/invitacion`: cada llamada anónima guarda un intento de inicio de sesión de 5 minutos.

    La API ya rechaza sin sesión o de otro origen antes de leer el cuerpo de una subida, pero no limita la frecuencia.
    En Railway lo hace el nginx del portal (`deploy/railway/web/default.conf.template`): subidas 2/min (ráfaga 3),
    importación desde Excel y exocad 10/min (ráfaga 10), `/auth/login` 10/min (ráfaga 5) e invitación
    5/min (ráfaga 3) por IP de `X-Real-IP`, con 429 al exceder. Lo comprueba `node dev/erp/probar-limites-nginx.mjs`, que
    levanta ese nginx y se corre a mano. En Amazon, el equivalente va en el balanceador o su WAF.
- Escribir el procedimiento de desastre (§4.8: roles, permisos de la base, marcador, `migrar` y auditoría de
  Inventarios) y hacer un simulacro de restauración con fecha y duración. Después, uno cada 3 meses (AUD-17).
- Probar la instalación de punta a punta en ese entorno, con el alta de una persona por invitación. En local ya lo
  prueban:
  - `test-aislado/instalar.test.js`;
  - `tests/instalacion.e2e.mjs`;
  - `tests/instalacion-avisos.e2e.mjs` (las reglas de aviso de fábrica y su ajuste, AUD-47; actualizar crea las que
    falten sin tocar las ajustadas, AUD-64);
  - `tests/erp-invitacion.e2e.mjs`.
  - `tests/instalacion-usuario-sistema.e2e.mjs` (la cuenta «Sistema (planificador)» en la instalación nueva, AUD-121).

## 6. Antes de cargar datos reales en Railway (piloto)

Lista revisada el 2026-11-18. Cada punto dice su estado y quién lo decide. Ninguno se ejecuta sin la autorización de
David para Railway (AGENTS.md, Infraestructura).

| # | Qué | Estado al 2026-11-18 | Decide o hace |
|---|---|---|---|
| P-1 | Fecha del piloto | **Decidida: 2027-01-15** (David, 2026-11-18) | — |
| P-2 | Pasar `dev` a `main` y desplegar | `dev` (a869dcb) va 7 commits por delante de `main`: PR #177–#179, sin migraciones nuevas. Railway sigue en la huella de `main` | OK de David; luego `npm run erp:sincronizar` |
| P-3 | Base limpia, sin datos de ejemplo, donde entren los primeros datos reales | **Paso del arranque del piloto, no de hoy** (David, 2026-11-18). Mientras Railway tenga solo datos de prueba desechables, sus usuarios y datos de ejemplo sirven para probar. Si el piloto corre en Railway, se reinstala unos días antes: migraciones → `npm run instalar` → catálogo real, y se pierde todo lo de prueba. Si corre en Amazon, Amazon se instala desde cero y Railway se apaga sin reinstalar | David, al fijar dónde corre el piloto |
| P-4 | Sin cuentas de prueba donde haya datos reales | Junto con P-3. Hoy el Keycloak de Railway tiene las 11 cuentas por rol y las 4 del portal de clínica con una contraseña común. Se quitan solo si el piloto corre en Railway | Hace la operación junto con P-3 |
| P-5 | Respaldo que cumpla AUD-17 (§4.8) | El workspace consta como **Hobby** (`ERP-RAILWAY-PRUEBAS.md`, 2026-10-12). Railway ofrece recuperación a un instante (PITR, unas 4 semanas) y respaldos del volumen (diarios 6 días, semanales 1 mes, mensuales 3 meses); según su documentación, la PITR puede exigir plan Pro. Con eso no se cumplen «diarios 30 días», «mensual 12 meses» ni «otra región»: hace falta además un `pg_dump` programado fuera de Railway (por ejemplo, al S3 de Querétaro) **Decidido (David, 2026-11-18): por ahora basta lo que trae Railway**, porque sus datos son de prueba y desechables. AUD-17 se cumple antes de cargar datos reales | David, de nuevo antes de los datos reales |
| P-6 | Simulacro de restauración con fecha y duración (§5, AUD-17) | Solo verificado en local (`npm run erp:restaurar`) | Hace la operación tras P-5 |
| P-7 | Archivos en S3, no en `bytea` | **Ya en S3** (comprobado el 2026-11-18): la API de Railway usa `ERP_ARCHIVOS_PROVEEDOR=s3`, destino `s3-railway-pruebas`, el bucket de pruebas de Querétaro, `AES256`. Falta un bucket propio de producción, separado del de pruebas, con versiones, copia y llaves por rol (IAM), en vez de llaves fijas | David, al llevar datos reales |
| P-8 | Memoria y CPU | **Sin tope de memoria ni de CPU (David, 2026-11-18).** La aplicación usa lo que necesite; solo se vigila con una alerta para dimensionar. Comprobado el 2026-11-18: el contenedor de la API ya tiene 8 GB y 8 vCPU de tope, el máximo del plan, y Railway cobra lo que se usa. En 7 días usó 159 MB de media y 429 MB de máximo. Los «512 MiB» de `ERP-RAILWAY-PRUEBAS.md` eran el presupuesto del arnés (D-A3, ya retirado), no un límite de Railway; los servicios de Railway no tienen recorte propio. En carga, con 40 usuarios, el heap llegó a 989 MB en local | — |
| P-9 | Una sola réplica de la API | Las lecturas compartidas y sus refrescadores viven en el proceso: dos réplicas no comparten caché | Regla de operación |
| P-10 | Aviso de privacidad | David decidió crearlo (2026-10-29). Se le pidió al laboratorio con apoyo de LABDEN (ARR-09). Se conserva todo, sin anonimizar (PLA-08). Lo emite el laboratorio | Laboratorio |
| P-11 | Alerta mínima | **En parte (2026-12-15):** UptimeRobot avisa a David por correo si `/api/v1/salud` falla o el proveedor de identidad cae (`ERP-OPERACION-PILOTO.md` §6). Faltan los 5xx de otras rutas | David (servicio externo) |
| P-12 | Prueba del límite por IP (§5, H-32) | Configurado en el nginx del portal y sin prueba | Construir |
| P-13 | Bloqueo por intentos en el Keycloak de Railway (§4.4) | Por confirmar en su realm | Hace la operación |

Fuente de P-5: documentación de Railway, [Point-in-Time Recovery](https://docs.railway.com/volumes/point-in-time-recovery)
y [Back Up and Restore Postgres](https://docs.railway.com/guides/postgres-backups-restores), consultadas el 2026-11-18.
Antes de decidir, confirmar los derechos del plan en la cuenta.
