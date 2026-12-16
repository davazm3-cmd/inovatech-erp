// Red 1 de la auditoría: reglas que leen el código (SPEC-AUDITORIA, RAU-60 a RAU-62). Cada una nace de fallos reales; `casos` dice de
// cuáles. Solo avisan. `excepciones` lleva los avisos legítimos con su motivo.
import {API, WEB, codigo, recorrer, textoSql, traverse} from './comun.mjs';

const PROXY = 'production-board-v2/deploy/railway/web/default.conf.template';
const funcionDe = (p) => p.getFunctionParent();
/** Nombre con que un archivo importa o declara `n`: así «abrir» de un componente no se confunde con «abrir» de otro. */
const vieneDe = (p, abren) => {
  const b = p.scope.getBinding(p.node.callee.name)?.path;
  if (b?.isImportSpecifier()) return abren.has(b.node.imported.name);
  return Boolean(b && abren.has(p.node.callee.name) && (b.isFunctionDeclaration() || b.isVariableDeclarator()) && b.scope.path.isProgram() && /window\.open\(/.test(b.toString()));
};

export const REGLAS = [
  {
    id: 'conversion-sin-validar', clase: 'rechazo-como-error', nombre: 'Una consulta convierte un texto de un evento sin comprobar que sea válido',
    casos: [{commit: 'e599c86e', archivo: `${API}/modulos/inventarios/diferencias.js`}],
    revisar: (f) => recorrer(f, [API], /->>/, (archivo, a, avisar) => traverse(a, {
      'TemplateLiteral|StringLiteral'(p) {
        const t = textoSql(p.node);
        // Lo que llega como parámetro ya lo validó la ruta, y las semillas son datos propios: solo importan los datos guardados.
        if (/semillas|seed/.test(archivo) || /jsonb_(array_elements|to_recordset)\(\s*\$(\d|\{)/.test(t)) return;
        for (const m of t.matchAll(/\(\s*([\w.]+)\s*->>\s*'(\w+)'\s*\)\s*::\s*(uuid|int|integer|bigint|numeric|date|timestamptz)\b/g)) {
          if (new RegExp(`->>'${m[2]}'\\s*~`).test(t)) continue;
          if (!t.includes('pg_input_is_valid') || !new RegExp(`pg_input_is_valid\\([^)]*${m[2]}`).test(t)) avisar(p.node, `Convierte «${m[2]}» a ${m[3]} sin pg_input_is_valid: un valor mal formado tumba toda la consulta.`);
        }
      },
    })),
  },
  {
    id: 'ventana-tras-espera', clase: 'sesion-y-navegador', nombre: 'Se abre una ventana después de esperar al servidor, y el navegador la bloquea',
    casos: [{commit: '671fa9b1', archivo: `${WEB}/components/captura/ImpresionOrdenPanel.jsx`}],
    revisar(f) {
      // Primero, qué funciones exportadas abren una ventana; después, quién las llama tras un await.
      const abren = new Set();
      recorrer(f, [WEB], /window\.open\(/, (archivo, a) => traverse(a, {CallExpression(p) {
        if (codigo(f, archivo, p.node.callee) !== 'window.open') return;
        const fn = funcionDe(p); const n = fn?.node.id?.name ?? (fn?.parentPath.isVariableDeclarator() ? fn.parent.id.name : null);
        if (n) abren.add(n);
      }}));
      const pista = new RegExp(['window\\.open\\(', ...[...abren].map((n) => `\\b${n}\\b`)].join('|'));
      return recorrer(f, [WEB], pista, (archivo, a, avisar) => traverse(a, {CallExpression(p) {
        const c = p.node.callee;
        if (!(codigo(f, archivo, c) === 'window.open' || (c.type === 'Identifier' && vieneDe(p, abren)))) return;
        const fn = funcionDe(p); if (!fn?.node.async) return;
        let antes = false;
        fn.traverse({Function(q) { q.skip(); }, AwaitExpression(q) { if (q.node.end <= p.node.start) antes = true; }});
        if (antes) avisar(p.node, 'Abre la ventana después de un await: el bloqueador la detiene. Ábrela antes y llénala al recibir la respuesta.');
      }}));
    },
  },
  {
    id: 'cifra-solo-loading', clase: 'cifra-vieja', nombre: 'Una cifra se muestra fiándose solo de «cargando», y antes de leer sale la vieja',
    casos: [{commit: 'f2f9e8ee', archivo: `${WEB}/components/finanzas/Aging.jsx`, contiene: 'vigente'}, {commit: '1cad0f3b', archivo: `${WEB}/components/finanzas/Aging.jsx`, contiene: 'abierto'}],
    revisar: (f) => recorrer(f, [WEB], /\.loading/, (archivo, a, avisar) => traverse(a, {ConditionalExpression(p) {
      const t = p.node.test;
      if (t.type !== 'MemberExpression' || t.property.name !== 'loading' || t.object.type !== 'Identifier') return;
      // Solo si lo mostrado es un valor con respaldo propio (a ?? b): un respaldo vacío, como [] o 0, no es un dato viejo.
      if (p.get('alternate').isJSXElement()) return;
      let viejo = false;
      p.get('alternate').traverse({LogicalExpression(q) { if (q.node.operator === '??' && /MemberExpression$/.test(q.node.right.type)) viejo = true; }});
      if (viejo) avisar(p.node, `Antes de que «${t.object.name}» empiece a leer, loading es falso y se muestra el respaldo en lugar de lo leído.`);
    }})),
  },
  {
    id: 'clave-repetida', clase: 'pierde-lo-escrito', nombre: 'Dos elementos hermanos llevan la misma clave de React',
    casos: [{commit: '43fff3cd', archivo: `${WEB}/pages/CapturaOrdenPage.jsx`}],
    revisar: (f) => recorrer(f, [WEB], /\bkey=/, (archivo, a, avisar) => traverse(a, {'JSXElement|JSXFragment'(p) {
      const vistas = new Map();
      const elemento = (n) => (!n ? [] : n.type === 'JSXElement' ? [n] : n.type === 'JSXExpressionContainer' ? elemento(n.expression) : n.type === 'LogicalExpression' ? elemento(n.right) : []);
      for (const h of p.node.children.flatMap(elemento)) {
        const k = h.openingElement.attributes.find((x) => x.type === 'JSXAttribute' && x.name.name === 'key');
        if (!k) continue;
        const v = codigo(f, archivo, k.value);
        if (vistas.has(v)) avisar(h.openingElement, `Repite la clave ${v} de un hermano: React los confunde, repite contenido e ignora clics.`);
        vistas.set(v, h);
      }
    }})),
  },
  {
    id: 'get-que-escribe', clase: 'lectura-que-escribe', nombre: 'Una ruta GET escribe en la base',
    casos: [{commit: '76fc34bb', archivo: `${API}/oidc.js`, contiene: '/auth/salir'}],
    excepciones: [
      {archivo: `${API}/oidc.js`, contiene: "'/auth/login'", motivo: 'Guarda el intento de entrada; no toca una sesión existente.'},
      {archivo: `${API}/oidc.js`, contiene: "'/auth/callback'", motivo: 'Crea la sesión; lo protege el estado de OIDC.'},
      {archivo: `${API}/modulos/tablero-ordenes.js`, contiene: 'ordenes.csv', motivo: 'Solo deja rastro de quién exportó pacientes.'},
      {archivo: `${API}/modulos/archivos.js`, contiene: ':id/contenido', motivo: 'Solo deja rastro de quién descargó el archivo.'},
    ],
    revisar: (f) => recorrer(f, [API], /\bapp\.get\(/, (archivo, a, avisar) => traverse(a, {CallExpression(p) {
      if (codigo(f, archivo, p.node.callee) !== 'app.get') return;
      const escribe = (r, hondo) => {
        let si = false;
        r.traverse({
          'TemplateLiteral|StringLiteral'(q) { if (/^\s*(WITH[\s\S]*)?\b(UPDATE\s+\w+\s+SET|INSERT\s+INTO|DELETE\s+FROM)\b/.test(textoSql(q.node))) si = true; },
          CallExpression(q) {
            const b = hondo && q.node.callee.type === 'Identifier' ? q.scope.getBinding(q.node.callee.name)?.path : null;
            const d = b?.isVariableDeclarator() ? b.get('init') : b;
            if (d?.isFunction?.() && d.node !== r.node && escribe(d, false)) si = true;
          },
        });
        return si;
      };
      if (escribe(p, true)) avisar(p.node, 'Un GET no lleva protección contra peticiones ajenas: no debe cambiar datos.');
    }})),
  },
  {
    id: 'enlace-sin-contexto', clase: 'registro-abierto', nombre: 'Un enlace a la captura de una orden no lleva su contexto',
    casos: [{commit: '63dc7e38', archivo: `${WEB}/pages/BandejaPorAceptarPage.jsx`}],
    revisar: (f) => recorrer(f, [WEB], /\/ordenes\/\$\{/, (archivo, a, avisar) => traverse(a, {TemplateLiteral(p) {
      if (!/^\/ordenes\/\$\{…\}/.test(textoSql(p.node)) || /context=/.test(textoSql(p.node))) return;
      const enlace = p.findParent((x) => (x.isJSXAttribute() && /^(to|href)$/.test(x.node.name.name)) || (x.isCallExpression() && /^navigate$/.test(x.node.callee.name ?? '')));
      if (enlace && !/context/.test(codigo(f, archivo, enlace.node, 2000))) avisar(p.node, 'Sin context, Captura pide elegir contexto y no muestra la orden.');
    }})),
  },
  {
    id: 'codigo-a-la-vista', clase: 'codigo-crudo', nombre: 'La pantalla muestra el código interno de un estado',
    casos: [{commit: '953a0f99', archivo: `${WEB}/components/logistica/Mensajero.jsx`, contiene: 'ruta.status'}],
    excepciones: [
      {archivo: `${WEB}/components/flow/ProductionUnitCard.jsx`, contiene: 'unit.estado', motivo: 'Ya es la etiqueta: el tablero la arma en español.'},
      {archivo: `${WEB}/components/configuracion/Avisos.jsx`, contiene: 'r.kind', motivo: 'Es la clave técnica del aviso, junto a su nombre, en Configuración.'},
    ],
    revisar: (f) => recorrer(f, [WEB], /\.(status|estado|kind)\b/, (archivo, a, avisar) => traverse(a, {JSXExpressionContainer(p) {
      const e = p.node.expression;
      if (!(p.parentPath.isJSXElement() || p.parentPath.isJSXFragment())) return;
      if (e.type === 'MemberExpression' && !e.computed && /^(status|estado|kind)$/.test(e.property.name)) avisar(p.node, `Muestra «${codigo(f, archivo, e)}» sin pasar por su etiqueta.`);
    }})),
  },
  {
    id: 'vista-sin-permiso', clase: 'pantalla-contra-api', nombre: 'Una vista de Configuración no declara el permiso para leerla',
    casos: [{commit: '8568f1b7', archivo: `${WEB}/components/configuracion/estructura.js`, contiene: 'captura-colores'}],
    excepciones: [{archivo: `${WEB}/components/configuracion/estructura.js`, contiene: 'mi-cuenta', motivo: 'Cada persona ve su propia cuenta; no pide permiso.'}],
    revisar: (f) => recorrer(f, [`${WEB}/components/configuracion`], /kind:\s*'vista'/, (archivo, a, avisar) => traverse(a, {ObjectExpression(p) {
      const de = (k) => p.node.properties.find((x) => x.type === 'ObjectProperty' && (x.key.name ?? x.key.value) === k)?.value;
      if (de('kind')?.value === 'vista' && de('view') && !de('leer')) avisar(p.node, `La vista «${de('view').value}» se ofrece a todos: si su ruta pide un permiso, quien no lo tiene ve un error.`);
    }})),
  },
  {
    id: 'proxy-contra-api', clase: 'proxy-contra-api', nombre: 'El proxy niega un método o un tamaño que la API admite',
    casos: [
      {commit: 'd96c7fdf', archivo: PROXY, contiene: '/api/v1/archivos'},
      {commit: '76fc34bb', archivo: PROXY, contiene: 'preparaciones'},
    ],
    revisar(f) {
      const plantilla = f.texto(PROXY); if (!plantilla) return [];
      const rutas = [];
      recorrer(f, [API], /\/api\/v1\//, (archivo, a) => traverse(a, {CallExpression(p) {
        const metodo = {'app.get': 'GET', read: 'GET', 'app.post': 'POST', command: 'POST', 'app.put': 'PUT', 'app.patch': 'PATCH', 'app.delete': 'DELETE'}[codigo(f, archivo, p.node.callee)];
        const r = p.node.arguments[0];
        if (metodo && r?.type === 'StringLiteral' && r.value.startsWith('/api/')) rutas.push({metodo, ruta: r.value.replace(/:\w+/g, 'x'), grande: p.node.arguments.some((n) => n.type === 'ObjectExpression' && n.properties.some((x) => x.key?.name === 'bodyLimit'))});
      }}));
      const lineas = plantilla.split('\n'), bloques = [];
      lineas.forEach((l, i) => {
        const m = l.match(/^\s*location\s+(=|~|\^~)?\s*(\S+)\s*\{/); if (!m) return;
        const fin = lineas.findIndex((x, j) => j > i && x.startsWith(l.match(/^\s*/)[0] + '}'));
        const cuerpo = lineas.slice(i, fin < 0 ? undefined : fin).join('\n');
        bloques.push({linea: i + 1, texto: l.trim(), casa: (r) => (m[1] === '=' ? r === m[2] : m[1] === '~' ? new RegExp(m[2]).test(r) : r.startsWith(m[2])), exacto: m[1] === '=',
          metodos: cuerpo.match(/limit_except\s+([A-Z ]+)\{/)?.[1].trim().split(/\s+/), tamano: /client_max_body_size/.test(cuerpo)});
      });
      const avisos = [], dar = (linea, texto, mensaje) => avisos.push({archivo: PROXY, linea, codigo: texto, mensaje});
      for (const r of rutas) {
        const b = bloques.find((x) => x.exacto && x.casa(r.ruta)) ?? bloques.find((x) => !x.exacto && x.casa(r.ruta));
        if (b?.metodos && !b.metodos.includes(r.metodo)) dar(b.linea, b.texto, `Niega ${r.metodo} ${r.ruta}, que la API sí atiende.`);
        if (r.grande && !b?.tamano) dar(b?.linea ?? 1, b?.texto ?? '', `La API admite cuerpos grandes en ${r.ruta}, pero el proxy los corta en el tamaño general.`);
      }
      return avisos;
    },
  },
  {
    id: 'movimiento-sin-pieza-entera', clase: 'pieza-entera', nombre: 'Un movimiento de inventario no comprueba la pieza entera',
    casos: [
      {commit: 'd29bd0c4', archivo: `${API}/modulos/inventarios/operaciones.js`, contiene: 'registrarPerdida'},
      {commit: '3f2996f1', archivo: `${API}/modulos/inventarios/conteos.js`},
    ],
    excepciones: [{archivo: `${API}/modulos/inventarios/carga-inicial.js`, contiene: 'registrarCargaInicial', motivo: 'Rechaza la fracción al revisar cada renglón (whole_units).'}],
    revisar: (f) => recorrer(f, [`${API}/modulos/inventarios`, `${API}/dominio`], /insertarMovimiento\(/, (archivo, a, avisar) => traverse(a, {CallExpression(p) {
      if (p.node.callee.name !== 'insertarMovimiento') return;
      const fn = p.findParent((x) => x.isFunction() && (x.isFunctionDeclaration() || !x.getFunctionParent() || x.parentPath.isCallExpression()));
      const cuerpo = fn ? f.texto(archivo).slice(fn.node.start, fn.node.end) : '';
      if (!/exigirPiezaEntera/.test(cuerpo)) avisar(p.node, `${fn?.node.id?.name ?? 'Este comando'} mueve existencia sin exigirPiezaEntera.`);
    }})),
  },
];
