# Bloques durables compartidos de Órdenes y Consumo UP — diseño experimental

> **Nota (2026-11-26):** las cifras de memoria de este documento (512 MiB, 1,25 GiB, `VmHWM` como puerta) son
> históricas. Desde el 2026-11-18 no hay tope de memoria ni de CPU: la memoria se mide e informa, no reprueba (David;
> D-A3 en [ERP-DECISIONES-PENDIENTES.md](ERP-DECISIONES-PENDIENTES.md)).

Estado: **propuesta sin migración ni código de producto**. El punto 7 sigue abierto. Esta propuesta requiere un A/B/A aislado antes de decidir si merece implementarse; no acredita dos segundos ni 512 MiB.

## Evidencia y alcance

En la primera ronda mixta de 20 sesiones, `leerFuenteOrdenes`, `leerCorteOrdenes` y `leerConsumo` ya comparten productor y bloques compactados mediante `crearCacheLectura`. Cada comando todavía ejecuta `guardarConsulta`: serializa los mismos bloques y escribe sus propias filas en `read_query_items`. El perfil diagnóstico midió 20 payloads de Órdenes por **23,54 MB** (1,177 MB por corte; `guardar_items` p95 **382,46 ms**) y 20 de Consumo UP por **29,34 MB** (1,467 MB por corte; p95 **275,71 ms**). Esos tiempos de `Client.query` incluyen posible cola y no se deben sumar como tiempo de una petición. El tramo fuera de SQL anterior a `guardarConsulta` puede incluir espera por el único productor; no demuestra 20 compactaciones independientes.

La única ganancia que busca este diseño es eliminar hasta 19 copias durables de un payload **idéntico y ya validado** por ráfaga y su serialización repetida. El primer productor sigue leyendo, compactando e insertando una copia. La caché de Node sigue reteniendo la fuente; por eso no se predice una reducción importante del RSS ni del p95 frío del primer actor.

## Migración aditiva propuesta

Reservar el siguiente número libre **cuando** se implemente; no reutilizar ni editar migraciones publicadas. Las tablas son auxiliares, no hechos de negocio. El borrador del DDL es:

```sql
CREATE TABLE public.read_query_payloads (
  laboratory_id uuid NOT NULL,
  id uuid NOT NULL,
  resource text NOT NULL CHECK (resource IN ('ordenes','consumo-up')),
  created_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
  PRIMARY KEY (laboratory_id,id)
);
CREATE TABLE public.read_query_payload_items (
  laboratory_id uuid NOT NULL,
  payload_id uuid NOT NULL,
  position bigint NOT NULL CHECK (position>0),
  payload jsonb NOT NULL,
  PRIMARY KEY (laboratory_id,payload_id,position),
  FOREIGN KEY (laboratory_id,payload_id)
    REFERENCES public.read_query_payloads(laboratory_id,id) ON DELETE CASCADE
);
ALTER TABLE public.read_queries ADD COLUMN payload_id uuid;
ALTER TABLE public.read_queries ADD CONSTRAINT read_queries_payload_fk
  FOREIGN KEY (laboratory_id,payload_id)
  REFERENCES public.read_query_payloads(laboratory_id,id);
CREATE INDEX read_queries_payload_ref ON public.read_queries(laboratory_id,payload_id)
  WHERE payload_id IS NOT NULL;
GRANT SELECT,INSERT,DELETE ON public.read_query_payloads,public.read_query_payload_items TO innovatech_api;
```

La clave compuesta conserva `laboratory_id`; el índice del FK evita recorrer `read_queries` al recoger bloques. `read_queries` conserva actor, hash de autorización, filtros, resumen, `created_at`, `expires_at`, límite de tres cortes y cursor. `payload_id` nulo conserva lectura de los cortes actuales en `read_query_items`. No hay hash de datos privados en una clave pública ni endpoint directo para los bloques.

La implementación debe ampliar la lista de exclusiones técnicas de `VERSION_SQL` en `salud-cache.js` con ambas tablas nuevas. Son proyecciones temporales igual que `read_queries/items`: no participan en Salud ni en las fuentes de negocio. Si se omite esa exclusión, la guarda global detectará tablas de laboratorio sin los dos triggers de cobertura y desactivará la caché en **todas** las lecturas. Las pruebas deben comprobar que crear/borrar bloques no emite `health_changes`, que Salud conserva cobertura y que una mutación de negocio sí invalida.

El recolector borra primero metadatos vencidos, luego como máximo 100 `read_query_payloads` antiguos **sin ninguna** referencia en `read_queries`, dentro del laboratorio de la instalación. El FK impide borrar un bloque aún referenciado, incluso si su corte venció y todavía no se limpió. No se da a los bloques una caducidad independiente que pueda anticipar los cinco minutos de un actor posterior.

## Orden transaccional imprescindible

