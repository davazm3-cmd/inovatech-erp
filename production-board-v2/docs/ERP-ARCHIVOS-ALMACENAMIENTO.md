# Contenido privado de archivos

Implementación opcional, sin activación de nube. La API de archivos mantiene sus
recibos, permisos por entidad, visibilidad comercial, retiro y límite técnico de
70 MiB (decisión de David, 2026-10-22; antes 60 MiB). El proveedor predeterminado sigue siendo PostgreSQL `bytea`;
los archivos de las órdenes pasan a una carpeta del servidor con el proveedor `disco` (sección siguiente).

## Configuración y compatibilidad

`ERP_ARCHIVOS_PROVEEDOR=bytea|s3|disco` decide dónde se publican las nuevas subidas.
Para S3 deben especificarse todas estas variables, sin valores predeterminados:

| Variable | Significado |
| --- | --- |
| `ERP_ARCHIVOS_S3_DESTINO` | Identidad lógica estable del almacenamiento |
| `ERP_ARCHIVOS_S3_BUCKET` | Bucket privado existente |
| `ERP_ARCHIVOS_S3_REGION` | Región decidida por el laboratorio |
| `ERP_ARCHIVOS_S3_CIFRADO` | `AES256` o `aws:kms` |
| `ERP_ARCHIVOS_S3_KMS_KEY` | Clave explícita cuando se usa KMS |

Las credenciales se resuelven con el SDK oficial, fuera del código y del navegador.
No se crean buckets, políticas, claves, copias ni servicios. La privacidad efectiva,
versionado, IAM, cifrado y copia independiente deben verificarse posteriormente en
AWS antes de activar este proveedor. El backend rechaza una subida que no devuelva
una versión real; no usa ETag como checksum de contenido.

Es posible conservar la configuración del destino con proveedor `bytea`: nuevas
subidas vuelven a PostgreSQL y los objetos ya publicados siguen siendo legibles.
Volver a una API anterior sin lector de objetos no es una reversión compatible para
archivos nuevos externos. La migración 098 no modifica ni elimina contenido histórico.

## Proveedor «disco» (decisión de David, 2026-10-22)

Los archivos de las órdenes van fuera de la base, en una carpeta del servidor; en Railway, un volumen montado en esa
ruta. El máximo es de 70 MiB por archivo. S3 queda como está, sin activar. Variables, sin valores de fábrica:

