import {ADMIN_ID, RECEPCION_ID, sid, operacion} from './_util.js';
import {IDENTIDADES} from './identidades.js';

// Clientes, dentistas y precios de EJEMPLO (nombres ficticios del prototipo; teléfonos, correos y direcciones de
// ensayo). Precios SINTÉTICOS (Configuración → Precios); el laboratorio los define.
const PRECIOS = {
  'Corona de zirconio · EJEMPLO': '2400.00', 'Corona metal-cerámica · EJEMPLO': '1850.00', 'Puente metal-cerámica · EJEMPLO': '1850.00',
  'Puente de zirconio · EJEMPLO': '2400.00', 'Carilla de porcelana · EJEMPLO': '2600.00', 'Inlay de composite · EJEMPLO': '1200.00',
  'Prótesis total · EJEMPLO': '5200.00', 'Prótesis parcial acrílica · EJEMPLO': '4200.00', 'Esquelético · EJEMPLO': '4800.00',
  'Rebase de prótesis · EJEMPLO': '1500.00', 'Prótesis parcial flexible · EJEMPLO': '4500.00', 'Corona sobre implante · EJEMPLO': '3200.00',
  'Barra de fijación · EJEMPLO': '9500.00', 'Prótesis híbrida · EJEMPLO': '18000.00',
  'fija · EJEMPLO SINTÉTICO': '2000.00', 'removible · EJEMPLO SINTÉTICO': '4000.00', 'implante · EJEMPLO SINTÉTICO': '3000.00',
  'Puente fijo · ensayo dental': '1850.00', 'Prótesis total superior convencional · ensayo dental': '5200.00', 'Coronas · soportes mixtos · ensayo dental': '2400.00',
};
export const CLINICAS = [
  {key: 'CL-01', name: 'Dental Premium Norte', legal: 'Dental Premium (ejemplo) S.A. de C.V.', status: 'activo', site: 'norte', days: 30, limit: '8000.00',
    channels: ['whatsapp', 'email'], portal: ['dentistas', 'clinica', ['ordenes', 'estado_cuenta', 'historial', 'tipos_trabajo', 'alertas']],
    contacts: [['Lic. Andrea Vega', 'Recepción / coordinación', false, true], ['C.P. Mario León', 'Pagos y facturación', true, false]]},
  {key: 'CL-02', name: 'Centro Dental Sonrisa Centro', legal: 'Sonrisa Centro (ejemplo) S.C.', status: 'activo', site: 'centro', days: 30, limit: '6000.00',
    channels: ['telefono', 'email'], portal: ['ambos', 'laboratorio', ['ordenes', 'estado_cuenta', 'historial']],
    contacts: [['Lic. Beatriz Soto', 'Administración', true, true]]},
  {key: 'CL-03', name: 'Implantología Sur Especializada', legal: 'Implantología Sur (ejemplo) S.A.', status: 'activo', site: 'sur', days: 45, limit: '12000.00',
    channels: ['email'], portal: ['solo_clinica', 'ambos', ['ordenes', 'estado_cuenta', 'tipos_trabajo']],
    contacts: [['Dr. Andrés Paredes', 'Director clínico', false, true], ['Lic. Carla Ruiz', 'Pagos y facturación', true, false]]},
  {key: 'CL-04', name: 'Clínica Villanueva & Ríos', legal: 'Villanueva Ríos (ejemplo) S.C.', status: 'activo', site: 'centro', days: 30, limit: '4000.00',
    channels: ['whatsapp'], portal: ['dentistas', 'clinica', ['ordenes', 'historial', 'alertas']],
    contacts: [['Lic. Daniel Cruz', 'Recepción', false, true]]},
  {key: 'CL-05', name: 'Dental Express Polanco', legal: null, status: 'prospecto', site: 'norte', days: null, limit: null,
    channels: ['telefono'], portal: ['dentistas', 'laboratorio', ['ordenes', 'alertas']],
    contacts: [['Dr. Ricardo Salas', 'Contacto inicial', true, true]]},
  {key: 'CL-06', name: 'Ortodoncia Coyoacán', legal: 'Ortodoncia Coyoacán (ejemplo) S.C.', status: 'suspendido', site: 'sur', days: 15, limit: '0.00',
    channels: ['email'], portal: ['dentistas', 'laboratorio', ['ordenes', 'estado_cuenta', 'historial']],
    contacts: [['Lic. Elena Torres', 'Administración', true, true]]},
  // H-62 (auditoría del 2026-10-06): casos de precio que el resto de la semilla no ejercita. CL-07 cotiza con la lista general.
  // C1 (David, 2026-11-09): una sola lista de precios, sin segmentos. CL-08 tiene lista propia («precio especial del cliente»).
  {key: 'CL-07', name: 'Clínica Dental Convenio Oriente', legal: 'Convenio Oriente (ejemplo) S.C.', status: 'activo', site: 'centro', days: 30, limit: '5000.00',
    channels: ['email'], portal: ['dentistas', 'laboratorio', ['ordenes', 'estado_cuenta', 'historial']],
    contacts: [['Lic. Fabiola Mora', 'Administración', true, true]]},
  {key: 'CL-08', name: 'Clínica Dental Lista Especial Poniente', legal: 'Lista Especial Poniente (ejemplo) S.C.', status: 'activo', list: 'especial-cl08',
    site: 'norte', days: 30, limit: '5000.00', channels: ['telefono'], portal: ['dentistas', 'laboratorio', ['ordenes', 'estado_cuenta', 'historial']],
    contacts: [['Lic. Gerardo Peña', 'Administración', true, true]]},
];
// [clave, nombre, especialidad, clasificación, clínica | null (independiente), preferencias técnicas]
export const DOCTORES = [
  ['DOC-01', 'Dra. María Fernández', 'prostodoncia', 'a', 'CL-01', ['Coronas de zirconio monolítico para sector posterior', 'Márgenes en chamfer']],
  ['DOC-02', 'Dr. Carlos Mendoza', 'removible', 'a', 'CL-01', ['Dientes acrílicos de alta resistencia']],
  ['DOC-03', 'Dra. Lucía Herrera', 'implantologia', 'a', 'CL-02', ['Pilares personalizados de titanio']],
  ['DOC-04', 'Dr. Jorge Camacho', 'removible', 'b', 'CL-02', ['Esqueléticos de cromo-cobalto']],
  ['DOC-05', 'Dr. Andrés Paredes', 'implantologia', 'b', 'CL-03', ['Prótesis híbridas atornilladas']],
  ['DOC-06', 'Dra. Sofía Villanueva', 'prostodoncia', 'a', 'CL-04', ['Carillas de disilicato', 'Fotografía con guía de color']],
  ['DOC-07', 'Dra. Paola Ríos', 'prostodoncia', 'c', 'CL-04', ['Coronas metal-cerámicas']],
  ['DOC-08', 'Dr. Ricardo Salas', 'general', 'riesgo', 'CL-06', ['Sin preferencias registradas']],
  ['DOC-09', 'Dr. Manuel Cifuentes', 'prostodoncia', 'nuevo', null, ['Coronas de zirconio']],
  ['DOC-10', 'Dra. Fernanda Ortega', 'removible', 'nuevo', null, ['Prótesis flexibles']],
  ['DOC-11', 'Dr. Héctor Ibarra', 'prostodoncia', 'b', 'CL-07', ['Coronas de zirconio']],
  ['DOC-12', 'Dra. Irene Navarro', 'general', 'b', 'CL-08', ['Sin preferencias registradas']],
];

