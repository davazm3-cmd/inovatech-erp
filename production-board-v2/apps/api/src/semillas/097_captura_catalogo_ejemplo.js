import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {ADMIN_ID} from './_util.js';
import {claveBusquedaConcepto} from '../../../../shared/captura-catalogo.mjs';

// Catálogo de EJEMPLO de Captura de orden (SPEC R-06, CA-006). Todo lleva «(ejemplo)»; los precios y días salen solo de
// tests/oraculo/vertice/1_laboratorio_y_catalogo.json (precios inventados). Una instalación real no pasa por aquí
// (npm run instalar no siembra ejemplos). Idempotente: un concepto con el mismo nombre no se vuelve a crear.
// OMITIDO por falta de dato en la SPEC: plantilla opcional de estructura del removible (R-06) sin lugar definido en el
// modelo, demás conceptos del JSON (extras, materiales, colores, pruebas) y reparaciones sin precio en el JSON.
const fuente = JSON.parse(readFileSync(new URL('../../../../tests/oraculo/vertice/1_laboratorio_y_catalogo.json', import.meta.url), 'utf8'));
const dato = codigo => {
  const f = fuente.catalogo.find(x => x.codigo === codigo);
  if (!f || f.precio === null) throw new Error(`Fuente de catálogo sin precio: ${codigo}`);
  return f;
};
const precio = codigo => `${dato(codigo).precio}.00`;

const rol = (role, normal = false, ausente = false) => ({role, admits_normal: normal, admits_ausente: ausente, admits_implante: false});
const base = (patch = {}) => ({category: 'fija', display_name: '', unit: 'conjunto', details_schema_version: 'sin-detalles-v1', synthetic: true,
  enabled: true, concept_class: 'principal', charge_unit: 'pieza', material_mode: 'no_aplica', restoration_kind: 'definitiva', business_days: 0,
  implant_data_policy: null, retention: null, odontogram_symbol: null, odontogram_color: null,
  clinical_fields: [], size_axis: null, cut_points: [], separates_extension: null, clasp_includable: null,
  suggested_proof_codes: [], roles: [rol('unidad', true)], cells: [], ...patch});

// Tabla del removible (SPEC §7.5): [nombre, cortes, separa extensión, celdas activas {clave: código del JSON}]
const removibles = [
  ['Parcial acrílica termocurable (ejemplo)', [3, 7], true, {'unilateral-1': 'pa_uni_1_3', 'bilateral-1': 'pa_bi_hasta_3', 'bilateral-4': 'pa_bi_4_7', 'bilateral-8': 'pa_bi_8_mas'}],
  ['Esquelético Cr-Co (ejemplo)', [3, 7], true, {'unilateral-1': 'es_uni_1_3', 'bilateral-1': 'es_bi_hasta_3', 'bilateral-4': 'es_bi_4_7', 'bilateral-8': 'es_bi_8_mas'}],
  ['Esquelético PEEK (ejemplo)', [], true, {'bilateral-1': 'es_peek'}],
  ['Flexible sin metal (ejemplo)', [3, 7], true, {'unilateral-1': 'fx_uni_1_3', 'bilateral-1': 'fx_bi_hasta_3', 'bilateral-4': 'fx_bi_4_7', 'bilateral-8': 'fx_bi_8_mas'}],
  ['Flexible con estructura Cr-Co (ejemplo)', [3], true, {'bilateral-1': 'fxc_bi_hasta_3', 'bilateral-4': 'fxc_bi_4_mas'}],
  ['Provisional autocurable (ejemplo)', [3], false, {'sin_separar-1': 'prov_1_3', 'sin_separar-4': 'prov_4_mas'}],
];
function celdas(cortes, separa, activas) {
  const rangos = [0, ...cortes].map((d, i) => ({from: d + 1, to: cortes[i] ?? null}));
  const exts = separa ? ['unilateral', 'bilateral'] : ['sin_separar'];
  return exts.flatMap(extension => rangos.map(r => ({extension, from_pieces: r.from, to_pieces: r.to, active: false, charge_unit: 'protesis',
    business_days: null, included_pieces: null, all_pieces_included: true, included_clasps: null, all_clasps_included: true,
    price_key: `${extension}-${r.from}`})));
}

export async function sembrar(c, config) {
  const lab = config.labId;
  const lista = (await c.query('SELECT id FROM price_lists WHERE laboratory_id=$1 AND is_default AND active LIMIT 1', [lab])).rows[0]?.id;
  if (!lista) throw new Error('097: falta la lista de precios predeterminada (semilla 020)');
  const existe = nombre => c.query('SELECT 1 FROM catalog_items i JOIN catalog_item_versions v ON (v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version) WHERE i.laboratory_id=$1 AND v.display_name=$2', [lab, nombre]).then(r => r.rowCount > 0);
  const guardar = async (id, revision, def) => {
    const op = randomUUID();
    await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash) VALUES($1,$2,$3,'guardarConceptoCaptura',$4)", [lab, ADMIN_ID, op, `semilla-097-${op}`]);
    const r = await c.query('SELECT public.captura_guardar_concepto($1,$2,$3,$4,$5,$6)::text AS version', [lab, ADMIN_ID, op, id, revision, JSON.stringify({...def, search_key: claveBusquedaConcepto(def.display_name)})]);
    await c.query("UPDATE operations SET status='confirmed',http_status=200,result=$4 WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3", [lab, ADMIN_ID, op, {operation_id: op, semilla: true}]);
    return Number(r.rows[0].version);
  };
  const poner = (item, key, p, dias) => c.query('INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price,zero_declared) VALUES($1,$2,$3,$4,$5,false) ON CONFLICT DO NOTHING', [lab, lista, item, key, p]);
  const nuevo = async def => { const id = randomUUID(); const rev = await guardar(id, null, def); return {id, rev}; };

  if (!(await existe('Corona (ejemplo)'))) {
    const {id} = await nuevo(base({display_name: 'Corona (ejemplo)', business_days: dato('corona').dias_habiles ?? 0}));
    await poner(id, 'unico', precio('corona'));
  }
  for (const [nombre, cortes, separa, activas] of removibles) {
    if (await existe(nombre)) continue;
    const cs = celdas(cortes, separa, activas);
    const def = base({category: 'removible', display_name: nombre, charge_unit: 'celda', material_mode: 'incluye_material', restoration_kind: 'no_aplica',
      business_days: null, size_axis: 'piezas', cut_points: cortes, separates_extension: separa, roles: [rol('diente_repuesto', false, true), rol('pilar_removible', true)], cells: cs});
    const {id, rev} = await nuevo(def);
    for (const [key, codigo] of Object.entries(activas)) await poner(id, key, precio(codigo));
    await guardar(id, rev, {...def, cells: cs.map(x => ({...x, active: x.price_key in activas, business_days: x.price_key in activas ? dato(activas[x.price_key]).dias_habiles : null}))});
  }
}