| Variable | Significado |
| --- | --- |
| `ERP_ARCHIVOS_PROVEEDOR=disco` | Publica las nuevas subidas en la carpeta |
| `ERP_ARCHIVOS_DISCO_DIR` | Ruta absoluta y normalizada de una carpeta existente con lectura y escritura (el volumen) |
| `ERP_ARCHIVOS_DISCO_DESTINO` | Identidad lógica estable (`^[a-z][a-z0-9_-]{0,59}# Contenido privado de archivos

Implementación opcional, sin activación de nube. La API de archivos mantiene sus
recibos, permisos por entidad, visibilidad comercial, retiro y límite técnico de
70 MiB (decisión de David, 2026-10-22; antes 60 MiB). El proveedor predeterminado sigue siendo PostgreSQL `bytea`;
los archivos de las órdenes pasan a una carpeta del servidor con el proveedor `disco` (sección siguiente).

## Configuración y compatibilidad

`ERP_ARCHIVOS_PROVEEDOR=bytea|s3|disco` decide dónde se publican las nuevas subidas.
Para S3 deben especificarse todas estas variables, sin valores predeterminados:

| Variable | Significado |
| --- | --- |
| `ERP_ARCHIVOS_S3_DESTINO` | Identidad lógica estable del almacenamiento |
| `ERP_ARCHIVOS_S3_BUCKET` | Bucket privado existente |
| `ERP_ARCHIVOS_S3_REGION` | Región decidida por el laboratorio |
| `ERP_ARCHIVOS_S3_CIFRADO` | `AES256` o `aws:kms` |
| `ERP_ARCHIVOS_S3_KMS_KEY` | Clave explícita cuando se usa KMS |

Las credenciales se resuelven con el SDK oficial, fuera del código y del navegador.
No se crean buckets, políticas, claves, copias ni servicios. La privacidad efectiva,
versionado, IAM, cifrado y copia independiente deben verificarse posteriormente en
AWS antes de activar este proveedor. El backend rechaza una subida que no devuelva
una versión real; no usa ETag como checksum de contenido.

Es posible conservar la configuración del destino con proveedor `bytea`: nuevas
subidas vuelven a PostgreSQL y los objetos ya publicados siguen siendo legibles.
Volver a una API anterior sin lector de objetos no es una reversión compatible para
archivos nuevos externos. La migración 098 no modifica ni elimina contenido histórico.

), guardada en `attachment_objects.storage_target` |

- Mezclar disco con S3 es un error de arranque; una carpeta ausente o sin permisos también falla al arrancar.
- Cada archivo se guarda como `<laboratorio>/<uuid>`: se escribe un temporal, se sincroniza, se enlaza al nombre final
  (nunca sobrescribe) y se sincroniza la carpeta. La descarga verifica tamaño y SHA-256 y rechaza enlaces simbólicos;
  si el archivo cambió, responde 503 `INTEGRIDAD_ARCHIVO`.
- Lo ya guardado en `bytea` se sigue leyendo: la descarga decide por el registro de `attachment_objects`.
- Las preparaciones de alta directa de Captura conservan su staging temporal en la base y, al crear la orden, copian
  los archivos al mismo destino externo.
- **Respaldo:** la carpeta no entra en `pg_dump`. Su copia, junto con la de la base, es responsabilidad de la operación
  (por ejemplo, copias del volumen coordinadas con el respaldo de la base) y debe poder restaurarse junta.
- La subida sigue leyéndose completa en memoria, con el límite de 70 MiB; la transferencia en streaming queda pendiente.
- El proxy debe admitir al menos 70 MiB más el encabezado en `POST /api/v1/archivos` (nginx de Railway: 76m).

## Publicación y fallos

La sesión y CSRF se comprueban antes de recibir el cuerpo. Antes de escribir un
objeto se verifican permiso de entidad, visibilidad, existencia, política de
extensión/tamaño/firma y máximo de archivos. La transferencia ocurre fuera de la
transacción de publicación; la transacción repite las comprobaciones autorizativas
y de negocio, y publica metadatos, localizador, auditoría y recibo juntos.

Las claves son aleatorias dentro del laboratorio del servidor, sin datos del
paciente. `PutObject` usa `IfNoneMatch='*'`, checksum SHA-256 y cifrado explícito.
Los reintentos transaccionales reutilizan el mismo objeto preparado. Un replay
terminal conocido no genera otra transferencia. Dos peticiones concurrentes con
la misma clave pueden preparar objetos distintos, pero solo una confirma el
localizador y recibo. La otra puede dejar un objeto no referenciado.

Un rechazo de negocio detectado antes de la transferencia se confirma mediante
el mismo corredor de comandos que `bytea`, sin escribir objetos. Conserva su
recibo terminal y rechaza una llave reutilizada con contenido distinto. Los
errores de autenticación/CSRF/permiso y los fallos técnicos de almacenamiento no
se convierten en rechazos terminales de subida.

No se borran objetos desde un `finally`: un error HTTP puede ocurrir después del
COMMIT, y un COMMIT de resultado desconocido exige conciliación. Los huérfanos
se inventarían y contrastarían con referencias/versiones de base y sus respaldos;
no existe borrado automático ni retención de fábrica en esta fase.

Las descargas verifican primero permisos actuales y retiro (404/410 sin acceso al
backend). Después solicitan la versión exacta y verifican tamaño y SHA-256 antes
de entregar bytes. Objeto ausente, versión incorrecta, backend no configurado o
checksum inconsistente generan un error explícito, sin fallback a otra versión.
Se conserva la recepción/descarga en buffer con el límite existente; esta fase no
afirma transferencia en streaming ni presupuesto de memoria bajo concurrencia.
La lectura del stream del SDK se acumula de forma acotada y se destruye si supera
el tamaño declarado o el máximo. La desconexión del cliente cancela las llamadas
externas; sus plazos técnicos son 90 segundos para subir y 30 para descargar.
La transferencia externa no mantiene una conexión ni transacción PostgreSQL.

## Migración, copia y recuperación

`attachment_objects` conserva `(laboratory_id,attachment_id)`, `storage_target`,
`object_key`, `version_id`, `byte_size`, `sha256` y `verified_at`. Los localizadores
son inmutables; el API solo puede leer e insertar. No se incluyen en respuestas
públicas. El contenido `bytea` original sigue inmutable.

Una futura migración administrativa debe leer un corte compatible de la base,
copiar contenido, recuperar la versión exacta y verificar tamaño/SHA-256 antes de
publicar su referencia. No basta confiar en una respuesta de subida. No hay
migración automática de datos existentes en el arranque.

El manifiesto coordinado debe identificar base/instalación/corte y enumerar cada
referencia con destino lógico, clave, versión, tamaño y SHA-256; la copia local o
independiente incorpora además su ruta segura dentro del paquete. Restaurar solo
la base no acredita recuperación: todas sus versiones referenciadas deben existir
y verificarse antes de habilitar el servicio. El proveedor de ensayo se inyecta
solo en desarrollo contra una base marcada `_test_`; no se admite FS por variables
de una instalación normal.

Región, conservación, destino independiente y procedimiento real de restauración
siguen pendientes de decisión/validación. Los ensayos locales no acreditan AWS,
RPO de quince minutos ni RTO de cuatro horas.

## Verificación local del bloque (2026-10-11)

Node 22.23.3; SDK `@aws-sdk/client-s3` fijado a 3.1149.0. Context7 no estuvo
disponible para esta sesión; se consultaron las referencias oficiales de
[PutObject](https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/s3/command/PutObjectCommand/),
[GetObject](https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/s3/command/GetObjectCommand/)
y [escrituras condicionales](https://docs.aws.amazon.com/AmazonS3/latest/userguide/conditional-writes.html).

- Aprobadas: `npm test` 202/202; build y lint.
- Aprobadas en arnés: 34/34 pruebas de archivos externos, permisos/recibos,
  Dentistas, evidencias de Compras y Destajo. El backend externo de ensayo usa
  contenido sintético en memoria; no hace llamadas AWS.
- Aprobadas en clúster desechable: 71/71, incluyendo fronteras de privilegios,
  migración desde cero e instalación sin ejemplos.
- Fallida primera preparación del arnés: declaración de privilegios de 098 con
  estructura incorrecta. El migrador la rechazó; se corrigió la declaración sin
  relajar el guardia. La base de prueba se eliminó; la repetición pasó.
- No ejecutadas aquí: API completa del árbol integrado, AWS, migración de archivos
  reales, copia independiente de producción y recuperación en cuatro horas.

Revisión posterior: se encontró que el preflight S3 rechazaba una firma inválida
fuera del corredor y no dejaba el recibo terminal que sí conserva `bytea`. La
regresión quedó demostrada por un ensayo rojo (4/5) que comprobó recibo ausente;
un intento previo comparó cabeceras con identificadores por petición y se corrigió
esa expectativa del test. La corrección repite validación autoritativa y conserva
el rechazo sin permitir escritura en bytea por ausencia de objeto preparado.
El ensayo posterior pasó 8/8: paridad entre proveedores, replay y cambio de cuerpo,
cuatro casos de archivos anteriores y tres casos de autoridad/orden de respuestas.
