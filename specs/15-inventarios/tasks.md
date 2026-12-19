---
status: migrated
fecha: 2026-11-27
fuente: commit 341697f (rama dev), ingeniería inversa de production-board-v2
modulo: 15-inventarios
---

# Tareas migradas: Inventarios

`[x]` = construido y citado en `spec.md`. `[ ]` = hueco: falta construir o decidir. La lectura del módulo está completa (2026-11-27). Nada aquí es una orden de implementar.

## Hecho

- [x] Maestros: almacenes, ubicaciones, artículos (INV-FR-001 a 004).
- [x] Libro mayor, existencias, kardex, lotes, valor, exportaciones CSV (INV-FR-010 a 013).
- [x] Traspaso, retención y liberación, correcciones (INV-FR-014, 015, 017).
- [x] Consumo, devolución por UP, inutilización, reservas, unidades abiertas, diferencias (INV-FR-020 a 029).
- [x] Mermas con catálogo de motivos (INV-FR-030 a 032).
- [x] Conteos con aprobador distinto y tolerancia (INV-FR-040 a 045); desde el 2026-12-18 toda diferencia la aprueba otra persona, sin interruptor ni tolerancia, y sin diferencias concilia el sistema.
- [x] Custodia y evaluación de Calidad (INV-FR-050 a 054).
- [x] Recall y carga inicial (INV-FR-060, 061, 070 a 073).
- [x] Reorden, proveedores, solicitud, cotización, OC con huella de aprobación y recepción con tolerancia (INV-FR-080 a 090).

## Huecos frente a decisiones (sin resolver; ver `spec.md` §9)

- [ ] Aviso de «sin avance» en días hábiles (Dif. 1; el calendario `leerCalendarioCaptura` existe en `API/dominio/captura-fechas.js`, sin uso aquí).
- [ ] Retiro o apagado del aviso de caducidad (Dif. 2) o confirmación de que D18 lo mantiene. **Decidida 2026-11-28: CX-01, manda la respuesta (docs/DECISIONES-DISCREPANCIAS-SPEC.md).**
- [ ] Traspaso solo de Almacén (Dif. 3, D6). **Decidida 2026-11-28: CX-02, manda la respuesta (docs/DECISIONES-DISCREPANCIAS-SPEC.md).**
- [x] Mínimos y máximos frente a «no hay máximos ni mínimos» y al 33 % (Dif. 4 y 5): INV-54 contestada A (sí quieren mínimos) e INV-52 contestada por David (2026-12-10: urgente al 10 % del mínimo).
- [ ] Devolución al proveedor (Dif. 6, D16).
- [ ] Compras que no son de producción (Dif. 7, N7).
- [x] Marca de pieza entera (Dif. 8, D5; construida el 2026-12-10, migración 266).
- [ ] Cierre mensual, merma de disco repartida (Dif. 8, D12, D13); D14 y D25 verificados: sin construir.
- [ ] Segmento y tipo de compra del proveedor (Dif. 9, COM-01 a COM-03).
- [x] Motivos de merma: INV-19 resuelta («los 7 se quedan»), queda cargarlos (Dif. 10).

## Huecos de construcción y pruebas

- [ ] Ratificar o revocar la cobertura duplicada (D25, revisión obligatoria): sin tabla ni comando; la web aún dice «D25 sin decidir» (INV-FR-117).
- [ ] D14 (flete e importación), D12 y D13 sin código (INV-FR-148); D5 construida.
- [ ] Condición de pago del proveedor (COM-01) y compra en depósito sin proveedor (COM-02; decide David); permiso por tipo de compra (COM-03); importador de artículos (INV-03) (§9, filas 12 a 15;). **Decidido por David el 2026-11-30, DV-1130-09 (docs/DECISIONES-DISCREPANCIAS-SPEC.md): se da de alta un proveedor genérico «Depósito» y en la nota de cada compra se escribe dónde se compró, sin construcción ni migración.**
- [ ] Cargar en Configuración los motivos de merma (paso 16, INV-19) (INV-FR-145).
- [ ] Pruebas ausentes: tolerancia de recepción, retención de lote directa, ajuste manual directo, reorden, conteo ciego, catálogo de motivos, ratificación de D25 (INV-FR-147).
- [ ] Actualizar `docs/uml/04-inventarios.md` (INV-FR-144).
- [x] OR/AND de permisos resuelto: es O (§10, D-8).
- [ ] Verificar los nombres de comando duplicados (§10, D-12).

## Dudas abiertas

Ver `spec.md` §10 (D-1 a D-16) y §11 (P-1 a P-8, propuestas sin escribir en `docs/PREGUNTAS-LABORATORIO.md`). Ya abiertas en ese registro: INV-49, INV-51, G-INV-01, G-INV-02.

