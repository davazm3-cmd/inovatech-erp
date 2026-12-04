---
status: migrated
fecha: 2026-11-27
fuente: commit 341697f (rama dev), ingeniería inversa de production-board-v2
modulo: 13-ordenes (ciclo de vida de la orden después de capturarla)
---

# Órdenes — tareas migradas

Completada 2026-11-27: lectura completa y contraste con 11-27 (PR #253 en dev, PR #255 sin fusionar).

## Hecho
- [x] Lista, consultas por cursor, resumen, opciones, ficha, actividad y rutas del tablero.
- [x] Corte compartido de lectura (P7), refrescador y separación de economía.
- [x] Revisión, aprobación y regreso a revisión con candados de Captura (`REVISION_EN_CAPTURA`, `ACCION_EN_CAPTURA`).
- [x] Corrección y reenvío de una orden devuelta (`PATCH /api/v1/orders/:id`).
- [x] Cancelación con D27/D28 y marca de Terminada (072); cancelación por trabajo respeta V-348 (verificado).
- [x] Entrega directa con candado de Logística y HR-1.
- [x] Cambio de datos, de fechas y de cabecera administrativa.
- [x] Notas internas con categorías, tipos, prioridades y estados; cerradas en orden entregada o cancelada.
- [x] Aviso de órdenes sin avance (tarea apagada de fábrica).
- [x] Exportación CSV e impresión del listado con permisos.
- [x] Días de atraso y por aceptar, con ajuste `ordenes.alertas`.

## Huecos
- [x] INV-12 (d): el aviso de orden sin avance cuenta días hábiles con el calendario del laboratorio (`reservas.js`, `diasSinAvance`; 2026-12-03). `dias_sin_avance` sigue sin valor de fábrica: el 1 del laboratorio va por el plan de carga.
- [ ] `CAMBIO_PRODUCTIVO_PENDIENTE` (P7, DEC-2) sin construir.
- [ ] Resto de «segmento» en `AccionesOrden.jsx:233` tras PR #256.
- [ ] Sin prueba directa: actividad, cancelar trabajo en orden Terminada, descancelar desde el tablero, columnas.
- [ ] Regla de pago del retrabajo (C7, C8) abierta; no vive en Órdenes.
- [ ] Notas internas con técnicos y Calidad: depende de ACC-01/C-7 (11-27, fuente aún no en dev).
- [ ] Datos obligatorios para aprobar por producto (PRO-20).

## Dudas abiertas (proponer fila; no escritas en `docs/PREGUNTAS-LABORATORIO.md`)
- [ ] P-1: días hábiles y valor de fábrica del aviso sin avance.
- [ ] P-2: qué cambios de cabecera exigen rehacer trabajo.
- [ ] P-3: historial por omisión de la lista (hoy 60 en pantalla, 30 en una consulta directa).
- [ ] P-4: quién escribe notas internas con ACC-01.
- [ ] P-5: datos obligatorios por producto para aprobar.

## Hallazgo nuevo
- [ ] Tope de motivo de cancelación: 1000 en la base (`M/048`), 500 en la API (R-220). Sin decisión pendiente; documentado en spec §10.

## Cerradas en esta pasada
- [x] V-348 cancelación por trabajo: coincide.
- [x] 30 frente a 60 días: 60 en pantalla y consulta; 30 solo en el GET directo; «por decidir» sin ventana.

## Límites de lectura
- [x] Migraciones 001, 022, 039, 048, 100, 107 y 109 leídas completas en sus partes de órdenes; cuerpos completos de las pruebas de API, las unitarias y los seis `.e2e.mjs`. No se ejecutó ninguna prueba.
- [x] Pruebas unitarias y `.e2e.mjs` leídas completas; hallazgos en spec ORD-FR-055 a 066.
- Fuera de alcance por ser de otros módulos: `material-correcciones` (Inventarios), `destajo-correcciones`, `correccion-capturas`, `correccion-oc-consumos`, `logistica-material-correccion`.
- No existe en dev: módulo de Órdenes separado, plazo de cancelación por tiempo, aviso de 1 día hábil, texto de `CAMBIO_PRODUCTIVO_PENDIENTE`, y las fuentes del 11-27 (ramas sin fusionar).

## Pendientes de construir (trazabilidad 2026-11-28)
- [x] PEND-13-001: el aviso de orden aprobada sin avance cuenta días hábiles con el calendario de Captura (INV-12 d, D-1, DISC-1; David autorizó construirlo el 2026-12-03). El calendario lunes a viernes viene de fábrica y el laboratorio agrega sus feriados en Configuración (regla en `docs/DECISIONES-DISCREPANCIAS-SPEC.md`, 2026-12-03).
