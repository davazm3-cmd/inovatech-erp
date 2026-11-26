# Salud y memoria en la traza mixta existente

> **Nota (2026-11-26):** las cifras de memoria de este documento (512 MiB, 1,25 GiB, `VmHWM` como puerta) son
> históricas. Desde el 2026-11-18 no hay tope de memoria ni de CPU: la memoria se mide e informa, no reprueba (David;
> D-A3 en [ERP-DECISIONES-PENDIENTES.md](../../../docs/ERP-DECISIONES-PENDIENTES.md)).

Lectura del 13 de octubre de 2026, sin carga nueva ni cambio de producto.
Fuente: `/private/tmp/inovatech-p7-invchecks-20261012.json.api.log` y
`/private/tmp/inovatech-p7-memoria-arranque-20261012.json.api-memoria.json`.

El registro local contiene 24 GET Salud instrumentados: seis misses y 18
hits. Tres misses fríos simultáneos tardaron 2.190–2.353 ms; Inventario fue
1.364–1.365 ms y Coberturas 309–393 ms. El miss tras escritura tardó 2.937
ms: Coberturas 1.318 ms e Inventario 802 ms. Su intervalo solapó tres
cortes de Producción durante aproximadamente 1,9 s y cinco Resúmenes durante
1,08–1,31 s. Las fases son relojes del cliente, no CPU SQL exclusiva; el
solapamiento impide atribuir causalmente todo el retraso a un productor.

`coberturasSalud` recorre once medidas en serie: siete consultas de conteo
directo, tres derivadas de `salidasSalud` y una de Equipos. Después determina
el estado frente al umbral con otra consulta por cobertura medida. La traza
mide el bloque completo, no cada medida. No justifica optimizar una consulta
específica antes de perfilarla bajo la carga mixta.

El proceso empezó en unos 53 MB RSS y ya estaba cerca de 393 MB antes del
primer POST de corte, tras Resumen. Durante el primer corte de Producción
pasó de 393.117.696 a 567.885.824 bytes entre la reserva y
`guardarConsulta`, aproximadamente 175 MB. Luego superó 600 MB. Son muestras
con veinte solicitudes concurrentes, no bytes retenidos por ese corte.
El heap snapshot previo sólo deja unos 10,4 MB marginalmente inalcanzables
al retirar cuatro referencias de caché de Producción, aunque su grafo alcance
118,4 MB. No respalda reducir el LRU para cerrar 512 MiB.

La medición decisiva es A/B/A sobre el mismo clon y la misma carga mixta
cuando los productores versionados eviten reconstruir el año, con p95 Salud
por fase y RSS, heap y memoria externa muestreados en el tiempo. Si Salud
sigue sobre 2 s, perfilar las consultas individuales de Coberturas y la
auditoría. Cualquier proyección futura debe cubrir todas sus fuentes y
volver al cálculo canónico ante marca no cubierta, reinicio o huella inválida:
una inconsistencia confirmada aparece en el siguiente GET.