export async function sembrar(c, config) {
  const lab = config.labId;
  // Listas de precios.
  await c.query("INSERT INTO price_lists(laboratory_id,id,code,name,is_default) VALUES($1,$2,'GENERAL','Lista general · EJEMPLO',true)", [lab, sid('lista:general')]);
  await c.query("INSERT INTO price_lists(laboratory_id,id,code,name) VALUES($1,$2,'ESPECIAL','Lista especial · EJEMPLO')", [lab, sid('lista:premium')]);
  const items = (await c.query(`SELECT i.id,v.display_name FROM catalog_items i JOIN catalog_item_versions v ON (v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version)
    WHERE i.laboratory_id=$1`, [lab])).rows;
  // Lista propia de CL-08 (H-62): los precios de la general con 5 % menos, como ejemplo de precio especial.
  await c.query("INSERT INTO price_lists(laboratory_id,id,code,name) VALUES($1,$2,'ESPECIAL-CL08','Lista especial Poniente · EJEMPLO')", [lab, sid('lista:especial-cl08')]);
  for (const it of items) {
    const price = PRECIOS[it.display_name];
    if (!price) continue;
    await c.query('INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price) VALUES($1,$2,$3,$4)', [lab, sid('lista:general'), it.id, price]);
    await c.query('INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price) VALUES($1,$2,$3,round($4::numeric*0.9,2))', [lab, sid('lista:premium'), it.id, price]);
    await c.query('INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price) VALUES($1,$2,$3,round($4::numeric*0.95,2))', [lab, sid('lista:especial-cl08'), it.id, price]);
  }
  // Clínicas (clientes responsables) con perfil, contactos y configuración de portal.
  let n = 0;
  for (const cl of CLINICAS) {
    const id = sid(`cliente:${cl.key}`);
    n += 1;
    await c.query("INSERT INTO customers(laboratory_id,id,kind,display_name) VALUES($1,$2,'clinic',$3)", [lab, id, cl.name]);
    await c.query(`INSERT INTO customer_profiles(laboratory_id,customer_id,code,legal_name,status,address,phone,email,schedule,preferred_channels,credit_days,credit_limit,site_id,zone_code,price_list_id)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`, [lab, id, `CLN-${String(n).padStart(3, '0')}`, cl.legal, cl.status, `Dirección de ensayo ${n}`,
      `+52 00 0000 ${String(1000 + n)}`, `contacto${n}@example.invalid`, 'Lun–Vie 09:00–18:00', cl.channels, cl.days, cl.limit, sid(`sede:${cl.site}`), cl.site,
      cl.list ? sid(`lista:${cl.list}`) : null]);
    let k = 0, billing = null;
    for (const [name, role, isBilling, isPrimary] of cl.contacts) {
      const cid = sid(`contacto:${cl.key}:${k += 1}`);
      await c.query('INSERT INTO customer_contacts(laboratory_id,id,customer_id,name,role_label,phone,email,is_billing,is_primary) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',
        [lab, cid, id, name, role, `+52 00 0000 ${String(2000 + n * 10 + k)}`, `contacto${n}-${k}@example.invalid`, isBilling, isPrimary]);
      if (isBilling) billing = cid;
    }
    await c.query('INSERT INTO customer_portal_settings(laboratory_id,customer_id,who_creates_orders,who_approves_charges,visibility,billing_contact_id) VALUES($1,$2,$3,$4,$5,$6)',
      [lab, id, cl.portal[0], cl.portal[1], cl.portal[2], billing]);
  }
  // Dentistas (solicitantes) y sus vínculos; los independientes son además su propio cliente.
  n = 0;
  for (const [key, name, specialty, klass, clinic, prefs] of DOCTORES) {
    const id = sid(`dentista:${key}`);
    n += 1;
    await c.query('INSERT INTO dentists(laboratory_id,id,display_name) VALUES($1,$2,$3)', [lab, id, name]);
    await c.query(`INSERT INTO dentist_profiles(laboratory_id,dentist_id,code,specialty,phone,email,preferred_channel,classification,preferences) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [lab, id, `DOC-${String(n).padStart(3, '0')}`, specialty, `+52 00 0000 ${String(3000 + n)}`, `doctor${n}@example.invalid`, n % 2 ? 'whatsapp' : 'email', klass,
        {tecnicas: prefs, entrega: {horario: 'Antes de 13:00', frecuencia: 'Lun, Mié, Vie', via: 'Mensajería del laboratorio', observaciones: null},
          comunicacion: {canal: n % 2 ? 'whatsapp' : 'email', horario: 'Matutino', reportes: 'Semanal', copia: null}}]);
    let customer = clinic ? sid(`cliente:${clinic}`) : sid(`cliente:${key}`);
    if (!clinic) {
      await c.query("INSERT INTO customers(laboratory_id,id,kind,display_name) VALUES($1,$2,'independent_dentist',$3)", [lab, customer, `Consultorio ${name}`]);
      await c.query(`INSERT INTO customer_profiles(laboratory_id,customer_id,code,status,phone,email,preferred_channels,credit_days,site_id,zone_code)
        VALUES($1,$2,$3,'activo',$4,$5,'{whatsapp}',15,$6,'centro')`, [lab, customer, `IND-${String(n).padStart(3, '0')}`, `+52 00 0000 ${String(4000 + n)}`,
        `consultorio${n}@example.invalid`, sid('sede:centro')]);
      await c.query("INSERT INTO customer_portal_settings(laboratory_id,customer_id,visibility) VALUES($1,$2,ARRAY['ordenes','estado_cuenta'])", [lab, customer]);
    }
    await c.query('INSERT INTO customer_dentists(laboratory_id,customer_id,dentist_id) VALUES($1,$2,$3)', [lab, customer, id]);
  }
  // Cliente tipo «laboratorio» de ejemplo (CX-09, 2026-11-28): dentista con fresadora y laboratorio propio que solo pide el diseño; su ficha
  // de doctor lleva su mismo nombre. Solo segmenta: sin lista de precios ni segmento de precio propios.
  {
    const id = sid('dentista:TEC-01'), customer = sid('cliente:TEC-01'), name = 'Dr. Ramiro Ejemplo';
    await c.query('INSERT INTO dentists(laboratory_id,id,display_name) VALUES($1,$2,$3)', [lab, id, name]);
    await c.query(`INSERT INTO dentist_profiles(laboratory_id,dentist_id,code,phone,email,preferred_channel) VALUES($1,$2,'TEC-01','+52 00 0000 3099','tecnico1@example.invalid','whatsapp')`, [lab, id]);
    await c.query("INSERT INTO customers(laboratory_id,id,kind,display_name) VALUES($1,$2,'laboratorio',$3)", [lab, customer, name]);
    await c.query(`INSERT INTO customer_profiles(laboratory_id,customer_id,code,status,phone,email,preferred_channels,credit_days,site_id,zone_code)
      VALUES($1,$2,'TEC-01','activo','+52 00 0000 4099','tecnico1@example.invalid','{whatsapp}',15,$3,'centro')`, [lab, customer, sid('sede:centro')]);
    await c.query("INSERT INTO customer_portal_settings(laboratory_id,customer_id,visibility) VALUES($1,$2,ARRAY['ordenes','estado_cuenta'])", [lab, customer]);
    await c.query('INSERT INTO customer_dentists(laboratory_id,customer_id,dentist_id) VALUES($1,$2,$3)', [lab, customer, id]);
  }
  // Dentistas A y B del primer incremento: dentistas independientes con contexto propio para capturar en /ordenes.
  const legacy = (await c.query(`SELECT d.id AS dentist_id,d.display_name,l.user_id FROM dentists d JOIN user_dentist_links l ON (l.laboratory_id,l.dentist_id)=(d.laboratory_id,d.id)
    WHERE d.laboratory_id=$1 ORDER BY d.display_name`, [lab])).rows;
  for (const d of legacy) {
    const customer = sid(`cliente:legado:${d.dentist_id}`);
    await c.query("INSERT INTO customers(laboratory_id,id,kind,display_name) VALUES($1,$2,'independent_dentist',$3)", [lab, customer, `Consultorio ${d.display_name}`]);
    await c.query("INSERT INTO customer_profiles(laboratory_id,customer_id,status,credit_days,site_id) VALUES($1,$2,'activo',15,$3)", [lab, customer, sid('sede:centro')]);
    await c.query('INSERT INTO customer_dentists(laboratory_id,customer_id,dentist_id) VALUES($1,$2,$3)', [lab, customer, d.dentist_id]);
    const ctx = sid(`contexto:independiente:${d.user_id}`);
    await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,dentist_id) VALUES($1,$2,$3,'independent_dentist',$4,$5)", [lab, ctx, d.user_id, customer, d.dentist_id]);
    for (const p of ['orders.create', 'orders.read', 'orders.economy.read']) await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission) VALUES($1,$2,$3)', [lab, ctx, p]);
  }
  // Portal de CL-01 confirmado para Captura (R-26): la clínica entra con los usuarios de ejemplo de identidades.js. Se
  // escribe lo mismo que capture_save_policy (siguiente versión de la política y su confirmación), sin cambiar quién crea órdenes.
  const portalCl01 = CLINICAS.find((cl) => cl.key === 'CL-01').portal;
  const revCl01 = Number((await c.query('SELECT revision FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2', [lab, sid('cliente:CL-01')])).rows[0].revision) + 1;
  await c.query(`INSERT INTO customer_portal_policy_versions(laboratory_id,customer_id,revision,who_creates_orders,clinic_approves_orders,visibility,budget_visibility,budget_user_id,branch_required,actor_id,reason)
    VALUES($1,$2,$6,$3,false,$4,'todos',NULL,false,$5,'Política de EJEMPLO SINTÉTICA para probar el portal; confirmar con el laboratorio')`, [lab, sid('cliente:CL-01'), portalCl01[0], portalCl01[2], ADMIN_ID, revCl01]);
  await c.query("UPDATE customer_portal_settings SET revision=$3,capture_confirmed_at=clock_timestamp(),clinic_approves_orders=false,budget_visibility='todos' WHERE laboratory_id=$1 AND customer_id=$2",
    [lab, sid('cliente:CL-01'), revCl01]);
  for (const u of IDENTIDADES.filter((x) => x.portal)) {
    await c.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)', [lab, u.userId, `${u.nombre} ${u.apellido}`]);
    await c.query('INSERT INTO user_identities(laboratory_id,user_id,issuer,subject) VALUES($1,$2,$3,$4)', [lab, u.userId, config.issuer, u.subject]);
    const ctx = sid(`contexto:portal:${u.username}`);
    await c.query('INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,dentist_id) VALUES($1,$2,$3,$4,$5,$6)',
      [lab, ctx, u.userId, u.portal.kind, sid(`cliente:${u.portal.cliente}`), u.portal.dentista ? sid(`dentista:${u.portal.dentista}`) : null]);
    for (const p of u.portal.permisos) await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission) VALUES($1,$2,$3)', [lab, ctx, p]);
  }
  // DEC-CAP-66: una recepción explícita para todos los clientes activos, incluidos los dados de alta después.
  // Cada orden conserva el cliente elegido y el servidor valida su vínculo activo con el dentista.
  const receptionContext = sid('contexto:recepcion:global');
  await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty) VALUES($1,$2,$3,'lab_staff',NULL,'reception')",
    [lab, receptionContext, RECEPCION_ID]);
  for (const p of ['orders.create', 'orders.read']) await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission) VALUES($1,$2,$3)', [lab, receptionContext, p]);
  // Notas y alertas CRM de ejemplo.
  const notas = [['cliente', 'CL-01', 'nota', null, 'Prefiere entregas antes del mediodía (ejemplo).'],
    ['cliente', 'CL-06', 'alerta', 'critica', 'Cuenta suspendida: revisar saldo antes de aceptar nuevas órdenes (ejemplo).'],
    ['dentista', 'DOC-08', 'alerta', 'advertencia', 'Solicita confirmar tono por fotografía (ejemplo).'],
    ['dentista', 'DOC-01', 'nota', null, 'Envía escaneos intraorales en STL (ejemplo).']];
  for (const [entity, key, kind, severity, body] of notas) {
    const op = await operacion(c, config, {actor: ADMIN_ID, command: 'registrarNotaCrm'});
    await c.query('INSERT INTO crm_notes(laboratory_id,id,entity,entity_id,kind,severity,body,author_id,operation_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',
      [lab, sid(`nota:${key}:${body}`), entity, sid(`${entity === 'cliente' ? 'cliente' : 'dentista'}:${key}`), kind, severity, body, ADMIN_ID, op]);
  }
}
