# Paquete de evidencia · lector canónico de Producción

Fecha: 2026-10-13. Alcance: **solo lectura y diagnóstico** del Resumen, creación de corte y página de Producción. No se cambió código de producto, contrato, recursos ni infraestructura. Las rutas proyectadas estaban desactivadas en el despliegue Railway evaluado; aquí se analiza exclusivamente el camino canónico. Este informe distingue el comportamiento del checkout local del artefacto remoto.

## Archivos del paquete y método

| Archivo | Contenido |
| --- | --- |
| `INFORME.md` | Recorrido, fragmentos de implementación, desglose y límites de inferencia. |
| `CODIGO-EXTRACTOS.md` | Tramos extensos de las implementaciones reales con número de línea y SHA-256 de cada archivo fuente completo. |
| `peticion-canonica-20-concurrentes.json` | Una solicitud HTTP canónica real de la traza local existente, elegida por rango p95 de 60 cortes; intervalos relativos, etiquetas SQL y cardinalidad devuelta. Se retiró el identificador de petición. |
| `version-cache.sql` | SQL exacto de `VERSION_SQL` extraído de `apps/api/src/dominio/salud-cache.js`; contiene parámetros, no valores. |
| `version-cache-plan.json` | `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)` de ese SELECT, **aislado** y solo lectura, en un clon anual desechable. |
| `railway-resumen-sin-identidades.json` | Resumen de la aceptación remota previa, sin usuarios, tokens, host ni identificadores de proyecto/instancia. |
| `PLAN-CLON.mjs` | Script de solo lectura para reproducir el plan en la base sintética desechable exigida por el arnés. |
| `SHA256SUMS.txt` | Huellas de los siete archivos de contenido para comprobar integridad al extraer el ZIP. |

Los archivos originales privados que dieron lugar a estas copias resumidas fueron `/private/tmp/inovatech-p6-cut-request-diagnostic-20261013.json` y `/private/tmp/inovatech-p7-railway-rebuilt-20261012.json`; el revisor puede comprobar las cifras principales usando **los archivos incluidos aquí**, sin acceso a `/private/tmp`. Las trazas SQL solo contienen plantillas con `$1`, etc.; no se incluyeron valores de pacientes, dentistas, usuarios o sesiones. Las rutas y líneas de abajo corresponden al checkout de esta revisión y permiten ver las implementaciones completas cuando un fragmento sería demasiado largo.

## Identidad y condiciones

| Condición | Railway, aceptación conservada | Clon local, diagnóstico canónico |
| --- | --- | --- |
| Código | commit fuente `a99dd4b89d43dc5bbc116865cd8fbbf826631926`; SHA-256 de artefacto `d0405678e3f1cb881fb4f88908bd5f6ca3fb305cfec94c50a665eb2d02635e48` | Mismo HEAD, rama `feat/p7-railway-20261012`, **muchos cambios preexistentes sin commit** en API/arneses y migración 102; no equivale bit a bit al desplegado. Este paquete añade solo documentación y trazas derivadas. |
| Datos | Base anual **sintética**: 26 038 órdenes, 132 075 trabajos, 126 814 UP, 2 241 715 eventos de UP, 140 056 movimientos después del ciclo de escritura | Clon de la fuente sintética local: 26 036 órdenes y 126 814 UP al inicio; migraciones hasta 102 y `ANALYZE` únicamente en el clon. |
| Runtime | Despliegue Node en Railway; versión exacta de Node/PostgreSQL, cuotas configuradas, tamaño efectivo del pool y memoria disponible **no registrados** en el JSON remoto | Node 22.23.3, PostgreSQL 18.6, `pg` 8.23.0, Fastify 5.12.5; pool máximo 20. PostgreSQL en Docker con cuota de 2 vCPU/3 GiB, `max_connections=100`, `shared_buffers=128MB`, `work_mem=4MB`. API en Mac de 10 CPU lógicas/16 GiB sin cuota Railway. |
| Arranque | Una instancia ya desplegada, vía HTTPS; RSS al inicio de la aceptación no representa un proceso necesariamente frío | Proceso API nuevo por fase, `calentarConexiones:true`, `proyeccionProduccion.leer:false`, un corte de calentamiento y tres oleadas de 20 peticiones POST, solo Producción. La muestra detallada es de `off20a`; `off20b` fue otro control canónico. |

