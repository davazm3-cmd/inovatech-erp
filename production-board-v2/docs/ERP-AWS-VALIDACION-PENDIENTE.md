# Validación final en AWS: preparación, carga y recuperación

Estado: procedimiento preparado, **no ejecutado ni autorizado para aprovisionar**.
No aprueba servicios, tamaños ni precios. El objetivo local de rendimiento debe
cerrarse primero. Los ensayos locales de adjuntos y pg_dump/pg_restore acreditan
mecánica; no independencia administrativa, PITR, identidad ni recuperación AWS.

Referencias: [operación](ERP-PRODUCCION.md#48-respaldos-y-restauración),
[almacenamiento](ERP-ARCHIVOS-ALMACENAMIENTO.md),
[recuperación local](ERP-ARCHIVOS-RECUPERACION.md).

## Requisitos antes de solicitar autorización

AUD-17 ya decidió RPO máximo 15 minutos mediante PITR; diarios 30 días; mensual
12 meses en otra región; RTO máximo cuatro horas en horario laboral; simulacro
antes de producción y trimestral. No reabrir esos objetivos.

David debe concretar región primaria y secundaria, custodio y responsables del
simulacro, techo de gasto de prueba/operación y conservación de archivos originales,
versiones y retirados. Obtener frecuencia, tamaños y distribución real de adjuntos:
1 000 PDFs sintéticos de 64 KiB no representan esa operación. La propuesta económica
debe incluir base, API/identidad, objetos/versiones, copias, transferencia entre
regiones, observabilidad y recursos temporales de recuperación; calcularla cuando
se definan recursos y tarifas vigentes. Presentar alcance y coste antes de contratar.

La copia debe seguir accesible cuando las credenciales administrativas del origen
se consideren perdidas. Una réplica o bucket en otra región bajo las mismas
credenciales no demuestra independencia. Documentar acceso del custodio, cifrado y
recuperación de claves, autenticidad del inventario y prohibiciones de borrado desde
el origen. Los checksums prueban integridad, no quién produjo el paquete.

## Protocolo de capacidad

1. Fijar SHA de producto, migraciones inmutables y cinco checks verdes. Registrar
   PostgreSQL/Node, configuración, CPU/memoria/IO, pools y cuota de cada componente.
2. Preparar exclusivamente datos sintéticos: 26 000 órdenes en 260 días laborales,
   veinte sesiones y perfil de adjuntos declarado. Conservar pendiente de 400 días,
   exportación superior a 20 000 filas y oráculos completos de permisos/filas.
   Ejecutar una corrida sostenida de las diez horas operativas completas, con veinte
   sesiones que leen una vez cada sesenta segundos y una captura cada 360 segundos.
   Mantener autenticación/renovación de sesiones normal durante toda la jornada.
   La corrida de cinco minutos es una verificación previa distinta: no sustituye
   las diez horas. Separar primera lectura, fase posterior a escritura y cada carga.
3. Medir arranque, primera lectura y primer corte realmente primeros en un proceso
   nuevo; distinguir caché del proceso de buffers del servicio de base. Si readiness
   precalienta datos, medir su coste y nombrar el primer HTTP como posterior al
   precalentamiento. Medir también carga sostenida y captura/corrección/cancelación.
4. Registrar latencias por recurso, cero errores HTTP inesperados/omisiones,
   recursos por componente, conexiones y bloqueos. La memoria de la API se mide e
   informa para dimensionar, sin tope (David, 2026-11-18; nota al final de este
   documento); no confundirla con memoria de PostgreSQL ni sumar heap/external/RSS.
   No trasladar resultados locales a una instancia AWS.

El servicio de base disponible tras restaurar no basta para acreditar rendimiento.
Si se elige RDS, la documentación describe inicialización de bloques en segundo
plano y parámetros/grupos de seguridad que deben comprobarse en el destino:
[PITR de RDS](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_PIT.html).

## Simulacro coordinado RPO/RTO

1. Registrar identidad, artefacto desplegable/configuración, permisos, claves y
   versiones de objetos en un inventario confiable custodiado independientemente.
   Comprobar que todas las versiones históricas necesarias estén copiadas: activar
   replicación no acredita objetos anteriores ni acceso KMS. Revisar el mecanismo
   elegido y sus exclusiones en [replicación S3](https://docs.aws.amazon.com/AmazonS3/latest/userguide/replication-what-is-isnot-replicated.html).
2. Crear un diario sintético externo de operaciones confirmadas y archivos asociados
   antes del incidente. Guardar idempotency keys/recibos y huellas, sin secretos;
   separar respuestas confirmadas de resultados indeterminados. No basta recuperar
   el último registro si existen huecos anteriores.
3. Declarar `t0` cuando la operación deja de estar disponible; registrar detección
   como hito distinto. El mismo coordinador mide duración con reloj monotónico y
   conserva UTC/desfase de relojes para relacionar transacciones/PITR/objetos.
   Registrar incertidumbre del reloj; no omitir tiempos de acceso o preparación.
4. Desde copias independientes, recuperar en destinos nuevos identidad/credenciales,
   infraestructura y PostgreSQL al punto seleccionado. Verificar marcador,
   entorno/laboratorio, migraciones, roles, permisos y configuración de destino.
   Conservar el origen: ningún intercambio de tráfico hasta validar.
5. Inventariar todas las referencias de adjuntos de la base recuperada y recuperar
   sus versiones exactas, con tamaño/hash. Si el método produce nuevos VersionId,
   preparar un mapeo explícito original→destino y reconciliación administrativa
   auditada; el código actual no ofrece ese procedimiento para producción. No
   asumir portabilidad de IDs ni sobrescribir locators inmutables improvisadamente.
   Una versión faltante/incompatible aborta; no usar fallback silencioso a bytea.
6. Reconstruir/verificar las proyecciones y oráculos compatibles con ese SHA.
   Los OID/relfilenode pueden cambiar: una huella restaurada no certifica DDL vivo.
   Cualquier marcador nuevo requiere un procedimiento verificado propio; no renovar
   automáticamente su certificado a partir de un hash actual.
7. Probar OIDC/MFA real, sesión nueva, roles/redacción y acceso a archivos. La sesión
   sintética local no sustituye identidad recuperada. Iniciar API, despachador y
   planificador normales; registrar cola antes/después, consumidores, diferidos,
   cuarentena y tipos desconocidos. No acelerar ticks para acreditar el RTO.
8. Verificar negocio completo: pendiente antigua, listado/paginación estable,
   CSV completo, objetos/versiones/permisos y auditoría; ejecutar lecturas y una
   operación sintética idempotente. Marcar `t_fin` sólo cuando identidad, datos,
   archivos y operación estén disponibles con las verificaciones previstas.

Aceptar RTO cuando `t_fin − t0 ≤ 4 horas`, incluyendo detección, acceso, recuperación,
reconstrucción, identidad y cola. Documentar qué cola diferida es normal; no declarar
disponibilidad con una dependencia necesaria pendiente.

Aceptar RPO cuando **todas** las operaciones confirmadas anteriores a
`t0 − 15 minutos` estén recuperadas junto con sus archivos, sin huecos. Comparar
contra el diario independiente y reportar la pérdida/ventana efectiva y la
incertidumbre de reloj. El último instante restaurable informado por el proveedor
no demuestra por sí solo ese resultado de extremo a extremo.

## Evidencia y fallo

Guardar SHA/configuración no secreta, fuentes/volumen, UTC y duraciones monotónicas
por etapa, resultado de cada oráculo, hashes y observabilidad de recursos. Registrar
aprobadas, fallidas, omitidas y no ejecutadas. Una prueba de carga y un simulacro de
recuperación son evidencias distintas; ambos deben quedar atribuidos a su versión.

Si falla, mantener el destino sin tráfico, preservar evidencia y diagnosticar sin
eliminar origen/copias/versiones. No corregir reglas de negocio para obtener verde.
La limpieza de recursos temporales y sus gastos se hace únicamente dentro del
alcance que David autorice. Este documento no autoriza servicios ni despliegues.

## Candidatura de arquitectura y costos · 2026-10-12

> **Sin tope de memoria ni de CPU (David, 2026-11-18).** La clase de servidor en Amazon se elige por lo medido en el piloto en Railway, sin topes de memoria o CPU como meta. La prueba de carga del 2026-11-18 (40 usuarios) dejó la API ~95 % ociosa; la clase de 8 vCPU de abajo partió de topes ya retirados.

Para presupuestar, se plantea México Central (`mx-central-1`) como origen,
PostgreSQL 18 en RDS, API Node 22 en ECS Fargate tras ALB, web en S3 privado
mediante CloudFront, adjuntos en S3 versionado, OIDC con MFA, secretos y claves
gestionadas. Es una candidatura, no una selección aprobada. La clase de ocho
vCPU es punto de partida de medición: el ensayo local con ocho CPU incumplió
los presupuestos de latencia. Faltan región secundaria, custodio, proveedor de
identidad, dominio, perfil real de archivos, retención y techo de gasto.

Las [tarifas públicas de RDS](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonRDS/current/mx-central-1/index.json),
[Fargate](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonECS/current/mx-central-1/index.json)
y [ALB](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AWSELB/current/mx-central-1/index.json)
consultadas el 12 de octubre de 2026 producen esta cota **parcial** en USD,
sin impuestos ni descuentos, con 100 GB gp3 y ALB de una LCU:

| Ensayo o servicio | Base | API | Tiempo | Núcleo estimado |
| --- | --- | --- | ---: | ---: |
| Prueba acotada | db.m7i.2xlarge Single-AZ | Una tarea 2 vCPU/4 GB | 7 días | 151 USD |
| Prueba mensual | db.m7i.2xlarge Single-AZ | Una tarea 2 vCPU/4 GB | 730 h | 657 USD |
| Producción mensual | db.m7i.2xlarge Multi-AZ | Dos tareas 2 vCPU/4 GB | 730 h | 1 291 USD |

No es costo total ni techo: faltan una posible segunda RDS de custodia,
S3 y versiones, CloudFront, copias, tráfico,
OIDC, red/NAT o endpoints, direcciones IPv4, KMS, secretos, registros y el
simulacro con recursos temporales. Antes de autorizar se requiere una
[cotización en AWS Pricing Calculator](https://docs.aws.amazon.com/pricing-calculator/latest/userguide/generate-estimate.html)
con el perfil real, un límite aprobado y responsable de desmantelar la prueba.
Las alertas de presupuesto no son un bloqueo automático del gasto.

Hay una brecha de diseño de recuperación. Desde México Central, la
[replicación nativa de backups RDS](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_ReplicateBackups.html#USER_ReplicateBackups.supported-regions)
enumera Irlanda (`eu-west-1`) y Norte de California (`us-west-1`) como destinos;
la residencia fuera de México requiere decisión explícita. El PITR replicado
admite una instancia Multi-AZ, no un clúster Multi-AZ. En cambio,
[AWS Backup documenta](https://docs.aws.amazon.com/aws-backup/latest/devguide/backup-feature-availability.html)
que copiar un backup continuo entre cuentas o regiones lo convierte en snapshot
sin PITR en el destino. La primera opción por sí sola no demuestra custodia
administrativa independiente; la segunda no demuestra RPO de 15 minutos ante
pérdida del origen. No se puede certificar recuperación hasta diseñar y ensayar
una solución que reúna ambos requisitos, o hasta que David delimite expresamente
el escenario de falla aceptado sin alterar los objetivos AUD-17.

AWS [lista una sola región en México](https://docs.aws.amazon.com/global-infrastructure/latest/regions/aws-regions.html):
`mx-central-1`. Si los datos deben permanecer exclusivamente en México, una
copia en otra región AWS contradice ese requisito. David debe decidir la
residencia y la región secundaria antes de seleccionar este diseño.

Una opción para una prueba de concepto es una [segunda RDS PostgreSQL en
otra cuenta, suscrita mediante replicación lógica](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/PostgreSQL.Concepts.General.FeatureSupport.LogicalReplication.html),
con respaldos PITR propios, acceso y claves controlados por el custodio, y
medición del atraso desde un diario independiente. No es una solución lista:
[PostgreSQL 18 no replica automáticamente](https://www.postgresql.org/docs/18/logical-replication-restrictions.html)
DDL, roles, secuencias ni objetos grandes; se deben cubrir todas las tablas,
migraciones, privilegios, proyecciones y adjuntos. Un slot retrasado puede
retener WAL hasta agotar el origen. La prueba debe simular pérdida de acceso a
la cuenta principal y acreditar RPO/RTO de extremo a extremo. Esta segunda
base, su red y sus copias deben agregarse a la cotización antes de aprobar.
## Custodia de adjuntos y costo secundario · 2026-10-12

La [replicación S3 entre cuentas](https://docs.aws.amazon.com/AmazonS3/latest/userguide/replication-walkthrough-2.html)
puede custodiar versiones de objetos. [S3 Replication Time Control](https://docs.aws.amazon.com/AmazonS3/latest/userguide/replication-time-control.html)
informa que el 99,9 % se replica dentro de quince minutos: no garantiza que
**cada** adjunto confirmado cumpla el RPO. Una opción por diseñar y probar es
condicionar la confirmación de una operación a la custodia independiente de sus
objetos y vigilar la antigüedad de la copia de base, deteniendo escrituras antes
de rebasar el margen de quince minutos. Ni esa guardia ni una réplica lógica en
otra cuenta están implementadas o verificadas. La aceptación sigue siendo el diario completo
de operaciones y versiones recuperadas, no una métrica de retraso aislada.

AWS [lista una sola región en México](https://docs.aws.amazon.com/global-infrastructure/latest/regions/aws-regions.html):
`mx-central-1`. Si los datos deben permanecer exclusivamente en México, una
copia en otra región AWS contradice ese requisito. David debe decidir la
residencia y la región secundaria antes de seleccionar este diseño.

Como **costo parcial**, la [tarifa pública de RDS en Norte de California](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonRDS/current/us-west-1/index.json)
consultada el 2026-10-12 da, con 730 horas y 100 GB gp3, unos USD 310/mes
para una segunda `db.m7i.xlarge` Single-AZ o USD 607/mes para
`db.m7i.2xlarge` Single-AZ. Son clases candidatas, sujetas a disponibilidad y
medición. Faltan transferencia, PITR/copias, objetos y versiones, cifrado,
identidad, red, observabilidad, impuestos y simulacros. No son presupuesto ni
autorización de gasto; cerrar alcance y cotización antes de aprovisionar.
