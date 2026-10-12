# Primer corte de Producción con cachés de proceso frías

Este diagnóstico invierte sólo el orden de la primera ronda: para cada actor con permiso, la primera lectura de negocio es `POST /api/v1/produccion/tablero/consultas`, antes del resumen. Conserva los recursos, perfiles, permisos, presupuestos y comprobaciones del arnés. El argumento exige `--primera-fria`: los permisos se obtienen de `/api/v1/session`, sin sondear previamente los recursos de negocio. Las rondas posteriores conservan el orden habitual.

## Preparación y comando

Usar Node 22, un checkout limpio del SHA que se evalúa y sus dependencias instaladas con `npm ci --ignore-scripts --no-audit --no-fund`. Registrar el HEAD y los hashes de producto que produce el driver. Para comparar resumen primero frente a corte primero, usar exactamente el mismo SHA y configuración, clones aislados distintos y un nuevo proceso API por corrida. No reutilizar el proceso ni una primera lectura de una corrida anterior. Leer los scripts antes de ejecutar y coordinar la ventana para evitar otras suites o diagnósticos locales.

Desde `production-board-v2`, con la instancia sintética exclusiva disponible:

```sh
PATH=/Users/dav/.nvm/versions/node/v22.23.3/bin:$PATH \
ERP_COMPOSE_PROJECT=inovatech-escala-20261009 \
ERP_DB_PORT=55465 ERP_OIDC_PORT=58092 \
node dev/erp/entorno-prueba.mjs --caso corte_frio --sin-servidores -- \
node dev/erp/volumen/clonar-evidencia.mjs innovatech_erp_local_test_p5_anual_compacto \
  dev/erp/volumen/verificar-concurrencia.mjs \
  --resultado /private/tmp/inovatech-corte-frio.json \
  --modo mixto --rondas 1 --segundos 0 \
  --primera-fria --primero-corte-produccion --preparar-cola
```

La fuente histórica marcada permanece intacta. El clon aplica las migraciones del SHA, alinea secuencias y actualiza estadísticas. `--preparar-cola` drena los eventos de la copia antes de iniciar la API: acredita preparación para este diagnóstico, no el tiempo habitual de recuperación de la cola. No usar `--escrituras`, profiler ni diagnóstico del event loop para la medición de latencia. El servidor API conserva su calentamiento de conexiones y despachador/planificador normales.

## Lectura de resultados y límites

El informe identifica `primera_ronda.primero_corte_produccion=true` y `negocio_precalentado=false`, guarda las muestras por perfil, p95/máximo/errores por recurso y RSS/recursos de la API y PostgreSQL. Conservar el JSON, log API y log del arnés fuera de Git; anotar el exit code, SHA, cuota CPU/memoria, errores de medición, guardas y eliminación del clon. Un exit code 1 por presupuesto incumplido sigue siendo evidencia diagnóstica válida y debe reportarse como tal.

“Frío” significa cachés en un **proceso API nuevo**, sin lectura previa del resumen o corte por esos actores. No significa buffers de PostgreSQL, caché del sistema operativo ni disco fríos: la clonación, migraciones, reconstrucciones y `ANALYZE` ya accedieron a datos. No vaciar esas cachés ni cambiar el clúster para simular otra infraestructura.

Los veinte actores comparten el proceso y sus productores: se mide una primera ola concurrente, no veinte cachés independientes. El orden está garantizado por actor autorizado; actores sin permiso de corte conservan sus recursos permitidos y pueden empezar otro recurso a la vez. El array de muestras refleja finalización, por lo que su orden no prueba por sí solo el orden global de llegada. No atribuir a cada petición una ejecución independiente del productor frío. El resultado de una sola ronda no acredita carga sostenida, lectura tras corrección/cancelación, AWS ni cumplimiento general del SLA. La validación sostenida conserva el protocolo y casos adicionales del plan.
