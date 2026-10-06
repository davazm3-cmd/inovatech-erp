import {ADMIN_ID, sid} from './_util.js';

// Catálogo de variantes, estaciones, líneas y rutas de EJEMPLO SINTÉTICO. Las rutas siguen las del prototipo
// (apps/web/src/data/rutas.js, ya retirado del frontend) adaptadas: toda versión publicada termina en Calidad → Entrega, como exige el servidor. No son rutas
// aprobadas por el laboratorio (P2 sigue abierto en SPEC-02 §10.3).
const ESTACIONES = [
  ['escaneo', 'Escaneo', 'operativa', 10], ['recepcion', 'Recepción', 'operativa', 20], ['diseno', 'Diseño', 'operativa', 30],
  ['produccion', 'Producción', 'operativa', 40], ['acabado', 'Acabado', 'operativa', 50], ['calidad', 'Calidad', 'calidad', 60], ['entrega', 'Entrega', 'entrega', 70],
];
const RESPONSABLES = {escaneo: 'a0000000-0000-4000-8000-000000000002', recepcion: 'a0000000-0000-4000-8000-000000000002', diseno: 'a0000000-0000-4000-8000-000000000003',
  produccion: 'a0000000-0000-4000-8000-000000000002', acabado: 'a0000000-0000-4000-8000-000000000003', calidad: 'a0000000-0000-4000-8000-000000000004',
  entrega: 'a0000000-0000-4000-8000-000000000006'};
