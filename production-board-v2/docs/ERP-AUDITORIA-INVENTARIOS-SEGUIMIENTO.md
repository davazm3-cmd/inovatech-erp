# Seguimiento de la auditoría de Inventarios (2026-10-04; modelo consolidado en las migraciones 040–044, D20 en la 045)

`ERP-AUDITORIA-INVENTARIOS.md` es de otra sesión y no se modifica. Este documento actualiza su matriz completa: conserva sus
identificadores y desglosa los hallazgos compuestos en letras (C3.05 a, C3.05 b…).

**Estados de seguimiento** (los de la autorización de esta fase):
- **Corregido y verificado.**
- **Pendiente técnico:** el comportamiento está definido o es una mejora opcional, y falta construirlo o verificarlo.
- **Pendiente de decisión:** ver `ERP-INVENTARIOS-DECISIONES-ABIERTAS.md` (D4–D6, D10, D12–D14, D16, D19, D21–D23, D25 y D27). D20 quedó decidida y construida en las fases 14 y 15, y D24 se cerró en la 16. Lo que David decidió el 2026-10-04 se construyó en la fase 17 (`ERP-PENDIENTES.md` §11.16), salvo la parte de D15 que figura como «Pendiente técnico».
- **Pendiente de datos operativos:** los hechos que debe aportar el laboratorio.
- **Descartado con evidencia.**
- **No aplica:** la auditoría lo prevé para las capacidades condicionales cuya condición no existe en la operación
  (DEC-INV-10). Desde el 2026-10-04: el laboratorio nunca custodia material de clientes, y no hay consignación ni fresado
  externo.

Las filas que la auditoría dio por «Implementada y comprobada», sin defecto ni decisión, no tienen hallazgo que seguir y se
marcan **Sin hallazgo**.

**Evidencia:**
- API: `apps/api/test-erp/*`, 206/206 tras la consolidación (§11.0 de `ERP-PENDIENTES.md`), incluidas
  `consistencia-inventario.test.js` (la historia sembrada desde cero, un recorrido completo y una inconsistencia introducida)
  y `semilla-recorridos.test.js` (los casos sembrados se terminan de recorrer con los comandos reales).
  - «API custodia N» es la prueba N de `custodia-produccion.test.js`.
  - «API material N» es la prueba N de `material-correcciones.test.js`.
- Navegador: `tests/erp-*.e2e.mjs`.
- El detalle está en `ERP-PENDIENTES.md` §11 (fase 13: §11.11; fase 14, D20: §11.12; fase 15: §11.13; fase 16: §11.14;
  fase 17: §11.16) y en `_analisis/verificacion-fase17-inventarios/` (antes, las carpetas de las fases 16, 15, 14, 13, 12 y
  11).
- Fase 17: API 258/258. Las suites nuevas son `arranque-caducidad`, `carga-inicial`, `correccion-capturas`,
  `recetas-discos`, `recetas-referencia` y `reservas-aprobacion`. Los recorridos nuevos de navegador son `erp-arranque`,
  `erp-recetas` y `erp-reservas`.
  - «API diferencias N» es la prueba N de `diferencias-consumo.test.js` en su numeración vigente (16 pruebas desde la
    fase 17); «navegador diferencias» es `tests/erp-diferencias.e2e.mjs`.

## 1. Defectos (§4.1 de la auditoría)

| ID | Parte | Estado | Evidencia o causa |
|---|---|---|---|
| DEF-INV-01 | Devolución concurrente | **Corregido y verificado** | 20 carreras sin exceso (fase anterior); la devolución de custodia también bloquea el trabajo (040) |
| DEF-INV-02 | Clave al reintentar | **Corregido y verificado** | Navegador: traspaso, baja (fase anterior) y consumo desde custodia (E2E custodia) con respuesta perdida → un solo efecto |
| DEF-INV-03 a | Liberar reservas al entregar | **Corregido y verificado** | Acción registrada al entregar la última UP |
| DEF-INV-03 b | Cancelación de orden y órdenes abandonadas | **Corregido y verificado** (sin unidades de producción); en producción: **Pendiente de decisión** (D27) | D2 (a) y (b), construidas en la fase 17: Coordinación cancela con aviso inmediato; días sin avance configurables con lista y aviso. API reservas-aprobacion 4–6; navegador reservas |
| DEF-INV-04 a | La lista de conteos oculta diferencias | **Corregido y verificado** | Fase anterior |
| DEF-INV-04 b | Existencias visibles a quien cuenta | **Pendiente de decisión** | D6 (c) |
| DEF-INV-05 | Costo histórico | **Corregido y verificado** | Costo congelado (042); API custodia 11 |
| DEF-INV-06 a | Residuo de redondeo | **Corregido y verificado** | Fase anterior |
| DEF-INV-06 b | La fracción atribuida no vuelve como existencia | **Corregido y verificado** | Fase anterior |
| DEF-INV-06 c | Qué hacer con el remanente | **Corregido y verificado** | D8, construida en la fase 17: remanente reutilizable estimado. API recetas-discos 3; navegador recetas |
| DEF-INV-07 a | OC manual sin aprobación | **Corregido y verificado** | 043: con `requiere_aprobacion`, toda OC se aprueba antes de enviarse; la base lo exige |
| DEF-INV-07 b | Quien compra edita su política | **Corregido y verificado** | 043: `inventario.politica_compras` aparte; Almacén la ve en solo lectura |
| DEF-INV-07 c | Aprobar con permiso propio y aprobador distinto | **Corregido y verificado** | 043: `inventario.aprobar_compras`; `APROBADOR_DISTINTO` frente a quien crea y quien edita |
| DEF-INV-07 d | Cambios que invalidan la aprobación | **Corregido y verificado** | 043: huella de proveedor, almacén y líneas; un cambio la vuelve pendiente (`APROBACION_VENCIDA`) |
| DEF-INV-08 a | La compuerta reconoce la unidad abierta | **Corregido y verificado** | Fase anterior; actualizada a consumo desde custodia (040) |
| DEF-INV-08 b | El resto se libera al entregar | **Corregido y verificado** | Fase anterior |
| DEF-INV-08 c | Demanda en fracción | **Corregido y verificado** | D7, construida en la fase 17; el rendimiento lo da el laboratorio y se captura en la receta. API recetas-discos 2; navegador recetas |
| DEF-INV-09 | La devolución no reabre la demanda | **Corregido y verificado** | Decidido el 2026-10-04: no se reabre; la sustitución deja la necesidad (040; API custodia 3, 4 y 6) |
| DEF-INV-10 a–c | OC en borrador, faltantes y aviso | **Corregido y verificado** | Fase anterior |
| DEF-INV-10 d–e | Tiempo de entrega y cobertura multialmacén | **Corregido y verificado** (lo informativo); la regla, **Pendiente de decisión** (D22) | Fase 13: el reorden informa la cobertura del artículo en todos los almacenes, el tiempo de entrega del proveedor habitual y cuándo no alcanza (API `inventarios`: «reorden: cobertura del artículo…»; navegador `erp-inventario-consultas`). La sugerencia sigue siendo máximo − posición |
| DEF-INV-11 | Surtido a trabajo entregado | **Corregido y verificado** | 409 `RESERVA_NO_SURTIBLE` |
| DEF-INV-12 | Reportes, kardex y SKU inactivo | **Corregido y verificado** | Fase anterior |
| Obs. 1 | Cierre de recall: lee saldos antes de bloquear | **Corregido y verificado** | Fase 13: prueba determinista de la carrera (una entrada del lote a otro almacén queda en curso; el cierre la espera y la da de baja). Con el bloqueo anterior la prueba falla (`_analisis/verificacion-fase13-inventarios/`) |
| Obs. 2 | Posible interbloqueo en la recepción contra OC | **Corregido y verificado** | Fase 13: confirmado (los lotes nuevos se creaban en el orden del cuerpo). Ahora se crean en orden de artículo y código, como en la recepción general. Prueba determinista: sin la corrección, 1 interbloqueo oculto por el reintento; con ella, 0 |

