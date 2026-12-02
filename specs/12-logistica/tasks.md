---
status: migrated
fecha: 2026-11-27
estado_lectura: "Completada 2026-11-27: lectura completa y contraste con 11-27"
fuente: commit b52b470 (rama dev), ingeniería inversa de production-board-v2
modulo: 12-logistica (tareas: hecho y huecos)
---

# Tareas migradas: Logística

Completada 2026-11-27: lectura completa y contraste con 11-27.

`[x]` hecho en el código; `[ ]` hueco o pendiente de decisión. No se agregan reglas.

## Hecho
- [x] Recolecciones: programar, editar, estados (incluida programada → recibida), vincular a órdenes (LOG-FR-001 a 005).
- [x] Envíos, bultos con receta y sello, descarte y reapertura; etiqueta del bulto con colores de día y zona (LOG-FR-010 a 017).
- [x] Almacén de salida: celdas y ubicación (LOG-FR-020, 021).
- [x] Rutas de reparto con mensajero propio, capacidad, publicación, cierre y manifiesto CSV (LOG-FR-030 a 034).
- [x] Candado HR-1 de material del dentista, con corrección (LOG-FR-040 a 044).
- [x] Carga, entrega con acuse y evidencia (solo imagen), devolución, incidencias, vista del mensajero sin offline ni GPS (LOG-FR-050 a 057).
- [x] Cadena de custodia append-only, 13 tipos de evento (LOG-FR-060).
- [x] Caja de efectivo con segregación de funciones, conciliación y anticipos del 10 % (LOG-FR-070 a 075).
- [x] Alertas (11 tipos, 5 notificables), 5 ajustes y 18 lecturas (LOG-FR-080 a 083).
- [x] Comportamiento web: pestañas por permiso, «Evaluar y avisar», manejo de `REVISION_CAMBIO`, BI y resumen lateral (LOG-FR-090 a 094).

## Huecos
- [ ] Doble registro del efectivo (mensajero con folio y asistente de dirección; aviso a los dos directores). «Por construir», `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md:157` (diferencia D-1).
- [x] Aviso a las 48 horas sin sábados ni domingos (LOG-07, `docs/PREGUNTAS-LABORATORIO.md:293`; diferencia D-2), construido sobre «Resguardo» (DV-1201-07) con el calendario vigente del laboratorio; sin calendario queda en espera.
- [x] Devolución: todo paquete devuelto va siempre a Calidad (LOG-04, DV-1130-07, docs/DECISIONES-DISCREPANCIAS-SPEC.md). **Construido (LOG-04, DV-1130-07, migración 238):** cada bulto devuelto abre su pendiente en `logistics_return_reviews` en la misma transacción, sin opción de omitirlo; Calidad lo revisa con resultado (liberar o retener) y nota (`POST /calidad/devoluciones/:id/revision`, `calidad.gestionar`; lista en `GET /calidad/devoluciones` y en la pestaña «No conformidades» de Producción).
- [x] Bloqueo del devuelto y resultado de la revisión (DV-1201-01): **Decidido por David el 2026-12-01, DV-1201-01 (docs/DECISIONES-DISCREPANCIAS-SPEC.md): el envío devuelto queda bloqueado (no se asigna a ruta ni se carga; 409 `DEVOLUCION_EN_REVISION`) hasta que Calidad lo revise con resultado `liberar` (vuelve a salir) o `retener` (sigue bloqueado, 409 `DEVOLUCION_RETENIDA`, visible como retenido; la no conformidad se abre aparte, a mano). Construido.** Propuesta de la sesión del 2026-12-01, comunicada a David y pendiente de su confirmación: un retenido solo lo libera Calidad (`POST /calidad/devoluciones/:id/liberacion`, `calidad.gestionar`, una vez y con nota; Logística recibe 403); mientras esté pendiente o retenido tampoco se cancela el envío ni se reabre, mueve, retira o descarta el bulto (409 con el mismo código).
- [x] Devolución: estado «Resguardo» (causa, intentos, tiempo; LOG-03, D-3), construido (migración 241: `logistics_shipments.status='resguardo'`, `return_attempts`, `resguardo_reason`, `resguardo_since`). **Decidido por David el 2026-12-01, DV-1201-07.** Convive con la revisión de Calidad (migración 238); el envío en resguardo se asigna, se carga, se edita o se cancela como uno abierto.
- [x] Rol «Mensajero» (LOG-03), construido (migración 240, permiso `logistica.mensajero`, rol de fábrica «Mensajero»). **Decidido por David: DV-1130-06 (2026-11-30, cuenta propia con rol «Mensajero» limitado a sus rutas) y P-3 / DV-1201-03 (2026-12-01, docs/DECISIONES-DISCREPANCIAS-SPEC.md): ruta propia, evidencia de entrega y registro del cobro, que queda pendiente hasta que Caja lo recibe.** El servidor limita todo a las rutas del personal ligado a su cuenta (`staff_members.user_id`; lo ajeno responde 404) y el rol no abre ningún otro módulo. «Resguardo» (causa, intentos, tiempo) quedó construido (DV-1201-07, 2026-12-01). Caja ve el saldo esperado de la orden y su diferencia con el monto del mensajero, solo informativo (DV-1201-06, 2026-12-01).
- [ ] Corrección de un envío en ruta (LOG-01, Decide David, `docs/PREGUNTAS-LABORATORIO.md:290`).
- [x] Rol y permisos del usuario mensajero (N4; ACC-01 y C-7 del 11-27 no lo nombran): rol «Mensajero» en `API/roles-propuestos.js`, resuelto por P-3 (LOG-03).
- [ ] Valores de fábrica confirmados de `logistica.*` (LOG-09 a LOG-14 de `ERP-DECISIONES-PENDIENTES.md`).
- [ ] Faltante de caja (LOG-05 del repo), impresión de etiquetas (LOG-08) y LOG-16: abiertos en `ERP-DECISIONES-PENDIENTES.md`.
- [ ] Comentario de `Alertas.jsx:33-35` («no hay planificador automático»; no se comprobó que se muestre al usuario) contradice la tarea registrada en `API/modulos/logistica.js:35` (D-5).
- [ ] Tabla `commands` con nombres de paquetería y recogida (`definirMetodoEnvio`, `salidaPaqueteria`, `entregarEnvioExterno`) sin ruta de API: confirmar si son restos de la migración 201 (HR-3).

