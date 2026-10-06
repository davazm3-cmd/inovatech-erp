import {randomUUID, createHash} from 'node:crypto';
import {ADMIN_ID, sid, operacion, ajuste} from './_util.js';

// Equipos de EJEMPLO SINTÉTICO (los 8 del prototipo, apps/web/src/data/equipos.js, ya retirado del frontend) con historia coherente: planes preventivos, órdenes
// cerradas con refacciones y costos de ejemplo, fallas abiertas, un bloqueo vigente, registros de uso y una baja.
// Las filas se escriben como lo harían los comandos (mismas tablas, operaciones y eventos) con fechas relativas a hoy.
// Las estaciones se asignan según las rutas sembradas (el fresado y el sinterizado ocurren en Producción), no según las
// etiquetas heredadas del prototipo («Diseño», «Yesos», «Folio»). Ningún importe, serie o proveedor es real.
const ALMACEN_ID = 'a0000000-0000-4000-8000-000000000005';
const TIPOS = [['fresadora', 'Fresadora'], ['escaner', 'Escáner'], ['impresora3d', 'Impresora 3D'], ['horno', 'Horno de sinterización'],
  ['sinterizador', 'Sinterizador'], ['compresor', 'Compresor'], ['arenadora', 'Arenadora'], ['pulidora', 'Pulidora']];

// [clave, código, nombre, tipo, sede, estación, responsable, marca, modelo, compra, instalación, fin de garantía, costo, vida (años), desgaste, ubicación]
const EQUIPOS = [
  ['EQ-01', 'FRES-N-01', 'Fresadora Cerec · Norte (ejemplo)', 'fresadora', 'norte', 'produccion', 'EMP-03', 'Dentsply Sirona', 'Cerec MC XL', '2021-03-15', '2021-04-02', '2024-03-15', '185000.00', 10, 'moderado', 'Sede Norte · Sala de fresado'],
  ['EQ-02', 'ESC-C-01', 'Escáner intraoral · Centro (ejemplo)', 'escaner', 'centro', 'escaneo', 'EMP-02', '3Shape', 'TRIOS 4', '2022-06-30', '2022-07-15', '2025-06-30', '95000.00', 8, 'bajo', 'Sede Centro · Sala de escaneo'],
  ['EQ-03', 'FRES-S-01', 'Fresadora industrial · Sur (ejemplo)', 'fresadora', 'sur', 'produccion', 'EMP-01', 'Roland DG', 'DWX-52DCi', '2020-02-01', '2020-02-20', '2023-02-01', '210000.00', 10, 'alto', 'Sede Sur · Taller de fresado'],
  ['EQ-04', 'HORNO-N-01', 'Horno de sinterización · Norte (ejemplo)', 'horno', 'norte', 'produccion', 'EMP-03', 'Dekema', 'Austromat 3001', '2021-09-01', '2021-09-18', '2024-09-01', '78000.00', 12, 'bajo', 'Sede Norte · Área de sinterización'],
  ['EQ-05', 'IMP-C-01', 'Impresora 3D resina · Centro (ejemplo)', 'impresora3d', 'centro', 'diseno', 'EMP-02', 'Formlabs', 'Form 3B+', '2023-05-01', '2023-05-10', '2026-05-01', '62000.00', 7, 'bajo', 'Sede Centro · Sala de impresión'],
  ['EQ-06', 'COMP-N-01', 'Compresor de aire · Norte (ejemplo)', 'compresor', 'norte', null, 'MTO-01', 'Dürr Dental', 'Compact 2088', '2018-04-10', '2018-04-20', '2021-04-10', '42000.00', 12, 'moderado', 'Sede Norte · Cuarto de máquinas'],
  ['EQ-07', 'SINT-S-01', 'Sinterizador · Sur (ejemplo)', 'sinterizador', 'sur', 'produccion', 'EMP-01', 'Nabertherm', 'Vario A300', '2022-11-01', '2022-11-15', '2025-11-01', '96000.00', 12, 'bajo', 'Sede Sur · Área térmica'],
  ['EQ-08', 'PUL-N-01', 'Pulidora · Norte (ejemplo)', 'pulidora', 'norte', 'acabado', 'EMP-03', 'Bego', 'Polishing Unit 2', '2015-06-01', '2015-06-15', '2018-06-01', '28000.00', 10, 'alto', 'Sede Norte · Área de acabado'],
];
const PROVEEDOR = {fresadora: 'Proveedor técnico A (ejemplo)', escaner: 'Proveedor digital B (ejemplo)', impresora3d: 'Proveedor digital B (ejemplo)', horno: 'Proveedor cerámico C (ejemplo)',
  sinterizador: 'Proveedor cerámico C (ejemplo)', compresor: 'Proveedor técnico A (ejemplo)', pulidora: 'Proveedor técnico A (ejemplo)'};