Al revisar Git antes de crear el paquete, `apps/api/src/modulos/tablero-produccion.js`, `apps/api/src/dominio/tablero-produccion.js`, `apps/api/src/modulos/produccion.js`, `apps/api/src/consultas-lectura.js`, `apps/api/src/dominio/salud-cache.js` y `dev/erp/volumen/verificar-concurrencia.mjs` ya estaban modificados; había más cambios y archivos experimentales ajenos. `shared/flujo/motor.js` estaba limpio. Las huellas en `CODIGO-EXTRACTOS.md` fijan los archivos efectivamente leídos, sin presentar este worktree como el artefacto Railway. La nota histórica `docs/CONTINUIDAD-IA.md` del árbol principal es del 2026-10-10 y no sustituye este estado Git.

El script del plan aislado se ejecutó mediante `entorno-prueba.mjs --caso p6_can_evidence --sin-servidores` y `clonar-evidencia.mjs` sobre `innovatech_erp_local_test_p5_anual_compacto`. El arnés eliminó `innovatech_erp_local_test_p6_can_evidence` al terminar. La primera invocación falló antes de clonar por Node 25; se repitió con el Node 22 exigido y terminó bien. `pg` 8.23.0 se confirmó en `node_modules`; se consultó Context7 `/websites/node-postgres` sobre `client.query(text, values)` antes de ejecutar el `EXPLAIN` parametrizado. No se hicieron nuevas peticiones HTTP ni otra aceptación de cinco minutos para este informe.

Para repetir solo el plan, desde la raíz del checkout, con el Docker de pruebas y la fuente sintética ya preparada, use un nombre de resultado **nuevo**; el script se niega a sobrescribirlo:

```sh
PATH=/Users/dav/.nvm/versions/node/v22.23.3/bin:$PATH ERP_COMPOSE_PROJECT=inovatech-escala-20261009 ERP_DB_PORT=55465 ERP_OIDC_PORT=58092 node dev/erp/entorno-prueba.mjs --caso p6_can_evidence --sin-servidores -- node dev/erp/volumen/clonar-evidencia.mjs innovatech_erp_local_test_p5_anual_compacto docs/evidencia-canonico-produccion/PLAN-CLON.mjs /private/tmp/plan-canonico-nuevo.json
```

La ejecución original usó una copia temporal equivalente del script para extraer además `version-cache.sql` directamente del módulo; el script incluido usa la plantilla extraída y la misma transacción RR de solo lectura. `EXPLAIN ANALYZE` **ejecuta** el SELECT sobre el clon y altera la medición por su instrumentación; su tiempo no debe compararse como si fuese el mismo roundtrip HTTP bajo concurrencia.

## Recorrido real y fragmentos de código

**Frontera HTTP.** `apps/api/src/modulos/tablero-produccion.js:30-94` registra las tres rutas. El Resumen es un GET autenticado de solo lectura; la creación es un comando POST con `REPEATABLE READ` e idempotencia; la página es otro GET. `apps/api/src/comun.js:30-69` ejecuta la autenticación y comprueba `produccion.leer` u `ordenes.leer` antes del handler; el comando reautoriza durante su transacción. El servidor público elige la proyección solo con `options.proyeccionProduccion.leer===true`; la aceptación Railway registrada tenía el lector canónico activo.