## 2. Decisiones de la auditoría (§6)

| ID | Estado | Dónde |
|---|---|---|
| DEC-INV-1 | **Corregido y verificado** (decidida: custodia de producción) | 040; §11.2 de `ERP-PENDIENTES.md` |
| DEC-INV-2 (a) / (b) abandono / (c) | (a), (b) y (c) **Corregido y verificado** (fase 17); la cancelación de una orden en producción, **Pendiente de decisión** (D27) | D1 / D2 / D3; (b) al entregar, corregido |
| DEC-INV-3 | **Pendiente de decisión** | D4 |
| DEC-INV-4 (a) / (b) / (c, d) | (a), (b) y (d) **Corregido y verificado** (fase 17); (c) identificador por disco, recetas reales y rendimientos: **Pendiente de datos operativos** (mientras tanto, recetas de referencia investigadas) | D7 / D8 / D9 |
| DEC-INV-5 (a) / (b) / (c) / (d) / (e) | (a) **Corregido y verificado** (D11, fase 17: el laboratorio elige el método, con nota previa); (b) **Corregido y verificado**; (c), (d) y (e) **Pendiente de decisión** | D11 / — / D12 / D13 / D14; y D10 (correcciones) |
| DEC-INV-6 (a) / (b) / (c) / (d) / (e) | (a) **Corregido y verificado** en recepción general, carga inicial, merma y traspaso (fase 17), **Pendiente técnico** en recepción contra OC y consumos; (b), (c) y (e) **Corregido y verificado**; (d) **Pendiente de decisión** | D15 / 041 / 040 / D16 / 040–041 |
| DEC-INV-7 | Decidida (D5, opción B) y construida el 2026-12-10 | D5 |
| DEC-INV-8 | Mecanismo **Corregido y verificado**; categorías: **Pendiente de datos operativos** | 041 |
| DEC-INV-9 | **Corregido y verificado** (D17, fase 17: importación CSV validada) | D17 |
| DEC-INV-10 / 11 | DEC-INV-10: **No aplica** (decisiones de David del 2026-10-04: ni material de clientes, ni consignación, ni fresado externo). DEC-INV-11: **Pendiente de decisión** | Grupo 6 |
| DEC-INV-12 | Compras **Corregido y verificado**; el resto, **Pendiente de decisión** | 043 / D6 |

## 3. Matriz completa

165 capacidades, 186 filas una vez desglosadas (recuento del 2026-10-04, tras la construcción de la fase 17;
`ERP-PENDIENTES.md` §11.16). C3.11 se separa en a y b, y C5.11 suma la d.
- Corregido y verificado: 63 (C10.03 b solo en su parte informativa; la regla es D22);
- Pendiente técnico: 8 (C3.11 b, la recepción contra OC y los consumos de D15, más las 7 que no dependen de decisiones);
- Pendiente de decisión: 41 (C5.11 d es nueva: la cancelación de una orden en producción, D27);
- Pendiente de datos operativos: 3;
- Descartado con evidencia: 6;
- No aplica: 5 (C2.08, C2.09, C4.07, C6.02 y C14.09);
- Sin hallazgo: 60.

