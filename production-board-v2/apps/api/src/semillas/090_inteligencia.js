import {sid, operacion, ajuste} from './_util.js';

// Inteligencia de Negocios: configuración de EJEMPLO SINTÉTICA (tomada del prototipo y marcada como tal) y las cuatro
// estrategias de ejemplo del prototipo, rotuladas «(ejemplo)». No se siembran pronósticos pasados: la precisión del
// pronóstico solo existe cuando una semana con pronóstico registrado cierra (no se fabrica historial).
const RANGOS = [
  {id: '1-30', etiqueta: '1–30 días', min: 1, max: 30}, {id: '31-60', etiqueta: '31–60 días', min: 31, max: 60},
  {id: '61-90', etiqueta: '61–90 días', min: 61, max: 90}, {id: '91+', etiqueta: '91+ días', min: 91, max: null},
];
const EJEMPLO = 'Valores de EJEMPLO SINTÉTICOS tomados del prototipo; confirmar con el laboratorio';
// Usuarios sembrados en 010 (responsables de ejemplo).
const RESP = {calidad: 'a0000000-0000-4000-8000-000000000004', almacen: 'a0000000-0000-4000-8000-000000000005',
  finanzas: 'a0000000-0000-4000-8000-000000000007', direccion: 'a0000000-0000-4000-8000-000000000008'};
const ADMIN = 'a0000000-0000-4000-8000-000000000001';
// [clave, título, descripción, indicador, avance manual, responsable, días desde hoy al plazo]
const ESTRATEGIAS = [
  ['cartera', 'Reducir cartera vencida mayor a 60 días (ejemplo)', 'Iniciativa de EJEMPLO del prototipo: seguimiento de cuentas con mora.', 'finanzas.vencido', '35', RESP.finanzas, 89],
  ['fpy', 'Mejorar rendimiento a primera pasada (ejemplo)', 'Iniciativa de EJEMPLO del prototipo: inspección en origen y estandarización.', 'calidad.fpy', '60', RESP.calidad, 58],
  ['concentracion', 'Diversificar la concentración de clientes (ejemplo)', 'Iniciativa de EJEMPLO del prototipo: reducir la dependencia de los cinco mayores clientes.',
    'clientes.concentracion_top5', '20', RESP.direccion, 148],
  ['faltantes', 'Reducir materiales faltantes (ejemplo)', 'Iniciativa de EJEMPLO del prototipo («SKUs en quiebre»): abastecimiento oportuno de las reservas.',
    'inventario.faltantes', '50', RESP.almacen, 28],
];

export async function sembrar(c, config) {
  const lab = config.labId;
  await ajuste(c, config, 'inteligencia.tablero', {
    periodo_default: 'mes', ventana_clientes_activos_dias: 90, muestra_minima: 5, dias_por_caducar: 90, semanas_base_pronostico: 4, cobertura_minima_pct: 90,
    umbrales: {retrabajo_wip_pct: 5, tasa_retrabajo_linea_pct: {advertencia: 0, critico: 20}, precision_pronostico_pct: {buena: 95, aceptable: 90}, capacidad_libre_minima_up: 10},
  }, `${EJEMPLO}. Las semanas base del pronóstico (4) son un parámetro de ejemplo del método de media semanal.`);
  await ajuste(c, config, 'inteligencia.alertas', {
    reglas: {
      cartera_vencida: {activa: true, severidad: 'critica', dias_minimos: 61, monto_minimo: 5000},
      clientes_inactivos: {activa: true, severidad: 'advertencia', rango: '31-60'},
      clientes_nuevos: {activa: true, severidad: 'info'},
      ordenes_vencidas: {activa: true, severidad: 'critica'},
      materiales_faltantes: {activa: true, severidad: 'advertencia'},
    },
    rangos_inactividad: RANGOS, rangos_cartera: RANGOS,
  }, `${EJEMPLO}. Rangos corregidos a 1–30/31–60/61–90/91+ (el prototipo los rotulaba solapados) y alerta de inactividad en 31–60 días (en el prototipo, 1–30 marcaba como inactivo a quien compró hace pocos días).`);
  await ajuste(c, config, 'inteligencia.metas', {metas: {'produccion.entregas_por_dia': 12, 'rentabilidad.margen_pct': 35}},
    `${EJEMPLO} (meta de producción diaria y meta de margen de Configuración → Inteligencia).`);

  const hoy = (await c.query('SELECT (now() AT TIME ZONE $1)::date::text AS d', [config.laboratoryTimezone])).rows[0].d;
  for (const [clave, titulo, descripcion, kpi, avance, responsable, plazo] of ESTRATEGIAS) {
    const id = sid(`estrategia:${clave}`);
    const op = await operacion(c, config, {actor: ADMIN, command: 'crearEstrategia'});
    await c.query(`INSERT INTO bi_strategies(laboratory_id,id,title,description,kpi_id,progress_mode,progress_pct,responsible_user_id,start_date,due_date,created_by,operation_id,updated_by)
      VALUES($1,$2,$3,$4,$5,'manual',$6,$7,$8::date-30,$8::date+$9::int,$10,$11,$10)`, [lab, id, titulo, descripcion, kpi, avance, responsable, hoy, plazo, ADMIN, op]);
    await c.query(`INSERT INTO bi_strategy_events(laboratory_id,id,strategy_id,type,note,data,actor_id,operation_id) VALUES($1,$2,$3,'creada',$4,$5,$6,$7)`,
      [lab, sid(`estrategia-evento:${clave}`), id, 'Estrategia de ejemplo sembrada (prototipo).', {kpi_id: kpi, modo_avance: 'manual', avance_inicial: avance}, ADMIN, op]);
  }
}