```js
// apps/api/src/modulos/tablero-produccion.js:32-50, 54-92; se omite solo la rama proyectada.
const calcularTablero=crearLecturaTablero(config);
read('/api/v1/produccion/resumen',LEER,async(c,req,auth)=>{
  const data=await calcularTablero(c,auth);
  return resumenTablero(data);
});
command('/api/v1/produccion/tablero/consultas',{
  name:'consultarProduccion',permissions:LEER,schema:filtros,isolation:'repeatable-read',
  execute:async({client:c,auth,body,key})=>{
    let data=await calcularTablero(c,auth,{detalleEntregadas:body.entregadas});
    let items=ordenarUnidades(data.model.units.filter(u=>coincideUnidad(u,body,data.hoy,data.motor,config.laboratoryTimezone)),
      data.motor,data.model.stations,body.vista);
    let compact=compactarCorteProduccion(items,resumenTablero(data),{proyectarOrden:true});
    const stored={summary:compact.summary,totalItems:items.length,chunkSize:50,encodedChunks:[]};
    data=null;items=null;
    for(let i=0;i<compact.items.length;i+=50){
      stored.encodedChunks.push(await compactarBloqueOrdenesAsync(compact.items.slice(i,i+50)));
      compact.items.fill(null,i,Math.min(i+50,compact.items.length));
    }
    compact=null;
    const cut=await guardarConsulta(c,config,auth,'produccion',body,stored);
    return {status:201,result:{operation_id:key,...cut}};
  },
});
read('/api/v1/produccion/tablero',LEER,async(c,req,auth)=>{
  const q=parse(z.strictObject({consulta_id:uuid,cursor:cursorParam,limit:limitParam(50,50)}),req.query??{});
  const opened=await abrirConsulta(c,config,auth,'produccion',q);
  return expandirCorteProduccion(await paginaConsulta(c,config,auth,'produccion',q,{decodeChunk:expandirBloqueOrdenes}));
});
```

El GET de página tiene además una rama proyectada tras `abrirConsulta`; el fragmento muestra el camino canónico. `abrirConsulta` se invoca una vez para elegir backend y `paginaConsulta` vuelve a invocarlo: **dos SELECT de metadatos y validaciones en la misma petición de página**, no dos reconstrucciones del tablero. Esta repetición está en `apps/api/src/modulos/tablero-produccion.js:85-94` y `apps/api/src/consultas-lectura.js:62-83,115-122`; su costo específico no está separado en la traza del POST.

**Fuente y transformación.** `apps/api/src/dominio/tablero-produccion.js:72-143` define el lector. En cada llamada obtiene reloj transaccional y valida la entrada de su caché de máximo cuatro preparaciones; un hit evita releer fuentes, **pero siempre llama a `construirPreparado` y `buildFlowModel` con el reloj de esa transacción**. Un miss ejecuta `leerDatosTablero`: Unidades, Estructura e Historial en secuencia; después contexto comercial, No Conformidades y precisión con una cola sobre la misma conexión. La cola serializa `Client.query` (`apps/api/src/cola-consultas.js:1-23`), así que el `Promise.all` de esas tres tareas no implica tres consultas SQL simultáneas en esa conexión.

```js
// apps/api/src/dominio/tablero-produccion.js:72-143,187-211; control resumido.
const unidades=await leerUnidades(c,config,{query:{dias_entregadas:30}},auth,{detalleEntregadas});
const estructura=await leerEstructura(c,config,{query:{}},auth);
const historial=await leerHistorial(c,config,{query:{dias:30}},auth);
const lecturas=crearColaConsultas(c);
const [ordenes,ncs,bi]=await Promise.all([
  /* si hay permiso comercial: */ contextoComercial(lecturas,config,unidades),
  /* si hay permiso de Producción/Calidad: */ leerNoConformidades(lecturas,config,{query:{}},auth,true),
  precision()
]);
// crearLecturaTablero, tras validación o lectura de fuentes:
return construirPreparado(raw.preparacion,config,false,t.ahora,trace);
// construirPreparado:
const model=motor.buildFlowModel(preparado.entrada);
model.eficienciaSerie=motor.flowEfficiencyTrend(model.units);
model.sla.buckets=[/* cinco rangos */].map(test=>model.sla.live.filter(u=>test(u.bufferH)).length);
```

`apps/api/src/modulos/produccion.js:103-145,163-204,251-279` ensambla la consulta de UP elegibles. Su predicado real (`apps/api/src/dominio/unidades-elegibles.js:3-8`) conserva flujo/listas y entregadas en 30 días. La plantilla `LISTA_UNIDADES_SQL` materializa `elegibles`, agrega eventos, conteos de ruta, retrabajos, NC, adjuntos y estado de materiales; une las filas enriquecidas y ordena por número de UP. `leerUnidades` añade otra consulta para trabajos **pendientes sin UP** y otra para producción procesada hoy. Su resultado `items` está completo antes del filtro del POST. Ejemplo de la plantilla real:

```sql
-- apps/api/src/modulos/produccion.js:103-145; piezas de LISTA_UNIDADES_SQL.
WITH elegibles AS MATERIALIZED (
  SELECT pu.id FROM production_units pu
  WHERE pu.laboratory_id=$1 AND (pu.status IN ('en_flujo','lista')
    OR (pu.status='entregada' AND pu.delivered_at>transaction_timestamp()-make_interval(days=>$2)))
),
eventos_medidos AS (
  SELECT e.unit_id,e.seq,e.type,e.at,
    max(e.seq) FILTER (WHERE e.type='entrada') OVER prev AS entrada,
    max(e.seq) FILTER (WHERE e.type='inicio') OVER prev AS inicio
  FROM production_unit_events e
  WHERE e.laboratory_id=$1 AND e.unit_id=ANY(ARRAY(SELECT id FROM elegibles))
    AND e.type IN ('entrada','inicio','salida')
  WINDOW prev AS (PARTITION BY e.unit_id ORDER BY e.seq ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING)
),
unidades AS MATERIALIZED (/* UNIDADES_SQL enriquecido, filtrado por el mismo predicado */)
SELECT u.*,json_build_object('visits',coalesce(md.visits,0),
  'visits_started',coalesce(md.visits_started,0),
  'process_seconds',coalesce(md.process_seconds,'0'),
  'cycle_seconds',u.__cycle_seconds) AS flow_measure
FROM unidades u LEFT JOIN mediciones md ON md.unit_id=u.unit_id
ORDER BY u.__unit_number;
```

Este bloque es un **extracto**, no una sentencia ejecutable: los CTE `mediciones`, `nodos`, `retrabajos`, `no_conformidades`, `evidencias` y `materiales` están en `produccion.js:103-145`, y `UNIDADES_SQL` en `produccion.js:43-85`. `listaUnidadesCanonica` comprueba si la proyección material D20 está válida; elige `LISTA_UNIDADES_D20_SQL` o `LISTA_UNIDADES_SQL`, fuerza plan genérico **solo para esa sentencia** y retira las dos columnas internas tras recibir todas las filas (`produccion.js:180-205`). El diagnóstico de una petición caliente de abajo **no ejecutó** esa sentencia; una medición histórica aislada de la fuente por conjunto obtuvo 9 061 UP en 537 ms (`docs/ERP-ESCALA-IMPLEMENTACION.md:2069-2075`), bajo otras condiciones.

`shared/flujo/operacion.js:126-228` prepara rutas, carga futura, historial, parámetros, objetos de órdenes y `ordersById`. `shared/flujo/motor.js:113-365,397-421,528-584,857-884` transforma cada UP y trabajo pendiente, calcula métricas por estación, restricción, capacidad, KPI, SLA, Calidad, pronóstico y validación. El motor crea vectores derivados del conjunto completo:

```js
// shared/flujo/motor.js:857-883
const units=deriveProductionUnits(d);
const stations=computeStationMetrics(units);
const constraint=computeActiveConstraint(stations);
const capacity=computeCapacity(stations);
const kpis=computeExecutiveKpis(units,stations,capacity,d.periodo);
const sla=computeSla(units,stations);
const calidad=computeQualityMetrics(units);
const live=activeUnits(units);
const porCodigo=Object.fromEntries(units.filter(u=>u.uuid).map(u=>[u.uuid,u]));
const pronostico=computeForecast(units,stations,constraint,calidad);
```

