# Recuperación coordinada local

Estado: complemento local del punto 9, desde `dev 626a2ca`, 2026-10-11.
No activa almacenamiento de objetos en el ERP ni modifica el restaurador de desarrollo.
No acredita RTO de producción, PITR ni independencia administrativa de la copia.

### Compatibilidad con el marcador RAW de Unidades (101)

Los paquetes anteriores a 101 continúan sin este marcador. Si el historial declara
101, el ensayo exige log, estado y funciones completos y verifica independientemente
la estructura/PK/RLS, guarda inmutable y permisos del log/estado. Después de verificar
artefactos, adjuntos y fuentes y reconstruir las cuatro proyecciones, **no renueva
automáticamente** `unit_change_state`: la huella anterior debe seguir inválida.
Un historial de migraciones y un hash no nulo no certifican que el DDL vivo sea el
esperado. La revalidación del dueño queda como paso posterior explícito que requiere
comparar definiciones contra un artefacto confiable del código conocido.

El ensayo obtiene RAW completo por el camino canónico y compara íntegramente dos
lecturas con una misma configuración resuelta desde `laboratory_context`. Ambas deben
recalcular: nunca reutilizar la certificación stale. Estado/huella no se escriben ni
se eliminan marcas. Guarda inesperadamente válida, fuente parcial, laboratorio
ajeno o diferencia de filas abortan antes de iniciar la API. Después de la cola se
exige conservar el fallback. Esto permite recuperación funcional con una degradación
de rendimiento explícita; no acredita el SLA de dos segundos.

Validación local sobre producto confirmado `c4787b3` (101 ARRAY append-only):
build/lint aprobados y 241/241 pruebas sin base aprobadas, incluidas seis propias
de recuperación (cero fallidas u omitidas), sobre base `dev ac796eb` con producto
idéntico a `c4787b3`. El ensayo aislado real de
pg_dump/pg_restore comparó el inventario completo de `unit_changes` por PK,
con todos sus epochs y SHA-256, antes de reconstruir proyecciones; conservó
exactamente el certificado original y lo dejó inválido. Treinta filas RAW
coincidieron con el productor canónico, la guarda deshabilitada impidió continuar
y una escritura posterior en el destino fue visible sin recertificación.

El caso de commit invertido después de restaurar acreditó los seis oráculos:
lector RR antiguo estable, escritor A presente en xip, A confirmó después de B,
MAX xid no cambió, latecheck detectó A y lector nuevo recibió RAW canónico.
Esto prueba la semántica de instantáneas con fallback, no un cache-hit certificado.

En un PostgreSQL 18.6 propio y desechable se probó un reinicio real de la misma
base: la huella de DDL siguió válida y cambió el epoch de VERSION. La caché JS se
conservó deliberadamente para demostrar que el nuevo epoch obliga a recalcular
RAW; una escritura posterior registró el epoch vigente y cambió el resultado.
El primer intento falló por exigir un puerto publicado dinámico estable; Docker
lo cambió al reiniciar. Se corrigió el arnés para resolver nuevamente el puerto
loopback, sin reutilizar conexiones. Contenedor, volumen y base propios se eliminaron.

La instalación sin semillas pasó nueve comprobaciones en 481 ms: identidad,
frontera, negocio vacío, cobertura 36/72, RAW vacío RR, denegación DML/mutadores,
cuatro GRANT por columna, inmutabilidad bajo replica, reversión de DDL y API 401.
La recuperación HTTP local pasó en 1 960 ms (arranque 219 ms): 19 objetos,
incluido el máximo de aproximadamente 60 MiB; 18 respuestas 200, un retirado 410
y rechazo 401 en todos. Los 62 925 243 bytes, localizadores y hashes coincidieron;
el bytea original permaneció intacto. Cola ordinaria 1→0, sin cuarentena ni tipos
desconocidos, auditoría sin errores, cuatro proyecciones y 56 claves originales
exactas; orden pendiente de 400 días visible y CSV completo de 37 filas. Manifiesto y JSONL se
volvieron a hashear desde disco independientemente. Orígenes/destinos se eliminaron.

La prueba pequeña incluida en el cambio es reproducible desde `production-board-v2`,
con Node 22 y las variables `ERP_COMPOSE_PROJECT`, `ERP_DB_PORT` y `ERP_OIDC_PORT`
configuradas explícitamente para el entorno aislado Inovatech. Nunca usar el proyecto
por defecto ni la base de trabajo:

```sh
node dev/erp/entorno-prueba.mjs --caso recovery101 --sin-servidores -- node dev/erp/archivos/prueba-unidades-restauradas.mjs
```

Este comando acredita dump/restore pequeño, fallback, permisos y escritura posterior;
no ejecuta automáticamente los drivers privados de inventario exacto, reinicio o xip.

Los logs privados conservan los intentos fallidos de entorno por defecto detenido
(antes de crear DB) y puerto dinámico, y las repeticiones aprobadas. El inventario,
restart y xip usan drivers privados: no son todavía interfaces operativas publicadas.
El ensayo inicial de esta combinación101 no repitió el volumen anual ni los 1 000 adjuntos:
los resultados anteriores conservan sus propios SHAs. La repetición anual posterior se
documenta abajo, junto con el piloto integrado de 1 019 objetos. Cada resultado
conserva su SHA y perfil sintético. No acredita AWS, RPO de 15 min, RTO de 4 h, identidad
OIDC real ni SLA de dos segundos.

