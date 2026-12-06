// «Ver en [módulo]» del detalle de un indicador de Inteligencia (Fase 6 de paneles, David, 2026-12-06): solo para el indicador cuya
// lista en el módulo de origen ES el conjunto del indicador con los parámetros de dirección que ese módulo ya acepta, sin un
// filtro ni un cálculo nuevo. Un enlace que mostrara un conjunto distinto (otro periodo, otro criterio de estado) engaña, así que
// ahí no se pone. Ver «Panel o página completa» en docs/ERP-GUIA-MODULOS.md para la lista de indicadores con y sin enlace.
//
// · equipos.bloqueos_vigentes → Equipos › Bloqueos, que abre en «Vigentes» (estado activo): el mismo `GET /equipos/bloqueos?estado=activo`
//   del que sale el indicador.
export const ENLACES_ORIGEN = Object.freeze({
  'equipos.bloqueos_vigentes': Object.freeze({ modulo: 'equipos', pestana: 'bloqueos', nombre: 'Equipos' }),
});

export const enlaceDeIndicador = (kpiId) => ENLACES_ORIGEN[kpiId] ?? null;
