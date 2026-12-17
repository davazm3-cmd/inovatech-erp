// Parsea registro.md -> json/<area>.json (solo Node, sin dependencias)
const fs = require('fs'), path = require('path');
const D = __dirname;
const REGISTRO = path.join(D, '..', '..', 'docs', 'PREGUNTAS-LABORATORIO.md');
const md = fs.readFileSync(REGISTRO, 'utf8').split('\n');
const clean = s => s.replace(/`/g, '').replace(/\s+/g, ' ').trim();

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
const AREAS = {
  captura: { n: 2, area: 'Captura', titulo: 'Captura de la orden: pruebas del dentista', intro: 'Dudas sobre las pruebas que lleva cada trabajo. Elija la opción que mejor describa cómo trabajan o escriba su propia respuesta en «Otra / comentario». Todo se guarda solo.' },
  produccion: { n: 3, area: 'Producción', intro: 'Productos, rutas, áreas, tiempos, pruebas, calidad y pago al personal. Elija la opción que mejor describa cómo trabajan o escriba su propia respuesta en «Otra / comentario». Todo se guarda solo.' },
  inventario: { n: 4, area: 'Inventario', intro: 'Almacenes, valuación, recetas de consumo, conteos, mermas y alertas. Elija la opción que mejor describa cómo trabajan o escriba su propia respuesta en «Otra / comentario». Todo se guarda solo.' },
  logistica: { n: 6, area: 'Logística', intro: 'Devoluciones y avisos de paquetes. Elija la opción que mejor describa cómo trabajan o escriba su propia respuesta en «Otra / comentario». Todo se guarda solo.' },
  operacion: { n: 7, area: 'Operación', intro: 'Etiquetas para las piezas y los paquetes. Elija la opción que mejor describa cómo trabajan o escriba su propia respuesta en «Otra / comentario». Todo se guarda solo.' },
  barras: { n: 9, area: 'Barras', modo: 'wizard', titulo: 'Barras: últimas dudas', intro: 'Gracias por sus respuestas sobre las barras. Con ellas nos quedaron estas dudas. Vaya pregunta por pregunta: elija la opción que mejor describa cómo trabajan o escriba su respuesta en «Otra / comentario». Todo se guarda solo.' },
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
  const out = { slug, area: a.area, titulo: a.titulo, intro: a.intro, generado: a.modo ? '2026-12-17' : '2026-12-06', abiertas: ab, entregas: [] };
  if (a.modo) out.modo = a.modo;
  if (slug === 'arranque') {
    const rows = tablas(s, '**Entregas pendientes').filter(r => r.length === 3);
    out.entregas = rows.map(r => ({ key: 'ENT-' + r[0].match(/^[A-Z0-9.]+-?\w*/)[0].replace(/[^A-Za-z0-9-]+/g, '-'), id: clean(r[0]), texto: clean(r[1]) }));
  }
  if (ab.length !== esperado[slug]) throw new Error(slug + ': ' + ab.length + ' != ' + esperado[slug]);
  fs.writeFileSync(path.join(D, 'json', slug + '.json'), JSON.stringify(out, null, 1));
  console.log(slug, 'abiertas', ab.length, 'incisos en', ab.filter(x => x.incisos.length).map(x => x.id + ':' + x.incisos.length).join(','), 'entregas', out.entregas.length);
}

// «Decide David» (David, 2026-12-06): cuestionario aparte para David, con las filas tal como están en el registro.
// Cada tabla de la sección es un grupo; cada fila, una pregunta con sus opciones y un campo libre.
{
  const i = md.findIndex(l => l.startsWith('## Decide David'));
  const j = md.findIndex((l, k) => k > i && l.startsWith('## '));
  const s = md.slice(i, j); const grupos = []; const abiertas = [];
  s.forEach((l, k) => {
    if (!l.startsWith('### ')) return;
    const titulo = clean(l.slice(4)).replace(/ de ERP-DECISIONES-PENDIENTES\.md/, '');
    const clave = 'G' + (grupos.length + 1);
    const todas = tablas(s.slice(k), l);
    const malas = todas.filter(r => r.length !== 5);
    if (malas.length) throw new Error('Decide David, «' + titulo + '»: filas con columnas de más o de menos: ' + malas.map(r => r[0]).join(', '));
    const filas = todas;
    if (!filas.length) return;
    grupos.push({ clave, titulo, explica: '' });
    for (const [id, tema, hoy, op, ficha] of filas) {
      const o = opciones(op);
      const docId = clean(id).replace(/[^A-Za-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
      abiertas.push({ id: clean(id), docId, prioridad: clave, titulo: clean(tema), explica: [], pregunta: '', incisos: [], hoy: clean(hoy),
        opciones: o.ops.map(x => ({ ...x, titulo: x.titulo.replace(' de la columna «Hoy»', ' que hoy trae el sistema') })), notaOpciones: o.nota, ficha: ficha === '' ? '' : clean(ficha) });
    }
  });
  const ids = abiertas.map(q => q.docId); const dup = ids.filter((x, n) => ids.indexOf(x) !== n);
  if (dup.length) throw new Error('Decide David: ids repetidos ' + dup.join(','));
  const sinOp = abiertas.filter(q => q.opciones.length < 2).map(q => q.id);
  if (sinOp.length) throw new Error('Decide David sin dos opciones: ' + sinOp.join(','));
  const out = { slug: 'decide-david', area: 'Decide David', rol: 'david', tecnico: true, grupos,
    titulo: 'Decide David: lo que falta decidir', generado: '2026-12-06', abiertas, entregas: [],
    intro: 'Cada ficha dice qué hace hoy el sistema y trae dos salidas. Elige una o escribe tu propia opción en el campo libre; todo se guarda solo y desde aquí se pasa al repo.' };
  fs.writeFileSync(path.join(D, 'json', 'decide-david.json'), JSON.stringify(out, null, 1));
  console.log('decide-david', abiertas.length, 'en', grupos.length, 'grupos');
}