## Pendientes de construir (trazabilidad 2026-11-28)

- [x] PEND-15-001: el método de costeo del laboratorio (letra B, «precio de cada compra») es `identificado_por_lote` (David, 2026-12-10); sin código, se carga con el plan de carga (`ERP-CARGA-LABORATORIO.md`, fila 20).
- [ ] PEND-15-002: construir: El cromo-cobalto es la aleación de todo lo de metal cerámico y metal porcelana; el NPG y el NPG+2 son solo para coronas o incrustaciones metálicas, según la indicación del doctor (REC-03.a; requiere autorización de David; no se construye sin ella)
- [ ] PEND-15-003: construir: Los rebases de prótesis son de acrílico inyectado; la técnica debe quedar en el concepto o su receta (REC-07.b; requiere autorización de David; no se construye sin ella)
- [ ] PEND-15-004: construir: El esquelético no se duplica en yeso: se escanea el modelo, se diseña y se imprime directo a metal; la ruta del concepto debe reflejarlo (REC-07.c; requiere autorización de David; no se construye sin ella)
- [ ] PEND-15-005: espera respuesta del laboratorio: La orden o el trabajo debe poder marcar que los componentes de implante los compra el laboratorio (no la clínica) (REC-13.b; requiere autorización de David; no se construye sin ella)
- [ ] PEND-15-006: construir: La orden debe anotar cuántos implantes lleva el trabajo (hoy no lo pide) (REC-13.c; requiere autorización de David; no se construye sin ella)
- [x] PEND-15-007 (construida el 2026-12-10): Marca «pieza entera» por artículo: solo se consume entero y la fracción solo sale de una unidad abierta (D5; requiere autorización de David; no se construye sin ella)
- [ ] PEND-15-008: construir: Corrección de costo hacia adelante, con permiso propio y respaldo de lo corregido; no reescribe el costo ya registrado (D10; requiere autorización de David; no se construye sin ella)
- [ ] PEND-15-009: espera respuesta del laboratorio: Cierre mensual de inventario que congela los reportes del mes (D12; requiere autorización de David; no se construye sin ella)
- [ ] PEND-15-010: construir: La merma del disco se reparte entre los trabajos que lo usaron (D13; requiere autorización de David; no se construye sin ella)
- [ ] PEND-15-011: espera respuesta del laboratorio: Fletes e importación se suman al costo del artículo si son relevantes y hay documento (D14; requiere autorización de David; no se construye sin ella)
- [x] PEND-15-012: construida (ver PEND-15-014, INV-FR-150): Devolución al proveedor: sí existen; el proveedor descuenta sobre la factura y el sistema lo registra (D16). Forma decidida por David el 2026-12-10: devolución de material de una OC (lote y cantidad) con nota de crédito calculada (cantidad × precio de la OC) contra la factura de esa OC. Autorizada a construir el 2026-12-10.
- [x] PEND-15-013 (construida el 2026-12-10, migración 267, INV-FR-149): Diferencias al recibir con efectos: lo dañado aceptado va a cuarentena y lo rechazado o faltante sigue pendiente en la OC (D21); la reposición o nota de crédito espera D16
- [x] PEND-15-014 (construida el 2026-12-10, migración 268, INV-FR-150): Devolución de material al proveedor y nota de crédito de CxP que baja el saldo de la factura de la OC (D16)
- [ ] PEND-15-020: espera respuesta del laboratorio: Mínimo calculado = consumo diario × tiempo de entrega + días de seguridad; Almacén lo acepta o lo ajusta (D22; requiere autorización de David; no se construye sin ella)
- [ ] PEND-15-015: construir: Una aceptación de diferencia contradicha exige revisión obligatoria: ratificar o revocar con motivo (D25; requiere autorización de David; no se construye sin ella)
- [ ] PEND-15-016: espera respuesta del laboratorio: Alarma por retraso de la orden de compra (INV-9.3.c; requiere autorización de David; no se construye sin ella)
- [ ] PEND-15-017: espera respuesta del laboratorio: El precio del proveedor lleva fecha de inicio (INV-9.3.d; requiere autorización de David; no se construye sin ella)
- [ ] PEND-15-018: construir: Las compras de mobiliario u operativas (que no son de producción) entran a una ubicación propia dentro del almacén (N7; requiere autorización de David; no se construye sin ella)
- [ ] PEND-15-019: construir: En la plantilla de carga, «si caduca» es una columna; la temperatura y la humedad no configuran nada (3.3-01; requiere autorización de David; no se construye sin ella)
