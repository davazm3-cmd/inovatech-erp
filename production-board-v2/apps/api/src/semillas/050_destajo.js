import {ADMIN_ID, FINANZAS_ID, sid, ajuste, operacion} from './_util.js';
import {abrirPeriodo, calcularPeriodo, enviarRevision, registrarAjuste, aprobarPeriodo, registrarPagos, periodo} from '../dominio/destajo.js';

// Destajo y nómina productiva: configuración de EJEMPLO SINTÉTICA (cifras del prototipo, data/nomina.js), correcciones
// de ejemplo sobre participaciones sembradas por 040 (que las materializa el disparador de 025) y tres periodos
// quincenales relativos a hoy: el antepasado pagado, el pasado aprobado y el actual abierto. Ninguna cifra está
// confirmada por el laboratorio (payroll.contract.md §3): todo se cambia en Configuración → Nómina por destajo.
const COORDINADOR = 'a0000000-0000-4000-8000-000000000002';
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
// Tarifas del prototipo (responsable / colaborador por pieza). «implantologia» del prototipo = línea `implanto`.
const TARIFAS = {
  escaneo: [['fija', '22', '9'], ['removible', '26', '10'], ['implanto', '30', '12']],
  recepcion: [['fija', '18', '7'], ['removible', '20', '8'], ['implanto', '24', '10']],
  diseno: [['fija', '45', '18'], ['removible', '50', '20'], ['implanto', '60', '24']],
  produccion: [['fija', '28', '11'], ['removible', '32', '13'], ['implanto', '36', '14']],
  acabado: [['fija', '15', '6'], ['removible', '15', '6'], ['implanto', '18', '7']],
  calidad: [['fija', '20', '8'], ['removible', '22', '9'], ['implanto', '26', '10']],
  entrega: [['fija', '12', '5'], ['removible', '12', '5'], ['implanto', '14', '6']],
};
// Reglas por empleado del prototipo, con sus estaciones llevadas a las estaciones sembradas (fresado → producción,
// atornillado → acabado).
const REGLAS_EMPLEADO = [
  ['EMP-01', 'responsable', ['diseno', 'produccion', 'acabado'], 'media'], ['EMP-02', 'responsable', ['diseno', 'produccion', 'acabado', 'calidad'], 'alta'],
  ['EMP-03', 'responsable', ['produccion', 'acabado', 'calidad'], 'media'], ['EMP-04', 'responsable', ['diseno'], 'alta'],
  ['EMP-05', 'responsable', ['produccion'], 'simple'], ['EMP-06', 'colaborador', ['acabado', 'entrega', 'calidad'], 'simple'],
  ['EMP-07', 'responsable', ['escaneo'], 'simple'],
];

const fechaUTC = s => new Date(`${s}T00:00:00Z`);
const texto = d => d.toISOString().slice(0, 10);
const masDias = (s, n) => texto(new Date(fechaUTC(s).getTime() + n * 86400000));
function quincena(s) {
  const [y, m, d] = s.split('-').map(Number);
  const fin = texto(new Date(Date.UTC(y, m, 0)));
  const mes = `${MESES[m - 1]} ${y}`;
  return d <= 15 ? {desde: `${s.slice(0, 8)}01`, hasta: `${s.slice(0, 8)}15`, etiqueta: `1ª quincena · ${mes}`}
    : {desde: `${s.slice(0, 8)}16`, hasta: fin, etiqueta: `2ª quincena · ${mes}`};
}

