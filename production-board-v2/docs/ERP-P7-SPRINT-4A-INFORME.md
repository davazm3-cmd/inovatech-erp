# P7 · Opción A · Sprint 4a: Salud, Consumo, Diferencias y Órdenes en la oleada posterior a la escritura — informe

> **Nota (2026-11-26):** las cifras de memoria de este documento (512 MiB, 1,25 GiB, `VmHWM` como puerta) son
> históricas. Desde el 2026-11-18 no hay tope de memoria ni de CPU: la memoria se mide e informa, no reprueba (David;
> D-A3 en [ERP-DECISIONES-PENDIENTES.md](ERP-DECISIONES-PENDIENTES.md)).

Plan: [ERP-P7-PLAN-OPCION-A.md](ERP-P7-PLAN-OPCION-A.md) §3 «Sprint 4a». Antecedentes: [sprint 2](ERP-P7-SPRINT-2-INFORME.md). Rama `feat/p7-s4a` (sale de `feat/p7-s2-descriptor`, d63c467). Decisiones: D-A2 estricta por omisión; extensión de D-A5b registrada en `ERP-DECISIONES-PENDIENTES.md` §4.14.

## 0. Diagnóstico antes de codificar (2026-10-15, madrugada)

- **La falla de la puerta mixta es de una sola oleada.** En la tanda 1 del sprint 1 (mixto), las oleadas calientes cumplen todas las rutas; la posterior a la escritura falla en Salud 8 324 ms (presupuesto 2 000, **un solo lector**), Consumo 5 638 (1 000, 7 lectores), Diferencias 7 090 (4 000, 2 lectores) y corte de Órdenes 2 869 (600, 2 lectores).
- **Ya hay un solo productor por generación en cada módulo.** Contadores de la misma corrida: Salud 3 productores y 6 aciertos en toda la corrida; auditoría de inventario 1 productor; Consumo 2 productores, 9 aciertos y 5 esperas; Diferencias 1 productor y 15 aciertos; corte de Órdenes 2 productores y 16 aciertos. Ningún cálculo propio por instantánea anterior. El costo es el del único productor, que arranca cuando llega la oleada, en paralelo con los de los demás módulos sobre una base de 2 vCPU.
- **El plan suponía otra causa en Consumo.** La consulta de unidades no es el costo: en el clon anual, con el filtro por defecto, tarda ≈120 ms (`explicar-consumo.mjs`). La reescritura por conjuntos se conserva porque da paridad exacta y baja el filtro «todas» de 1 538 a 857 ms (con la proyección de materiales) y de 2 837 a 1 768 ms (sin ella), pero no mueve la oleada de la puerta.
- **La auditoría de Salud ya es de productor único** (caché `auditoria_inventario`, clave solo de laboratorio); D-A2 estricta ya se cumple tal como está.

Conclusión: la palanca que actúa sobre la oleada posterior a la escritura es la misma que resolvió Producción en el sprint 1: producir después del COMMIT, fuera de las peticiones, antes de que llegue la oleada. Se construye como extensión de D-A5b (apagable). El plan preveía, para esta falla, volver a la decisión de host (C); se intenta antes esta palanca y la decisión de host queda con la medición en la mano.

## 1. Trabajo (rama `feat/p7-s4a`)

| Pieza | Commit | Dónde |
|---|---|---|
| Unidades del consumo por UP por conjuntos, con paridad fila a fila en el clon anual (6 casos: activas, todas y búsqueda; con y sin proyección de materiales; 8 547 y 126 814 filas; 0 diferencias) | b5a9ad8 | `dominio/consumo-unidades.js`, `modulos/inventarios/operaciones.js`, `dev/erp/volumen/explicar-consumo.mjs` |
| Lecturas refrescables en la caché: claves recientes (dos por caché, diez minutos) y `refrescar(c)`; registro por aplicación | 7ec3c29 | `dominio/salud-cache.js`, `app.js` |
| Refrescador de lecturas: reserva en `anunciar`, refresco en serie con conexión propia, coalescencia, libera primero las cachés sin claves recientes | 7ec3c29 | `refrescador-lecturas.js` |
| Productores de consumo y diferencias con el cliente que les da la caché (requisito para refrescarlos) | 7ec3c29 | `operaciones.js`, `diferencias.js` |
| Auditoría de inventario y corte de Órdenes refrescables | 7ec3c29, 5b81bbb | `modulos/inteligencia.js`, `modulos/tablero-ordenes.js` |
| Corrección: los getters `reservas`/`recientes` publicados en la caché se copiaban como valor fijo | 7ec3c29 | `salud-cache.js` |
| Modelo del tablero compartido por los cortes y el Resumen del mismo segundo (tras la primera medición del sprint 2: transitorio de 227 MB y página de 96–315 ms) | 9de8fd6 | `dominio/tablero-produccion.js` |

**Pruebas nuevas:** `refrescador-lecturas.test.js` (registro de las cuatro cachés; tras una captura el refrescador produce consumo y diferencias y los lectores no producen; la respuesta refrescada es igual a la calculada por una aplicación sin refrescador; sin claves recientes no calcula nada y no deja reservas tomadas; corte de Órdenes refrescado incluye la orden nueva y el corte siguiente no produce).

**Fuera de este sprint:** el productor propio de Salud (`saludDato` sin la auditoría) no es refrescable tal como está: su contexto lleva un lector de otros módulos atado a la petición (`ctx.leer`). La auditoría sí se refresca. Diferencias con base por generación en memoria y paginación sobre ella (punto 3 del plan): no se hizo; en la puerta todas las lecturas de Diferencias usan la misma clave y ya la comparten, así que no cambia la oleada; queda para cuando se mida paginación real.