## Contrato y herramientas

Los adjuntos actuales conservan contenido `bytea` en PostgreSQL, incluidos los retirados.
`dev/erp/archivos/preparar.mjs` abre una transacción de lectura REPEATABLE READ,
exporta su instantánea y usa `pg_dump --snapshot` para guardar la misma versión que
el inventario de adjuntos. Compara cada tamaño y SHA-256 real con sus metadatos
antes de finalizar. Guarda dump, manifiesto y checksum del manifiesto en un
directorio nuevo privado; un paquete parcial no se presenta como terminado.
El commit del código y el historial completo de migraciones con hashes permiten
identificar la versión. Rechaza fuentes API/migraciones modificadas respecto de Git.
El campo `sources` registra el laboratorio y conteos completos de órdenes, trabajos,
UP, eventos de negocio y auditoría; los cinco se recalculan en la base restaurada.
Los nombres de tabla pertenecen a una lista cerrada del código y todas las consultas
conservan el filtro del laboratorio configurado en la instalación.
Con 098, `--objetos-fs` permite capturar también las localizaciones y versiones del
proveedor FS privado de pruebas. Verifica cada cuerpo antes de finalizar el paquete.
No intenta conectarse a S3 ni cambia la configuración del producto.
`created_at` corresponde al instante de exportación de la instantánea en PostgreSQL;
el identificador exportado deja de ser utilizable al terminar esa transacción.

`verificar.mjs` valida formato, referencias únicas, tamaño y hash de todos los
artefactos. Rechaza rutas fuera del paquete, enlaces simbólicos y archivos ausentes.
Opcionalmente copia a un directorio nuevo y verifica otra vez antes de finalizar.
No reemplaza un paquete existente. Los checksums detectan corrupción; no autentican
al autor de un paquete deliberadamente reescrito. El origen y el custodio del
respaldo deben ser de confianza, como exige restaurar código SQL de PostgreSQL.

`ensayar.mjs` verifica primero el paquete completo, luego restaura en una base nueva
aleatoria marcada `entorno-prueba`, en una transacción. Verifica aplicación, entorno,
historial y privilegios, y compara los adjuntos restaurados con el manifiesto.
Reconstruye las tres proyecciones de Salud y la demanda original de Diferencias
(099), porque cambian OID y relfilenode al restaurar; las cuatro guardas deben
quedar válidas. Después ejecuta `ANALYZE` en el destino nuevo para actualizar también
las estadísticas de los derivados reconstruidos, antes de las lecturas RAW y del
arranque de la API. Usa una transacción administrativa separada con plazo local de
120 segundos; registra su duración dentro del tiempo de recuperación. Un fallo
revierte y aborta el ensayo: no cambia el plazo de sesión/HTTP de 10 segundos ni
renueva la certificación de Unidades101. El dueño y marcador del destino se validan
antes de iniciar este paso. Antes de iniciar la API y después de recuperar la cola ordinaria,
compara además todas las claves SKU/nodos originales contra el último snapshot
JSON de eventos, en la misma lectura repetible y sin usar el productor 099 como
oráculo. Conserva trabajos cancelados y resoluciones tal como la consulta original. Nunca intercambia ni borra la base
de origen. Elimina sólo su destino propio marcado, sin FORCE ni terminar conexiones
ajenas. Si falla una comprobación, no declara recuperación completa.