**Filtros y corte.** `coincideUnidad` aplica filtros sobre cada objeto ya transformado y `ordenarUnidades` copia/ordena globalmente antes de paginar (`apps/api/src/dominio/tablero-produccion.js:224-263`). `resumenTablero` retira del objeto público el vector de UP y otros vectores auxiliares, pero lo construye después del modelo completo (`apps/api/src/dominio/tablero-produccion.js:212-222`). `compactarCorteProduccion` crea una fila privada por ítem y diccionarios de nodos, columnas y valores (`apps/api/src/dominio/corte-produccion.js:3-29`). `compactarBloqueOrdenesAsync` serializa y comprime cada bloque de 50 con zlib nivel 1, uno a la vez (`apps/api/src/dominio/corte-ordenes.js:39-47`). No se guarda un vector de identificadores en el camino canónico; `read_query_vectors` pertenece al candidato proyectado.

```js
// apps/api/src/consultas-lectura.js:10-38,62-83,115-138; extractos del camino canónico.
await c.query('SELECT pg_advisory_xact_lock(hashtext($1),hashtext($2))',
  ['read_queries',`${config.labId}:${auth.user_id}:${resource}`]);
await c.query(`DELETE FROM read_queries WHERE laboratory_id=$1 AND id IN
  (SELECT id FROM read_queries WHERE laboratory_id=$1 AND expires_at<=clock_timestamp()
   ORDER BY expires_at LIMIT 100)`, [config.labId]);
await c.query(`DELETE FROM read_queries WHERE laboratory_id=$1 AND actor_id=$2 AND resource=$3 AND id IN
  (SELECT id FROM read_queries WHERE laboratory_id=$1 AND actor_id=$2 AND resource=$3
   ORDER BY created_at DESC,id OFFSET 2)`,[config.labId,auth.user_id,resource]);
await c.query(`INSERT INTO read_queries(laboratory_id,id,actor_id,resource,authorization_hash,filters,expires_at,summary)
  VALUES($1,$2,$3,$4,$5,$6,clock_timestamp()+interval '5 minutes',$7) RETURNING ...`,values);
await c.query(`INSERT INTO read_query_items(laboratory_id,query_id,position,payload)
  SELECT $1,$2,n,p FROM jsonb_array_elements($3::jsonb) WITH ORDINALITY AS x(p,n)`,
  [config.labId,id,JSON.stringify(payload)]);
// Página: SELECT posición y payload de solo los bloques necesarios; decodeChunk y cursor.
```

La consulta completa de validación de caché que domina la muestra está en **`version-cache.sql`**; procede de `apps/api/src/dominio/salud-cache.js:33-68`. `abrirConsulta` comprueba actor, laboratorio, recurso, expiración de cinco minutos, hash de autorización y cursor en cada GET (`consultas-lectura.js:74-96`). La tabla de bloques tiene FK `ON DELETE CASCADE` a la cabecera (`apps/api/migrations/082_consultas_lectura.sql:19-25`). El borrado de expirados es oportunista, limitado a 100 cabeceras por creación; una cuarta creación del mismo actor/recurso elimina la más antigua aunque aún no haya vencido. Sin nuevas creaciones, una fila expirada puede permanecer físicamente en DB, pero el GET la rechaza. No hay límite global de cabeceras entre todos los actores en este código.

**Cliente y carga.** `apps/web/src/lib/operacion.js:72-95` consulta `/produccion/resumen` al cargar y cada 60 s si la pestaña es visible; en paralelo puede consultar el resumen de Órdenes. `apps/web/src/components/produccion/ProduccionPage.jsx:198-201` llama a `useConsultaLista('/produccion/tablero', filtros)`; el hook espera 200 ms tras cambios de filtro, hace POST `/consultas`, GET de primera página y luego GET por cursor (`apps/web/src/lib/useConsultaLista.js:4-48`). Son **solicitudes distintas**: Resumen y POST llaman cada uno una vez a `calcularTablero`; un hit puede compartir la preparación SQL por clave, pero ambos reconstruyen su modelo con su reloj. No hay segunda llamada a `calcularTablero` dentro del POST ni dentro del GET Resumen. Dentro de un miss, las consultas de Unidades, Historial, Comercial y otras cubren hechos diferentes; no se observó una repetición del SELECT grande de UP en la **misma** petición muestreada. `guardarConsulta` hace una serialización JSON de los bloques, que es otro trabajo sobre el resultado, no una segunda consulta de negocio.

