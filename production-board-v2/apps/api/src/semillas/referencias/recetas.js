import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {ADMIN_ID, operacion} from '../_util.js';

// Recetas de referencia investigadas (instrucción de David del 2026-10-04: «haz una investigación de recetas reales para cada
// opción de fija, removible e implante y trabaja con ellas, porque ahora no tengo cómo contactar al laboratorio»).
// No es una semilla del ejecutor (solo carga archivos NNN_*.js): se aplica aparte, como dueño de la base, con
// src/cargar-recetas-referencia.js (p. ej., en la base de trabajo después de la semilla).
//  · Cada material de la investigación es un artículo propio (código sugerido, unidad y familia como categoría). Si el código
//    ya existe, se reutiliza.
//  · Cada producto publica una versión de receta con origen «referencia» (por confirmar con el laboratorio) sobre la
//    variante del catálogo de ejemplo. Las líneas con cantidad son líneas de la receta: con rendimiento (discos y pastillas,
//    D7), la cantidad por pieza es 1 ÷ rendimiento. Las líneas sin cantidad publicada no son demanda: van en las notas de
//    la versión, con el dato que debe dar el laboratorio (medidas separadas: no se inventa un valor).
//  · Nada de esto sustituye el dato del laboratorio: en Producción → Recetas, la versión que publique el laboratorio la
//    reemplaza, y cada orden conserva la receta con la que se envió.
//  · Se puede volver a correr cuando cambian los datos (p. ej., las estimaciones de la búsqueda acotada del 2026-10-05):
//    - publica una versión nueva solo si cambian las líneas o las notas de la receta «referencia» vigente;
//    - nunca pisa una receta que publicó el laboratorio;
//    - actualiza el perfil de los artículos que creó, salvo que alguien ya haya cambiado sus notas.
//    Los materiales «alternos» (otra técnica por confirmar) se dan de alta como artículos, sin receta.
export const DATOS = new URL('./recetas-investigadas-20261004.json', import.meta.url);
export const MOTIVO = 'Referencia investigada (2026-10-04, con estimaciones del 2026-10-05), por confirmar con el laboratorio';
const PREFIJO_NOTAS = 'Referencia investigada';
const SUFIJO = ' · REFERENCIA';
const FAMILIA = {
  Zirconia: 'ceramica', 'Cerámica': 'ceramica', Aleaciones: 'aleaciones', Titanio: 'aleaciones', 'Acrílicos': 'acrilicos', Poliamidas: 'acrilicos',
  Composites: 'acrilicos', 'Componentes de implante': 'implantologia', 'Ceras y revestimientos': 'ceras_revestimientos', 'Cementos y adhesivos': 'cementos',
  Dientes: 'dientes', Yesos: 'yesos', Alambres: 'alambres',
};
const CATEGORIAS = {ceras_revestimientos: 'Ceras y revestimientos', cementos: 'Cementos y adhesivos', dientes: 'Dientes', yesos: 'Yesos', alambres: 'Alambres'};
const UNIDADES = {tablilla: 'Tablilla', jeringa: 'Jeringa', pastilla: 'Pastilla', mm: 'Milímetro', cartucho: 'Cartucho', juego: 'Juego'};
const corta = (texto, max) => (texto.length <= max ? texto : `${texto.slice(0, max - 1).trimEnd()}…`);
const CADUCA = {true: 'caduca', false: 'sin caducidad en su etiqueta', null: 'depende de la marca'};

export async function leerDatos() {
  return JSON.parse(await readFile(DATOS, 'utf8'));
}

