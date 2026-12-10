# Keycloak para el ensayo de Railway

Imagen fijada a Keycloak `26.7.4`, igual que `dev/compose.erp.yml`. Este servicio usa una base propia `keycloak` y un
usuario propio `keycloak_app` en PostgreSQL; no comparte las tablas ni el usuario de la API. El Dockerfile importa el
realm `inovatech` solamente si aún no existe. El archivo de importación contiene configuración, ningún usuario ni
secreto. Los cambios posteriores del archivo no actualizan automáticamente un realm existente.

## Servicio

El servicio se llama `auth` en el proyecto de pruebas, con raíz `production-board-v2` y Dockerfile
`/deploy/railway/keycloak/Dockerfile`. Fijar **una réplica** y la región US West (California). Abrir el puerto 8080
por el proxy HTTPS de Railway y registrar `auth.devlop.sbs`. Configurar el healthcheck público en
`/realms/inovatech/.well-known/openid-configuration`; el endpoint de preparación nativo se sirve en el puerto
interno 9000 (`/health/ready`) y no debe exponerse al público.

Variables del servicio:

| Variable | Valor |
|---|---|
| `KC_HOSTNAME` | `https://auth.devlop.sbs` (URL completa y fija) |
| `KC_DB_URL_HOST` | `postgres18.railway.internal` |
| `KC_DB_URL_PORT` | `5432` |
| `KC_DB_URL_DATABASE` | `keycloak` |
| `KC_DB_USERNAME` | `keycloak_app` |
| `KC_DB_PASSWORD` | Secreto exclusivo de `keycloak_app` |
| `KC_DB_CA_PEM` | CA PEM pública del PostgreSQL de este proyecto, con saltos de línea reales |
| `KC_BOOTSTRAP_ADMIN_USERNAME` | Nombre de una cuenta de administración temporal |
| `KC_BOOTSTRAP_ADMIN_PASSWORD` | Secreto fuerte para esa cuenta; retirar después de crear un administrador permanente con OTP |
| `PORT` | `8080` para la red pública de Railway |

El arranque falla si falta la CA. El script la escribe con permisos privados y fuerza `KC_DB_TLS_MODE=verify-server`,
que verifica tanto la cadena como el nombre `postgres18.railway.internal`. La imagen escucha HTTP solo detrás del
proxy TLS de Railway y usa `KC_PROXY_HEADERS=xforwarded`; comprobar los encabezados y el emisor publicado antes de
admitir usuarios. No habilitar proxy TCP público de PostgreSQL.

La CA debe provenir del certificado de la base efectivamente desplegada. Renovarla en Railway cuando se rote la CA de
PostgreSQL y reiniciar Keycloak. No poner contraseñas ni claves privadas en Git. La CA pública PEM se configura en la
variable de Railway, no se incluye en la imagen.

## Realm y cliente

La importación crea el realm `inovatech` y el cliente confidencial `inovatech-erp` con flujo Authorization Code,
PKCE S256 y callback exacto `https://app.devlop.sbs/auth/callback`. Permite el registro (`registrationAllowed`) para
que la persona invitada cree su cuenta desde «Crear mi cuenta» de la invitación (David, 2026-10-23); una cuenta
registrada sin invitación vigente no entra al ERP. No permite Password Grant ni Implicit Flow. La pantalla de inicio de sesión va en español y con el nombre del laboratorio (`displayName`, `defaultLocale=es`; David, 2026-12-09); en un Keycloak ya levantado se cambia en Realm settings › General y › Localization. La importación solo
corre al crear el realm: en un Keycloak ya levantado, encender Realm settings › Login › User registration. Keycloak genera el secreto del cliente; copiarlo a `OIDC_CLIENT_SECRET` del servicio `api`. La API
usa `OIDC_ISSUER=https://auth.devlop.sbs/realms/inovatech` y `OIDC_CLIENT_ID=inovatech-erp`.

Crear una cuenta **sintética** para el primer administrador, configurar OTP y obtener su ID (`sub`) para
`npm run instalar`. Configurar el mapeador AMR o ACR y las acciones OTP descritos en `docs/ERP-PRODUCCION.md` §4.4;
la importación no considera una contraseña como segundo factor. Antes de iniciar la instalación, probar que el
`id_token` con OTP incluya `amr=otp` o el valor `acr` configurado en la API. Una cuenta administrativa sin OTP debe
ser rechazada por la API, y una cuenta técnica sin permisos de dinero debe poder entrar con contraseña.

Verificaciones de salida:

1. `https://auth.devlop.sbs/realms/inovatech/.well-known/openid-configuration` publica exactamente el emisor
   `https://auth.devlop.sbs/realms/inovatech` y URLs HTTPS del mismo dominio.
2. La consola de Keycloak muestra el cliente y su callback, sin usuarios importados.
3. La salud interna `/health/ready` es 200 tras conectar con PostgreSQL; logs sin error TLS ni migración.
4. Login desde `app.devlop.sbs`, callback, cierre de sesión y segundo factor pasan con cuentas de prueba.

Fuentes: [Keycloak 26.7.4, imagen del repositorio](../../../dev/compose.erp.yml),
[contenedores](https://www.keycloak.org/server/containers),
[TLS PostgreSQL](https://www.keycloak.org/server/db),
[hostname y proxy](https://www.keycloak.org/server/hostname),
[salud](https://www.keycloak.org/observability/health).

## Tema de acceso

La pantalla de inicio de sesión usa el tema `inovatech` (`deploy/keycloak-tema/inovatech`, diseño «E · Fondo blanco»
elegido por David el 2026-12-10). Hereda `keycloak.v2` completo: solo cambia el marco de `template.ftl` (vitrina con
la imagen del laboratorio a la izquierda), la hoja `inovatech.css` y algunos textos en español; formularios, campos e
ids (`#username`, `#password`, `#kc-login`) son los del tema base. Fuentes e imágenes van dentro del tema, sin
llamadas a terceros.

La imagen lo copia a `/opt/keycloak/themes/inovatech` y el realm lo elige con `loginTheme: "inovatech"` (en
`realm.json` y en el realm local de `dev/erp/preparar.mjs`). No se fija como tema por defecto del servidor: el tema solo
define `login`, y como predeterminado global dejaría sin tema la consola de administración y la de cuenta (error 500).
Como el realm se importa solo si no existe, en un Keycloak ya levantado se fija una vez con kcadm:
`kcadm.sh update realms/inovatech -s loginTheme=inovatech`. Localmente, `dev/compose.erp.yml` monta el tema; un
contenedor ya levantado lo toma al recrearlo con el realm regenerado.

`template.ftl` es una copia del de `keycloak.v2` 26.7.4 con otro marco: al cambiar la versión de la imagen hay que
compararlo con el del nuevo `keycloak.v2` y traer sus cambios (scripts, escapes, imports). Las fuentes llevan su
licencia OFL junto a ellas.

Para deshacerlo: `kcadm.sh update realms/inovatech -s loginTheme=keycloak.v2` (o vaciarlo) y quitar la línea de
`realm.json`.