// Plan preventivo de cada equipo: [nombre, unidad, valor, umbral ciclos, umbral horas, checklist, días desde el último servicio,
//   uso desde el último servicio {ciclos, horas}, uso del periodo anterior {ciclos, horas}]
const PLANES = {
  'EQ-01': ['Preventivo trimestral', 'meses', 3, 500, '200', ['Limpieza de husillo y portafresas', 'Verificación de calibración de ejes', 'Revisión de refrigerante y filtros', 'Inspección de correas y poleas', 'Lubricación de guías lineales'], 43, [320, '145.50'], [470, '188.00']],
  'EQ-02': ['Preventivo semestral', 'meses', 6, 2000, '400', ['Calibración de óptica', 'Limpieza de espejo y lente', 'Verificación de software y firmware', 'Revisión de cable y conector', 'Prueba de precisión con patrón'], 190, [1680, '312.00'], [1900, '380.00']],
  'EQ-03': ['Preventivo trimestral', 'meses', 3, 600, '250', ['Limpieza de husillo', 'Cambio de fresas preventivo', 'Verificación de calibración', 'Revisión de refrigerante', 'Inspección de correas'], 119, [540, '238.00'], [580, '240.00']],
  'EQ-04': ['Preventivo semestral', 'meses', 6, 800, '600', ['Limpieza de cámara de sinterización', 'Verificación de termopar', 'Calibración de curva de temperatura', 'Revisión de sellado de puerta', 'Inspección de resistencias'], 33, [120, '88.00'], [700, '520.00']],
  'EQ-05': ['Preventivo trimestral', 'meses', 3, 300, '150', ['Limpieza de cuba y bandeja', 'Revisión de ventana óptica', 'Calibración de la plataforma', 'Inspección de rasqueta', 'Verificación de nivel de resina'], 72, [210, '96.00'], [280, '140.00']],
  'EQ-06': ['Preventivo mensual', 'meses', 1, null, '300', ['Drenado de condensado', 'Revisión de presión de trabajo', 'Cambio de filtro de aire', 'Inspección de mangueras', 'Verificación de silenciador'], 26, [0, '262.00'], [0, '290.00']],
  'EQ-07': ['Preventivo semestral', 'meses', 6, 700, '500', ['Limpieza de cámara', 'Calibración de termopar', 'Revisión de resistencias', 'Verificación de atmósfera protectora', 'Inspección de sellado'], 143, [410, '305.00'], [650, '470.00']],
  'EQ-08': ['Preventivo trimestral', 'meses', 3, 400, '180', ['Limpieza de pulidoras', 'Cambio de cepillos', 'Revisión de motor', 'Inspección de extracción de polvo'], 234, [0, '0'], [300, '150.00']],
};
// Costos de ejemplo del último servicio preventivo: [concepto, descripción, cantidad, importe | null]
const COSTOS_PREVENTIVO = {
  'EQ-01': [['refaccion', 'Juego de fresas diamantadas (ejemplo)', '1', '1800.00'], ['mano_obra', 'Mano de obra interna (ejemplo)', null, '600.00']],
  'EQ-02': [['servicio_externo', 'Calibración óptica del proveedor (ejemplo)', null, '2500.00']],
  'EQ-03': [['refaccion', 'Correa de transmisión (ejemplo)', '1', '540.00'], ['mano_obra', 'Mano de obra interna (ejemplo)', null, '800.00']],
  'EQ-04': [['mano_obra', 'Mano de obra interna (ejemplo)', null, '700.00'], ['servicio_externo', 'Calibración de curva térmica (ejemplo)', null, '1500.00']],
  'EQ-05': [['refaccion', 'Rasqueta para impresora 3D (ejemplo)', '1', null]],
  'EQ-06': [['refaccion', 'Filtro de aire para compresor (ejemplo)', '1', '210.00']],
  'EQ-07': [['mano_obra', 'Mano de obra interna (ejemplo)', null, '650.00']],
  'EQ-08': [['mano_obra', 'Mano de obra interna (ejemplo)', null, '300.00']],
};

