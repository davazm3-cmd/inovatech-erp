# Aceptación remota P7

> **Días, horas y datos ficticios (David, 2026-12-07).** Las pruebas de carga de 26 000 órdenes parten de días, horarios y
> datos FICTICIOS: el laboratorio todavía no arranca. Lo que importa es medir la velocidad del sistema con esa carga, no el
> día de la semana ni la hora reales. Ninguna corrida se condiciona a un día hábil o a un horario real ni se invalida por
> ellos: `dev/erp/volumen/reanclar.mjs --al-reloj` desplaza la copia justo antes de medir para que «ahora» sea una mañana
> hábil de sus datos, a cualquier hora y cualquier día reales, y el arnés usa ese reloj ficticio (`reanclar.desfase_s`).
> Donde este documento diga «de miércoles a viernes», «entre 8:00 y 20:00» o «día hábil» para cuándo medir, se refiere
> al reloj ficticio de la copia, no al calendario real.

`verificar-railway.mjs` es una sonda separada del arnés local. Crea 20 usuarios y sesiones sintéticas en la **copia de rendimiento** y hace peticiones HTTPS durante cinco minutos. Los distribuye entre Administración, Coordinación, Dirección, Calidad y Técnico, cuatro de cada perfil. No prueba 20 inicios de sesión OIDC. Requiere que la API de rendimiento use esa misma base, un host propio y el laboratorio sintético de las semillas.

Variables obligatorias (suministrar fuera de Git, sin imprimir valores secretos):

| Variable | Uso |
|---|---|
| `P7_CONFIRM_REMOTE=si` | Confirmación expresa de la ejecución remota |
| `P7_PROJECT_ID`, `P7_ENVIRONMENT_ID`, `P7_API_SERVICE_ID` | Alcance explícito Railway; los dos primeros se comparan con el proyecto de pruebas |
| `P7_DB_SERVICE_ID=1c26ebb4-0e3d-4fc3-a0c5-b590e9344d93` | Servicio PostgreSQL **aislado de rendimiento** para revisar su volumen; el servicio original queda excluido |
| `P7_DEPLOYMENT_ID`, `P7_DEPLOYMENT_INSTANCE_ID`, `P7_SOURCE_SHA` | Despliegue e instancia exactos, y commit local del candidato |
| `P7_RAILWAY_TOKEN` | Token de proyecto efímero para consultar el despliegue y hacer SSH solo al servicio/instancia declarados; no se registra |
| `P7_SSH_IDENTITY_FILE=/Users/dav/.ssh/id_ed25519_inovatech_railway` | Clave SSH dedicada, pasada con `--identity-file` en todas las conexiones SSH |
| `P7_BASE_URL`, `P7_EXPECTED_HOST` | URL HTTPS y host de rendimiento; se rechazan los hosts habituales `app` y `auth` |
| `P7_DB_HOST=127.0.0.1`, `P7_DB_PORT=55469`, `P7_DB_USER`, `P7_DB_PASSWORD`, `P7_DB_TLS_HOST=postgres.railway.internal`, `P7_DB_SSL_CA_FILE=/private/tmp/inovatech-p7-perf-db-ca.pem` | Túnel y TLS verificado hacia PostgreSQL aislado; la guarda rechaza otros valores de host, puerto, nombre TLS o CA |
| `P7_DB_USER=innovatech_api`, `P7_DB_OWNER_PASSWORD` | Sesiones y sondeos con rol runtime; solo la lectura del marcador `innovatech_database_identity` usa temporalmente `innovatech_owner` |
| `P7_DB_NAME=innovatech_erp_railway_perf_p7`, `P7_LAB_ID=aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa` | Copia y laboratorio sintéticos exactos; la base también debe llevar comentario `entorno-prueba` y ≥26 000 órdenes. Su identidad de ejecución es `produccion` para que arranque la API. |
| `P7_RESULT_FILE` | Archivo JSON nuevo bajo `/private/tmp`; se crea con modo `0600` y no se sobrescribe |

El arnés obtiene `VmRSS` de `/proc/1/status` por `railway ssh` en la **instancia declarada**, aproximadamente cada 15 segundos. Exige que PID 1 sea `node` y cobertura de los cinco minutos; si SSH falla o el proceso es otro, la puerta falla. La memoria de contenedor de Railway no equivale al RSS del proceso. Antes de cargar, `railway deployment list --json` debe mostrar el despliegue exacto en `SUCCESS`; el `RAILWAY_DEPLOYMENT_ID` leído por SSH debe coincidir. El arnés compara además una huella SHA-256 de fuentes API, migraciones, `shared`, manifiestos y lockfile entre el checkout y `/app` dentro de esa instancia. Registra esa huella y el commit local; si Railway expone `meta.commitHash`, también lo compara. Por SSH al servicio PostgreSQL ejecuta `df -B1 /var/lib/postgresql/data` y exige al menos 256 MiB libres antes de iniciar la carga.

Una restauración `pg_restore` cambia identificadores físicos y de catálogo incluidos en las huellas de las proyecciones de Salud. Antes de medir P7, comprobar en la copia sintética que `health_production_valid`, `health_custody_valid` y `health_material_valid` devuelven `true` para el laboratorio de prueba. El arnés ahora rechaza la base antes de crear sesiones si cualquiera es falsa. Si fallan, verificar primero la identidad de base, laboratorio y volumen; reconstruir con las funciones existentes `health_production_rebuild()`, `health_custody_rebuild()` y `health_material_rebuild()` usando el propietario, una por transacción y sin carga concurrente. Cada función bloquea escrituras en sus fuentes mientras trabaja y hace `DELETE`/`INSERT` de proyecciones completas; comprobar validez y espacio libre después de cada commit. No actualizar la huella manualmente ni ejecutar las tres juntas con un volumen casi lleno. Esta preparación no cambia la frescura de Salud: ante una proyección inválida la API sigue leyendo la fuente canónica.

Ejecutar desde la raíz del repo: `node dev/erp/volumen/verificar-railway.mjs`. Antes de crear usuarios, la sonda comprueba la base, el comentario, el laboratorio, el volumen (órdenes, trabajos, UP, eventos, movimientos y rango de fechas), los identificadores, el artefacto y que la API reconozca las sesiones creadas en esa base. Solo registra IDs sintéticos, rutas, estados, tiempos, sondeos y fallos; nunca tokens, contraseñas ni respuestas completas. El reporte marca `aprobado` solo si cada ruta tiene muestra válida y p95 dentro del presupuesto, el ciclo de escritura es visible, PostgreSQL y RSS cubren cinco minutos, y no hay errores de medición.

El patrón de lectura usa los mismos presupuestos y la pausa de 60 segundos después de cada respuesta. Cada perfil toma solo rutas autorizadas según `/api/v1/session`; el primer turno asigna explícitamente todas las rutas principales para medir la primera lectura, y los tres cortes incluyen GET de página de 50. La captura, corrección y cancelación se hacen una vez con la fixture sintética `CLN-001`. Esta prueba no reemplaza la aceptación local ni representa todavía una jornada de diez horas.