export async function sembrar(c, config) {
  const lab = config.labId;
  // 1. Los permisos de destajo de cada rol viven en la propuesta de roles de 010_base_erp.js (coordinación configura el
  //    destajo; el técnico no lee remuneraciones ajenas). Reversible en Configuración → Roles.

  // 2. Configuración de EJEMPLO, vigente desde tres meses antes para cubrir la historia sembrada.
  const hoy = (await c.query('SELECT (now() AT TIME ZONE $1)::date::text AS d', [config.laboratoryTimezone])).rows[0].d;
  const [y, m] = hoy.split('-').map(Number);
  const vigente = texto(new Date(Date.UTC(y, m - 4, 1)));
  await ajuste(c, config, 'destajo.tarifas', {vigente_desde: vigente,
    tarifas: Object.entries(TARIFAS).flatMap(([estacion, filas]) => filas.map(([linea, responsable, colaborador]) => ({estacion, linea, nodo: null, responsable, colaborador})))});
  await ajuste(c, config, 'destajo.reglas_especialidad', {vigente_desde: vigente, complejidad_por_defecto: 'simple',
    multiplicadores: {simple: '1.00', media: '1.15', alta: '1.30'}, porcentaje_colaborador_default: '30', por_linea: {}});
  await ajuste(c, config, 'destajo.reglas_empleado', {aplicacion: 'advertir',
    reglas: REGLAS_EMPLEADO.map(([code, rol, estaciones, complejidad]) => ({staff_id: sid(`personal:${code}`), rol, estaciones, complejidad_base: complejidad}))});
  await ajuste(c, config, 'destajo.ajustes', {vigente_desde: vigente, reglas: [
    {codigo: 'bono-urgente', etiqueta: 'Bono por prioridad urgente', descripcion: 'Suma al pago de la estación cuando la orden es urgente.', tipo: 'bono', condicion: 'prioridad_urgente', porcentaje: '10', aplica_a: 'todos', activo: true},
    {codigo: 'bono-alta', etiqueta: 'Bono por prioridad alta', descripcion: 'Suma al pago de la estación cuando la orden es prioridad alta.', tipo: 'bono', condicion: 'prioridad_alta', porcentaje: '5', aplica_a: 'todos', activo: true},
    {codigo: 'bono-calidad', etiqueta: 'Bono por liberación sin observaciones', descripcion: 'Suma al responsable cuando la participación lleva la marca de calidad.', tipo: 'bono', condicion: 'marca_bono_calidad', porcentaje: '8', aplica_a: 'responsable', activo: true},
    {codigo: 'penalizacion-retrabajo', etiqueta: 'Penalización por retrabajo imputable', descripcion: 'Descuenta al responsable cuando la participación lleva la marca de retrabajo imputable.', tipo: 'penalizacion', condicion: 'marca_penalizacion_retrabajo', porcentaje: '15', aplica_a: 'responsable', activo: true},
    {codigo: 'penalizacion-nc', etiqueta: 'Penalización por no conformidad mayor', descripcion: 'Descuenta al responsable cuando la participación lleva la marca de NC imputable.', tipo: 'penalizacion', condicion: 'marca_penalizacion_nc', porcentaje: '10', aplica_a: 'responsable', activo: true},
    {codigo: 'repeticion', etiqueta: 'Repetición de estación (decisión pendiente)', descripcion: 'Regla de repeticiones sin definir (payroll.contract.md §3): inactiva, la repetición paga completa.', tipo: 'penalizacion', condicion: 'repeticion', porcentaje: '0', aplica_a: 'todos', activo: false},
  ]});
  await ajuste(c, config, 'destajo.reglas_estacion', {vigente_desde: vigente, evidencia: 'declarada', pagar_parcial: false, redondeo: 'entero', tiempo_como_trabajo: false});
  // AUD-09 (David, 2026-10-06): las reglas de cuatro ojos vienen encendidas (nadie se ajusta a sí mismo, quien aprueba con
  // ajustes no los registró, quien paga no aprobó y el reverso de un pago lo autoriza otra persona). La historia de abajo las
  // respeta: Finanzas calcula, ajusta y paga; Administración aprueba. AUD-23: también la quinta (cancelar un periodo con ajustes de
  // otra persona, o en la ficha propia, lo autoriza otra persona); apagar cualquiera exige «Política de nómina».
  await ajuste(c, config, 'nomina.politica', {separar_calculo_y_aprobacion: false, separar_aprobacion_y_pago: true, prohibir_autoajuste: true,
    separar_ajuste_y_aprobacion: true, separar_pago_y_reverso: true, separar_cancelacion_con_ajustes: true, metodos_pago: ['transferencia', 'efectivo']});
  // AUD-31 (David, 2026-10-07): regla del aviso al pedir una cancelación de nómina, en el panel de quienes pueden autorizarla
  // (aprobar nómina); se cambia en Configuración › Avisos como las demás (sin regla, el código usa esa misma audiencia).
  await c.query('INSERT INTO notification_rules(laboratory_id,kind,panel,email,audience_permission) VALUES($1,$2,true,false,$3) ON CONFLICT DO NOTHING',
    [lab, 'nomina.cancelacion_solicitada', 'nomina.aprobar']);

  // 3. Correcciones de EJEMPLO sobre las participaciones más recientes (colaborador, evidencia pendiente, anulación,
  //    marca de bono): como las haría corregirParticipacion, con motivo y operación.
  const recientes = (await c.query(`SELECT p.id,p.revision,v.responsible_staff_id,v.units::text AS units,v.units_declared,v.work_minutes,v.complexity
    FROM piecework_participations p JOIN piecework_participation_versions v ON (v.laboratory_id,v.participation_id,v.revision)=(p.laboratory_id,p.id,p.revision)
    WHERE p.laboratory_id=$1 ORDER BY p.work_at DESC,p.participation_number DESC LIMIT 4`, [lab])).rows;
  const cambios = [
    r => ({collaborators: [{staff_id: sid(`personal:${r.responsible_staff_id === sid('personal:EMP-06') ? 'EMP-05' : 'EMP-06'}`), percent: '30'}], complexity: 'media',
      reason: 'EJEMPLO: se registra al colaborador de apoyo y la complejidad media'}),
    () => ({evidence: false, reason: 'EJEMPLO: la evidencia fotográfica aún no se adjunta'}),
    () => ({voided: true, reason: 'EJEMPLO: registro duplicado de la misma estación'}),
    () => ({marks: ['bono_calidad'], reason: 'EJEMPLO: liberada por Calidad sin observaciones'}),
  ];
  for (const [i, r] of recientes.entries()) {
    const cambio = cambios[i](r);
    const op = await operacion(c, config, {actor: COORDINADOR, command: 'corregirParticipacion'});
    await c.query(`INSERT INTO piecework_participation_versions(laboratory_id,participation_id,revision,responsible_staff_id,collaborators,complexity,evidence_declared,
      completeness,units,units_declared,work_minutes,marks,voided,source,reason,actor_id,operation_id) VALUES($1,$2,$3,$4,$5,$6,$7,'completa',$8,$9,$10,$11,$12,'correccion',$13,$14,$15)`,
    [lab, r.id, r.revision + 1, r.responsible_staff_id, JSON.stringify(cambio.collaborators ?? []), cambio.complexity ?? r.complexity, cambio.evidence ?? true,
      r.units, r.units_declared, r.work_minutes, cambio.marks ?? [], cambio.voided ?? false, cambio.reason, COORDINADOR, op]);
    await c.query('UPDATE piecework_participations SET revision=$3 WHERE laboratory_id=$1 AND id=$2', [lab, r.id, r.revision + 1]);
  }

  // 4. Periodos quincenales: antepasado pagado, pasado aprobado (pagos pendientes) y actual abierto con su cálculo.
  const actual = quincena(hoy), pasado = quincena(masDias(actual.desde, -1)), antepasado = quincena(masDias(pasado.desde, -1));
  const paso = async (command, fn, actor = FINANZAS_ID) => fn({actor, operation: await operacion(c, config, {actor, command})});
  const abrir = q => paso('abrirPeriodoNomina', a => abrirPeriodo(c, config, {...a, ...q}));
  const cargar = async id => periodo(c, config, id, {bloquear: true});
  const calcular = async id => paso('calcularPeriodoNomina', async a => calcularPeriodo(c, config, {...a, periodo: await cargar(id)}));
  const revisar = async id => paso('enviarPeriodoRevision', async a => enviarRevision(c, config, {...a, periodo: await cargar(id)}));
  const aprobar = async id => paso('aprobarPeriodoNomina', async a => aprobarPeriodo(c, config, {...a, periodo: await cargar(id)}), ADMIN_ID);

  const p1 = await abrir(antepasado);
  await calcular(p1.id); await revisar(p1.id); await aprobar(p1.id);
  await paso('registrarPagoNomina', async a => registrarPagos(c, config, {...a, periodo: await cargar(p1.id), staffIds: null,
    pagadoEl: masDias(antepasado.hasta, 1) <= hoy ? masDias(antepasado.hasta, 1) : hoy, metodo: 'transferencia', referencia: 'EJEMPLO-SPEI'}));

  const p2 = await abrir(pasado);
  await calcular(p2.id);
  const destacado = (await c.query(`SELECT staff_id FROM payroll_lines l JOIN payroll_periods p ON (p.laboratory_id,p.id,p.current_run)=(l.laboratory_id,l.period_id,l.run)
    WHERE l.laboratory_id=$1 AND l.period_id=$2 GROUP BY staff_id ORDER BY sum(amount) DESC LIMIT 1`, [lab, p2.id])).rows[0];
  if (destacado) {
    await paso('registrarAjusteNomina', async a => registrarAjuste(c, config, {...a, periodo: await cargar(p2.id), staffId: destacado.staff_id, monto: '150.00',
      motivo: 'EJEMPLO: bono extraordinario por cobertura de turno'}));
  }
  await revisar(p2.id); await aprobar(p2.id);

  const p3 = await abrir(actual);
  await calcular(p3.id);
}