// PDF mínimo válido con un texto (evidencias y manuales SINTÉTICOS).
function pdf(texto) {
  const limpio = texto.replace(/[()\\]/g, '').normalize('NFKD').replace(/[^\x20-\x7e]/g, '');
  const stream = `BT /F1 12 Tf 40 760 Td (${limpio}) Tj ET`;
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>', `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`];
  let out = '%PDF-1.4\n';
  const offsets = [];
  objs.forEach((o, i) => {offsets.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`;});
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map(o => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

export async function sembrar(c, config) {
  const lab = config.labId, tz = config.laboratoryTimezone, nowMs = Date.now(), D = 86400000, H = 3600000;
  const iso = ms => new Date(ms).toISOString();
  const dia = async ms => (await c.query('SELECT ($1::timestamptz AT TIME ZONE $2)::date::text AS d', [iso(ms), tz])).rows[0].d;
  const at = (dias, horas = 0) => nowMs - dias * D + horas * H;

  // Catálogo técnico de tipos (Configuración → Catálogos y listas).
  let ord = 0;
  for (const [code, label] of TIPOS) {
    await c.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,ordinal) VALUES($1,$2,'tipos_equipo',$3,$4,$5)",
      [lab, sid(`catalogo:tipos_equipo:${code}`), code, label, ord += 10]);
  }
  // Configuración de EJEMPLO (valores del prototipo: Configuración → Equipos y activos; 85 % del umbral de uso en Mantenimiento).
  await ajuste(c, config, 'equipos.mantenimiento', {recordatorio_activo: true, dias_recordatorio: 7, umbral_uso_aviso_pct: 85,
    exigir_evidencia_cierre: true, bloquear_en_falla_critica: true});
  await ajuste(c, config, 'equipos.vida_util', {vida_util_default_anios: 5, umbral_evaluar_pct: 75, evaluar_con_desgaste_alto: true, estimacion_reposicion: true});
  // Reglas de aviso del módulo (panel; el correo es solo preferencia en este entorno).
  for (const kind of ['equipos.mantenimiento_vencido', 'equipos.mantenimiento_proximo', 'equipos.uso_umbral', 'equipos.bloqueo']) {
    await c.query("INSERT INTO notification_rules(laboratory_id,kind,panel,email,audience_permission) VALUES($1,$2,true,false,'equipos.leer') ON CONFLICT DO NOTHING", [lab, kind]);
  }

  async function evento(e, ms, actor, op, type, title, extra = {}) {
    await c.query(`INSERT INTO equipment_events(laboratory_id,id,equipment_id,type,title,description,work_order_id,block_id,reported_by_staff_id,actor_id,operation_id,at,data)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`, [lab, randomUUID(), e.id, type, title, extra.description ?? null, extra.workOrder ?? null, extra.block ?? null,
      extra.reportedBy ?? null, actor, op, iso(ms), extra.data ?? {}]);
  }
  async function archivo(entity, entityId, fileName, category, visibility, ms, actor) {
    const op = await operacion(c, config, {actor, command: 'subirArchivo', at: iso(ms)});
    const content = pdf(`Documento de EJEMPLO SINTETICO - ${fileName}`);
    const id = randomUUID();
    await c.query(`INSERT INTO attachments(laboratory_id,id,entity,entity_id,file_name,media_type,byte_size,sha256,visibility,category,uploaded_by,operation_id,uploaded_at)
      VALUES($1,$2,$3,$4,$5,'application/pdf',$6,$7,$8,$9,$10,$11,$12)`, [lab, id, entity, entityId, fileName, content.length,
      createHash('sha256').update(content).digest('hex'), visibility, category, actor, op, iso(ms)]);
    await c.query('INSERT INTO attachment_contents(laboratory_id,attachment_id,content) VALUES($1,$2,$3)', [lab, id, content]);
  }
  // Orden de trabajo con su apertura (y cierre si `cierre`), eventos, evidencia y líneas de costo.
  async function orden(e, {plan = null, kind, origin, severity = null, title, description = null, abiertaDias, cierre = null, inicioDias = null, assigned = null,
    reportedBy = null, actor = ADMIN_ID, lineas = [], checklist = []}) {
    const id = sid(`equipo:ot:${e.key}:${title}:${abiertaDias}`);
    const opA = await operacion(c, config, {actor, command: origin === 'falla' || origin === 'incidencia' ? 'registrarFallaEquipo' : 'abrirOrdenMantenimiento', at: iso(at(abiertaDias))});
    const w = (await c.query(`INSERT INTO equipment_work_orders(laboratory_id,id,equipment_id,plan_id,kind,origin,severity,title,description,scheduled_for,assigned_staff_id,
      reported_by_staff_id,checklist,opened_by,operation_id,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING code`,
      [lab, id, e.id, plan?.id ?? null, kind, origin, severity, title, description, plan ? await dia(at(abiertaDias)) : null, assigned, reportedBy,
        JSON.stringify(checklist), actor, opA, iso(at(abiertaDias))])).rows[0];
    if (origin === 'falla' || origin === 'incidencia') {
      await evento(e, at(abiertaDias), actor, opA, origin, title, {description, workOrder: id, reportedBy, data: {severity, work_order_code: w.code}});
    } else {
      await evento(e, at(abiertaDias), actor, opA, 'orden_abierta', `Orden ${w.code} abierta: ${title}`, {description, workOrder: id, data: {kind}});
    }
    if (inicioDias !== null) {
      const opI = await operacion(c, config, {actor, command: 'iniciarOrdenMantenimiento', at: iso(at(inicioDias))});
      await c.query("UPDATE equipment_work_orders SET status='en_proceso',started_at=$3,started_by=$4,revision=revision+1 WHERE laboratory_id=$1 AND id=$2",
        [lab, id, iso(at(inicioDias)), actor]);
      await evento(e, at(inicioDias), actor, opI, 'orden_iniciada', `Orden ${w.code} en proceso`, {workOrder: id});
    }
    if (cierre) {
      const ms = at(cierre.dias);
      await archivo('equipo_ot', id, `evidencia-${w.code.toLowerCase()}.pdf`, 'evidencia', 'operacional', ms - 0.5 * H, actor);
      const opC = await operacion(c, config, {actor, command: 'cerrarOrdenMantenimiento', at: iso(ms)});
      for (const [concept, desc, qty, amount] of lineas) {
        await c.query(`INSERT INTO equipment_work_order_lines(laboratory_id,id,work_order_id,concept,description,quantity,amount,recorded_by,operation_id,created_at)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`, [lab, randomUUID(), id, concept, desc, qty, amount, actor, opC, iso(ms)]);
      }
      const results = checklist.map(i => ({id: i.id, checked: true}));
      await c.query(`UPDATE equipment_work_orders SET status='cerrada',started_at=coalesce(started_at,$3::timestamptz-interval '2 hours'),started_by=coalesce(started_by,$4),
        closed_at=$3,closed_by=$4,closed_on=$5,resolution=$6,checklist_results=$7,revision=revision+1 WHERE laboratory_id=$1 AND id=$2`,
        [lab, id, iso(ms), actor, await dia(ms), cierre.resolucion, JSON.stringify(results)]);
      const tipo = kind === 'preventivo' ? 'mantenimiento' : 'reparacion';
      await evento(e, ms, actor, opC, tipo, `${tipo === 'mantenimiento' ? 'Mantenimiento' : 'Reparación'} ${w.code}: ${plan?.name ?? title}`,
        {description: cierre.resolucion, workOrder: id, data: {checklist: `${results.length}/${checklist.length}`, lineas: String(lineas.length)}});
    }
    return {id, code: w.code, opA};
  }
  async function bloqueo(e, {inicioDias, motivo, workOrder = null, reportedBy = null, liberado = null, actor = ADMIN_ID}) {
    const id = sid(`equipo:bloqueo:${e.key}:${inicioDias}`);
    const op = await operacion(c, config, {actor, command: 'registrarBloqueoEquipo', at: iso(at(inicioDias))});
    const b = (await c.query(`INSERT INTO equipment_blocks(laboratory_id,id,equipment_id,station_id,work_order_id,reason,reported_by_staff_id,starts_at,created_by,operation_id,created_at)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$8) RETURNING code`, [lab, id, e.id, e.station, workOrder, motivo, reportedBy, iso(at(inicioDias)), actor, op])).rows[0];
    await evento(e, at(inicioDias), actor, op, 'bloqueo', `Bloqueo productivo ${b.code}`, {description: motivo, block: id, workOrder, reportedBy, data: {block_code: b.code}});
    if (liberado) {
      const opL = await operacion(c, config, {actor, command: 'liberarBloqueoEquipo', at: iso(at(liberado.dias))});
      await c.query('UPDATE equipment_blocks SET released_at=$3,released_by=$4,release_note=$5,revision=revision+1 WHERE laboratory_id=$1 AND id=$2',
        [lab, id, iso(at(liberado.dias)), actor, liberado.nota]);
      await evento(e, at(liberado.dias), actor, opL, 'liberacion', `Bloqueo ${b.code} liberado`, {description: liberado.nota, block: id, workOrder});
    } else {
      await c.query(`INSERT INTO notifications(laboratory_id,id,created_at,kind,severity,module,title,body,entity,entity_id,audience_permission)
        VALUES($1,$2,$3,'equipos.bloqueo','critica','equipos',$4,$5,'equipo',$6,'equipos.leer')`, [lab, randomUUID(), iso(at(inicioDias)), `${e.code} bloqueado (${b.code})`, motivo, e.id]);
    }
    return {id, code: b.code};
  }
  // Uso: `n` registros diarios repartidos entre dos días. Reparto en centésimas enteras (sin flotantes): el último
  // registro absorbe el residuo, así la suma es exactamente el total indicado.
  const centesimas = s => {const [i, d = ''] = s.split('.'); return Number(i) * 100 + Number(`${d}00`.slice(0, 2));};
  const decimal = x => `${Math.floor(x / 100)}.${String(x % 100).padStart(2, '0')}`;
  async function uso(e, desdeDias, hastaDias, n, ciclos, horas, operador, actor = ALMACEN_ID) {
    const totalH = centesimas(horas);
    if (!ciclos && !totalH) return;
    const paso = (desdeDias - hastaDias) / n;
    for (let i = 0; i < n; i++) {
      const ultimo = i === n - 1;
      const h = ultimo ? totalH - Math.floor(totalH / n) * (n - 1) : Math.floor(totalH / n);
      const cy = ultimo ? ciclos - Math.floor(ciclos / n) * (n - 1) : Math.floor(ciclos / n);
      if (!h && !cy) continue;
      const ms = at(desdeDias - paso * (i + 0.5));
      const op = await operacion(c, config, {actor, command: 'registrarUsoEquipo', at: iso(ms)});
      await c.query(`INSERT INTO equipment_usage_records(laboratory_id,id,equipment_id,kind,used_on,hours,cycles,operator_staff_id,recorded_by,operation_id,created_at)
        VALUES($1,$2,$3,'registro',$4,$5,$6,$7,$8,$9,$10)`, [lab, randomUUID(), e.id, await dia(ms), decimal(h), cy, operador, actor, op, iso(ms)]);
    }
  }

  const eq = {};
  for (const [key, code, name, type, sede, estacion, resp, brand, model, compra, instalacion, garantia, costo, vida, desgaste, ubicacion] of EQUIPOS) {
    const e = {key, id: sid(`equipo:${key}`), code, station: estacion ? sid(`estacion:${estacion}`) : null, responsible: sid(`personal:${resp}`)};
    eq[key] = e;
    const alta = Date.parse(`${instalacion}T17:00:00Z`);
    const op = await operacion(c, config, {command: 'crearEquipo', at: iso(alta)});
    await c.query(`INSERT INTO equipment(laboratory_id,id,code,name,type_code,site_id,station_id,responsible_staff_id,location,brand,model,serial_number,supplier,
      purchase_date,installation_date,warranty_end,acquisition_cost,useful_life_years,wear_level,wear_assessed_at,notes,created_by,created_at)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23)`, [lab, e.id, code, name, type, sid(`sede:${sede}`), e.station,
      e.responsible, `${ubicacion} (ejemplo)`, brand, model, `SN-EJEMPLO-${key.slice(3)}${compra.slice(2, 4)}`, PROVEEDOR[type], compra, instalacion, garantia, costo, vida,
      desgaste, iso(at(20)), 'Datos de EJEMPLO SINTÉTICOS tomados del prototipo; importes, series y proveedores no son reales.', ADMIN_ID, iso(alta)]);
    await evento(e, alta, ADMIN_ID, op, 'alta', `Alta de equipo ${code}`, {description: name, data: {code, type_code: type}});
    // Plan preventivo: último servicio hace N días; próximo = último + periodicidad (calculado en PostgreSQL).
    const [planName, unidad, valor, umbralC, umbralH, items, diasUltimo, desde, previo] = PLANES[key];
    const checklist = items.map((label, i) => ({id: `c${i + 1}`, label}));
    const plan = {id: sid(`equipo:plan:${key}`), name: planName};
    const opP = await operacion(c, config, {command: 'crearPlanMantenimiento', at: iso(alta + H)});
    const ultimo = await dia(at(diasUltimo));
    await c.query(`INSERT INTO equipment_maintenance_plans(laboratory_id,id,equipment_id,name,frequency_unit,frequency_value,cycles_threshold,hours_threshold,checklist,
      last_done_on,next_due_on,active,created_by,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::date,($10::date+make_interval(months=>$6))::date,$11,$12,$13)`,
      [lab, plan.id, e.id, planName, unidad, valor, umbralC, umbralH, JSON.stringify(checklist), ultimo, key !== 'EQ-08', ADMIN_ID, iso(alta + H)]);
    await evento(e, alta + H, ADMIN_ID, opP, 'plan', `Plan preventivo «${planName}» creado`, {data: {plan_id: plan.id, frequency: `${valor} ${unidad}`}});
    e.plan = plan;
    e.checklist = checklist;
    // Manual técnico (adjunto de la ficha).
    await archivo('equipo', e.id, `manual-${model.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.pdf`, 'manual', 'interna', alta + 2 * H, ADMIN_ID);
    // Uso del periodo anterior (antes del último servicio) y desde el último servicio.
    await uso(e, diasUltimo + 85, diasUltimo + 2, 4, previo[0], previo[1], e.responsible);
    await uso(e, diasUltimo - 1, 1, Math.max(1, Math.min(12, Math.floor((diasUltimo - 2) / 4))), desde[0], desde[1], e.responsible);
    // Último servicio preventivo cerrado con evidencia y costos de ejemplo.
    await orden(e, {plan, kind: 'preventivo', origin: 'plan', title: planName, abiertaDias: diasUltimo + 1, cierre: {dias: diasUltimo,
      resolucion: 'Checklist completado; equipo en parámetros nominales (ejemplo).'}, lineas: COSTOS_PREVENTIVO[key], checklist, assigned: sid('personal:MTO-01')});
    await c.query('UPDATE equipment_maintenance_plans SET last_service_at=$3,revision=revision+1 WHERE laboratory_id=$1 AND id=$2', [lab, plan.id, iso(at(diasUltimo))]);
  }

  // EQ-01: incidencia resuelta con bloqueo liberado (cambio de fresas por desgaste).
  const r01 = await orden(eq['EQ-01'], {kind: 'correctivo', origin: 'incidencia', severity: 'baja', title: 'Desgaste de fresas detectado', abiertaDias: 36,
    description: 'Acabado irregular en coronas de zirconio; se detiene el equipo para cambio de fresas (ejemplo).', reportedBy: sid('personal:EMP-03'),
    cierre: {dias: 35, resolucion: 'Fresas reemplazadas, calibración verificada, equipo liberado (ejemplo).'}, lineas: [['refaccion', 'Fresa de 6 mm (ejemplo)', '2', '900.00']]});
  await bloqueo(eq['EQ-01'], {inicioDias: 36, motivo: 'Cambio de fresas; equipo fuera de operación (ejemplo).', workOrder: r01.id, reportedBy: sid('personal:EMP-03'),
    liberado: {dias: 35, nota: 'Fresas reemplazadas y calibración verificada (ejemplo).'}});
  // EQ-02: preventivo en proceso (estado «mantenimiento»), con el plan vencido hace unos días.
  await c.query('UPDATE equipment_maintenance_plans SET next_due_on=$3::date,revision=revision+1 WHERE laboratory_id=$1 AND id=$2', [lab, eq['EQ-02'].plan.id, await dia(at(8))]);
  await orden(eq['EQ-02'], {plan: eq['EQ-02'].plan, kind: 'preventivo', origin: 'plan', title: 'Preventivo semestral · calibración óptica', abiertaDias: 3, inicioDias: 1,
    assigned: sid('personal:MTO-01'), actor: ALMACEN_ID, checklist: eq['EQ-02'].checklist});
  // EQ-03: falla crítica abierta con bloqueo productivo vigente de su estación (Producción).
  const f03 = await orden(eq['EQ-03'], {kind: 'correctivo', origin: 'falla', severity: 'alta', title: 'Vibración anómala en husillo', abiertaDias: 2,
    description: 'Durante el fresado de un disco de zirconio se detectó vibración fuera de tolerancia; se detuvo el equipo (ejemplo).', reportedBy: sid('personal:EMP-01'),
    assigned: sid('personal:MTO-01')});
  await bloqueo(eq['EQ-03'], {inicioDias: 2, motivo: 'Vibración anómala en husillo durante fresado (ejemplo).', workOrder: f03.id, reportedBy: sid('personal:EMP-01')});
  // EQ-05: falla de severidad media abierta (estado «fallando», sin bloqueo).
  await orden(eq['EQ-05'], {kind: 'correctivo', origin: 'falla', severity: 'media', title: 'Defectos de capa en impresión', abiertaDias: 2,
    description: 'Impresiones con separación de capa; se sospecha rasqueta desgastada. En diagnóstico (ejemplo).', reportedBy: sid('personal:EMP-02')});
  for (const [key, title, sev] of [['EQ-03', 'Vibración anómala en husillo', 'critica'], ['EQ-05', 'Defectos de capa en impresión', 'advertencia']]) {
    await c.query(`INSERT INTO notifications(laboratory_id,id,created_at,kind,severity,module,title,body,entity,entity_id,audience_permission)
      VALUES($1,$2,$3,'equipos.falla',$4,'equipos',$5,$6,'equipo',$7,'equipos.leer')`, [lab, randomUUID(), iso(at(2)), sev, `${eq[key].code} · falla reportada`, title, eq[key].id]);
  }
  // EQ-08: baja por fin de vida útil (plan inactivo; sin pendientes).
  const opB = await operacion(c, config, {command: 'retirarEquipo', at: iso(at(234))});
  await c.query(`UPDATE equipment SET retired_at=$3,retired_by=$4,retirement_reason=$5,replacement_target_date=$6,replacement_note=$7,revision=revision+1
    WHERE laboratory_id=$1 AND id=$2`, [lab, eq['EQ-08'].id, iso(at(234)), ADMIN_ID, 'Fin de vida útil; retirada de producción (ejemplo).',
    await dia(at(-90)), 'Reposición prevista con equipo equivalente (ejemplo).']);
  await evento(eq['EQ-08'], at(234), ADMIN_ID, opB, 'baja', 'Baja de equipo PUL-N-01', {description: 'Fin de vida útil; retirada de producción (ejemplo).'});
}
