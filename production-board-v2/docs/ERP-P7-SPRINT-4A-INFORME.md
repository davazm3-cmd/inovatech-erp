# P7 · Opción A · Sprint 4a: Salud, Consumo, Diferencias y Órdenes en la oleada posterior a la escritura — informe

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

## 2. Mediciones

_Pendiente: puerta mixta completa ×2 y solo Producción ×1 sobre la punta de `feat/p7-s4a`._