const LINEAS = [['fija', 'Fija'], ['removible', 'Removible'], ['implanto', 'Implanto']];
const CIERRE = [['inspeccion-final', 'Inspección final', 'calidad', 'obligatorio', 15], ['entrega', 'Folio, empaque y entrega', 'entrega', 'obligatorio', 10]];
const RUTAS = [
  {code: 'R-FIJA-001', name: 'Corona de zirconio', line: 'fija', variant: 'Corona unitaria · zirconio', versions: [
    {status: 'archivada', notes: 'Versión inicial.', nodes: [['escaneo', 'Escaneo de modelo', 'escaneo', 'obligatorio', 20], ['diseno-cad', 'Diseño CAD', 'diseno', 'obligatorio', 35],
      ['fresado', 'Fresado de zirconio', 'produccion', 'obligatorio', 45], ['acabado', 'Acabado', 'acabado', 'obligatorio', 25]]},
    {status: 'publicada', notes: 'Añade recepción, sinterizado y verificación de ajuste.', nodes: [['escaneo', 'Escaneo de modelo', 'escaneo', 'obligatorio', 20],
      ['recepcion', 'Recepción y verificación', 'recepcion', 'obligatorio', 10], ['diseno-cad', 'Diseño CAD', 'diseno', 'obligatorio', 35],
      ['fresado', 'Fresado de zirconio', 'produccion', 'obligatorio', 45], ['sinterizado', 'Sinterizado', 'produccion', 'paralelo', 90],
      ['caracterizacion', 'Caracterización estética', 'acabado', 'condicional', 25], ['ajuste', 'Verificación de ajuste', 'acabado', 'obligatorio', 15]]}]},
  {code: 'R-FIJA-002', name: 'Puente metal-cerámica', line: 'fija', variant: 'Puente 3 unidades · metal-cerámica', versions: [
    {status: 'publicada', notes: 'Incluye prueba de estructura antes de cerámica.', nodes: [['escaneo', 'Escaneo de modelo', 'escaneo', 'obligatorio', 25],
      ['recepcion', 'Recepción de modelos', 'recepcion', 'obligatorio', 10], ['encerado', 'Encerado y revestimiento', 'produccion', 'obligatorio', 50],
      ['fundicion', 'Fundición de metal', 'produccion', 'obligatorio', 40], ['prueba-estructura', 'Prueba de estructura', 'acabado', 'decision', 15],
      ['ceramica', 'Aplicación de cerámica', 'acabado', 'obligatorio', 60], ['glaseado', 'Glaseado y acabado', 'acabado', 'obligatorio', 20]]}]},
  {code: 'R-REM-001', name: 'Prótesis total', line: 'removible', variant: 'Prótesis total · acrílico', versions: [
    {status: 'publicada', notes: 'Añade prueba de dientes antes del procesado.', nodes: [['recepcion', 'Recepción de modelos', 'recepcion', 'obligatorio', 15],
      ['diseno', 'Planeación y montaje', 'diseno', 'obligatorio', 30], ['prueba-dientes', 'Prueba de dientes', 'acabado', 'decision', 20],
      ['procesado', 'Procesado acrílico', 'produccion', 'obligatorio', 70], ['pulido', 'Acabado y pulido', 'acabado', 'obligatorio', 25]]}]},
  {code: 'R-REM-002', name: 'Aparatos removibles', line: 'removible', variant: 'Guardas y ortodoncia', versions: [
    {status: 'publicada', notes: 'Ruta genérica de ensayo para guardas y aparatos.', nodes: [['escaneo', 'Escaneo', 'escaneo', 'obligatorio', 15],
      ['recepcion', 'Recepción', 'recepcion', 'obligatorio', 10], ['termoformado', 'Termoformado / procesado', 'produccion', 'obligatorio', 40],
      ['pulido', 'Recorte y pulido', 'acabado', 'obligatorio', 20]]}]},
  {code: 'R-IMP-001', name: 'Barra de fijación sobre implantes', line: 'implanto', variant: 'Barra · 4 implantes · titanio', versions: [
    {status: 'publicada', notes: 'Incluye verificación de tornillos tras fresado.', nodes: [['escaneo', 'Escaneo de modelo', 'escaneo', 'obligatorio', 30],
      ['recepcion', 'Recepción de componentes', 'recepcion', 'obligatorio', 15], ['diseno-barra', 'Diseño CAD de barra', 'diseno', 'obligatorio', 50],
      ['fresado-ti', 'Fresado de titanio', 'produccion', 'obligatorio', 60], ['tornillos', 'Verificación de tornillos', 'acabado', 'obligatorio', 20],
      ['revestimiento', 'Revestimiento composite', 'acabado', 'condicional', 30]]}]},
  {code: 'R-IMP-002', name: 'Corona sobre implante atornillada', line: 'implanto', variant: 'Corona unitaria · implante · atornillada', versions: [
    {status: 'publicada', notes: 'Versión de ensayo con prueba de ajuste en Acabado.', nodes: [['escaneo', 'Escaneo de modelo', 'escaneo', 'obligatorio', 25],
      ['recepcion', 'Recepción de componentes', 'recepcion', 'obligatorio', 10], ['diseno-cad', 'Diseño CAD', 'diseno', 'obligatorio', 40],
      ['fresado', 'Fresado', 'produccion', 'obligatorio', 50], ['prueba-ajuste', 'Prueba de ajuste', 'acabado', 'obligatorio', 15]]},
    {status: 'borrador', notes: 'Borrador: falta definir el nodo de prueba en boca.', nodes: [['escaneo', 'Escaneo de modelo', 'escaneo', 'obligatorio', 25],
      ['diseno-cad', 'Diseño CAD', 'diseno', 'obligatorio', 40], ['fresado', 'Fresado', 'produccion', 'obligatorio', 50]]}]},
  {code: 'R-SRV-001', name: 'Servicios de modelo', line: 'fija', variant: 'Modelos y servicios', versions: [
    {status: 'publicada', notes: 'Ruta genérica de ensayo para servicios.', nodes: [['recepcion', 'Recepción', 'recepcion', 'obligatorio', 10],
      ['vaciado', 'Vaciado y recorte', 'produccion', 'obligatorio', 30], ['acabado', 'Acabado', 'acabado', 'obligatorio', 10]]}]},
];
// Variantes de catálogo SINTÉTICAS (nombres del prototipo) → ruta propuesta. Receta: [SKU, cantidad por unidad, nodo].
export const VARIANTES = [
  ['fija', 'Corona de zirconio', 'R-FIJA-001', [['SKU-ZIR-DISCO', '1', 'fresado'], ['SKU-COLORANTE', '0.2', 'caracterizacion']]],
  ['fija', 'Corona metal-cerámica', 'R-FIJA-002', [['SKU-COCR', '3', 'fundicion'], ['SKU-PORC-OPACA', '6', 'ceramica']]],
  ['fija', 'Puente metal-cerámica', 'R-FIJA-002', [['SKU-COCR', '5', 'fundicion'], ['SKU-PORC-OPACA', '10', 'ceramica']]],
  ['fija', 'Puente de zirconio', 'R-FIJA-001', [['SKU-ZIR-DISCO', '1', 'fresado']]],
  ['fija', 'Carilla de porcelana', 'R-FIJA-001', [['SKU-PORC-OPACA', '2', 'caracterizacion']]],
  // Toda variante de categoría crítica (fija, removible, implante) necesita receta: sin ella, el evento de la orden
  // queda en cuarentena para resolución autorizada (regla heredada de demanda efectiva).
  ['fija', 'Inlay de composite', 'R-FIJA-001', [['SKU-RESINA', '2', 'caracterizacion']]],
  ['removible', 'Prótesis total', 'R-REM-001', [['SKU-RESINA', '20', 'procesado']]],
  ['removible', 'Prótesis parcial acrílica', 'R-REM-001', [['SKU-RESINA', '12', 'procesado']]],
  ['removible', 'Esquelético', 'R-REM-001', [['SKU-COCR', '8', 'procesado']]],
  ['removible', 'Rebase de prótesis', 'R-REM-001', [['SKU-RESINA', '6', 'procesado']]],
  ['removible', 'Prótesis parcial flexible', 'R-REM-001', [['SKU-RESINA', '10', 'procesado']]],
  ['implante', 'Corona sobre implante', 'R-IMP-002', [['SKU-ZIR-DISCO', '1', 'fresado'], ['SKU-TORNILLO', '1', 'prueba-ajuste']]],
  ['implante', 'Barra de fijación', 'R-IMP-001', [['SKU-COCR', '8', 'fresado-ti'], ['SKU-TORNILLO', '4', 'tornillos']]],
  ['implante', 'Prótesis híbrida', 'R-IMP-001', [['SKU-RESINA', '25', 'revestimiento'], ['SKU-TORNILLO', '4', 'tornillos']]],
  ['ortodoncia', 'Retenedor', 'R-REM-002', []],
  ['guardas', 'Guarda oclusal', 'R-REM-002', [['SKU-RESINA', '8', 'termoformado']]],
  ['servicios', 'Modelo de trabajo', 'R-SRV-001', []],
];
const RUTA_BASE = {fija: 'R-FIJA-001', removible: 'R-REM-001', implante: 'R-IMP-001', ortodoncia: 'R-REM-002', guardas: 'R-REM-002', servicios: 'R-SRV-001'};
const RUTA_DENTAL = {'dental-v1/bridge': 'R-FIJA-002', 'dental-v1/total': 'R-REM-001', 'dental-v1/mixed': 'R-FIJA-001'};

