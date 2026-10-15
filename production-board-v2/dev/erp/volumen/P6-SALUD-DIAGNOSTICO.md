# Diagnóstico de Salud para P6

2026-10-13. Revisión de código y trazas ya existentes, sin ejecutar una nueva
carga ni cambiar el producto. Conserva el contrato: una inconsistencia
confirmada debe aparecer en el siguiente GET.

La ruta calcula `saludDato` en una transacción `REPEATABLE READ` y comparte
resultados por versión de `health_changes` solo cuando la cobertura y las
instantáneas lo permiten. La auditoría de Inventarios evalúa todos los
errores y solo los avisos presentados; cada comprobación hace primero el
conteo exacto y pide cinco ejemplos solo si hay diferencias. El resultado se
integra con salidas, coberturas, conflictos, brechas y fuentes. Servir el
resultado anterior después de una marca confirmada violaría la frescura
exigida.

El perfil aislado del 12 de octubre midió la auditoría de Inventarios en
1 365 ms fría y 802 ms tras escritura, repartida en dos conexiones. Los
mayores tiempos fríos fueron `CARGOS_MATERIAL` 589 ms,
`CUSTODIA_BITACORA` 298 ms, `RESERVA_ATENDIDA` 292 ms y
`SALDO_CRONOLOGICO` 223 ms. Ninguna consulta aislada alcanzó 500 ms en la
segunda oleada. Son tiempos de una corrida local, no p95 HTTP. La última
aceptación de Railway registró Salud en 6 064 ms p95 frente a 2 000 ms bajo
carga mixta, por lo que acelerar un solo SQL local no acredita cerrar P6.

Se habían ensayado dos intervenciones con paridad o controles parciales:
reutilizar 25 conteos de Salud mejoró la fase tras escritura, pero dejó frío
fuera del presupuesto y empeoró Corte; solapar auditoría con las otras fases
tuvo 1 429/1 148/1 070 ms en control frente a 1 387/2 001/1 343 ms en
candidato en seis evaluaciones, sin mejora reproducible. El ensayo de
compartir dos conteos de cargos redujo solo unos 20 ms contra el segundo
control. Se retiraron esos candidatos. La selección top cinco de ciertos
hallazgos no tiene `ORDER BY`, por lo que la paridad de ejemplos debe
compararse con un oráculo semántico o estabilizarse en ambos lectores antes
de atribuir diferencias.

La siguiente intervención estructural sería mantener hechos de auditoría
por clave afectada dentro de la transacción de negocio y validar los
invariantes exactos desde ellos. Requiere cobertura de todas las fuentes de
las 34 comprobaciones, correcciones y TRUNCATE, además de casos de pérdida
de trigger, reinicio, RR antigua y commits inversos. El ensayo de 25 conteos
mostró que esa complejidad no se justifica sin una reducción reproducible del
trabajo y p95 de la ruta mixta. La vía segura por ahora es lector canónico
ante cualquier marca o cobertura inválida. No se propone parche local,
frescura diferida ni proyección incompleta.

Estado: **NO GO** para declarar Salud <2 s p95; no hay código ni migración que
activar. Para cambiar el estado se necesita una hipótesis de costo global
medida en el mismo escenario mixto, prototipo con paridad exacta tras
escritura y A/B/A con el presupuesto HTTP completo, RSS y coste de escritura.
