# Verificación de cierre de intenciones y OIDC

Usar Node 22, entorno limpio, perfil h021 y exclusivamente la base sintética de regresión migrada hasta 015. Leer los scripts antes de ejecutar. No activar estas suites simultáneamente: comparten los puertos de prueba 3012/3112.

## Cierre seguro

`apps/api/test/surtido-close.test.js` prueba clausura sin payload, replay del cierre, petición tardía, aislamiento por actor, autorización, inmutabilidad y las dos direcciones de la carrera con PostgreSQL real. `tests/surtido-close-browser.test.mjs` prueba recarga, cierre, pérdida de su respuesta después del COMMIT, recuperación y nueva captura con otra clave.

```sh
env -i HOME="$HOME" PATH="$(dirname "$(command -v node)"):/usr/bin:/bin" APP_MODE=local-synthetic APP_PROFILE=h021 APP_H021_DATABASE=regression INNOVATECH_SURTIDO_BROWSER=1 node --test tests/surtido-close-browser.test.mjs
```

## OIDC real aislado — requiere autorización de infraestructura

`tests/surtido-oidc-browser.test.mjs` es opt-in y crea un contenedor Keycloak 26.7.4 nuevo con nombre/realm únicos, puerto loopback 58089, sin volumen persistente y sin modificar el realm de la otra sesión en 58083. Exige la imagen ya disponible (`--pull=never`). Al terminar detiene únicamente su contenedor y elimina únicamente su directorio temporal de importación. Los fixtures de PostgreSQL se conservan.

El arnés usa el callback real, PKCE/state/nonce del código existente y la identidad `(issuer, subject)` preparada para usuarios sintéticos propios. No inyecta cookies ni inserta sesiones para esos usuarios. Verifica 401 antes de login, sesión creada por callback, surtido real, usuario sin permiso, rechazo de callback inválido y logout. Los otros tests conservan sus sesiones por cookie: no se les atribuye evidencia OIDC.

Ejecutar **solo después de autorizar expresamente el contenedor temporal**:

```sh
env -i HOME="$HOME" PATH="$(dirname "$(command -v node)"):/usr/bin:/bin:/usr/local/bin:/opt/homebrew/bin" APP_MODE=local-synthetic APP_PROFILE=h021 APP_H021_DATABASE=regression INNOVATECH_SURTIDO_OIDC=1 node --test tests/surtido-oidc-browser.test.mjs
```

No usar estos comandos contra las bases o servicios manuales de otra sesión. Los puertos 3002/3102 no se detienen ni sustituyen. Ninguna prueba autoriza despliegue o datos reales.

## Evidencia ejecutada — 2026-09-27 UTC

El usuario autorizó expresamente el Keycloak temporal. La primera ejecución falló antes de crear recursos (`spawn docker ENOENT`): el PATH limpio no incluía `/usr/local/bin`, donde está Docker. Se corrigió el comando documentado, sin modificar código de producción.

La segunda ejecución aprobó el escenario integrado OIDC (1/1, 0 omitidas, salida 0, 22.5 s): sesión ausente antes del login, callback real que crea la sesión, surtido de 3.0000 g y comprobante con actor correcto, usuario autenticado sin permiso rechazado con 403, callback inválido rechazado sin sesión, logout y acceso posterior rechazado con 401. No hubo cookies de sesión inyectadas ni INSERT de sesiones para esos actores. Se conservan fixtures sintéticos de PostgreSQL.

Después de la prueba, `docker ps -a --filter name=innovatech-oidc-test` no devolvió contenedores. Los cuatro contenedores manuales previos siguieron en 55435/58083 y 55433/58081. No se modificaron sus realms ni sus procesos API/web. No se repitió la regresión completa porque en este turno solo cambió el PATH del comando en este documento; la prueba ejecutó el código verificado en el turno anterior.

Hashes SHA-256 de la ejecución:

- `surtido-oidc-browser.test.mjs`: `4ecd50ba5988b227aeaaf44283084b32b8ed616a492648d584f4e1306e3cc750`.
- `surtido-browser-stack.mjs`: `ee8e7d9efae10184277da40be74c5a32fb4b2011aefaa05520205057de8654c3`.

Verificaciones del cierre de intenciones en el turno anterior: migración 015 ensayada con ROLLBACK y casos positivos/negativos antes de aplicarse solo a regresión; 4/4 pruebas API específicas (incluidas ambas carreras), suite API 155/155, 12 escenarios de navegador (14 nodos TAP, incluidas suites padre), lint y build salida 0, raíz 6 aprobadas y 15 omitidas opt-in. La prueba OIDC, antes omitida, es ahora la ejecución explícita descrita arriba; no se atribuye a los otros opt-in.