El generador local mixto llama esas rutas en `dev/erp/volumen/verificar-concurrencia.mjs:105-118,157-220,234-278`; Railway usa `dev/erp/volumen/verificar-railway.mjs:225-285`. Railway crea 20 sesiones sintéticas independientes (cuatro por perfil: administrador, coordinación, dirección, calidad y técnico). Autoriza por capacidad; cada actor recorre una ruta elegible por turno, ejecuta la página inmediatamente tras cada POST correcto y **espera 60 s después de la respuesta**. Los primeros turnos distribuyen rutas para garantizar primera lectura, luego el índice de actor y turno decide la siguiente. Los 20 bucles comienzan juntos y pueden superponerse, pero no garantizan 20 POST de Producción simultáneos en cada minuto. La escritura concurrente ocurre una vez al inicio: captura, lectura, corrección de prioridad, cancelación y verificación; 201/200/200 visible. Participan también Órdenes, Salud, Diferencias, Rentabilidad y Consumo; el RSS es de la API compartida. El arnés local mixto usa HTTP nativo, puede empezar la primera ronda con 20 cortes simultáneos y, en sostenida, avanza por rutas secuenciales por actor con la misma pausa tras responder. El diagnóstico `off20a` de este paquete es distinto: **solo** 20 POST de Producción en tres oleadas, sin escrituras durante las oleadas, tras un calentamiento.

Mezcla efectivamente registrada en los cinco minutos Railway (cada página se pide solo tras crear su corte):

| Ruta | Muestras | p95 HTTP |
| --- | ---: | ---: |
| `/api/v1/produccion/resumen` | 11 | 3 513 ms |
| `/api/v1/produccion/tablero/consultas` | 14 | 5 900 ms |
| `/api/v1/produccion/tablero` | 14 | 821 ms |
| `/api/v1/tablero/ordenes/consultas` | 18 | 3 781 ms |
| `/api/v1/tablero/ordenes` | 18 | 1 786 ms |
| `/api/v1/inteligencia/salud` | 13 | 6 064 ms |
| `/api/v1/inventario/diferencias` | 21 | 3 452 ms |
| `/api/v1/finanzas/rentabilidad/ordenes` | 8 | 1 238 ms |
| `/api/v1/inventario/consumo-up/lista/consultas` | 16 | 6 345 ms |
| `/api/v1/inventario/consumo-up/lista` | 16 | 401 ms |

## Costo observado, sin sumar percentiles

Aceptación Railway conservada: Resumen p95 **3 513 ms** (n=11), creación p95 **5 900 ms** (n=14), página p95 **821 ms** (n=14), RSS máximo de proceso **701 591 552 B** frente a **536 870 912 B**; 149 lecturas entre diez rutas, 20 sesiones, cero errores HTTP/de medición y escritura visible. El p95 nearest-rank con n=11/14 equivale al máximo de esas muestras; detecta una infracción de esa prueba, no estima una jornada. Railway no conservó una descomposición SQL/aplicación correlacionada de su petición de 5,9 s.

La traza correlacionada local siguiente corresponde **a una única petición canónica real**, rango p95 de `off20a` (60 POST, 20 concurrentes, tres oleadas), con respuesta 201 y 189 B. `P7_PHASE_TRACE` estaba apagado en esa captura. El arnés interceptó `Pool.connect`, `Client.query` y hooks HTTP mediante un ID de correlación sintético. SQL es duración de `Client.query` hasta recibir y decodificar resultado, **no tiempo exclusivo del motor PostgreSQL**. Los intervalos SQL y pool se unieron antes de calcular el residuo; las etapas de la tabla son disjuntas en esta petición.

