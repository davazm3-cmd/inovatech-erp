# Railway: entorno de pruebas del ERP

> **Sin tope de memoria ni de CPU (David, 2026-11-18).** Se elimina cualquier tope de memoria o de CPU para la API, PostgreSQL, Keycloak y el portal. La prioridad es el rendimiento de la aplicación: usa la RAM y la CPU que necesite. Ninguna prueba, puerta, plan ni revisión reprueba o pide optimizar por memoria o CPU; se miden e informan solo para dimensionar el servidor. Las metas que deciden son los tiempos de respuesta que nota el usuario. Sustituye D-A3 (512 MiB y luego 1,25 GiB) y los 2 vCPU usados como meta en P6/P7; esas cifras de los informes son históricas. No son topes de este tipo el máximo de 70 MiB por archivo (R-145), los límites por IP (H-32) ni la cuota del Docker del Mac, que solo protege el equipo compartido: un resultado medido con esa cuota no define un límite del producto. Las metas o umbrales de memoria y CPU de este documento quedan sin efecto; las cifras son históricas.

Estado comprobado el 2026-10-12. Este proyecto usa solo datos de prueba y no comparte cuenta, servicios, base, dominio ni credenciales con LABDEN.

## Recursos

| Recurso | Identificador / estado |
|---|---|
| Workspace Hobby | `382fe0fe-800b-4803-a8cd-af81c144a16d` |
| Proyecto privado | [`inovatech-erp-pruebas`](https://railway.com/project/12d066fd-d400-4c6d-b3bf-e662475ea46f?environmentId=5992742e-7423-48ff-a3db-c117c2f24f23) · `12d066fd-d400-4c6d-b3bf-e662475ea46f` |
| Entorno | `5992742e-7423-48ff-a3db-c117c2f24f23`; Railway lo llama `production`, pero todo este proyecto es de pruebas |
| `postgres18` | `4d5cb009-1f0e-4e0b-9dfe-2592b930bf16` · despliegue activo `9555bfbf-d49d-42b3-948f-eb59af55cff0` |
| `api` | `ba15a205-389b-49cc-ab91-ec6b61fad749` · desplegada |
| `portal` | `5cef1db6-77f8-481e-8487-e7c8717c43c4` · desplegado |
| `auth` | `300a5f9f-d9b9-4894-bd15-398ca6817e6c` · Keycloak 26.7.4 desplegado |
| `Postgres` de rendimiento | `1c26ebb4-0e3d-4fc3-a0c5-b590e9344d93` · PostgreSQL 18 con volumen propio de 5 GB |
| `api-perf-p7` | `3b11e2eb-45cf-4053-a75b-223162126f73` · API aislada para la carga anual sintética |

El workspace avisa al llegar a US$10 y tiene un límite de uso de US$20 por ciclo. Confirmar de nuevo estos límites antes de una prueba de carga.

## Base de datos

`postgres18` usa `ghcr.io/railwayapp-templates/postgres-ssl:18` en US West (California), sin proxy TCP público. El volumen de 5 GB se monta en `/var/lib/postgresql/data` y `PGDATA` es `/var/lib/postgresql/data/pgdata`: el wrapper de esa imagen exige ambas rutas. La base `inovatech_erp_pruebas` se inicializó con `innovatech_owner`; el migrador creó `innovatech_api` y aplicó 98 archivos, hasta `101_unidades_marcas_fuente.sql`. Una conexión de solo lectura con `innovatech_api` confirmó el historial y TLS `verify-full` con la CA de la imagen. El nombre privado es `postgres18.railway.internal`.

La carga de rendimiento usa otro PostgreSQL y otra API. La base `innovatech_erp_railway_perf_p7` está marcada con el comentario `entorno-prueba` y conserva el laboratorio `aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa` de la copia sintética anual. Se restauraron 26 036 órdenes, 132 073 trabajos, 126 814 UP y 2 241 715 eventos de UP; después se aplicaron las 98 migraciones hasta la 101 y se ejecutó `ANALYZE`. El volumen separado tenía unos 801 MB libres tras la preparación, por lo que antes de ensayos largos hay que comprobar de nuevo su espacio. La API aislada responde en `https://api-perf-p7-production.up.railway.app/api/v1/salud`; no es el portal habitual.

## Primera aceptación remota de los puntos 6 y 7

El 12 de octubre (hora de México), el despliegue `4251bbed-4129-485f-839c-ded945362ecf` del candidato `a99dd4b` pasó las guardas de proyecto, base sintética, certificado TLS, artefacto e instancia. El informe privado `/private/tmp/inovatech-p7-railway-acceptance-20261012.json` registra 20 identidades distintas, 148 respuestas de lectura durante 300 segundos, cero errores HTTP o de medición y un ciclo de captura/corrección/cancelación 201/200/200 visible. Sus diez rutas tuvieron muestra inicial y sostenida; las tres páginas paginadas cumplieron el presupuesto de 2 segundos.

| Ruta | p95 medido | Presupuesto |
|---|---:|---:|
| Resumen de Producción | 6 723 ms | 2 000 ms |
| Crear corte de Producción | 6 797 ms | 2 000 ms |
| Crear corte de Órdenes | 4 565 ms | 600 ms |
| Salud | 11 178 ms | 2 000 ms |
| Diferencias | 4 308 ms | 4 000 ms |
| Rentabilidad | 3 355 ms | 1 500 ms |
| Crear corte de Consumo | 4 814 ms | 1 000 ms |

El máximo de `VmRSS` de Node PID 1, sondeado en esa instancia, fue **664 236 032 B** frente al límite de **536 870 912 B**. Al acabar, el volumen PostgreSQL tenía **737 263 616 B libres** (85 % usado); consumió unos 63 MB durante la prueba. Railway informó un máximo de aproximadamente 1,13 vCPU para PostgreSQL y 0,16 vCPU para la API en su resumen de 15 minutos, que tiene resolución distinta de las muestras HTTP y RSS y no permite atribuir por sí solo el costo de una solicitud.

La base restaurada tenía inválidas sus tres proyecciones persistidas de Salud: `health_production_valid`, `health_custody_valid` y `health_material_valid` devolvían `false`. Sus huellas dependen de identificadores de catálogo y archivos físicos que cambian al restaurar en otro clúster; el lector cayó correctamente a las fuentes canónicas. Por ello, la primera aceptación describe el costo real de esa restauración sin reconstrucción, pero no es una línea base válida para evaluar rendimiento con las proyecciones listas. La traza del despliegue diagnóstico `0aecdc03-9da5-4b44-9403-fd51d96a5846` mostró reconstrucciones de Salud de hasta 10,9 s: hasta 6,1 s en salidas y 4,1 s en inventario. Producción también gastó hasta 4,4 s en calcular el tablero, con independencia de ese hallazgo.

En la **copia sintética aislada**, el propietario ejecutó las funciones existentes `health_production_rebuild()`, `health_custody_rebuild()` y `health_material_rebuild()` por separado; tardaron 8,6 s, 14,1 s y 20,6 s. Tras cada commit se verificó validez y espacio. Las tres devuelven `true` y el volumen conservó 575 MB libres al terminar. El arnés ahora exige esa validez antes de crear sesiones o medir carga.

La segunda aceptación, del mismo artefacto instrumentado entre 04:50:43 y 04:55:45 UTC del 13 de octubre, está en `/private/tmp/inovatech-p7-railway-rebuilt-20261012.json`. Registró 20 identidades, un ciclo de captura/corrección/cancelación visible, cero errores HTTP o de medición, y las siguientes comparaciones con la corrida diagnóstica anterior del mismo despliegue:

| Ruta | Proyecciones inválidas | Proyecciones reconstruidas | Presupuesto |
|---|---:|---:|---:|
| Resumen de Producción | 5 134 ms | 3 513 ms | 2 000 ms |
| Crear corte de Producción | 7 008 ms | 5 900 ms | 2 000 ms |
| Crear corte de Órdenes | 5 187 ms | 3 781 ms | 600 ms |
| Salud | 11 320 ms | 6 064 ms | 2 000 ms |
| Diferencias | 5 078 ms | 3 452 ms | 4 000 ms |
| Rentabilidad | 868 ms | 1 238 ms | 1 500 ms |
| Crear corte de Consumo | 6 811 ms | 6 345 ms | 1 000 ms |

En Salud, la fase de salidas de los productores pasó de una mediana de 5 333 ms a 24 ms, coherente con volver a usar la proyección válida. La fase de inventario todavía tardó 2 785 ms de mediana y 4 125 ms como máximo; es el siguiente costo específico por explicar. El máximo de `VmRSS` de la segunda corrida fue **701 591 552 B**, aún por encima de 512 MiB; empezó con el proceso ya caliente (unos 515 MB frente a 223 MB al inicio anterior), así que estos picos no constituyen una comparación A/B de memoria desde frío. Seis conexiones PostgreSQL estuvieron activas como máximo y no se observó espera por bloqueos en los sondeos. Las cifras son p95 nearest-rank con pocas muestras por ruta y la instrumentación activa; sus diferencias no aíslan por sí solas un efecto causal fuera de la fase de salidas. **Resultado: puntos 6 y 7 abiertos.** Antes de la jornada de diez horas hay que reducir trabajo de productores y memoria retenida sin perder paridad ni frescura. El ensayo de cinco minutos sigue siendo una puerta de estrés de oleadas, no una estimación estable de una jornada. Con el volumen al 88 %, ninguna proyección durable grande debe instalarse sin medir primero su huella y el crecimiento de WAL.

En las trazas de handler, los seguidores de cortes con caché lista tardaron en mediana 58–170 ms en Órdenes y 46–47 ms en Consumo. Los productores de Órdenes llegaron a 2,65–3,07 s; sus lecturas SQL de fuente llegaron a 2,09 s antes y 1,50 s después. En Consumo, los productores llegaron a 3,41–3,46 s; dominaron las lecturas SQL de unidades y materiales, mientras preparar bloques no superó 133 ms. La latencia HTTP incluye otras fases; estos números no se suman al p95 de la ruta. La reconstrucción de proyecciones de Salud no resolvió esos dos productores.

Sondas focalizadas posteriores, **fuera de la aceptación de cinco minutos**, desglosaron los productores sobre proyecciones válidas. En el despliegue `b378626c-faf1-4922-b5cd-b2528d29e86e`, una auditoría de Inventario tardó 1 341 ms. Sus dos carriles separaron espera y tiempo de ida y vuelta al cliente: `CARGOS_MATERIAL` 581 ms, `RESERVA_ATENDIDA` 302 ms, `COSTO_CARGOS` 257 ms, `CUSTODIA_BITACORA` 230 ms y `SALDO_CRONOLOGICO` 211 ms; otros tiempos de pared de más de un segundo eran principalmente espera en cola. La medición del cliente incluye PostgreSQL, red y decodificación, no es tiempo puro de servidor. La fuente SQL de Producción devolvió 9 064 filas en 714 ms; `leer_unidades` completo tardó 936 ms, historial 428 ms y construir el modelo 398 ms. La traza no atribuye CPU/RSS compartidos a una solicitud. En la copia sintética, `inventory_material_charges` con método nulo o `promedio_ponderado` produjo 137 609 filas idénticas en todas las columnas salvo costo (comparación `EXCEPT ALL` bidireccional sin diferencias). El ensayo de compartir esa lectura se describe a continuación.

El experimento de compartir ambos conteos pasó 998/998 pruebas API en el arnés
aislado, con `ERP_OIDC_PORT=58092` para el Keycloak sintético. Una primera
repetición que usó el puerto predeterminado 58091 falló en dos casos de login
por proveedor no disponible; la prueba focal con el puerto correcto aprobó
23/23. En un clon anual local marcado `entorno-prueba`, la comparación A/B/A
de una sola conexión y una misma instantánea `REPEATABLE READ READ ONLY`
produjo conteos idénticos (0/0) y tiempos **468/322/342 ms** para original,
compartido y original. La ventaja frente al segundo control fue unos 20 ms:
insuficiente para atribuir una mejora reproducible del SLA de Salud. Se retiró
la consulta compartida del candidato; **no se desplegó**. El túnel de la base
de rendimiento en Railway cerró el handshake y después el DNS local impidió
repetir allí la medición. No hubo SQL ni cambios en esa base durante los
intentos fallidos.

La prueba de un codec columnar para filas RAW de Producción reprodujo 30/30
filas de una semilla aislada y bajó su JSON de 47 054 a 26 631 B. La muestra
anual no llegó a PostgreSQL por el mismo túnel. Ese codec no evita leer las
unidades ni construir el tablero completo, de modo que no constituye la
proyección incremental requerida para los puntos 6 y 7.

Tras retirar los dos experimentos, build y lint aprobaron, así como **296/296**
pruebas unitarias con Node 22.23.3. La suite API final aprobó **996/996** en
una base desechable con OIDC local en 58092; el arnés la eliminó al terminar.
Una ejecución anterior aprobó 995/996: una prueba de Salud intentó sumar 1 a
un saldo sintético que otras pruebas habían dejado en el máximo de
`numeric(14,4)`. La prueba ahora desvía el saldo en la dirección con espacio,
sin cambiar la inconsistencia esperada; pasó sola 2/2 y en la suite completa.

El certificado CA actual vence el 2029-01-09; su huella SHA-256 es `D2:1A:2F:C9:C4:70:E4:1D:C4:E7:54:0B:90:45:4A:F1:38:81:31:96:07:5B:4E:BD:EC:47:70:66:48`. `DB_SSL_CA` del servicio `api` y `KC_DB_CA_PEM` de Keycloak contienen esa CA. Si la imagen renueva el certificado, actualizar ambas variables y comprobar de nuevo las conexiones. `DB_OWNER_PASSWORD` no se configuró en la API en ejecución.

Keycloak usa otra base, `keycloak`, y el rol limitado `keycloak_app`, dentro de la misma instancia PostgreSQL. El arranque del contenedor exige TLS con verificación del certificado y del nombre privado. La instalación estructural del ERP creó el laboratorio de pruebas `850b7868-f782-4d27-97b3-ddb7a1301a8a`, 10 roles, el primer administrador sintético y 59 reglas de aviso. No se ejecutaron semillas ni se cargaron datos de LABDEN.

## Servicios desplegados

`api` usa `Dockerfile.api`, `APP_ENV=produccion`, TLS de PostgreSQL, `API_HOST=::` para aceptar IPv4 e IPv6 en la red privada de Railway y `PORT=3120` para el healthcheck de Railway. `portal` usa `deploy/railway/web/Dockerfile`, puerto 8080 y NGINX con resolución periódica de `api.railway.internal`; el DNS privado del contenedor se toma de `/etc/resolv.conf`. Su límite de trabajadores es dos. Keycloak usa `deploy/railway/keycloak/Dockerfile` y una sola base exclusiva.

Railway comprueba `/api/v1/salud` antes de activar una nueva API, `/` en el portal y `/realms/inovatech/.well-known/openid-configuration` en `auth`. Son pruebas de despliegue, no monitoreo continuo. La resolución periódica del proxy evita conservar la IP privada de un despliegue anterior de la API.

`https://auth.devlop.sbs` y `https://app.devlop.sbs` tienen CNAME y TXT de verificación en Hostinger y certificados TLS válidos en Railway. No se modificaron `@` ni `www`. El realm `inovatech` publica el emisor exacto `https://auth.devlop.sbs/realms/inovatech`; el cliente confidencial `inovatech-erp` solo admite Code + PKCE y el callback `https://app.devlop.sbs/auth/callback`. El mapeador AMR del cliente está habilitado y las ejecuciones de contraseña y OTP tienen referencias `pwd` y `otp`.

Comprobaciones remotas: Keycloak inició, creó su esquema y el realm; la API inició tras `npm run instalar`; `https://app.devlop.sbs/api/v1/salud` respondió con `base=ok` y `proveedor_identidad=disponible`; `/auth/login` devolvió 302 hacia el emisor correcto con PKCE. La cuenta `piloto-admin` exigió cambio de contraseña y configuración de OTP en el primer acceso. El 12 de octubre, una captura del navegador mostró al administrador de pruebas dentro del ERP en `/alta-local` tras el flujo de acceso. Eso acredita la navegación autenticada, pero aún no verifica directamente el contenido `amr=otp` del token ni los permisos de una sesión iniciada solo con contraseña.

## Sincronizar después de cada fusión

`npm run erp:sincronizar` (David, 2026-10-29) deja las ramas locales al día, el portal local en `dev` y Railway en
`main`, y compara la huella del código (árbol de Git de `production-board-v2`) que informan la página
(`<meta name="erp-huella">`) y la API (`GET /api/v1/version`, con la última migración). Termina con código 1 si algún
lugar no coincide. No fusiona ni abre PR: si `main` va atrás de `dev`, Railway se queda en `main`. Tampoco migra la base
de Railway: si `main` trae migraciones nuevas, no despliega la API y lo informa. `--revisar` solo compara;
`--sin-railway` no despliega. La configuración de la máquina va en `dev/erp/generado/sincronizar.json` (plantilla:
`dev/erp/sincronizar.ejemplo.json`).

## Para completar el entorno

1. El responsable de `piloto-admin` completó el primer acceso y confirmó que enroló OTP con un QR nuevo. Verificar en un inicio nuevo que el token contiene `amr=otp`; una contraseña sola debe quedar sin permisos administrativos. La contraseña temporal se guardó solo en un archivo privado local, fuera de Git.
2. Crear un administrador permanente de Keycloak con OTP y retirar la cuenta temporal `admin-temp`. Hasta entonces, mantener el entorno exclusivamente para pruebas. Completar los ajustes propios del laboratorio desde el portal sin copiar datos reales.
3. Retomar primero los puntos 6 y 7: la copia sintética aislada y el candidato `a99dd4b` ya están desplegados en `api-perf-p7`; la primera aceptación de cinco minutos falló. Diagnosticar por fase, ensayar un cambio de arquitectura con paridad, repetir la aceptación y solo entonces medir la cadencia fija y la jornada, hasta cerrar p95 y RSS sin perder frescura. El procedimiento está en [`dev/erp/volumen/RAILWAY.md`](../dev/erp/volumen/RAILWAY.md). La instalación habitual solo prueba despliegue y acceso; no acredita los SLA. La copia anual se restauró desde un respaldo local verificable, sin tocar esa instalación.
4. Después de cerrar 6 y 7, probar permisos y un flujo de captura con datos sintéticos. La instalación limpia aún no tiene una ruta administrativa completa para crear contextos de captura y variantes del catálogo: el CRM permite registrar clínicas y doctores, pero eso por sí solo no habilita `/alta-local`. No ejecutar `erp:seed` en este entorno; exige desarrollo y la base ya contiene usuarios. Preparar una carga mínima y explícita de pruebas, o completar la administración del catálogo y los contextos, antes de esta prueba.
5. Los Dockerfiles y la opción `DB_SSL_CA` siguen en la rama de trabajo; desplegar por CLI local no los fusiona en `dev` ni los lleva a GitHub. El repositorio prohíbe push y PR sin petición expresa.

No poner contraseñas, tokens ni archivos `.env` en este documento o en Git.