export async function sembrar(c, config) {
  const lab = config.labId;
  for (const [code, label, kind, ordinal] of ESTACIONES) {
    await c.query('INSERT INTO stations(laboratory_id,id,code,label,kind,ordinal,responsible_user_id) VALUES($1,$2,$3,$4,$5,$6,$7)',
      [lab, sid(`estacion:${code}`), code, label, kind, ordinal, RESPONSABLES[code]]);
  }
  for (const [code, label] of LINEAS) await c.query('INSERT INTO production_lines(laboratory_id,id,code,label) VALUES($1,$2,$3,$4)', [lab, sid(`linea:${code}`), code, label]);
  for (const r of RUTAS) {
    const routeId = sid(`ruta:${r.code}`);
    await c.query('INSERT INTO production_routes(laboratory_id,id,code,name,line_id,variant) VALUES($1,$2,$3,$4,$5,$6)', [lab, routeId, r.code, r.name, sid(`linea:${r.line}`), r.variant]);
    let version = 0;
    for (const v of r.versions) {
      version += 1;
      await c.query("INSERT INTO route_versions(laboratory_id,route_id,version,status,notes,created_by,created_at) VALUES($1,$2,$3,'borrador',$4,$5,now()-make_interval(days=>$6))",
        [lab, routeId, version, v.notes, ADMIN_ID, 60 - version * 15]);
      const nodes = v.status === 'borrador' ? v.nodes : [...v.nodes, ...CIERRE];
      let ordinal = 0;
      for (const [code, label, station, type, minutes] of nodes) {
        await c.query('INSERT INTO route_nodes(laboratory_id,route_id,version,ordinal,node_code,label,station_id,node_type,estimated_minutes) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',
          [lab, routeId, version, ordinal += 1, code, label, sid(`estacion:${station}`), type, minutes]);
      }
      if (v.status !== 'borrador') {
        await c.query("UPDATE route_versions SET status='publicada',published_by=$4,published_at=created_at+interval '1 day' WHERE laboratory_id=$1 AND route_id=$2 AND version=$3",
          [lab, routeId, version, ADMIN_ID]);
      }
      if (v.status === 'archivada') await c.query("UPDATE route_versions SET status='archivada',archived_at=now()-interval '20 days' WHERE laboratory_id=$1 AND route_id=$2 AND version=$3", [lab, routeId, version]);
    }
  }
  // Variantes nuevas con su receta (cantidades por unidad de trabajo, SINTÉTICAS) y su ruta propuesta.
  const skus = Object.fromEntries((await c.query('SELECT code,id,unit FROM skus WHERE laboratory_id=$1', [lab])).rows.map(s => [s.code, s]));
  for (const [category, name, route, recipe] of VARIANTES) {
    const itemId = sid(`variante:${name}`);
    await c.query('INSERT INTO catalog_items(laboratory_id,id,category) VALUES($1,$2,$3)', [lab, itemId, category]);
    await c.query("INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic) VALUES($1,$2,1,$3,'unidad','sin-detalles-v1',true)",
      [lab, itemId, `${name} · EJEMPLO`]);
    if (recipe.length) {
      await c.query("INSERT INTO recipe_versions(laboratory_id,catalog_item_id,catalog_item_version,recipe_version,reason,synthetic,source) VALUES($1,$2,1,1,'Receta de EJEMPLO SINTÉTICA (perfil erp)',true,'sintetica')", [lab, itemId]);
      let line = 0;
      for (const [sku, qty, node] of recipe) {
        await c.query('INSERT INTO recipe_lines(laboratory_id,catalog_item_id,catalog_item_version,recipe_version,line,sku_id,quantity,unit,route_node) VALUES($1,$2,1,1,$3,$4,$5,$6,$7)',
          [lab, itemId, line += 1, skus[sku].id, qty, skus[sku].unit, node]);
      }
      await c.query('INSERT INTO recipes(laboratory_id,catalog_item_id,catalog_item_version,current_recipe_version) VALUES($1,$2,1,1)', [lab, itemId]);
    }
  }
  // Ruta propuesta para todas las variantes del catálogo (incluidas las del primer incremento).
  const items = (await c.query(`SELECT i.id,i.category,v.display_name,v.details_schema_version FROM catalog_items i
    JOIN catalog_item_versions v ON (v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version) WHERE i.laboratory_id=$1`, [lab])).rows;
  for (const it of items) {
    const variante = VARIANTES.find(v => `${v[1]} · EJEMPLO` === it.display_name);
    const route = variante?.[2] ?? RUTA_DENTAL[it.details_schema_version] ?? RUTA_BASE[it.category];
    const line = RUTAS.find(r => r.code === route).line;
    await c.query('INSERT INTO catalog_item_routing(laboratory_id,catalog_item_id,line_id,route_id) VALUES($1,$2,$3,$4)', [lab, it.id, sid(`linea:${line}`), sid(`ruta:${route}`)]);
  }
  // Checklist de inspección final: criterios GENÉRICOS de ejemplo (no hay criterios clínicos confirmados).
  const checklist = sid('checklist:inspeccion-final');
  await c.query("INSERT INTO quality_checklists(laboratory_id,id,code,name,current_version) VALUES($1,$2,'inspeccion-final','Inspección final',1)", [lab, checklist]);
  await c.query(`INSERT INTO quality_checklist_versions(laboratory_id,checklist_id,version,items,reason,created_by) VALUES($1,$2,1,$3,
    'Criterios de EJEMPLO SINTÉTICOS tomados del prototipo; el laboratorio define los reales',$4)`, [lab, checklist, JSON.stringify([
    {id: 'ajuste', label: 'Ajuste y asentamiento', type: 'check', required: true},
    {id: 'oclusion', label: 'Oclusión y contactos', type: 'check', required: true},
    {id: 'color', label: 'Color y estética', type: 'check', required: false},
    {id: 'acabado', label: 'Acabado superficial', type: 'check', required: false},
    {id: 'identificacion', label: 'Identificación del caso', type: 'check', required: true},
    {id: 'observaciones', label: 'Observaciones', type: 'text', required: false},
  ]), ADMIN_ID]);
}