El dump actual usa `pg_dump -Fc` sin `--statistics`. PostgreSQL18 no incluye esas
estadísticas por defecto y recomienda analizarlas después de restaurar para que
el planner disponga de información útil. La reconstrucción de proyecciones también
justifica analizarlas antes de abrir tráfico ([pg_dump18](https://www.postgresql.org/docs/18/app-pgdump.html),
[pg_restore18](https://www.postgresql.org/docs/18/app-pgrestore.html)).
Con objetos, exige un FS destino nuevo y restaura sus versiones antes de crear la
base temporal. Conserva localizadores inmutables; no deshabilita sus guardias ni
modifica filas de 098. Después de cerrar la API y borrar la base propia retira ese
FS. Si no puede borrar la base, conserva los archivos para investigación.

Una guardia de espacio exige tanto en el Mac como en el volumen PostgreSQL al menos
`2 * tamaño_DB + 2 * tamaño_paquete + 1 GiB`. Antes de crear el paquete usa una
estimación conservadora (tamaño DB más bytes externos); antes de restaurar usa el
tamaño real de dump y objetos. No elimina evidencias para obtener espacio.

Todos los accesos de estos scripts exigen desarrollo, base `_test_` marcada,
proyecto Inovatech explícito y contenedor/puerto correspondientes. Los roles
existentes los aporta el clúster del arnés; el dump no respalda roles externos,
OIDC, secretos, configuración de nube ni binarios del despliegue.

## Ejecución aislada

Leer los scripts antes de ejecutarlos. Desde `production-board-v2`, Node 22:

```sh
node --test tests/erp-recuperacion-manifiesto.test.mjs

ERP_COMPOSE_PROJECT=inovatech-escala-20261009 ERP_DB_PORT=55465 ERP_OIDC_PORT=58092 \
  node dev/erp/entorno-prueba.mjs --caso recuperacion_p9 --sin-servidores -- \
  node dev/erp/archivos/prueba-aislada.mjs
```

El segundo comando necesita el clúster exclusivo de pruebas ya disponible.
No crea infraestructura. El caso debe tener nombre propio si otra sesión lo usa.
Dentro del arnés, las herramientas individuales son:

```sh
node dev/erp/archivos/preparar.mjs /tmp/recuperacion-nueva
node dev/erp/archivos/verificar.mjs /tmp/recuperacion-nueva/paquete /tmp/copia-nueva
node dev/erp/archivos/ensayar.mjs /tmp/copia-nueva/paquete
```

Después de aplicar 098, ensayo combinado de objetos, migración y API:

```sh
ERP_COMPOSE_PROJECT=inovatech-escala-20261009 ERP_DB_PORT=55465 ERP_OIDC_PORT=58092 \
  node dev/erp/entorno-prueba.mjs --caso recuperacion_objetos9 --sin-servidores -- \
  node dev/erp/archivos/prueba-objetos-aislada.mjs
```

`migrar-bytea-prueba.mjs <FS-privado> [máximo-adjuntos]` recorre metadatos por páginas
de cincuenta, carga un único binario a la vez (máximo técnico actual 70 MiB; 60 MiB hasta el 2026-10-22), verifica
put/get y registra su localizador en una transacción. Reanudar verifica referencias
existentes sin sobrescribirlas. Conserva los bytea originales. Un máximo explícito
produce un resultado parcial, marcado como tal; no purga huérfanos tras fallos.

`ensayar.mjs --api` arranca una API HTTP efímera local con calentamiento habitual,
despachador y planificador activos. Prueba salud, sesión sintética con roles
restaurados, corte y recorrido de Órdenes contra el SQL independiente, CSV leído
por flujo, descargas autorizadas y rechazo sin sesión. El CSV contrasta registros,
tamaño y SHA-256 sin cargar el archivo completo en memoria. `--exigir-anual` exige
más de veinte mil filas y `--exigir-400-dias` exige una pendiente antigua visible.
La fixture se captura antes del respaldo mediante las rutas existentes; sólo se
cambia la fecha de esa alta sintética nueva del arnés.

`--esperar-cola-ms N` espera el vaciado de eventos con consumidor al intervalo
habitual, hasta cuatro horas, sin ticks acelerados. Registra avance cada diez
segundos y separa eventos diferidos, cuarentena y tipos desconocidos. El plazo
pertenece al ensayo; no altera los plazos SQL ni del producto. Verifica invariantes
antes de arrancar y audita Inventarios después. Reactivar el outbox puede actualizar
hechos derivados legítimamente; se registra su estado anterior y posterior.

`preparar.mjs --escritura-concurrente` crea por API un adjunto sintético de la orden
antigua después de exportar la instantánea. Debe quedar en la fuente y fuera del
manifiesto y de la base restaurada. La opción sólo funciona en el arnés y no es
una integración de escritura del producto.

El modo `prueba-objetos-aislada.mjs --anual` exige una copia marcada de al menos
26 000 órdenes; no genera ni clona datos por sí solo. Ejecutarlo después del
copiador de evidencias existente, comprobando espacio antes. Exige CSV superior a
20 000, pendiente antigua y cola vaciada al intervalo habitual en quince minutos.
`--archivo-maximo` añade una carga STL binaria sintética próxima a 70 MiB (26 bytes
por debajo), guardada exclusivamente como objeto, para verificar recuperación sin
un bytea duplicado. Este caso no representa el volumen anual de adjuntos del laboratorio.

La copia resultante está en `<directorio-nuevo>/paquete`. Un directorio separado del
mismo Mac demuestra mecánica de copia, no otro disco, otra cuenta u otra región.
Los artefactos contienen información de prueba; no se versionan dumps ni manifiestos
con referencias de instalaciones reales.

## Objetos: dependencia real con el punto 8

El formato admite artefactos externos opcionales y exige destino lógico
`storage_target`, clave `object_key`, versión `version_id`, bytes y SHA-256, además
de su ruta relativa en el paquete. Los tests puros verifican copia y rechazo de un
objeto ausente. Eso no implementa un proveedor ni migra archivos del ERP.

El productor y restaurador admiten `bytea` y un FS inyectado exclusivamente en
desarrollo `_test_`. Rechazan objetos sin proveedor de prueba explícito. No hay
proveedor filesystem configurado en producción ni conversión automática de settings.
S3 genera nuevas versiones al copiar a un destino distinto: no se debe asumir que
`VersionId` permanece igual. La recuperación requiere un mapeo explícito comprobado
de localización original a restaurada dentro de la base nueva, manteniendo hash,
tamaño e identidad; el contrato administrativo y su compatibilidad con localizaciones
inmutables deben verificarse en AWS. El FS de pruebas preserva exactamente clave y
versión entre raíces locales; este complemento no hace mapeos de versiones S3.
La prueba combinada debe cubrir versión desaparecida, versión equivocada, retiro,
escritura posterior al corte y copia interrumpida. El producto da prioridad al
localizador externo cuando existe: si el proveedor, la versión o la integridad
fallan, rechaza la lectura; no usa automáticamente el bytea histórico ni entrega
contenido sin comprobar. Conservar ese bytea permite preparar una recuperación
administrativa explícita y verificada, pero este complemento no implementa una
CLI de reversión ni autoriza borrar o reescribir localizadores inmutables. Ante
un fallo de objeto se debe recuperar la versión exacta y verificar tamaño/hash
antes de acreditar disponibilidad. Si no puede recuperarse, se detiene la
recuperación; no se declara completa ni se intercambia el destino. Las copias
locales conservadas no demuestran disponibilidad de un proveedor externo.

Las correcciones de paginación y consultas no dependen de S3. La recuperación de
objetos sí depende del contrato final del adaptador y de sus versiones verificables.

## Evidencia y aceptación

Node 22.23.3; `pg` 8.23.0; PostgreSQL del arnés 18.6. Context7 no estaba disponible
en esta sesión; se consultó documentación oficial de
[Node 22 fs](https://nodejs.org/docs/latest-v22.x/api/fs.html),
[Node 22 streams](https://nodejs.org/docs/latest-v22.x/api/stream.html) y
[PostgreSQL 18 pg_dump](https://www.postgresql.org/docs/18/app-pgdump.html).
No se cambiaron dependencias.

- Aprobadas: seis pruebas puras, sin fallos ni omisiones, 55 ms en la repetición final.
  Cubren copia completa, objeto opcional con versión, objeto ausente, corrupción,
  enlaces, rutas peligrosas, referencias repetidas, base real y destino existente.
- Aprobado: ensayo aislado final `recuperacion_p9d`, 17 adjuntos de semilla, dump/copias
  verificados, dos restauraciones completas y tres rechazos esperados (dump corrupto,
  hash de metadatos y conteo de órdenes falsificados incluso recalculando el hash del
  manifiesto). Cada negativo exige salida 1 y la causa específica de rechazo.
  El origen conservó todos los contenidos/metadatos y no quedaron destinos propios.
  Restauraciones: 841 y 773 ms, sólo mecánica sobre semilla; no son un benchmark
  de capacidad ni RTO. Ensayo previo `recuperacion_p9c`: 715 y 767 ms.
  La corrupción cambia y restaura un solo byte del dump por descriptor de archivo;
  no carga un dump anual completo en memoria para la prueba negativa.
- Fallido conservado: primer ensayo no detectó el contenedor exclusivo recreado
  fuera de Compose. Se corrigió sólo la detección del script nuevo: nombre exacto,
  estado activo y puerto local. La base del arnés se eliminó sin restauración.
- Aprobado como antecedente de la extensión: `recuperacion_objetos9`, árbol API
  `d747a24` con 095/098, diecisiete objetos migrados (tres inicialmente, catorce al
  reanudar, cero en la repetición), dos rechazos específicos y originales intactos.
  Recuperación más API: 2 543 ms; arranque 508 ms; 37 órdenes únicas contra SQL,
  una pendiente de cuatrocientos días, CSV de 37 filas y 6 460 bytes con hash.
  Diecisiete descargas autorizadas y diecisiete rechazos 401. Cola ordinaria 1 → 0,
  22 eventos diferidos, cero cuarentena/tipos desconocidos; auditoría sin errores.
  RSS máximo 179 666 944 bytes. No representa volumen anual ni cuatro horas de AWS.
  Este antecedente precede el merge de 096/097, la escritura concurrente y las
  guardias de espacio; esas extensiones necesitan repetición sobre el árbol final.
- Fallido: `recuperacion_objetos9b`, árbol integrado `a9b980c` (096/097/098).
  La guardia de espacio pasó, la pendiente de cuatrocientos días se creó y dieciocho
  bytea se migraron/reanudaron sin alterar originales. El alta externa de STL de
  62 914 534 bytes recibió 503: PostgreSQL `25006`, `SELECT FOR SHARE` dentro de una
  transacción de sólo lectura. La prueba detectó un defecto del camino externo del
  producto antes de la copia/restauración; la base desechable fue eliminada.
  No se ejecutaron en este intento el corte concurrente, la restauración ni las
  comprobaciones de disponibilidad. Requiere corregir el producto y repetir.
- Aprobado: repetición `recuperacion_objetos9c`, fuente `48eaeb12` con el fix
  `815e1f9` como ancestro original. Dieciocho bytea migrados conservados y un STL
  externo nuevo de 62 914 534 bytes sin bytea, diecinueve objetos restaurados.
  El alta posterior al corte quedó fuera del manifiesto y de la restauración,
  permaneciendo en la fuente. Pasaron los rechazos por proveedor ausente y por
  corrupción de un byte del mayor objeto. API: pendiente antigua visible, 37 órdenes
  únicas iguales al oráculo SQL, CSV completo de 37 filas con hash; dieciocho
  descargas 200 verificadas, un retirado 410 y diecinueve rechazos sin sesión 401.
  Recuperación más API: 2 062 ms; arranque 230 ms; RSS máximo 401 588 224 bytes.
  Cola ordinaria 1 → 0, 22 diferidos, sin cuarentena ni tipos desconocidos,
  auditoría con cero errores. Base desechable eliminada; AWS/OIDC/PITR no probados.
- Comprobación anual previa, sólo lectura: fuente histórica marcada
  `innovatech_erp_local_test_p5_anual_compacto`, 3 749 787 327 bytes e identidad
  de desarrollo compatible. Host libre 33 423 417 344 bytes; PostgreSQL libre
  275 106 603 008 bytes. Para copia/restauración de base, dos paquetes, dos FS
  del archivo máximo y 1 GiB de reserva: presupuesto conservador 16 324 549 268
  bytes. Hay capacidad en ambos sistemas sin borrar evidencia; no se ejecutó
  el ensayo anual. El tamaño libre debe comprobarse nuevamente justo antes.
- Fallido: primer `recuperacion_anual9`, misma fuente `48eaeb12`. Copia de origen
  histórico, preparación de diecinueve objetos y corte concurrente aprobados;
  negativos de proveedor ausente y corrupción del mayor objeto aprobados.
  La reconstrucción administrativa de custodia recibió PostgreSQL `57014`:
  heredaba el plazo SQL de lectura de 10 segundos. No alcanzó las pruebas API/CSV
  ni de cola. Base efímera eliminada. La herramienta separa ahora este trabajo
  administrativo: `SET LOCAL statement_timeout='15min'` sólo dentro de su
  transacción de reconstrucción; HTTP conserva su configuración y límites.
  Requiere repetir el anual completo, sin omitir comprobaciones.
- Aprobado: `recuperacion_anual9b`, fuente de producto `48eaeb12`, más el ajuste
  administrativo propio anterior. Se clonó únicamente la evidencia histórica
  marcada: 26 036 órdenes más la fixture nueva, 26 037 filas exportadas sin corte
  (8 288 561 bytes y hash correcto). Lista: 4 228 órdenes elegibles únicas iguales
  al oráculo SQL y pendiente de cuatrocientos días visible. Diecinueve objetos,
  retirado 410, descargas verificadas y rechazo 401; copia, corrupción negativa,
  corte concurrente y bytea originales conservados. Tres proyecciones válidas.
  Restauración más API y recuperación de cola: 648 669 ms (10 min 48,7 s); arranque
  545 ms; RSS máximo 311 001 088 bytes. Outbox ordinario 1 063 → 0, espera 492 565 ms,
  24 960 diferidos preservados, cero cuarentena/tipos desconocidos. Auditoría con
  cero errores; permanecen 1 744 avisos históricos de costo, sin corregirlos.
  Base del arnés y destino efímero eliminados; fuente histórica no modificada.
  No acredita veinte sesiones concurrentes, volumen anual de archivos ni AWS.
- Pendientes: volumen representativo de adjuntos, validación AWS y simulacro
  completo con PITR, versiones/copias independientes y recuperación de OIDC.
- No ejecutados para este complemento: suites generales del ERP, navegador, AWS,
  PITR/RPO real, restauración con independencia administrativa y simulacro de desastre.

La reversión consiste en retirar estas herramientas nuevas. No existen migraciones,
configuración activada, cambios de producto ni datos reales modificados por este bloque.

## Operación pendiente: AUD-17 y AWS

AUD-17 fue aprobado por David el 2026-10-06: RPO máximo 15 minutos mediante PITR,
diarios conservados 30 días, mensual conservado 12 meses en otra región, RTO máximo
cuatro horas en horario laboral, simulacro previo a producción y cada tres meses,
responsable David o designado. Véase [decisiones](ERP-DECISIONES-PENDIENTES.md).
La retención de la base ya está decidida; falta confirmar región concreta y política
de conservación de objetos/originales/retirados, custodio independiente y servicio.

Para acreditar cuatro horas hay que cronometrar detección, acceso a copias independientes,
restauración PostgreSQL a un instante compatible, objetos/versiones, reconstrucción,
verificación de negocio, OIDC y API disponibles. Repetir en AWS con recursos definidos
y permisos restaurables. Restaurar una semilla local en menos de un segundo no prueba
ese objetivo. Contratación, despliegue y automatización de servicios requieren autorización
explícita; este bloque no ejecuta ninguna de esas acciones.

## Compatibilidad con la proyección 099

El ensayo anual aprobado con fuente `48eaeb12` precede a 099: acreditó las tres
proyecciones entonces existentes, no la cuarta. La extensión de reconstrucción y
oráculo está preparada sobre la integración `834705e`; su repetición funcional
fue aprobada sobre el merge `0f1b382`; la anual también fue aprobada con
fuente `de94ae1`. No acredita AWS
ni modifica los plazos HTTP del producto. La reconstrucción administrativa mantiene
el límite local de quince minutos y revierte completa si falla cualquiera de las
cuatro reconstrucciones.

- Repetición pequeña 099: arnés `objetos099`, EXIT 0; 19 objetos incluyendo
  archivo externo de 60 MiB menos 26 bytes, corte concurrente, retiro 410 y
  autorización 401 conservados. Reconstrucción/API/cola: 2 020 ms; cuatro guardas
  válidas y 56 claves originales iguales antes de API y después de cola,
  cero omisiones/extras y cero errores de auditoría. Negativos sin proveedor
  y objeto corrupto rechazados. Fuente y destino efímeros eliminados.

- Repetición anual 099: arnés `anual099`, EXIT 0 sobre `de94ae1`;
  26 037 filas CSV completas (8 288 531 bytes/hash), listado de 4 228 órdenes
  únicas igual al oráculo SQL y pendiente de 400 días visible. Cuatro guardas
  válidas y 144 002 claves/nodos originales iguales antes de API y después
  de cola, sin omisiones ni extras. Los 19 objetos, archivo máximo, corte
  concurrente, originales bytea, retiro 410, accesos 401 y negativos pasaron.
  Restauración/API/cola: 673 359 ms (11 min 13,4 s); cola ordinaria
  1 063 → 0 en 492 499 ms, sin acelerar. Cuarentena/desconocidos cero;
  diferidos 24 960 según consumidores existentes. Auditoría: cero errores;
  avisos históricos conservados. RSS máximo observado 301 727 744 bytes.
  Bases propias eliminadas; histórica intacta. No acredita rendimiento con
  veinte sesiones ni volumen anual representativo de adjuntos ni RTO AWS.

## Cierre de compatibilidad de código y limpieza

El manifiesto identifica un commit disponible. Preparación y ensayo verifican que
los árboles de API, migraciones, web, dominio compartido y dependencias/Node sean
iguales y estén confirmados. Commits distintos que sólo cambien herramientas o
documentación pueden usar el mismo respaldo; cambios de producto requieren una
versión compatible explícitamente verificada. No se descarga código ni se archivan
credenciales. La provisión de artefactos y configuración restaurables queda en el
simulacro operativo completo.

La limpieza siempre intenta comprobar/borrar exclusivamente el destino marcado
y cerrar administración, incluso si falla el cierre de la conexión de origen.
Un marcador ajeno o DROP bloqueado conserva los objetos; nunca usa FORCE.
Estos ajustes fueron verificados sobre el producto de `59cbb8e`: 16/16 pruebas
puras, build/lint aprobados y 228/228 pruebas sin base. Ensayo aislado
`recovery_code` aprobado: 19 objetos, máximo externo, corte concurrente,
56 claves/nodos originales iguales, cuatro guardas válidas y auditoría sin errores;
restauración/API/cola en 1 941 ms. Cuatro rechazos esperados antes de crear destino:
proveedor ausente, objeto corrupto, commit desconocido y producto incompatible.
Fuente/destino propios eliminados; los tests negativos de cierre del dueño,
marcador ajeno y DROP bloqueado acreditan cierre administrativo y retención segura.
Esto no sustituye la evidencia anual de `de94ae1` ni prueba RTO AWS.

### Evidencia acotada para ensayos de muchos adjuntos

La verificación HTTP recorre todos los adjuntos del manifiesto y resuelve su metadata por ID mediante un mapa. El resumen guarda conteos por estado, bytes verificados y hasta cinco muestras explícitas; estas muestras no sustituyen las comprobaciones. Los registros completos (ID, tamaño, SHA-256, localizador/version y resultado; error completo cuando existe) se conservan en `adjuntos.jsonl`, junto con el manifiesto íntegro y sus checksums, en un directorio privado independiente del temporal de recuperación. El informe identifica estas rutas. Su custodia y eliminación corresponden al operador: no contienen datos reales en estos ensayos y no deben versionarse.

El driver conserva stdout/stderr completos en archivos privados por paso y mantiene solamente una cola acotada en memoria. No cancela un ensayo por el tamaño total de la salida ni vuelve a imprimir los informes completos por paso. El caso retirado se comprueba por su registro específico, incluso cuando no está entre las muestras. Un ensayo fallido conserva temporal y evidencia para inspección; no elimina objetos de un destino cuya limpieza no se haya acreditado. El éxito elimina los temporales y conserva únicamente los informes privados de evidencia.

El argumento `--perfil-1000` añade exclusivamente un perfil de estrés: 1 000 PDFs sintéticos distintos de 64 KiB, distribuidos uno por cada una de 1 000 órdenes abiertas con capacidad disponible; la orden pendiente de 400 días se acredita por separado. Se verifica espacio antes de crearlos y se usa la API con almacenamiento FS inyectado y base marcada del arnés. Este perfil no representa el tamaño, frecuencia ni distribución real de adjuntos del laboratorio. No acredita recuperación anual de archivos ni el RTO de AWS. La ejecución y sus resultados deben registrarse antes de considerar aprobado el piloto.

El primer intento del perfil de 1 000 adjuntos se detuvo antes del respaldo: el generador intentaba asociarlos a la misma orden y la API rechazó el archivo 21 con `409 LIMITE_ARCHIVOS` (máximo 20 activos por registro). Fue un error del perfil de prueba; no se amplió el límite del producto. El arnés eliminó el clon y conservó el log del fallo. El generador corregido selecciona 1 000 órdenes abiertas distintas con capacidad, adjunta un archivo a cada una y deja el caso de 400 días como prueba independiente. La repetición debe conservarse separada del intento fallido.

Repetición distribuida `recovery_perfil1000b`: **aprobada**, sobre código de producto de `174de9b` y HEAD Git `fae9f3acae59fae9d42fe34c74d0fe35e656ebbd` con cambios exclusivos de herramientas en preparación. La copia aislada partió de 26 036 órdenes; se respaldaron 26 037 tras agregar la pendiente sintética. Se crearon 1 000 PDFs de 65 536 bytes en 1 000 órdenes distintas, con 1 000 hashes únicos, y se recuperaron **1 018 objetos** contando los históricos. Los 1 018 se verificaron: 1 017 respuestas 200 con tamaño/hash correctos, un retiro 410 conservado y rechazo 401 sin sesión en todos. El JSONL contiene 1 018 líneas; el resumen ocupa 9 182 bytes y el registro completo 678 932 bytes.

La exportación restaurada produjo **26 037 filas / 8 288 531 bytes**, con checksum y conteos correctos. El listado presentó 4 228 órdenes únicas y la pendiente de 400 días. Las cuatro guardas fueron verdaderas; las 144 002 claves originales coincidieron íntegramente antes de API y después de la cola. La cola ordinaria pasó de 1 063 a cero, sin cuarentena ni tipos desconocidos (24 960 diferidos), con espera de 482 491 ms; auditoría final sin errores. El intervalo medido de restauración y disponibilidad fue **656 427 ms (10 min 56,4 s)** y el máximo RSS muestreado fue 235 356 160 bytes. Esto no mide la recuperación completa de infraestructura/identidad/PITR en AWS ni representa la carga real de adjuntos.

Se aprobaron los cuatro negativos (proveedor ausente, corrupción de objeto, commit desconocido y producto incompatible). Build y lint terminaron en cero; 230/230 pruebas sin base aprobadas, incluidas las dos nuevas de evidencia de 1 000 registros y cardinalidad acotada. El clon y el destino restaurado se retiraron; el temporal del intento 409 sólo contenía el FS fuente y se eliminó tras comprobar que no existía respaldo ni destino de ese intento. Los logs y manifiestos privados se conservaron. Espacio host disponible tras limpieza: 29 665 824 KiB.

Los hashes se recalcularon independientemente leyendo los archivos privados desde disco y coincidieron con el reporte: JSONL `5489c62e10af8411f91f406503db8eefc3dfc876012cc5bd01165ba8bc1981d6`, manifiesto `da33bf55366d499965a4d9508d8976adcebdbab978714b8c7d55e608d0473fc0`. Log privado del piloto `4a88be56416f8a7c71e64b45b6ea72b3ac93e40358dbfdc1e4c44cee3b6d7ce6`; JSON resumido privado `8eb407fae8c75ccaf2bae2e9794ae9a900d6467da304b98db4a192c271ee6750`. Un posterior cambio de código de producto/migraciones requiere volver a verificar su compatibilidad y restauración: este resultado no se atribuye automáticamente a ese SHA posterior.

Compatibilidad final con Historial (migración 100): merge limpio del producto `9231804`, ensayo fresco aislado sobre HEAD `2c6a6c94738997abaac5e0b336fcb6c2ba8aa204`, aprobado. Se restauraron 19 objetos incluido el STL de 62 914 534 bytes, se conservaron retiro 410 y permisos 401, snapshot concurrente, listado con pendiente de 400 días y CSV completo de 37 filas de semilla. Cuatro guardas y 56 claves originales exactas antes/después de cola, auditoría sin errores y cleanup completo del clon/destino; restore+API 1 910 ms. Build/lint aprobados y 233/233 unitarias sin omisiones. Los checksums del JSONL/manifiesto se recalcularon desde disco. Este ensayo pequeño acredita la compatibilidad de la combinación con 100; el piloto de 1 000 adjuntos y el volumen anual se mantienen atribuidos a sus respectivas fuentes previas, sin trasladarles una certificación de AWS ni del RTO real.

Repetición con la corrección de concurrencia de Historial 100: producto `fe060a5`, HEAD de ensayo `d1d89be252f43e31f31878e8c0f6e149d5dcff2e`. Marker focal aprobado **8/8** en arnés separado; recuperación aprobada **2 061 ms**, 19 objetos incluido máximo, permisos/retirado/corte concurrente, CSV completo de 37 filas y pendiente de 400 días. Cuatro guardas, 56 claves exactas y auditoría sin errores; destinos/clones eliminados. Build/lint aprobados y **235/235** unitarias, sin fallidas u omitidas. El merge incremental `2702360` añade únicamente el check de marker vacío al arnés de carga; no cambia el producto restaurado y no requirió repetir esta recuperación. SHA-256 del log privado `e0a79b1e8118b7696b69c5489d3ff537211f23027497f586542551d5cf66aa39`; JSON privado `958f36b14a2d438ad6ad53be6fe49298065e5e2470c9471e6fa84e04d2f76745`. Se recalcularon los hashes de JSONL/manifiesto desde disco. Los ensayos previos anuales y de 1 000 adjuntos conservan sus fuentes explícitas; no se repitieron por esta corrección del marker.

### Recuperación anual101 y estadísticas del destino (2026-10-12)

Producto evaluado: `98e73a3`, PostgreSQL18.6, cuota2CPU/3GiB. El primer ensayo
anual con la herramienta publicada falló: después de reconstruir las cuatro
proyecciones, la primera lectura RAW canónica agotó el plazo de 10 segundos
(`57014`), antes de arrancar la API. No se declara aprobado ese intento. Sus logs,
manifiestos y objetos de evidencia se conservaron; las bases fuente/destino propias
se eliminaron. Un intento del diagnóstico abortó por un argumento sin `/paquete`
antes de restaurar; también se conservó como fallo del arnés.

Un driver privado reutilizó exactamente el bundle retenido, en otro destino nuevo,
y comparó antes/después de `ANALYZE`: RAW previo falló a 10,53 segundos; el análisis
administrativo tardó 7,11 segundos y devolvió el plazo de sesión a 10 segundos.
Las tres lecturas RAW posteriores coincidieron íntegramente en 9 064 filas en
3,14 segundos conjuntos. Las cuatro guardas de proyecciones fueron válidas y
Unidades101 permaneció inválida, sin recertificación y con su caché deshabilitada.
Los planes completos antes/después quedaron en evidencia privada. La modificación
publicada añade ese mismo paso después de reconstruir los derivados; la prueba
pequeña y CI de su commit se registran aparte, sin presentar el driver privado
como una prueba ejecutada automáticamente por CI.

El diagnóstico anual terminó en cero: restauración y disponibilidad local
**686 812 ms (11 min 26,8 s)**, incluido el `ANALYZE` y la espera ordinaria de cola.
La cola pasó de 1 063 pendientes a cero en 552 789 ms, sin cuarentena ni tipos
desconocidos (24 960 diferidos). El listado presentó 4 228 órdenes únicas e incluyó
la pendiente de 400 días; CSV completo de **26 037 filas / 8 288 531 bytes**, con
checksum verificado. Las 144 002 claves originales coincidieron sin faltantes ni
extras. Se comprobaron 19 objetos y 62 925 243 bytes: 18 respuestas200, un retirado410
y 19 rechazos401; se incluyó el archivo externo de 62 914 534 bytes. Auditoría final
sin errores; arranque habitual321ms, RSS máximo muestreado371 163 136 bytes.

Se recalcularon los hashes de JSONL y manifiesto desde disco y coincidieron con el
reporte. Fuente/destino restaurados y FS destino se retiraron; cuota2CPU/3GiB
verificada. El bundle del fallo se conserva como evidencia, separado del destino
operativo eliminado. La evidencia privada distingue el producto `98e73a3`, la
herramienta original fallida y el driver con análisis aprobado; no se transfiere
la aceptación a otro SHA sin verificar su compatibilidad. Este resultado no prueba
por sí solo 1 000 adjuntos en101, perfil real del laboratorio, backup independiente, PITR,
OIDC real, SLA de dos segundos ni recuperación AWS en cuatro horas.

### Piloto anual integrado101 con 1 019 objetos (2026-10-12)

Ensayo `recovery101_piloto1019`, **aprobado**, ejecutado íntegramente con las
herramientas publicadas de `dev` en `4b3c8cf` (incluye el ajuste de estadísticas
de PR22). Comando mediante el arnés aislado, sobre una copia nueva de la fuente
anual sintética marcada, con `--anual --archivo-maximo --perfil-1000`. Ningún
driver instrumental de Órdenes o del diagnóstico anterior estuvo cargado.

El perfil añadió 1 000 PDFs sintéticos distintos de **65 536 bytes**, uno por
orden abierta elegible. Junto con 18 adjuntos históricos sintéticos y el archivo
externo de 62 914 534 bytes, el manifiesto contiene **1 019 objetos**. Es un
perfil de estrés explícito; no representa la frecuencia, tamaño o distribución
real de archivos del laboratorio. Se distingue del piloto previo de 1 018
objetos sobre producto `174de9b`, que conserva su atribución histórica.

Resultados del destino restaurado:

| Comprobación | Resultado |
| --- | --- |
| Restauración, estadísticas, API y recuperación ordinaria de cola | 686 389 ms (11 min 26,4 s) |
| `ANALYZE` administrativo | 8 721 ms; plazo de sesión posterior 10 s |
| RAW de Unidades | 9 064 filas íntegramente iguales; 101 inválida y caché deshabilitada, sin recertificación automática |
| Proyecciones y claves originales | Cuatro guardas válidas; 144 002 claves, sin faltantes ni extras |
| Listado de Órdenes | 4 220 registros únicos; oráculo completo igual y pendiente de 400 días visible |
| CSV | 26 037 filas, 8 288 531 bytes; checksum y conteos completos |
| Objetos | 1 019; 128 461 243 bytes verificados; 1 018 respuestas 200, un retirado 410 y 1 019 rechazos 401 |
| Cola ordinaria | 1 063→0 pendientes, espera 542 829 ms; cero cuarentena/desconocidos, 24 960 diferidos |
| Auditoría | Cero hallazgos de nivel error; no se suprimieron avisos |
| Arranque habitual / RSS máximo muestreado | 308 ms / 342 753 280 bytes |

El corte concurrente excluyó el adjunto creado después del snapshot. Los cuatro
negativos rechazaron proveedor ausente, objeto corrupto, commit desconocido y
código incompatible antes de crear un destino. Los originales `bytea` conservaron
su contenido y SHA-256 durante la migración parcial, completa y repetida.

El JSONL privado contiene los **1 019 registros completos**, sin depender de las
cinco muestras del resumen. Sus checksums y el del manifiesto se recalcularon
desde disco y coincidieron con el reporte. Las referencias privadas del ensayo
son `inovatech-r9-piloto1019-4b3c8cf.log`, `inovatech-r9-piloto1019-result.json` y
`inovatech-r9-piloto1019-hashes.json`; no se versionan archivos de datos ni logs.
La base del arnés y el destino propio se eliminaron; se comprobó la ausencia del
temporal de objetos/respaldo y se conservaron sólo las evidencias privadas.
PostgreSQL mantuvo y se verificó en 2 CPU / 3 GiB; no se modificaron servicios.

Este ensayo acredita la combinación local integrada101 para este perfil anual
sintético y sus permisos/fallback/cola. No acredita un perfil real de adjuntos,
capacidad AWS, copia administrativamente independiente, PITR/RPO de 15 minutos,
portabilidad de versiones S3, identidad OIDC real ni recuperación operacional
en cuatro horas. El tiempo indicado empieza con la restauración local, no con
la pérdida del servicio y preparación completa de infraestructura.