`commandRunner` autentica, comprueba idempotencia y reserva `operations` dentro de `REPEATABLE READ` **antes** de ejecutar el módulo. PostgreSQL fija la instantánea en la primera sentencia; un comando seguidor ya abierto no puede asumir que verá una fila de bloques confirmada después. `INSERT ... ON CONFLICT` o un FK añadidos dentro de esos 20 comandos no resuelven el problema. [PostgreSQL 18: SET TRANSACTION](https://www.postgresql.org/docs/18/sql-set-transaction.html), [aislamiento](https://www.postgresql.org/docs/18/transaction-iso.html).

Una implementación segura debe coordinar **antes** de abrir el comando RR:

1. Después de la preautorización actual, una compuerta en memoria por laboratorio, recurso y filtros deja iniciar a un productor. Los seguidores esperan **fuera** de sus transacciones. La compuerta no decide permisos ni comparte respuesta HTTP.
2. El productor ejecuta el comando normal. Dentro de su RR, `crearCacheLectura` valida instantánea, catálogo, marcas, visibilidad, filtros y frontera temporal. Inserta una fila `read_query_payloads`, sus bloques y **su propio** `read_queries` en la misma transacción que `operations`. Publica `{objeto congelado de caché, payload_id}` en un `WeakMap` únicamente después de que `COMMIT` tenga éxito.
3. Los seguidores arrancan comandos RR nuevos después de ese commit. Cada uno vuelve a autorizarse y llama a su caché dentro de **su propia** instantánea. Solo si obtiene el **mismo objeto congelado** y ve la fila de bloques del mismo laboratorio/recurso, guarda metadatos del actor con el FK; su `authorization_hash` y filtros son los actuales. Si falla cobertura, cambia la fuente, la autorización o el reloj, usa `guardarConsulta` tradicional para ese actor. Una referencia nunca se toma solo por coincidir un hash o por haber esperado en la compuerta.
4. `paginaConsulta` lee y valida primero `read_queries` por laboratorio, actor, recurso, expiración y hash de autorización. Después lee `read_query_payload_items` por `(laboratory_id,payload_id,position)`, o `read_query_items` cuando `payload_id` es nulo. La página y el cursor conservan la forma exacta actual.

La compuerta es una optimización por proceso. Dos procesos pueden publicar dos payloads equivalentes: es correcto, aunque limita el ahorro. Si el productor falla o su comando es replay y no publica bloques, el siguiente espera su turno como productor; nunca se libera a todos a escribir una referencia inexistente. El `WeakMap` vacío tras reiniciar solo obliga a publicar nuevos bloques; los cortes anteriores siguen legibles en PostgreSQL. La idempotencia y rollback existentes deben seguir siendo atómicos con el primer payload. No se propone publicar bloques en una transacción auxiliar antes del comando: escribiría datos aun para una operación que después se rechazara y complicaría la coherencia entre snapshots.

## Compatibilidad, seguridad y prueba de decisión

Una versión antigua del servidor no sabe leer `payload_id`; durante un despliegue mixto se necesita dual-write temporal o drenar la versión antigua y esperar cinco minutos antes de activar solo referencias. El piloto debe elegir explícitamente ese paso, sin permitir páginas vacías durante la transición. La limpieza mantiene sus filtros por laboratorio y el lector no consulta bloques antes de validar el actor. Visibilidad económica en Órdenes; método y visibilidad de costos en Consumo; filtros y fronteras de día/ventana forman parte de la comprobación de caché. Los permisos pueden cambiar entre espera y comando: se reautorizan dentro de la RR, y el corte guarda el hash nuevo.

Pruebas mínimas en arnés aislado: paridad JSON del resumen e ítems ignorando únicamente identificadores/instantes nuevos del recibo, y paginación de cortes antiguos/nuevos; 20 actores equivalentes; actores con visibilidad distinta; revocación de permisos; filtros y cursores cruzados; expiración exacta de cinco minutos; límite de tres cortes por actor; commit tardío/invertido; cruce de medianoche y ventanas; pérdida de cobertura de caché; error y rollback del productor; replay/idempotencia; reinicio antes y después de commit; GC con último referente; dos procesos publicando simultáneamente. La base nueva pasa migraciones, semillas y auditoría; la instalación sin semillas pasa migración e instalación.

Comparador A/B/A: mismo clon anual, veinte identidades y dos CPU/3 GiB, proceso fresco; primera ronda y ronda tras captura/corrección/cancelación. Registrar p95 HTTP de creación y página, máximo RSS, escrituras/WAL de ambas tablas, número de payloads físicos, esperas de la compuerta y errores/reintentos. Aceptar solo si mejora el conjunto de rutas y respeta permisos, reloj, snapshot y recuperación; el p95 del primer productor y el RSS pueden permanecer casi iguales.

Esfuerzo estimado: **3–5 días de implementación y pruebas**, más el A/B/A. La ruta genérica de comandos necesitaría una costura opcional de compuerta y señal de commit; Órdenes y Consumo tendrían que usarla sin modificar otros comandos. Por el riesgo transaccional y la ganancia fría incierta, este documento no autoriza integrar la migración.