| Etapa de esa petición | Llamadas | Filas/bloques devueltos | Tiempo de pared | Evidencia |
| --- | ---: | --- | ---: | --- |
| Espera de conexión | 2 adquisiciones | — | **0,015 ms** | `intervals` tipo `pool` |
| Autorización, transacciones, operación, reloj y otros SQL anteriores a caché | 25 sentencias | 0/1 por sentencia; sin UP fuente | **126,098 ms** | intervalos 1–26, excluyendo pool |
| Validación de versión/cobertura de caché (`WITH tablas AS`) | 1 SELECT | **1 fila**; plan aislado recorre 198 entradas de catálogo y 3 669 funciones | **513,758 ms** | intervalo 27; `version-cache.sql` |
| Guardar corte: advisory, 2 DELETE, cabecera y bloques | 5 sentencias | bloqueo 1; DELETE 0/0; cabecera 1; **100 bloques** | **240,780 ms** | intervalos 28–32 |
| Confirmar operación y transacción | 4 sentencias | 1/1/0/0 | **2,783 ms** | intervalos 33–36 |
| Fuera de SQL y pool, antes de serializar | No desglosado | Modelo/corte completos; cardinalidad exacta de ítems no registrada | **386,662 ms** | `pre_serialization - union(SQL,pool)` |
| Serialización HTTP y envío en servidor | 1 respuesta | 189 B | **0,039 ms** | hooks `preSerialization`, `onSend`, `onResponse` |
| Cliente menos servidor | — | — | **27,005 ms** | 1 297,140 − 1 270,135 |
| **Total HTTP cliente** | **1 POST** | **201** | **1 297,140 ms** | archivo de petición incluido |

El SELECT de UP **no aparece** en los 35 intervalos SQL de esta petición caliente: la preparación estaba en caché tras el calentamiento. El motor y los filtros/compresión siguen ejecutándose, pero los 386,662 ms fuera de DB también pueden contener espera del event loop, GC u otros trabajos no interceptados. No se puede asignar ese residuo íntegramente a `buildFlowModel`, ni separar bytes de cada estructura. El `INSERT` de cabecera tardó 112,303 ms y el de 100 bloques 106,696 ms dentro de los 240,780 ms; separar el INSERT del resto no lo vuelve gratuito.

El plan del SELECT de validación, ejecutado **aislado** en RR de solo lectura sobre el clon, registró planificación **2,991 ms**, ejecución **10,469 ms**, resultado **1 fila**, 1 960 bloques compartidos hit y 91 read. Entre sus nodos hay un `CTE Scan` de 198 filas y un `Seq Scan pg_proc` de 3 669 filas. El plan completo está adjunto. La diferencia entre **10,469 ms aislado** y **513,758 ms de `Client.query` bajo 20 POST** demuestra sensibilidad a las condiciones de ejecución; no identifica por sí sola si domina CPU del host, contención interna, transferencia/decodificación o retraso para reanudar el callback. No se dispone de `EXPLAIN` concurrente correlacionado para esa petición. Una traza local anterior de fuente de UP, bajo otra condición, registró 9 061 filas/537 ms; tampoco sustituye el tiempo HTTP mixto.

## Ciclo de vida y memoria