## 2. Mediciones (código 9de8fd6; copia anual, 2 vCPU, configuración de D-A5a; `_analisis/p7-diagnostico-20261014/sprint-4a/`)

**Puerta mixta de cinco minutos, ventana sostenida (p95 / presupuesto, ms):**

| Ruta | Sprint 2 (mixto 1 / 2) | 4a mixto 1 | 4a mixto 2 |
|---|---|---|---|
| Producción Resumen | 485 / 595 | 287 | 424 |
| Producción corte | 706 / 919 | 729 | 774 |
| Producción página | 102 / 149 | 209 | 101 |
| **Órdenes corte** (600) | **2 883 / 3 028** | 588 | **742** |
| Órdenes página | — | 96 | 140 |
| **Salud** (2 000) | **8 787 / 7 380** | 1 439 | 1 781 |
| **Diferencias** (4 000) | **6 822 / 5 831** | 126 | 175 |
| Rentabilidad por orden (1 500) | — | 718 | 754 |
| **Consumo corte** (1 000) | **4 682 / 4 709** | 669 | 857 |
| Consumo página | — | 82 | 101 |
| RSS máximo (512 MiB) | 488 / 499 | 472 | 446 |

Por oleada (4a): en el mixto 1 las cinco oleadas cumplen todas las rutas; en el mixto 2 solo el corte de Órdenes queda fuera en la oleada posterior a la escritura (742) y en la siguiente (622). El refrescador de lecturas produjo 12 claves en 2 refrescos (agrupó la segunda tanda de commits) y tardó 2,9–4,8 s fuera de las peticiones; ninguna falla.

**Rondas frías (ronda 1, primera lectura de cada módulo tras arrancar la API sobre la copia recién clonada):** fallan en todas las corridas desde la línea base: B0 Producción corte 5 826 / 5 852, Órdenes 1 722 / 1 719, Consumo 2 037 / 1 973, Salud 7 457 / 7 326; sprint 2: 4 304 / 4 599, 1 352 / 1 634, 2 150 / 2 574, 6 266 / 7 928; 4a: 3 834 / 3 629, 1 406 / 1 469, 1 857 / 1 775, 7 710 / 7 897 (y Diferencias 4 155 en el mixto 1). Las rondas 2 y 3 cumplen todas las rutas en las dos corridas del 4a por primera vez (antes, el corte de Órdenes fallaba en la ronda 3).

**Solo Producción (escritura de orden en t=0):** corte por oleada 303 · 489 · 333 · 295 · 350 ms (sprint 2: 590–881); página 53 · 52 · 126 · 215 · 91 (máx 218); Resumen 115–393; transitorio de memoria por oleada 130 / 72 / 79 / 103 MB (sprint 2: 219–227); RSS máximo 503 MiB; heap máximo 524 MB (sprint 2: 657–868). Versión: 1,5 MB, serializada en 339 ms y persistida una vez (48 ms).

**Una escritura por segundo durante 120 s (solo Producción):** 107 ciclos y 425 commits con marca; el refrescador del tablero hizo 249 refrescos (131 agrupados), una sola versión persistida (1,5 MB, 46 ms; crecimiento ≤ 90 MB por hora con un corte por minuto, límite declarado 200); Resumen 255, corte 512, página 92 ms; RSS 431 MiB.

## 3. Verificación

| Comprobación | Resultado |
|---|---|
| `npm run test:db-isolation` (migración 102 en clúster desechable) | 37 + 4 + 31 aprobadas |
| `npm run test:api` (9de8fd6) | 1 018 / 1 020: las 2 fallas eran de mis pruebas nuevas en la base compartida (ver hallazgo H-P7-01); corregidas en 63ab0a6 y verificadas junto a la prueba que siembra el dato (18/18) |
| `npm test` | 317/317 (tras compilar) |
| `npm run build`, `npm run lint` | verdes |
| `erp-tablero-barras` (navegador) | 1 de 2 falla **igual en cb56056, antes del sprint 2**: «la barra horizontal queda al pie del área visible», 751 ≠ 800; es previa y ajena a P7 |

**Hallazgo H-P7-01 (previo, no corregido):** un evento `orden_enviada` malformado y en cuarentena (lo siembra `nucleo-piloto-r3`, prueba R3-G3) hace que `GET /api/v1/inventario/diferencias` sin filtros responda 500 para todo el laboratorio: la demanda toma el último evento de la orden aunque esté en cuarentena y convierte `sku_id` a uuid. Corregirlo exige decidir qué demanda cuenta cuando el último evento está en cuarentena; queda para David.

## 4. Cierre del sprint 4a (2026-10-15 03:15)

| Meta dura (mixto, 2 repeticiones) | Resultado |
|---|---|
| Puerta de cinco minutos completa en verde, o verde salvo los cortes de Órdenes y Consumo (D-A9) | **Ventana sostenida: verde en el mixto 1 y verde salvo el corte de Órdenes en el mixto 2.** Rondas frías: fallan en 4–5 rutas, como desde B0 |
| Memoria: meseta y transitorio reportados; `VmRSS` sin umbral hasta D-A3 | Reportados; RSS local 446–503 MiB |

**Reglas de cambio:** la ventana sostenida falla solo por el corte de Órdenes con la base ya aliviada → **D-A9 → sprint 4b** (valor por omisión). La falla de las rondas frías es otra causa (arranque de la API sobre una base recién clonada, sin nada en memoria): ninguna regla del plan la cubre; la decide D-A4 («las rondas frías también deciden»), que sigue sin respuesta de David. Se registra como decisión pendiente con las cifras.

**Decisión: seguir con el sprint 4b (Órdenes como descriptor sobre versión).**
