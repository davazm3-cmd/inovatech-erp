# Reutilización de filas sin importe en `leerUnidades`

> **Nota (2026-11-26):** las cifras de memoria de este documento (512 MiB, 1,25 GiB, `VmHWM` como puerta) son
> históricas. Desde el 2026-11-18 no hay tope de memoria ni de CPU: la memoria se mide e informa, no reprueba (David;
> D-A3 en [ERP-DECISIONES-PENDIENTES.md](ERP-DECISIONES-PENDIENTES.md)).

Fecha: 2026-10-13 (America/Mexico_City). Estado: corrección funcional comprobada; reducción de CPU propia demostrada; mejora HTTP y aceptación de producción no demostradas. No hubo despliegue.

## Alcance y código

Worktree `/private/tmp/inovatech-p7-railway`, rama `feat/p7-railway-20261012`, HEAD `a99dd4b89d43dc5bbc116865cd8fbbf826631926`. El árbol tenía cambios ajenos antes de este trabajo. `produccion-before.js` conserva exactamente el archivo previo; `produccion-after.js` es el candidato y coincide por SHA-256 con el archivo actual. `cambio-produccion.patch` aísla exclusivamente este sprint del diff previo. `cambio-prueba.patch` contiene la prueba añadida.

`listaUnidades` produce `{rows,...}` con `congelarLectura`, que congela el árbol JSON antes de ponerlo en `crearCacheLectura`. Esta última entrega la misma referencia cuando la raíz está reconocida como inmutable; sus rutas de fallback también invocan el productor congelado. La consulta de UP devuelve valores escalares y JSON ordinario. La prueba integrada comprobó que el arreglo, cada fila y un `flow_measure` anidado están congelados. `prepararOperacion`, `contextoComercial` y `deriveProductionUnits` leen esas filas y construyen arreglos/objetos nuevos; no escriben sobre ellas. El endpoint HTTP las serializa. La autorización económica permanece en `leerUnidades` y se evalúa en cada llamada.

El cambio añade `sinImportesUnidades(rows)`: si el arreglo está congelado, construye una sola vez una proyección sin `amount_share`, congela sus filas superiores y el arreglo, y la guarda en `WeakMap` con el **arreglo fuente como clave**. Los objetos anidados ya son inmutables en la fuente. Una colección no congelada usa la copia anterior por petición y no entra en la reutilización. La clave no incorpora usuario, rol, reloj ni TTL. `now`, `pending`, `today` y `processed_today` se siguen calculando por petición. No se cambió SQL, VERSION_SQL, límites de caché, contrato ni rutas experimentales.

## Comparación A/B/A

Cada corrida clonó la misma base sintética `innovatech_erp_local_test_p5_anual_compacto` en una base desechable distinta; aplicó las migraciones vigentes, alineó secuencias y ejecutó `ANALYZE` solo en el clon. El arnés ejecutó una ronda inicial con 20 sesiones distintas y después 300 s mixtos: cada actor recorre rutas autorizadas en secuencia y espera 60 s tras cada solicitud. Hubo una captura, corrección y cancelación visible al inicio de cada ventana sostenida. Incluye Producción, Órdenes, Salud, Inventario, Consumo y Finanzas. Se usó `--perfil-cpu` en las tres corridas, con su mismo posible sobrecosto. Las rutas experimentales no se activaron. Node v22.23.3, PostgreSQL 18.6, pool API máximo 20, contenedor PostgreSQL limitado a 2 vCPU y 3 GiB; host Mac con 10 CPU lógicas y 16 GiB. El cacheado del host y la competencia de otros procesos no quedaron fijados; las corridas fueron secuenciales.

