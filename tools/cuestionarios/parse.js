// Parsea registro.md -> json/<area>.json (solo Node, sin dependencias)
const fs = require('fs'), path = require('path');
const D = __dirname;
const REGISTRO = path.join(D, '..', '..', 'docs', 'PREGUNTAS-LABORATORIO.md');
const md = fs.readFileSync(REGISTRO, 'utf8').split('\n');
const clean = s => s.replace(/`/g, '').replace(/\s+/g, ' ').trim();
const quitaNombre = s => s.replace(/\(David, (\d{4}-\d\d-\d\d)([^)]*)\)/g, '($1$2)').replace(/David, (\d{4}-\d\d-\d\d)/g, '$1').replace(/ \(ver «Decide David»\)/g, '');

function seccion(num) {
  const i = md.findIndex(l => l.startsWith('## ' + num + '. '));
  let j = md.findIndex((l, k) => k > i && l.startsWith('## '));
  return md.slice(i, j);
}
function tablas(lines, titulo) { // devuelve filas (arrays de celdas) del primer bloque tras el encabezado ### o negrita
  const i = lines.findIndex(l => l.startsWith(titulo));
  if (i < 0) return [];
  const rows = []; let started = false;
  for (let k = i + 1; k < lines.length; k++) {
    const l = lines[k];
    if (l.startsWith('|')) { started = true; rows.push(l.slice(1, l.lastIndexOf('|')).split('|').map(c => c.trim())); }
    else if (started) break;
    else if (l.startsWith('### ')) break;
  }
  return rows.slice(2); // sin encabezado ni separador
}
function opciones(txt) {
  if (!txt || txt === '—') return { ops: [], nota: '' };
  const partes = txt.split(/\*\*([A-Z])\*\*\s*/); // ['', 'A', 'txt', 'B', 'txt']
  const ops = []; let nota = '';
  for (let i = 1; i < partes.length; i += 2) {
    let t = partes[i + 1].trim().replace(/;\s*$/, '');
    if (i + 2 >= partes.length) { const m = t.match(/;\s*\(([^)]*)\)\s*$/); if (m) { nota = m[1]; t = t.slice(0, m.index).trim(); } }
    const sug = /\(propuesta\)/.test(t);
    t = t.replace(/\s*\(propuesta\)/, '').trim();
    ops.push({ clave: partes[i], titulo: t, sugerida: sug });
  }
  return { ops, nota };
}
function incisos(q) {
  const re = /\(([a-f])\)\s/g; const hits = []; let m;
  while ((m = re.exec(q))) hits.push({ k: m[1], i: m.index, fin: re.lastIndex });
  if (!hits.length) return { stem: q, incisos: [] };
  // letras consecutivas desde la primera
  for (let n = 1; n < hits.length; n++) if (hits[n].k.charCodeAt(0) !== hits[n - 1].k.charCodeAt(0) + 1) return { stem: q, incisos: [] };
  const stem = q.slice(0, hits[0].i).trim();
  const inc = hits.map((h, n) => ({ k: h.k, texto: q.slice(h.fin, n + 1 < hits.length ? hits[n + 1].i : q.length).trim() }));
  return { stem, incisos: inc };
}
function abiertas(lines) {
  return tablas(lines, '### Abiertas').filter(r => r.length === 7 && /^P[123]$/.test(r[1])).map(r => {
    let [id, pr, q, hoy, op, rel] = r;
    let nota = '';
    const mid = id.match(/^(.*?)\s*\((id[s]? de cuestionario[^)]*)\)\s*$/);
    let docId = id;
    if (mid) { id = mid[1].trim(); nota = 'Id de cuestionario; no es el mismo que el del repo.'; }
    id = id.trim(); docId = id.replace(/[^A-Za-z0-9-]+/g, '-').replace(/-+$/, '');
    if (id === 'LOG-03 + LOG-04') docId = 'LOG-03-04';
    q = clean(q);
    const lead = q.match(/^\*\*(.+?)\*\*\s*/);
    const titulo = lead ? lead[1].replace(/\.$/, '') : (id === 'ARR-09' ? 'Aviso de privacidad' : id);
    if (lead) q = q.slice(lead[0].length);
    let explica = [];
    const ie = q.indexOf('**Para entenderla:**');
    if (ie >= 0) { explica = q.slice(ie + 20).split('¶').map(x => x.trim()).filter(Boolean); q = q.slice(0, ie).trim(); }
    const inc = incisos(q);
    const o = opciones(op);
    return { id, docId, prioridad: pr, titulo, explica, pregunta: inc.stem, incisos: inc.incisos, hoy: clean(hoy), opciones: o.ops,
      notaOpciones: o.nota, relacionadas: rel === '—' ? '' : clean(rel), nota };
  });
}
function resueltas(lines) {
  return tablas(lines, '### Ya resuelto').filter(r => r.length === 4).map(r => ({ id: clean(r[0]), decision: quitaNombre(clean(r[1])), estado: clean(r[3]) }));
}
const AREAS = {
  produccion: { n: 3, area: 'Producción', intro: 'Productos, rutas, áreas, tiempos, pruebas, calidad y pago al personal. Elija la opción que mejor describa cómo trabajan o escriba su propia respuesta en «Otra / comentario». Todo se guarda solo.' },
  inventario: { n: 4, area: 'Inventario', intro: 'Almacenes, valuación, recetas de consumo, conteos, mermas y alertas. Elija la opción que mejor describa cómo trabajan o escriba su propia respuesta en «Otra / comentario». Todo se guarda solo.' },
  logistica: { n: 6, area: 'Logística', intro: 'Devoluciones y avisos de paquetes. Elija la opción que mejor describa cómo trabajan o escriba su propia respuesta en «Otra / comentario». Todo se guarda solo.' },
  operacion: { n: 7, area: 'Operación', intro: 'Etiquetas para las piezas y los paquetes. Elija la opción que mejor describa cómo trabajan o escriba su propia respuesta en «Otra / comentario». Todo se guarda solo.' },
  barras: { n: 9, area: 'Barras', titulo: 'Dudas sobre el apartado de Barras', intro: 'Lo que no queda claro del apartado Barras de sus flujos de producción, frente a su lista de precios. Elija la opción que mejor describa cómo trabajan o escriba su propia respuesta en «Otra / comentario». Todo se guarda solo.' },
  arranque: { n: 1, area: 'Arranque', intro: 'Lo necesario para arrancar el sistema: la lista y la lista de archivos y datos que el laboratorio debe mandar. Marque «Ya lo mandé» cuando envíe cada uno; se guarda solo.' },
};
// Cuántas abiertas espera cada área: se lee de la tabla «Conteo final» del registro, no se fija aquí (2026-11-26).
const esperado = (() => {
  const filas = tablas(md, '## Conteo final'); const porArea = {};
  for (const r of filas) { const n = r[1] && r[1].replace(/\*/g, '').match(/^\s*(\d+)/); if (n) porArea[clean(r[0])] = Number(n[1]); }
  const out = {};
  for (const [slug, a] of Object.entries(AREAS)) {
    if (!(a.area in porArea)) throw new Error('Conteo final sin fila para ' + a.area);
    out[slug] = porArea[a.area];
  }
  return out;
})();
fs.mkdirSync(path.join(D, 'json'), { recursive: true });
for (const [slug, a] of Object.entries(AREAS)) {
  const s = seccion(a.n);
  const ab = abiertas(s);
  const res = resueltas(s);
  const out = { slug, area: a.area, titulo: a.titulo, intro: a.intro, generado: '2026-11-27', abiertas: ab, entregas: [], resueltas: res };
  if (slug === 'arranque') {
    const rows = tablas(s, '**Entregas pendientes').filter(r => r.length === 3);
    out.entregas = rows.map(r => ({ key: 'ENT-' + r[0].match(/^[A-Z0-9.]+-?\w*/)[0].replace(/[^A-Za-z0-9-]+/g, '-'), id: clean(r[0]), texto: clean(r[1]) }));
    // Ya resuelto ARR-01..10 según 11-09 §1, más C y N del registro
    const arr = [
      ['ARR-01', 'Saldos de clientes: no se cargan los adeudos anteriores (laboratorio, 2026-11-23); todo lo demás que manden se carga.', 'decide David'],
      ['ARR-02', 'Saldos a favor y anticipos: no se cargan los anteriores (laboratorio, 2026-11-23). Clientes nuevos pagan contra entrega. Promociones solo para odontólogos sin adeudo. Única promoción: 10 % por pago anticipado. El odontólogo que manda trabajos por 45 mil al mes puede pagar en un cobro mensual, que incluye trabajos ingresados aunque no estén terminados. Lista de precios sin IVA con pago en efectivo; con transferencia, más IVA. El doctor puede sacar su propia factura. Anticipos: no hay porcentaje mínimo; sin anticipo, contra entrega.', 'por construir'],
      ['ARR-03', 'Trabajos en proceso el día de arranque: se terminan como hasta hoy; solo las órdenes nuevas entran al sistema.', 'hecho'],
      ['ARR-04', 'Catálogo y precios: la lista de precios llegó en PDF (2026-11-23). Faltan los precios con IVA de la maquila de cromo-cobalto y de los diseños digitales.', 'falta un dato'],
      ['ARR-05', 'Existencias del almacén: se cuentan el día del arranque (laboratorio, 2026-11-24). Falta el costo de cada artículo a la última compra.', 'falta un dato'],
      ['ARR-06', 'Dentistas: se cargan poco a poco, día a día y por ruta (laboratorio, 2026-11-23). La importación en Excel ya existe.', 'decide David'],
      ['ARR-07', 'Proveedor de facturación: se decide después, aún no hay proveedor elegido (2026-11-10).', 'pendiente (después)'],
      ['ARR-08', 'Datos fiscales de los clientes: llegaron en un Excel de ASPEL.', 'archivo recibido'],
      ['ARR-09', 'Aviso de privacidad: Inovatech lo redacta conforme a la normatividad mexicana vigente. Falta que el laboratorio mande razón social, domicilio y un contacto (ver la pregunta ARR-09).', 'por redactar'],
      ['ARR-10', 'Tarifas de destajo: llegaron por pieza (2026-11-24). Faltan el salario de garantía, desde cuándo rigen y cada cuánto se paga.', 'falta un dato'],
    ].map(([id, decision, estado]) => ({ id, decision, estado }));
    const otros = res.filter(r => !/^ARR-/.test(r.id));
    out.resueltas = arr.concat(otros);
  }
  if (ab.length !== esperado[slug]) throw new Error(slug + ': ' + ab.length + ' != ' + esperado[slug]);
  fs.writeFileSync(path.join(D, 'json', slug + '.json'), JSON.stringify(out, null, 1));
  console.log(slug, 'abiertas', ab.length, 'incisos en', ab.filter(x => x.incisos.length).map(x => x.id + ':' + x.incisos.length).join(','), 'entregas', out.entregas.length, 'resueltas', out.resueltas.length);
}
