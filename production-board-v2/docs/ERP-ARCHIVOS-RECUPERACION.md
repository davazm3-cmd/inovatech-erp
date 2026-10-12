# Recuperación coordinada local

Estado: complemento local del punto 9, desde `dev 626a2ca`, 2026-10-11.
No activa almacenamiento de objetos en el ERP ni modifica el restaurador de desarrollo.
No acredita RTO de producción, disponibilidad de API, PITR ni independencia de la copia.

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
Reconstruye las tres proyecciones de Salud porque cambian OID y relfilenode al
restaurar; sus guardias deben quedar válidas. Nunca intercambia ni borra la base
de origen. Elimina sólo su destino propio marcado, sin FORCE ni terminar conexiones
ajenas. Si falla una comprobación, no declara recuperación completa.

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

La copia resultante está en `<directorio-nuevo>/paquete`. Un directorio separado del
mismo Mac demuestra mecánica de copia, no otro disco, otra cuenta u otra región.
Los artefactos contienen información de prueba; no se versionan dumps ni manifiestos
con referencias de instalaciones reales.

## Objetos: dependencia real con el punto 8

El formato admite artefactos externos opcionales y exige destino lógico
`storage_target`, clave `object_key`, versión `version_id`, bytes y SHA-256, además
de su ruta relativa en el paquete. Los tests puros verifican copia y rechazo de un
objeto ausente. Eso no implementa un proveedor ni migra archivos del ERP.

El productor y el restaurador de DB de este bloque admiten sólo el almacenamiento
`bytea` actual. Si hay filas en la futura `attachment_objects`, fallan explícitamente
en lugar de producir una certificación incompleta. Tras integrar el punto 8 hay que
capturar sus referencias en la instantánea, copiar cada versión privada, validar
los bytes y restaurar objetos antes de habilitar referencias externas en la API.
S3 genera nuevas versiones al copiar a un destino distinto: no se debe asumir que
`VersionId` permanece igual. La recuperación requiere un mapeo explícito comprobado
de localización original a restaurada dentro de la base nueva, manteniendo hash,
tamaño e identidad; el contrato administrativo y su compatibilidad con localizaciones
inmutables deben verificarse al integrar el punto 8. Este complemento no hace ese mapeo.
La prueba combinada debe cubrir versión desaparecida, versión equivocada, retiro,
escritura posterior al corte y copia interrumpida. Mantener bytea original permite
reversión, pero no demuestra que un proveedor externo restaurado esté disponible.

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
- Pendientes: ensayo anual con volumen representativo de adjuntos, escritura concurrente
  determinista durante el corte, objetos integrados del punto 8, auditoría completa
  de inventario y prueba de disponibilidad de API después de restaurar.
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
