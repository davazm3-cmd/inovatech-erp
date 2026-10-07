// Economía de flujo de Finanzas (apps/web/src/components/finanzas/economiaFlujo.js): prueba de unidad sin pilas (entra en
// `npm test`). H-72 (FUN-09, auditoría del 2026-10-06): DEF-05 retiró el «medio día» supuesto del costo de demora de las UP en
// riesgo y Finanzas lo seguía restando del margen. El retraso solo cuenta días de atraso real × costo de demora configurado.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { filaEconomia } from '../apps/web/src/components/finanzas/economiaFlujo.js';

const COSTOS = { costoDemoraPorPUDia: 800, costoRetrabajoPU: 350 };
const ESTIMACIONES = { material_pct_por_linea: { fija: 30, otros: 25 }, mano_obra_por_minuto: 2 };
const up = (extra = {}) => ({ monto: 2000, line: 'fija', capacidadConsumidaMin: 100, retrabajos: 0, bufferH: 12, sla: 'ok', ...extra });

test('UP en riesgo sin atraso: no suma costo de demora supuesto; margen = ingreso − material − mano de obra − retrabajo', () => {
  const r = filaEconomia(up({ sla: 'en-riesgo', bufferH: 4, retrabajos: 1 }), { estimaciones: ESTIMACIONES, costos: COSTOS });
  assert.equal(r.demora, 0, 'antes: 800 × 0.5 = 400 de un supuesto');
  // 2000 − 600 (30 %) − 200 (100 min × 2) − 350 (un retrabajo) − 0 = 850.
  assert.deepEqual([r.material, r.mano, r.retrabajo, r.margen, r.margenPct], [600, 200, 350, 850, 43]);
});

test('UP con atraso real: días de atraso × costo de demora por UP y día', () => {
  const r = filaEconomia(up({ sla: 'vencida', bufferH: -36 }), { estimaciones: ESTIMACIONES, costos: COSTOS });
  assert.equal(r.demora, 1200, '1.5 días × 800');
  assert.equal(r.margen, 2000 - 600 - 200 - 0 - 1200);
});

test('costos reales de la UP en lugar de las estimaciones; sin costos de referencia ni estimaciones, retraso y margen «—»', () => {
  const real = filaEconomia(up(), { estimaciones: ESTIMACIONES, costos: COSTOS,
    real: { material_completo: true, material: '512.40', mano_obra_completa: true, mano_obra: '180.00' } });
  assert.deepEqual([real.material, real.mano, real.materialReal, real.manoReal, real.margen], [512.4, 180, true, true, 2000 - 512.4 - 180]);
  const sinCostos = filaEconomia(up({ sla: 'en-riesgo' }), { estimaciones: ESTIMACIONES });
  assert.deepEqual([sinCostos.demora, sinCostos.retrabajo, sinCostos.margen, sinCostos.margenPct], [null, null, null, null]);
  const sinEstimaciones = filaEconomia(up(), { costos: COSTOS });
  assert.deepEqual([sinEstimaciones.material, sinEstimaciones.mano, sinEstimaciones.margen], [null, null, null]);
});