| Estructura | Creación y alcance | Liberación/límite | Bytes medidos |
| --- | --- | --- | --- |
| Filas SQL originales de UP y hechos auxiliares | `listaUnidadesCanonica` y `leerDatosTablero`; `rows`, `items`, `pending`, historial, contexto, NC. En un miss viven en la solicitud y se congelan en preparación. | La preparación entra en caché por proceso/configuración, hasta **4** entradas para `crearLecturaTablero`; hay otras cachés de Unidades, Estructura, Historial y contexto, cada una con sus propias entradas acotadas. Se invalidan por marcas, catálogo, reloj o evicción. GC tras perder referencias. | No hay bytes por entrada en esta traza. Snapshot histórico: cuatro entradas de la caché de Producción alcanzaban 118,4 MB, pero solo 10,4 MB quedaban inalcanzables al quitar esas referencias; es otra corrida, no RSS atribuible. |
| Modelo transformado y vectores derivados | `prepararOperacion`, `buildFlowModel`, `resumenTablero`; solicitud. `units`, `live`, SLA, estaciones, mapas por ID y arrays temporales. | `data=null` antes de comprimir/guardar intenta soltar la raíz; otras referencias viven hasta terminar el handler/GC. Resumen público descarta `units`, `atRisk`, `live`, `ncRegistros`, pero se calcularon previamente. | Sin heap retenido o pico por fase correlacionado en esta muestra. |
| Ítems filtrados, ordenados y compactados | `filter`, copias del sort, filas privadas y diccionarios de `compactarCorteProduccion`; solicitud. | `items=null`; cada franja compactada se llena con `null`; `compact=null` antes del INSERT. Compresión conserva temporalmente texto y buffer del bloque actual; `stored.encodedChunks` mantiene los bloques de **todo el corte** hasta `guardarConsulta` y el fin del handler. | 100 bloques insertados en la petición; bytes JS/JSON exactos no registrados. |
| JSON de persistencia y filas del corte | `JSON.stringify(payload)` en `guardarConsulta`; texto temporal en Node. `read_queries` guarda resumen, filtros, hash y expiración; `read_query_items` guarda payload JSONB por bloque en PostgreSQL. | Texto elegible para GC tras query. Bloques DB persisten hasta DELETE de cabecera: expirados se barren por lotes de 100 en creaciones; por actor/recurso se conservan máximo **3** tras insertar. FK elimina bloques en cascada. GET no reabre un corte expirado o con autorización cambiada. | `INSERT` devolvió 100 bloques; no se registraron bytes de texto temporal, heap retenido ni tamaño físico de esas filas. |
| Vector de identificadores versionados | **No se crea en el canónico.** `read_query_vectors` es del proyectado. | No aplica. | No aplica. |

RSS es del **proceso**, no la suma de objetos JS. En la fase local canónica de solo cortes, el pico fue **655 867 904 B** (`off20a`) y **635 731 968 B** (`off20b`); con 1 y 5 solicitudes concurrentes fue 248 823 808 y 398 327 808 B. La aceptación mixta Railway llegó a **701 591 552 B** e incluye los demás módulos y un proceso ya caliente. Un perfil mixto anterior observó ~393 MB de RSS antes del primer POST tras Resumen, desde ~53 MB al inicio (`docs/ERP-ESCALA-IMPLEMENTACION.md:1758-1765`); esa observación impide atribuir todo el RSS a la persistencia del corte. **Faltan** heap retenido por entrada y por corte, tamaños de `stored.encodedChunks`, texto JSON, buffers de compresión, memoria PostgreSQL por tabla/TOAST y una serie RSS/heap por fase correlacionada con el mismo POST Railway.

## Hallazgos y límite de decisión

En la **petición canónica local detallada**, los mayores bloques de tiempo observados, ordenados sin solapamiento, fueron: (1) validación SQL de versión **513,758 ms**; (2) **386,662 ms fuera de SQL/pool sin atribución interna** antes de serializar; (3) persistencia del corte **240,780 ms**, de los cuales 112,303 ms son cabecera y 106,696 ms bloques. Son rangos de **una petición**, no p95 sumados ni una clasificación del fallo Railway de 5,9 s. La fuente SQL masiva no se ejecutó en esta muestra caliente; su costo frío bajo la mezcla no queda ordenado frente a esos tres.

Sigue sin explicación interna el residuo de 386,662 ms, los 27,005 ms entre cliente y servidor y la distancia entre ejecución aislada del SELECT (10,469 ms) y su roundtrip concurrente (513,758 ms). Tampoco existe desglose correlacionado de la petición Railway lenta ni de Resumen en esa aceptación. Son **inferencias**, no mediciones: que el hit compartió la preparación por la ausencia del SELECT de UP y el código de caché; que `buildFlowModel` y compactación ocupan parte del residuo; que la superposición de solicitudes pudo afectar la validación SQL. No hay bytes retenidos que permitan asignar el pico RSS a una estructura específica.

**No existe evidencia suficiente para elegir una intervención específica** que cierre a la vez Resumen, creación de corte y RSS. Sí existe evidencia suficiente para descartar explicaciones simplistas: el cuello observado no es espera de pool ni serialización de 189 B en esta petición; el corte caliente aún reconstruye el modelo; el INSERT tiene costo medible; y el RSS global no es atribuible solo a Producción. Este paquete termina en ese límite y no propone una nueva arquitectura.