## Contraste con 11-27 (fuente aún no en dev)
- Sin respuesta nueva sobre LOG-01, LOG-04, LOG-07 ni el doble registro del efectivo; sin fila de Logística en `ERP-CARGA-LABORATORIO.md`. Detalle y citas en `spec.md` §9.1. **Decidido por David el 2026-11-30, DV-1130-07 (docs/DECISIONES-DISCREPANCIAS-SPEC.md): todo paquete devuelto va siempre a Calidad para su revisión, por construir.** **Decidido por David el 2026-11-30, DV-1130-06 (docs/DECISIONES-DISCREPANCIAS-SPEC.md): cada mensajero tiene cuenta propia con un rol «Mensajero» limitado a sus rutas, construido en LOG-03.** «Resguardo» (causa, intentos, tiempo) sigue pendiente de David, P-3 (permisos del mensajero: ruta, evidencia, cobro) la contestó David el 2026-12-01 y el rol Mensajero quedó construido (LOG-03, DV-1201-03).

## Límites de lectura
- No existe en dev nada de Logística sin leer. No se ejecutó ninguna prueba.
- La ruta automática PRO-57 y `modulos/rutas.js` son de Producción y quedan fuera.

## Dudas abiertas
Las de `spec.md` §10 y las preguntas propuestas de §11; ninguna se escribió en `docs/PREGUNTAS-LABORATORIO.md`.

## Pendientes de construir (trazabilidad 2026-11-28)

- [x] PEND-12-001: aviso de resguardo de más de 48 horas sin sábados ni domingos (LOG-07), construido sobre el estado «Resguardo» (DV-1201-07): alerta `logistica.resguardo_48h` en `lecturas.js`, cálculo en `horas-habiles.js` (zona del laboratorio, umbral fijo de 48 horas, solo días hábiles del calendario vigente del laboratorio, el mismo de Captura: días laborables, no laborables y abiertos extraordinarios; sin calendario vigente el aviso queda en espera, como los demás plazos que dependen del calendario), una vez por día y envío, a quien tiene `logistica.operar` (el código previo no definía destinatario; elegido por la sesión, pendiente de confirmar por David). Lo ve en las lecturas solo quien tiene `logistica.operar`.
- [ ] PEND-12-002: Construir el doble registro del efectivo del mensajero y el aviso a los dos directores si no coinciden (N4/N5) (Doble registro del efectivo del mensajero (N4/N5); requiere autorización de David; no se construye sin ella)