| Métrica | A1 anterior | B candidato | A2 anterior |
|---|---:|---:|---:|
| CPU propia muestreada de la función de copia, primeros 7 s (muestras ≈ ms) | 313 | 54 | 351 |
| CPU propia muestreada de la función de copia, corrida completa (muestras ≈ ms) | 844 | 54 | 896 |
| Primer corte Producción p95, 20 solicitudes, ms | 4.556 | 4.446 | 8.431 |
| Primer Resumen p95, 20 solicitudes, ms | 1.879 | 1.749 | 905 |
| Corte Producción sostenido p95, 17 solicitudes, ms | 2.602 | 5.409 | 2.641 |
| Resumen sostenido p95, 17 solicitudes, ms | 2.395 | 4.765 | 1.903 |
| Primera creación de corte iniciada después de terminar la escritura, ms | 157 | 5.409 | 2.641 |
| Errores HTTP en las muestras sostenidas | 0 | 0 | 0 |
| Escritura capturada, corregida, cancelada y visible | sí | sí | sí |
| RSS máximo API, bytes | 615.972.864 | 576.798.720 | 726.171.648 |

El perfil muestra una reducción reproducible del trabajo de copia: 54 muestras frente a 844 y 896 (aproximadamente 94 % menos). Son muestras propias de V8 a ~1 ms, **no** tiempo HTTP ni CPU del proceso entero. El valor de B se concentra en la primera construcción; las lecturas posteriores de la misma fuente no repiten el `map`. La prueba de identidad demuestra el mismo hecho sin depender del muestreo.

El p95 HTTP no demuestra mejora. A2, con código anterior, difirió mucho de A1 incluso en el primer corte; B fue peor en la ventana sostenida y también variaron rutas ajenas a Producción. No se puede atribuir la diferencia de HTTP o RSS global a esta función con estos datos. La primera solicitud de corte tras la escritura pudo encontrar otras rutas ya calientes; no equivale necesariamente al primer lector de la nueva fuente. Los p95 sostenidos tienen 17 muestras por ruta y no estiman una jornada.

## Verificación funcional

- Nueva prueba integrada sobre PostgreSQL real: fuente y subárbol congelados; mismas filas, orden y campos que el `map` anterior; ausencia de `amount_share` sin permiso; importe intacto con permiso; alternancia de autorización en la misma instantánea; mutación de arreglo, fila y objeto anidado rechazada; otra fuente crea otra proyección; la misma fuente devuelve exactamente el mismo arreglo. **1/1 aprobada** en la primera ejecución y **1/1** tras añadir la aserción anidada.
- Prueba existente de diez perfiles con redacciones, reloj y cartera: **1/1 aprobada**.
- `lecturas.test.js`, incluidas respuestas HTTP de unidades con y sin economía: **9/9 aprobadas**.
- `congelar-lectura.test.mjs`: **4/4 aprobadas**.
- `node --check` en módulo y prueba, y `git diff --check`: aprobados. No se ejecutaron suites completas de web/API/DB ni aceptación Railway; no resuelven un riesgo adicional de este cambio local.

## Reproducción y archivos

En el worktree, el script `run-control-a2.zsh` repite A y restaura B mediante `trap`; `run-tests.zsh` y `run-targeted.zsh` contienen los comandos de prueba. Para A1/B se usó el mismo comando de `entorno-prueba.mjs` + `clonar-evidencia.mjs` + `verificar-concurrencia.mjs`, cambiando solo `--caso` (`amountless_before`/`amountless_after`) y `--resultado` (`before.json`/`after.json`). Parámetros exactos: `--modo mixto --rondas 1 --segundos 300 --pausa-ms 60000 --intervalo-escritura-ms 360000 --primera-fria --primero-corte-produccion --escrituras --perfil-cpu`. Variables: `ERP_COMPOSE_PROJECT=inovatech-escala-20261009`, `ERP_DB_PORT=55465`, `ERP_OIDC_PORT=58092`. Los tres JSON, perfiles `.cpuprofile`, `analyze-profile.mjs`, fuentes anteriores/posteriores y parches están juntos en este directorio. Los JSON son informes del arnés con datos sintéticos; no contienen credenciales de sesión.

## Decisión y límites

Se conserva esta única corrección porque las garantías funcionales pasaron y el trabajo específico que motivó el cambio bajó de forma repetible. No hay evidencia para declarar mejora HTTP general, reducción atribuible de RSS ni cumplimiento del límite de 2.000 ms para el corte. Los tres primeros cortes incumplieron; las tres ventanas sostenidas del corte incumplieron. B también superó 512 MiB RSS (536.870.912 B). La aceptación de producción en Railway permanece pendiente. No se hicieron cambios de infraestructura ni despliegue.