// Devuelve lo hecho: unidades y categorías agregadas, artículos creados o reutilizados y una fila por receta publicada.
export async function cargarRecetasReferencia(c, config, {datos = null, actor = ADMIN_ID} = {}) {
  const d = datos ?? await leerDatos();
  const lab = config.labId;
  const fuentes = new Map(d.fuentes.map(f => [f.n, f]));
  const resumen = {unidades: [], categorias: [], articulos_creados: 0, articulos_reutilizados: 0, articulos_actualizados: 0, recetas: [],
    recetas_sin_cambio: [], recetas_del_laboratorio: []};

  // 1. Unidades y categorías que la investigación necesita y el catálogo técnico aún no tiene.
  const existe = async (key, code) => (await c.query('SELECT 1 FROM tech_catalog_items WHERE laboratory_id=$1 AND catalog_key=$2 AND code=$3', [lab, key, code])).rowCount > 0;
  const ordinal = async key => Number((await c.query('SELECT coalesce(max(ordinal),0) AS o FROM tech_catalog_items WHERE laboratory_id=$1 AND catalog_key=$2', [lab, key])).rows[0].o);
  for (const unidad of [...new Set(d.materiales.map(m => m.unidad))].sort()) {
    if (await existe('unidades', unidad)) continue;
    if (!UNIDADES[unidad]) throw new Error(`unidad sin etiqueta para el catálogo: ${unidad}`);
    await c.query('INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,description,ordinal) VALUES($1,$2,$3,$4,$5,$6,$7)',
      [lab, randomUUID(), 'unidades', unidad, UNIDADES[unidad], 'Unidad de la investigación de recetas (referencia, 2026-10-04).', await ordinal('unidades') + 10]);
    resumen.unidades.push(unidad);
  }
  for (const familia of [...new Set(d.materiales.map(m => m.familia))].sort()) {
    const code = FAMILIA[familia];
    if (!code) throw new Error(`familia sin categoría de inventario: ${familia}`);
    if (await existe('categorias_inventario', code)) continue;
    await c.query('INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,description,ordinal) VALUES($1,$2,$3,$4,$5,$6,$7)',
      [lab, randomUUID(), 'categorias_inventario', code, CATEGORIAS[code], 'Familia de la investigación de recetas (referencia, 2026-10-04).',
        await ordinal('categorias_inventario') + 10]);
    resumen.categorias.push(code);
  }

  // 2. Un artículo por material, con su perfil (categoría, presentación y vida útil con sus fuentes).
  const skus = new Map();
  for (const m of d.materiales) {
    const citas = m.fuentes.map(n => `[${n}] ${fuentes.get(n)?.url ?? ''}`).join(' ');
    const perfil = {presentation: corta(m.presentacion, 160), notes: corta(`${MOTIVO}. Caducidad: ${CADUCA[String(m.caduca)]}. Vida útil: ${m.vida_util}`
      + `${m.alternativa ? ` Material alterno, sin receta: ${m.alternativa}` : ''} Fuentes: ${citas}`, 1000)};
    const previo = (await c.query(`SELECT s.id,s.unit,s.display_name,p.presentation,p.notes FROM skus s
      LEFT JOIN inventory_sku_profiles p ON (p.laboratory_id,p.sku_id)=(s.laboratory_id,s.id) WHERE s.laboratory_id=$1 AND s.code=$2`, [lab, m.codigo_sugerido])).rows[0];
    if (previo) {
      if (previo.unit !== m.unidad) throw new Error(`el artículo ${m.codigo_sugerido} ya existe con la unidad ${previo.unit}, no ${m.unidad}`);
      skus.set(m.codigo_sugerido, previo.id);
      resumen.articulos_reutilizados += 1;
      // Artículo creado por esta carga y con sus notas sin tocar: se actualiza su perfil si los datos cambiaron.
      if (previo.display_name.endsWith(SUFIJO) && previo.notes?.startsWith(PREFIJO_NOTAS)
        && (previo.presentation !== perfil.presentation || previo.notes !== perfil.notes)) {
        await c.query('UPDATE inventory_sku_profiles SET presentation=$3,notes=$4,revision=revision+1 WHERE laboratory_id=$1 AND sku_id=$2',
          [lab, previo.id, perfil.presentation, perfil.notes]);
        resumen.articulos_actualizados += 1;
      }
      continue;
    }
    const id = randomUUID();
    await c.query('INSERT INTO skus(laboratory_id,id,code,display_name,unit,synthetic) VALUES($1,$2,$3,$4,$5,true)',
      [lab, id, m.codigo_sugerido, `${corta(m.nombre, 160 - SUFIJO.length)}${SUFIJO}`, m.unidad]);
    await c.query(`INSERT INTO inventory_sku_profiles(laboratory_id,sku_id,category_code,presentation,notes) VALUES($1,$2,$3,$4,$5)`,
      [lab, id, FAMILIA[m.familia], perfil.presentation, perfil.notes]);
    skus.set(m.codigo_sugerido, id);
    resumen.articulos_creados += 1;
  }
  const nombre = new Map(d.materiales.map(m => [m.codigo_sugerido, m.nombre]));

  // 3. Una versión de receta «referencia» por producto, sobre la variante del catálogo de ejemplo.
  for (const p of d.productos) {
    const v = (await c.query(`SELECT ci.id,cv.version AS item_version,rc.current_recipe_version AS actual,rr.route_id
      FROM catalog_items ci JOIN catalog_item_versions cv ON (cv.laboratory_id,cv.item_id,cv.version)=(ci.laboratory_id,ci.id,ci.current_version)
      LEFT JOIN recipes rc ON (rc.laboratory_id,rc.catalog_item_id,rc.catalog_item_version)=(ci.laboratory_id,ci.id,ci.current_version)
      LEFT JOIN catalog_item_routing rr ON (rr.laboratory_id,rr.catalog_item_id)=(ci.laboratory_id,ci.id)
      WHERE ci.laboratory_id=$1 AND cv.display_name=$2`, [lab, `${p.variante} · EJEMPLO`])).rows[0];
    if (!v) throw new Error(`la variante «${p.variante} · EJEMPLO» no existe en el catálogo`);
    const nodos = new Set(v.route_id ? (await c.query(`SELECT n.node_code FROM route_versions rv JOIN route_nodes n
      ON (n.laboratory_id,n.route_id,n.version)=(rv.laboratory_id,rv.route_id,rv.version) WHERE rv.laboratory_id=$1 AND rv.route_id=$2 AND rv.status='publicada'`,
    [lab, v.route_id])).rows.map(r => r.node_code) : []);
    const lineas = new Map(), sinCantidad = [];
    for (const l of p.lineas) {
      if (l.cantidad === null) {
        sinCantidad.push(`${nombre.get(l.material)} (${l.material}): ${corta(l.notas ?? l.regla ?? 'el laboratorio da la cantidad', 220)}`);
        continue;
      }
      const nota = corta(`${l.regla} · confianza ${l.confianza}${l.derivado ? ' · derivado' : ''}${l.paso && !nodos.has(l.paso) ? ` · paso «${l.paso}»` : ''}`
        + ` · fuentes [${l.fuentes.join(', ')}]`, 500);
      const rendimiento = l.rendimiento?.piezas_por_unidad ?? null;
      const previa = lineas.get(l.material);
      if (previa) {
        // Un material en dos pasos de la misma receta (p. ej., revestimiento del duplicado y del colado): una sola línea con la suma.
        if (rendimiento || previa.yield_pieces) throw new Error(`${p.variante}: material con rendimiento repetido (${l.material})`);
        previa.quantity = (Number(previa.quantity) + Number(l.cantidad)).toFixed(4);
        previa.note = corta(`${previa.note} + ${l.cantidad} en «${l.paso}»: ${l.regla}`, 500);
        continue;
      }
      lineas.set(l.material, {sku_id: skus.get(l.material), ...(rendimiento ? {yield_pieces: rendimiento} : {quantity: l.cantidad}),
        route_node: l.paso && nodos.has(l.paso) ? l.paso : null, note: nota});
    }
    const notas = corta([`${MOTIVO}. Unidad del producto: ${p.unidad_de_producto}.`, `Técnica: ${corta(p.tecnica, 700)}`,
      sinCantidad.length ? `Sin cantidad publicada (la da el laboratorio): ${sinCantidad.join(' | ')}` : 'Todas sus líneas tienen cantidad.'].join('\n'), 2000);
    // Receta vigente: la del laboratorio no se toca; una «referencia» idéntica no se vuelve a publicar.
    const vigente = v.actual ? (await c.query(`SELECT rv.source,rv.notes,coalesce(jsonb_agg(jsonb_build_object('sku_id',l.sku_id,'quantity',l.quantity::text,
        'yield_pieces',l.yield_pieces::text,'route_node',l.route_node,'note',l.note) ORDER BY l.line) FILTER (WHERE l.line IS NOT NULL),'[]'::jsonb) AS lineas
      FROM recipe_versions rv LEFT JOIN recipe_lines l ON (l.laboratory_id,l.catalog_item_id,l.catalog_item_version,l.recipe_version)
        =(rv.laboratory_id,rv.catalog_item_id,rv.catalog_item_version,rv.recipe_version)
      WHERE rv.laboratory_id=$1 AND rv.catalog_item_id=$2 AND rv.catalog_item_version=$3 AND rv.recipe_version=$4 GROUP BY rv.source,rv.notes`,
    [lab, v.id, v.item_version, v.actual])).rows[0] : null;
    if (vigente?.source === 'laboratorio') {
      resumen.recetas_del_laboratorio.push(p.variante);
      continue;
    }
    const nuevas = [...lineas.values()];
    const igual = vigente?.source === 'referencia' && vigente.notes === notas && vigente.lineas.length === nuevas.length
      && nuevas.every((n, i) => {
        const a = vigente.lineas[i];
        const cantidad = n.yield_pieces ? Number(a.yield_pieces) === Number(n.yield_pieces) : a.yield_pieces === null && Number(a.quantity) === Number(n.quantity);
        return a.sku_id === n.sku_id && (a.route_node ?? null) === (n.route_node ?? null) && (a.note ?? null) === (n.note ?? null) && cantidad;
      });
    if (igual) {
      resumen.recetas_sin_cambio.push(p.variante);
      continue;
    }
    const op = await operacion(c, config, {actor, command: 'publicarReceta'});
    const version = (await c.query('SELECT public.publish_recipe_version($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10)::text AS v',
      [lab, v.id, v.item_version, v.actual ?? 0, actor, op, MOTIVO, notas, JSON.stringify(nuevas), 'referencia'])).rows[0].v;
    await c.query(`INSERT INTO audit_entries(laboratory_id,id,actor_id,operation_id,module,entity,entity_id,action,data) VALUES($1,$2,$3,$4,'produccion','receta',$5,'receta_publicada',$6)`,
      [lab, randomUUID(), actor, op, v.id, {variante: `${p.variante} · EJEMPLO`, recipe_version: version, origen: 'referencia', lines: lineas.size, sin_cantidad: sinCantidad.length}]);
    resumen.recetas.push({variante: p.variante, categoria: p.categoria, version, lineas: lineas.size, sin_cantidad: sinCantidad.length});
  }
  return resumen;
}
