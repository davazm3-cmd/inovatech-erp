---
status: migrated
fecha: 2026-11-27
fuente: commit 341697f (rama dev)
modulo: 14-produccion
---
# Tareas migradas: Producción

## Hecho [x]
- [x] Motor del flujo de la UP: inicio, avance, adelanto, regreso, espera, entrega explícita, cancelación (PRO-FR-001 a 012).
- [x] DEC-4 «Bloqueo con forzar» (David, 2026-11-30, DV-1130-08): equipo bloqueado impide la entrada a su estación; `produccion.supervisar` fuerza con motivo en la bitácora (PRO-FR-014).
- [x] Estaciones, líneas, rutas con versiones y validación de publicación (PRO-FR-020 a 027).
- [x] Ruta automática por metal y prueba, migración 220 (PRO-FR-030 a 033).
- [x] Escáner por estación con cookie, gafete, PIN y rechazos asentados (PRO-FR-040 a 045).
- [x] Tiempos por paso, migración 187 (PRO-FR-050, 051).
- [x] Tablero, rutas, planificador, avisos, web y pruebas documentados (PRO-FR-070 a 139).
- [x] Calidad: checklist, inspección, NC con folio anual, retrabajo (PRO-FR-060 a 066).

## Huecos [ ]
- [ ] Retirar Code128 de la etiqueta y de la cámara, dejando QR (spec §9 D-1); espera OK de David (P-1).
- [x] Ajustar la semilla de plazos a 5/7/10 (D-2, hecho 2026-12-04).
- [ ] Agregar `barras` (D-3); PRO-04 sin construir.
- [ ] Tiempo de máquina para el sinterizado (PRO-15, D-5): decisión de David.
- [ ] Motivo y alerta de trabajos detenidos (PRO-40): espera respuesta.
- [ ] Tabla de área y puesto (PRO-03) y asignación de pasos a las 8 áreas (SUP-23): espera respuesta.
- [ ] Barras: BAR-13 a BAR-17 sin contestar; BAR-11 (11-27) anotada en dev por el PR #253 (`origin/dev:docs/DECISIONES-RESPUESTAS-LABORATORIO-20261127.md`); su validación, código de referencia y botón de dudas están por construir.
- [ ] Tipos de nodo con efecto real (paralelo, condicional): decidido no cambiar el motor (PRO-01, 2026-11-10).
- [ ] Destajo del retrabajo (DEC-3) abierta.
- [x] Contraste con las respuestas del 2026-11-27 (PR #253 fusionado en dev; PR #255 sin fusionar): spec §9 D-8 a D-14. Repetir D-10 a D-14 al fusionarse el #255.
- [ ] BAR-11: validación obligatoria, código de referencia y botón de dudas por construir (D-8).
- [ ] TIE-01 y PRO-09: carga de tiempos y capacidades sin importador; la espera adicional y la capacidad por material no caben en el modelo (D-10, D-11; P-5, P-6).
- [ ] Conciliar PAG-01, C-3, C-4 y C-7 con el destajo y `produccion.operar` (D-12, D-13; P-7).

## Huecos de lectura
Ninguno en Producción (lectura completa, ver `spec.md` §12). Fuera del módulo: `recetas.js`, `destajo.js`, Inventarios y Cuentas por pagar de 040 y 074, migración 114, `AccionesOrden` y `components/destajo/`.

## Dudas abiertas
Ver `spec.md` §10 y §11 (P-1 a P-7, sin escribir en `docs/PREGUNTAS-LABORATORIO.md`).

## Pendientes de construir (trazabilidad 2026-11-28)
- [ ] PEND-14-001: Rutas de Barras con rodillo, primaria y secundaria, fresado interno y Cerámica (BAR-01, BAR-06, BAR-08, BAR-12; espera respuesta del laboratorio: SUP-23 y BAR-13; requiere autorización de David; no se construye sin ella)
- [ ] PEND-14-002: Regla de prueba de dientes o de resina según el acabado final (BAR-07; espera respuesta del laboratorio: SUP-23; requiere autorización de David; no se construye sin ella)
- [ ] PEND-14-003: Conceptos de Barras con la equivalencia de «metálico» a titanio y los materiales de la primaria y la secundaria (BAR-02, BAR-05, BAR-06; requiere autorización de David; no se construye sin ella)
- [ ] PEND-14-004: Dato PF1 y PF2/PF3 elegido por el dentista en la orden (BAR-03; requiere autorización de David; no se construye sin ella)
- [ ] PEND-14-005: Provisional dentro de la barra como opción con precio (BAR-04; espera respuesta del laboratorio: BAR-17; requiere autorización de David; no se construye sin ella)
- [ ] PEND-14-006: Criterio de barra frente a puente (BAR-09; espera respuesta del laboratorio: BAR-15; requiere autorización de David; no se construye sin ella)
- [ ] PEND-14-007: Plazo de barra 2+2+3 por etapa (BAR-10; espera respuesta del laboratorio: BAR-16; requiere autorización de David; no se construye sin ella)
- [ ] PEND-14-008: Datos obligatorios de la barra, código de referencia del pilar y botón de dudas (BAR-11; espera respuesta del laboratorio: PRO-20; requiere autorización de David; no se construye sin ella)
- [ ] PEND-14-009: Cargar al instalar los valores estrictos de Calidad y el retorno solo con supervisor (PRO-02; requiere autorización de David; no se construye sin ella) **Decidida 2026-11-28: CX-04, manda la respuesta (docs/DECISIONES-DISCREPANCIAS-SPEC.md); se construye en la rama fix/contradicciones-cx.**
- [ ] PEND-14-010: Tabla de área y puesto, un puesto por área (PRO-03; requiere autorización de David; no se construye sin ella)
- [ ] PEND-14-011: Estado «pendiente de enrutamiento» y sustitución de Calidad y Entrega al retirar de uso (PRO-28; espera respuesta del laboratorio: D-RUT-01 y D-RUT-08; requiere autorización de David; no se construye sin ella)