| ID | Capacidad | Estado en la auditoría | Seguimiento | Evidencia o causa |
|---|---|---|---|---|
| C1.01 | Identidad única: código único e inmutable | Implementada y comprobada | Sin hallazgo | Comprobada en la auditoría; la regresión de esta fase pasa |
| C1.02 | Categorías | Implementada y comprobada | Sin hallazgo | Comprobada en la auditoría; la regresión de esta fase pasa |
| C1.03 | Variantes de un material (tono, espesor) | Ausente | **Pendiente de decisión** | DEC-INV-11 (extensiones) |
| C1.04 | Unidad base | Implementada y comprobada | Sin hallazgo | Comprobada en la auditoría; la regresión de esta fase pasa |
| C1.05 | Precisión por unidad | Construida (2026-12-10) | Decidida (D5, opción B) | DEC-INV-7 → D5 |
| C1.06 | Presentaciones de compra | Parcial | **Pendiente técnico** | Sin cambios en esta fase: la medición ya convierte la presentación de compra (041); la OC y la recepción capturan en unidad de existencia |
| C1.07 | Conversiones de unidad | Parcial | **Pendiente técnico** | P3; conversiones fijas solo para medir (041) |
| C1.08 | Lotes | Implementada y comprobada | Sin hallazgo | Comprobada en la auditoría; la regresión de esta fase pasa |
| C1.09 | Series | Ausente | **Pendiente de decisión** | INV-02 |
| C1.10 | Artículos sin caducidad | Ausente (por decisión) | **Corregido y verificado** | D18 (fase 17): «no caduca» por categoría configurada (`inventario.caducidad`), distinto de «sin dato», en la recepción general, la recepción contra OC y la carga inicial. API arranque-caducidad 2–3; navegador arranque. Los números de serie (INV-02) siguen sin decidirse |
| C1.11 | Códigos alternativos o de barras | Ausente | **Pendiente de decisión** | E-09 |
| C1.12 | Fichas técnicas y adjuntos del artículo | Ausente | **Corregido y verificado** | Fase 13: entidad de archivos `articulo` (adjunta quien configura el inventario; consulta quien lo lee) en la ficha del artículo. API `inventarios` y navegador `erp-inventario-consultas` |
| C1.13 | Desactivación sin perder historial | Implementada y comprobada | Sin hallazgo | Comprobada en la auditoría; la regresión de esta fase pasa |
| C2.01 | Almacenes (alta, edición, tipo, desactivación con reglas) | Implementada y comprobada | Sin hallazgo | Comprobada en la auditoría; la regresión de esta fase pasa |
| C2.02 | Ubicaciones internas | Parcial | **Pendiente de decisión** | DEC-INV-11 |
| C2.03 | Saldos por ubicación | Ausente | **Pendiente de decisión** | DEC-INV-11 |
| C2.04 | Almacén o zona de producción | Implementada y comprobada | Sin hallazgo | Comprobada en la auditoría; la regresión de esta fase pasa |
| C2.05 | Tránsito | Ausente (justificable) | **Pendiente de decisión** | DEC-INV-11 |
| C2.06 | Cuarentena | Parcial | **Corregido y verificado** | Almacén de cuarentena, evaluación, liberación y baja (040–041); traslado desde Movimientos (E2E material 3/4); restricciones del lote no se omiten (040, API custodia 10) |
| C2.07 | Transferencias parciales | Implementada y comprobada | Sin hallazgo | Comprobada en la auditoría; la regresión de esta fase pasa |
| C2.08 | Material en terceros (fresado externo, maquila) | Ausente | **No aplica** | DEC-INV-10: no hay fresado externo ni maquila (decisión de David, 2026-10-04) |
| C2.09 | Propiedad propia, del cliente o en consignación | Ausente | **No aplica** | DEC-INV-10: todo el material es propio; no hay material de clientes ni consignación (decisiones de David, 2026-10-04) |
| C2.10 | Restricción de permisos por almacén | Ausente | **Pendiente de decisión** | DEC-INV-11 |
| C3.01 | Inventario inicial | Parcial | **Corregido y verificado** | D17 (fase 17): carga inicial por CSV validada, sin efectos al validar y todo o nada al cargar, con costo explícito o «desconocido» (nunca cero) y su documento de origen. API carga-inicial 1–2; navegador arranque |
| C3.02 | Recepción general | Implementada y comprobada | Sin hallazgo | Comprobada en la auditoría; la regresión de esta fase pasa |
| C3.03 | Vínculo con compras (recepción contra OC) | Implementada y comprobada | Sin hallazgo | Comprobada en la auditoría; la regresión de esta fase pasa |
| C3.04 | Recepciones parciales | Implementada y comprobada | Sin hallazgo | Comprobada en la auditoría; la regresión de esta fase pasa |
| C3.05 a | Diferencias en la recepción | Parcial | **Corregido y verificado** | (a) Devoluciones: lo que no llega queda como faltante «por resolver» (040) y la cuantificación parcial divide sin faltante (040, API material 16) |
| C3.05 b | Diferencias en la recepción | Parcial | **Pendiente de decisión** | (b) Compras: el efecto de lo faltante y lo dañado en existencias y en la OC no está definido (D21). Mientras tanto, la evidencia se adjunta a la recepción o a la OC |
| C3.06 | Lote y vencimiento en la recepción | Implementada y comprobada | Sin hallazgo | Comprobada en la auditoría; la regresión de esta fase pasa |
| C3.07 | Fechas del laboratorio | Implementada y comprobada | Sin hallazgo | Comprobada en la auditoría; la regresión de esta fase pasa |
| C3.08 a | Estado inicial (recibir retenido o en inspección) | Ausente | **Corregido y verificado** | (a) Mecanismo: recepción directa a cuarentena y criterios por material o familia (041; API material «recibir directamente en cuarentena») |
| C3.08 b | Estado inicial (recibir retenido o en inspección) | Ausente | **Pendiente de datos operativos** | (b) Qué categorías entran retenidas: criterios reales (DEC-INV-8) |
| C3.09 | Evidencias de la recepción | Parcial | **Corregido y verificado** | Fase 13: entidad de archivos `recepcion` en el comprobante de la recepción general (adjunta quien recibe). API `inventarios` |
| C3.10 | Entrada de productos fabricados | No aplica justificado | **Pendiente de decisión** | Confirmar que los fabricados no se almacenan (DEC-INV-11) |
| C3.11 a | Reversión controlada de una entrada | Ausente | **Corregido y verificado** | (a) Recepción general y carga inicial (D15, fase 17): contramovimiento ligado y captura corregida, con `inventario.ajustar`, solo sobre lo que queda. API correccion-capturas 1–4; navegador arranque |
| C3.11 b | Reversión controlada de una entrada | Ausente | **Pendiente técnico** | (b) Recepción contra OC (D15): alimenta cuentas por pagar y, con factura, cruza con D16 (devolución a proveedor). La corrección de consumos también queda pendiente: toca custodia, D20 y cargos |
| C4.01 | Salidas justificadas | Implementada y comprobada | Sin hallazgo | Comprobada en la auditoría; la regresión de esta fase pasa |
| C4.02 | Entrega a producción separada del consumo | Parcial, con defecto de diseño | **Corregido y verificado** | Surtido = entrega a la custodia de producción; el consumo la descuenta y carga su costo una vez (040). API custodia 1–2 y 7; E2E custodia (surtido desde el panel heredado) |
| C4.03 | Consumo real por trabajo o UP | Implementada y comprobada | Sin hallazgo | Comprobada en la auditoría; la regresión de esta fase pasa |
| C4.04 | Consumo por estación y persona | Implementada y comprobada | Sin hallazgo | Comprobada en la auditoría; la regresión de esta fase pasa |
| C4.05 | Consumo parcial | Implementada y comprobada | Sin hallazgo | Comprobada en la auditoría; la regresión de esta fase pasa |
| C4.06 | Despachos al cliente | No aplica justificado | **Descartado con evidencia** | No aplica justificado (auditoría); sin cambios |
| C4.07 | Material enviado a terceros | Ausente | **No aplica** | DEC-INV-10: no se envía material a terceros (decisión de David, 2026-10-04) |
| C4.08 a | Merma | Implementada y comprobada | **Corregido y verificado** | (a) Mecanismo comprobado; cierre de unidad abierta etiqueta el remanente como contable (040) |
| C4.08 b | Merma | Implementada y comprobada | **Pendiente de decisión** | (b) Imputación de la merma (DEC-INV-5 (d) → D13) |
| C4.09 | Pérdida o baja | Implementada y comprobada | Sin hallazgo | Comprobada en la auditoría; la regresión de esta fase pasa |
| C4.10 a | Reversión de salidas | Parcial | **Corregido y verificado** | (a) Devolución por UP y de custodia según la demanda vigente (040; API custodia 2 y 6) |
| C4.10 b | Reversión de salidas | Parcial | **Corregido y verificado** | (b) Reversión de mermas y traspasos (D15, fase 17): contramovimiento ligado y captura corregida, con `inventario.ajustar`, solo sobre lo que queda. API correccion-capturas 1–4; navegador arranque |
| C4.11 | Consumo estimado frente a observado | Parcial | **Corregido y verificado** | Demanda vigente (receta congelada) frente a consumo registrado por UP: «cargado / demanda» en Consumo por UP, estado de materiales y compuerta de Calidad (040). Fase 14 (D20, 045): estimado, real, aceptado, pendiente y exceso por línea, en la hoja de consumo y en «Diferencias de consumo»; la diferencia aceptada cierra el pendiente sin consumo ficticio. Fase 15: aceptado vigente y cobertura duplicada cuando un consumo posterior cubre lo aceptado (API diferencias 12) |
| C4.12 | Consumo de refacciones de mantenimiento | Ausente | **Pendiente de decisión** | E-15 |
| C4.13 | Registro del consumo al completar una estación | Implementada (opcional) | **Corregido y verificado** | La hoja precarga lo que el nodo aún no consume, desde lo entregado (040); completar sin registrar deja materiales incompletos ante Calidad |
| C5.01 | Existencia física | Implementada y comprobada | Sin hallazgo | Comprobada en la auditoría; la regresión de esta fase pasa |
| C5.02 | Existencia apta (E) | Implementada y comprobada | Sin hallazgo | Comprobada en la auditoría; la regresión de esta fase pasa |
| C5.03 | Reservado (C) | Implementada y comprobada | Sin hallazgo | Comprobada en la auditoría; la regresión de esta fase pasa |
| C5.04 | Disponible (L) | Implementada y comprobada | Sin hallazgo | Comprobada en la auditoría; la regresión de esta fase pasa |
| C5.05 | Reserva total o parcial | Implementada y comprobada (solo total) | **Pendiente de decisión** | DEC-INV-3 → D4 |
| C5.06 | Asignación de la reserva a lotes | Ausente (por diseño) | **Descartado con evidencia** | Por diseño: el lote se elige al surtir (FEFO sugerido); sin cambios |
| C5.07 | Liberación al surtir o consumir | Implementada y comprobada | Sin hallazgo | Comprobada en la auditoría; la regresión de esta fase pasa |
| C5.08 | Modificación de la cantidad reservada | Ausente | **Pendiente de decisión** | DEC-INV-3 → D4 |
| C5.09 | Reasignación de una reserva | Ausente | **Pendiente de decisión** | DEC-INV-3 → D4 |
| C5.10 | Cancelación manual | Implementada y comprobada | Sin hallazgo | Comprobada en la auditoría; la regresión de esta fase pasa |
| C5.11 a | Liberación al entregar o abandonar | Ausente (defecto DEF-INV-03) | **Corregido y verificado** | (a) Al entregar se cancelan las reservas abiertas con acción registrada (DEF-INV-03) |
| C5.11 b | Liberación al entregar o abandonar | Ausente (defecto DEF-INV-03) | **Corregido y verificado** | (b) Cancelación de orden por Coordinación (D2 (a), fase 17), para una orden sin unidades de producción: reservas canceladas con su acción, material entregado por resolver (causa «cancelación»), aviso inmediato a Almacén y a Finanzas si hay cargo; el cargo no cambia. API reservas-aprobacion 4–5; navegador reservas. La cancelación en producción está en C5.11 d |
| C5.11 c | Liberación al entregar o abandonar | Ausente (defecto DEF-INV-03) | **Corregido y verificado** | (c) Órdenes aprobadas que se detienen (D2 (b), decidida y construida en la fase 17): días sin avance configurables (`inventario.reservas`), lista «Sin avance» y aviso diario a quien puede cancelar; nada se libera solo. API reservas-aprobacion 6; navegador reservas |
| C5.11 d | Liberación al entregar o abandonar | Ausente (defecto DEF-INV-03) | **Decidida y construida (D27, 2026-10-05)** | (d) Cancelar una orden en producción (nace de D2 (a), fase 17): opción 1 (`ERP-PENDIENTES.md` §11.22, migración 052). Una orden terminada NO se cancela (David, 2026-10-05). El cargo al cancelar: D28, opción 3 (§11.24) |
| C5.12 | Reservas ante bloqueo, caducidad o merma | Implementada, sin mecanismo de salida | **Corregido y verificado** | D3 (fase 17): pasan a faltante las reservas de fecha compromiso más lejana, con la acción «degradada» y aviso a Almacén, al registrar mermas, bajas, retenciones, recalls o correcciones de captura; la caducidad, con «Revisar reservas». API reservas-aprobacion 7; navegador reservas |
| C5.13 | Compromisos futuros separados del físico | Parcial | **Corregido y verificado** | La brecha era que el reorden no consideraba los faltantes: desde DEF-INV-10 (a–c), los faltantes descuentan de la posición. La protección de faltantes sigue siendo un comando explícito |
| C5.14 | Momento en que nace la reserva | Implementada (en el alta) | **Corregido y verificado** | D1 (fase 17): la reserva nace al aprobar la orden; en revisión, la demanda congelada se ve «por reservar». API reservas-aprobacion 1–3; navegador reservas |
| C5.15 a | Reserva frente a rendimiento (discos) | Defecto (DEF-INV-08) | **Corregido y verificado** | (a) Corrección mínima de DEF-INV-08: la compuerta reconoce la unidad abierta y el resto se libera al entregar |
| C5.15 b | Reserva frente a rendimiento (discos) | Defecto (DEF-INV-08) | **Corregido y verificado** | (b) Demanda en fracción con el rendimiento capturado en la receta (D7, fase 17). API recetas-discos 2; navegador recetas |
| C5.16 | La devolución reabre la demanda | Defecto (DEF-INV-09) | **Corregido y verificado** | Decidido el 2026-10-04: la devolución nunca reabre la demanda; la sustitución deja la necesidad y se reserva por la vía normal; excedente o reducción, no (040; API custodia 3, 4, 6) |
| C6.01 | Desde producción | Implementada y comprobada | Sin hallazgo | Comprobada en la auditoría; la regresión de esta fase pasa |
| C6.02 | De clientes | Ausente | **No aplica** | DEC-INV-10, decisión de David (2026-10-04): el laboratorio nunca custodia material de clientes |
| C6.03 | Hacia proveedores | Ausente | **Pendiente de decisión** | DEC-INV-6 (d) → D16 |
| C6.04 | Vínculo con la operación original | Parcial | **Corregido y verificado** | Devoluciones ligadas a la entrega (040) y restos ligados a su devolución madre (040) |
| C6.05 | Cantidades parciales | Implementada y comprobada | Sin hallazgo | Comprobada en la auditoría; la regresión de esta fase pasa |
| C6.06 | Evaluación de aptitud | Ausente (texto solo en pantalla) | **Corregido y verificado** | Evaluación con permiso propio, medición, resultado y justificación (041); no omite restricciones vigentes ni suple información indispensable (040; API custodia 10) |
| C6.07 | Prevención de duplicados y excesos | Defecto (DEF-INV-01) | **Corregido y verificado** | DEF-INV-01; custodia, devoluciones y cuantificación con bloqueo y defensas en la base (API material 9, 16; custodia 7–8) |
| C6.08 a | Devolución de una fracción de unidad abierta | Defecto (DEF-INV-06) | **Corregido y verificado** | (a) La fracción atribuida no vuelve como existencia (DEF-INV-06) |
| C6.08 b | Devolución de una fracción de unidad abierta | Defecto (DEF-INV-06) | **Corregido y verificado** | (b) Remanente reutilizable estimado en la unidad abierta (D8, fase 17); no es existencia y al cerrar solo lo no usado es merma. API recetas-discos 3; navegador recetas |
| C7.01 | Historial (kardex) | Implementada y comprobada | Sin hallazgo | Comprobada en la auditoría; la regresión de esta fase pasa |
| C7.02 | Lotes | Implementada y comprobada | Sin hallazgo | Comprobada en la auditoría; la regresión de esta fase pasa |
| C7.03 | Series | Ausente | **Pendiente de decisión** | INV-02 |
| C7.04 | Origen y destino de cada movimiento | Implementada y comprobada | Sin hallazgo | Comprobada en la auditoría; la regresión de esta fase pasa |
| C7.05 | Relación material–trabajo | Implementada y comprobada | **Corregido y verificado** | Material ligado a trabajo y a versión del trabajo (040: consumo con versión) |
| C7.06 | Bloqueo y liberación | Implementada y comprobada | Sin hallazgo | Comprobada en la auditoría; la regresión de esta fase pasa |
| C7.07 | Caducidad | Implementada y comprobada | Sin hallazgo | Comprobada en la auditoría; la regresión de esta fase pasa |
| C7.08 | Selección por vencimiento (FEFO) | Parcial | **Corregido y verificado** | Fase 13: el consumo directo, los traspasos y la apertura de unidades ordenan los lotes por vencimiento y marcan el sugerido (navegador: núcleo, consumo directo). Que sea obligatorio es D23 |
| C7.09 | Vida útil tras la apertura | Ausente | **Pendiente de decisión** | DEC-INV-11 |
| C7.10 | Genealogía | Parcial (un nivel) | **Pendiente técnico** | P3 |
| C7.11 | Localización del material afectado (recall) | Implementada y comprobada | Sin hallazgo | Comprobada en la auditoría; la regresión de esta fase pasa |
| C7.12 | Aviso externo de recall | Ausente | **Pendiente de decisión** | INV-04 / E-13 |
| C8.01 | Conteo físico | Implementada y comprobada | Sin hallazgo | Comprobada en la auditoría; la regresión de esta fase pasa |
| C8.02 | Diferencias | Implementada y comprobada | Sin hallazgo | Comprobada en la auditoría; la regresión de esta fase pasa |
| C8.03 | Ajustes justificados | Implementada y comprobada | Sin hallazgo | Comprobada en la auditoría; la regresión de esta fase pasa |
| C8.04 | Movimientos durante el conteo | Implementada y comprobada | Sin hallazgo | Comprobada en la auditoría; la regresión de esta fase pasa |
| C8.05 | Conteos cíclicos programados | Parcial | **Pendiente de decisión** | INV-07 |
| C8.06 a | Conteo ciego | Defecto (DEF-INV-04) | **Corregido y verificado** | (a) La lista oculta diferencias con el conteo abierto (DEF-INV-04) |
| C8.06 b | Conteo ciego | Defecto (DEF-INV-04) | **Corregido y verificado** (D6 c, decisión de David del 2026-10-06) | (b) Quien cuenta a ciegas no ve la existencia de esos artículos mientras el conteo está abierto (`ERP-PENDIENTES.md` §12) |
| C8.07 | Reconteos | Parcial | **Pendiente técnico** | P3 |
| C8.08 | Aprobaciones y segregación | Implementada y comprobada | Sin hallazgo | Comprobada en la auditoría; la regresión de esta fase pasa |
| C8.09 | Conteo móvil | Implementada y comprobada | Sin hallazgo | Comprobada en la auditoría; la regresión de esta fase pasa |
| C9.01 | Costo de entrada | Implementada y comprobada | Sin hallazgo | Comprobada en la auditoría; la regresión de esta fase pasa |
| C9.02 | Método de valoración | Implementada y comprobada (configurable) | **Corregido y verificado** | D11 (fase 17): el laboratorio elige el método en Configuración (valor inicial: promedio ponderado), con la nota previa a la captura que explica cada método. API arranque-caducidad 1; navegador arranque |
| C9.03 | Costo de los consumos | Implementada (se calcula al consultar) | **Corregido y verificado** | Costo congelado por movimiento (042); consumo desde custodia al costo de su entrega (042) |
| C9.04 a | Costo de devoluciones y reversiones | Parcial | **Corregido y verificado** | (a) La devolución hereda el costo de la entrega; la de custodia no es abono (042) |
| C9.04 b | Costo de devoluciones y reversiones | Parcial | **Corregido y verificado** | (b) Reversiones (D15, fase 17): el contramovimiento lleva el costo de lo corregido (procedencia `correccion`) y la auditoría lo comprueba (`COSTO_CORRECCION`). API correccion-capturas. La recepción contra OC está en C3.11 b |
| C9.05 | Gastos adicionales (flete, importación) | Ausente | **Pendiente de decisión** | DEC-INV-5 (e) → D14 |
| C9.06 | Correcciones de valor | Ausente | **Pendiente de decisión** | Política de correcciones de valor → D10 |
| C9.07 | Consultas históricas de valor | Ausente | **Pendiente de decisión** | El método lo elige el laboratorio (D11, construida en la fase 17); falta el cierre de periodos (D12). El saldo a una fecha (C11.03) ya existe |
| C9.08 | Periodos y cierre | Ausente | **Pendiente de decisión** | DEC-INV-5 (c) → D12 |
| C9.09 | Conciliación contable | Ausente | **Pendiente de decisión** | E-02 |
| C9.10 | Costo de material separado del costo completo | Implementada sin verificar | **Corregido y verificado** | Material = cargos de material (042); mismo costo en Inventarios y Finanzas (API finanzas-fase2 y custodia 2; E2E custodia) |
| C9.11 | Costo histórico inmutable | Defecto (DEF-INV-05) | **Corregido y verificado** | DEF-INV-05; cambiar la referencia no altera movimientos registrados (API custodia 11); procedencia visible (042) |
| C10.01 | Mínimos y máximos | Implementada y comprobada | Sin hallazgo | Comprobada en la auditoría; la regresión de esta fase pasa |
| C10.02 | Faltantes | Implementada y comprobada | Sin hallazgo | Comprobada en la auditoría; la regresión de esta fase pasa |
| C10.03 a | Sugerencias de compra | Implementada y comprobada, con brechas | **Corregido y verificado** | (a) DEF-INV-10 mínima: OC en borrador cuentan, faltantes descuentan, aviso unificado |
| C10.03 b | Sugerencias de compra | Implementada y comprobada, con brechas | **Corregido y verificado** (lo informativo); la regla, **Pendiente de decisión** (D22) | (b) Ver DEF-INV-10 d–e |
| C10.04 | Solicitudes de compra | Implementada y comprobada | Sin hallazgo | Comprobada en la auditoría; la regresión de esta fase pasa |
| C10.05 | Abastecimiento interno (traspasos sugeridos) | Ausente | **Pendiente de decisión** | Qué almacén compra y cuál se repone por traspaso (D22, opción 3) |
| C10.06 | Criticidad | Implementada y comprobada | Sin hallazgo | Comprobada en la auditoría; la regresión de esta fase pasa |
| C10.07 | Separación de la planificación de materiales (MRP) | No aplica justificado | **Descartado con evidencia** | No aplica justificado |
| C10.08 | Aprobación y segregación de compras | Parcial (defecto DEF-INV-07) | **Corregido y verificado** | 043: aprobación obligatoria con requiere_aprobacion, permisos separados, aprobador distinto, renovación al editar (API compras-aprobacion 7) |
| C11.01 | Existencias | Implementada y comprobada | Sin hallazgo | Comprobada en la auditoría; la regresión de esta fase pasa |
| C11.02 | Kardex | Implementada y comprobada | Sin hallazgo | Comprobada en la auditoría; la regresión de esta fase pasa |
| C11.03 | Saldos históricos | Ausente | **Corregido y verificado** | Fase 13: saldo por posición al cierre de un día del laboratorio, desde el libro (`/inventario/saldos` y su CSV; Reportes → Saldo a una fecha). API `exportaciones-inventario` (corte a medianoche local) y navegador `erp-inventario-consultas` |
| C11.04 | Reservas | Implementada y comprobada | Sin hallazgo | Comprobada en la auditoría; la regresión de esta fase pasa |
| C11.05 | Faltantes | Implementada y comprobada | Sin hallazgo | Comprobada en la auditoría; la regresión de esta fase pasa |
| C11.06 | Consumos por trabajo y área | Implementada y comprobada | Sin hallazgo | Comprobada en la auditoría; la regresión de esta fase pasa |
| C11.07 | Material bloqueado | Implementada y comprobada | Sin hallazgo | Comprobada en la auditoría; la regresión de esta fase pasa |
| C11.08 | Caducidades | Implementada sin verificar | **Pendiente de decisión** | INV-06 (ventanas) |
| C11.09 | Transferencias pendientes | No aplica justificado | **Descartado con evidencia** | No aplica justificado |
| C11.10 | Devoluciones | Parcial | **Corregido y verificado** | Devoluciones con estado, medición y factor, restos y madre (040); lo sin cuantificar visible en el detalle del lote |
| C11.11 | Mermas | Implementada y comprobada | Sin hallazgo | Comprobada en la auditoría; la regresión de esta fase pasa |
| C11.12 | Ajustes | Parcial | **Pendiente técnico** | P3 |
| C11.13 | Rotación | Parcial (estimación) | **Pendiente técnico** | P3 (estimación) |
| C11.14 | Valoración | Implementada y comprobada | Sin hallazgo | Comprobada en la auditoría; la regresión de esta fase pasa |
| C11.15 | Exportaciones | Ausente | **Corregido y verificado** | Fase 13: CSV de existencias, kardex (con rango de días y costo congelado solo con `inventario.costos`), valor por artículo y saldo a una fecha. API `exportaciones-inventario` y navegador `erp-inventario-consultas` |
| C12.01 a | Permisos efectivos | Implementada y comprobada | **Corregido y verificado** | (a) Compras: comprar, aprobar y política separados (043) |
| C12.01 b | Permisos efectivos | Implementada y comprobada | **Pendiente de decisión** | (b) Resto de roles (DEC-INV-12 → D6) |
| C12.02 | Restricción por almacén | Ausente | **Pendiente de decisión** | DEC-INV-11 |
| C12.03 | Bitácora | Implementada sin verificar | **Corregido y verificado** | Fase 13: la auditoría de consistencia comprueba que cada operación confirmada de un comando de Inventarios tiene su entrada (`OPERACION_SIN_BITACORA`); una prueba fija que la lista de comandos es la de las rutas. La historia sembrada no se cuenta (no pasó por los comandos) |
| C12.04 | Idempotencia | Comprobada en el servidor; defecto en el cliente (DEF-INV-02) | **Corregido y verificado** | DEF-INV-02; reintento con respuesta perdida en consumo desde custodia (E2E custodia) y en cuantificación parcial (API material 16) |
| C12.05 | Atomicidad | Implementada y comprobada | Sin hallazgo | Comprobada en la auditoría; la regresión de esta fase pasa |
| C12.06 | Concurrencia | Implementada y comprobada, salvo devoluciones | **Corregido y verificado** | Devoluciones (DEF-INV-01), consumos de custodia, aprobaciones y cuantificaciones simultáneas (API custodia 7, compras-aprobacion, material 16) |
| C12.07 | Validaciones centrales | Implementada y comprobada | Sin hallazgo | Comprobada en la auditoría; la regresión de esta fase pasa |
| C12.08 | Política de negativos | Implementada y comprobada | Sin hallazgo | Comprobada en la auditoría; la regresión de esta fase pasa |
| C12.09 | Historial protegido | Implementada y comprobada | Sin hallazgo | Comprobada en la auditoría; la regresión de esta fase pasa |
| C12.10 | Integridad referencial | Implementada sin verificar | **Corregido y verificado** | Fase 13: `esquema-integridad.test.js`: llaves foráneas validadas, con `laboratory_id` en ambos lados entre tablas de un laboratorio; llave primaria con `laboratory_id` salvo cuatro tablas de autenticación |
| C12.11 | Conciliación de saldos | Implementada y comprobada (sin rutina) | **Corregido y verificado** | Fase 13: la auditoría de consistencia aparece en Inteligencia → Salud del dato (una fila si cuadra; un conflicto por comprobación con diferencias, con referencias legibles). API `inteligencia` |
| C12.12 | Retroactividad | Comprobada en movimientos; defecto en costos | **Corregido y verificado** | Costos congelados (042) y consumo con versión del trabajo (040) |
| C12.13 a | Aprobaciones | Parcial | **Corregido y verificado** | (a) Compras (043) |
| C12.13 b | Aprobaciones | Parcial | **Pendiente de decisión** | (b) Correcciones de costo (D10) |
| C12.14 | Importaciones seguras | Ausente | **Corregido y verificado** | D17 (fase 17): importación CSV validada (sin efectos al validar; todo o nada al cargar). API carga-inicial 1–2; navegador arranque |
| C12.15 a | Reglas que solo existen en pantalla | Parcial | **Corregido y verificado** | (a) Exclusión de UP entregadas: ahora es el flujo del sobrante (040) |
| C12.15 b | Reglas que solo existen en pantalla | Parcial | **Corregido y verificado** | (b) «Baja solo no apto» ya la exige el servidor (409 `BAJA_NO_APLICA`, API `inventarios`); la fila estaba desactualizada. FEFO es una sugerencia (C7.08) |
| C12.15 d | Reglas que solo existen en pantalla | Parcial | **Pendiente de decisión** | (d) FEFO obligatorio o sugerido (D23) |
| C12.15 c | Reglas que solo existen en pantalla | Parcial | **Corregido y verificado** | (c) D20 (E5-2): el consumo que supera el estimado exige un motivo del catálogo en el servidor (422 `MOTIVO_EXCESO_REQUERIDO`, consumo directo, desde la custodia y al resolver material entregado); queda en el consumo; la auditoría lo vigila (`CONSUMO_SUPERIOR_SIN_MOTIVO`). Fase 15: el que cubre lo aceptado exige la constancia de quien consume (409 `CUBRE_DIFERENCIA_ACEPTADA`; `COBERTURA_DUPLICADA_SIN_CONSTANCIA`). API diferencias 3, 8 y 12; navegador diferencias |
| C13.01 | Búsqueda y filtros | Implementada y comprobada (API) | Sin hallazgo | Comprobada en la auditoría; la regresión de esta fase pasa |
| C13.02 | Escaneo | Ausente | **Pendiente de decisión** | E-09 |
| C13.03 | Etiquetas | Ausente | **Pendiente de decisión** | E-09 |
| C13.04 | Captura móvil | Parcial | **Pendiente técnico** | P3 |
| C13.05 | Integración con Compras | Implementada y comprobada | Sin hallazgo | Comprobada en la auditoría; la regresión de esta fase pasa |
| C13.06 | Integración con Producción | Implementada y comprobada | Sin hallazgo | Comprobada en la auditoría; la regresión de esta fase pasa |
| C13.07 | Integración con Calidad | Implementada sin verificar | **Corregido y verificado** | La compuerta de Calidad exige el consumo que satisface la demanda vigente y nada pendiente en custodia (040; API inventarios DEF-INV-08 y custodia) |
| C13.08 | Ventas y Logística | No aplica justificado | **Descartado con evidencia** | No aplica justificado |
| C13.09 | Contabilidad | Ausente | **Pendiente de decisión** | E-02 |
| C13.10 | Integración con Equipos | Parcial | **Pendiente de decisión** | E-15 |
| C13.11 | Básculas y equipos de medición | No evaluable | **Pendiente de decisión** | DEC-INV-11; las mediciones externas se capturan a mano con método y factor (040/041) |
| C13.12 | Operación sin conexión | No aplica justificado | **Descartado con evidencia** | No aplica justificado |
| C13.13 | Integración con Finanzas (CxP y valuación) | Implementada sin verificar | **Corregido y verificado** | Valuación con custodia y rentabilidad por cargos (042; API finanzas-fase2; E2E finanzas) |
| C14.01 | Atributos técnicos (tono, translucidez, espesor) | Ausente | **Pendiente de decisión** | DEC-INV-11 |
| C14.02 | Compatibilidad material–máquina–variante | Ausente | **Pendiente de decisión** | DEC-INV-11 |
| C14.03 a | Demanda por trabajo (receta) | Parcial | **Corregido y verificado** | (a) Demanda en fracción (D7, fase 17). API recetas-discos 2; navegador recetas |
| C14.03 b | Demanda por trabajo (receta) | Parcial | **Corregido y verificado** | (b) Recetas editables y versionadas por Producción (D9, fase 17); las recetas investigadas se cargan como «referencia», por confirmar con el laboratorio. API recetas-discos 1, recetas-referencia 1–2; navegador recetas |
| C14.03 c | Demanda por trabajo (receta) | Parcial | **Pendiente de datos operativos** | (c) Recetas reales y rendimientos por disco: los da el laboratorio |
| C14.04 | Reserva por partida | Implementada y comprobada | Sin hallazgo | Comprobada en la auditoría; la regresión de esta fase pasa |
| C14.05 | Discos identificados | Parcial | **Pendiente de datos operativos** | DEC-INV-4 (c) → D9: identificador por disco solo si el laboratorio rastrea discos pieza por pieza; mientras no lo pida, no se construye |
| C14.06 a | Consumo parcial de un disco | Implementada y comprobada, con defectos | **Corregido y verificado** | (a) DEF-INV-06 |
| C14.06 b | Consumo parcial de un disco | Implementada y comprobada, con defectos | **Corregido y verificado** | (b) Remanente (D8, fase 17). API recetas-discos 3; navegador recetas |
| C14.07 | Remanentes y geometría aprovechable | Ausente | **Corregido y verificado** | D8 (fase 17): remanente reutilizable estimado o medido, que no es existencia; al cerrar, solo lo no usado es merma. API recetas-discos 3; navegador recetas. La geometría aprovechable no se modela |
| C14.08 | Fabricación compartida | Implementada y comprobada | Sin hallazgo | Comprobada en la auditoría; la regresión de esta fase pasa |
| C14.09 | Material del cliente | Ausente | **No aplica** | DEC-INV-10, decisión de David (2026-10-04): el laboratorio nunca custodia material de clientes. Lo que se había construido para declararlo (fase 14) se retiró en la fase 16 |
| C14.10 | Retrabajos | Implementada sin verificar | **Corregido y verificado** | Consumo inutilizado por retrabajo: conserva historia y costo y repone la necesidad (040; API custodia 5) |
| C14.11 | Herramientas reutilizables (fresas) | Ausente | **Pendiente de decisión** | DEC-INV-11 |
