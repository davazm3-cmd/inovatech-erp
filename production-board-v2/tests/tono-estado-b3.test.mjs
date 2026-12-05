import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import { parse } from '@babel/parser';
import { TONO_ESTADO, tonoDeSeveridad } from '../apps/web/src/components/ui/tono-estado.js';

const leer = (ruta) => readFileSync(new URL(`../${ruta}`, import.meta.url), 'utf8');

test('B3: crítica en rojo, advertencia en naranja, info en gris', () => {
  assert.equal(tonoDeSeveridad('critica'), TONO_ESTADO.bloqueo);
  assert.equal(tonoDeSeveridad('advertencia'), TONO_ESTADO.riesgo);
  assert.equal(tonoDeSeveridad('info'), TONO_ESTADO.neutro);
  assert.equal(tonoDeSeveridad('otra'), TONO_ESTADO.neutro);
  assert.match(TONO_ESTADO.bloqueo.punto, /red/);
  assert.match(TONO_ESTADO.riesgo.punto, /orange/);
});

test('B3: el pie de Notificaciones usa el mismo «sin leer» que la campana', () => {
  const panel = leer('apps/web/src/components/layout/NotificationsPanel.jsx');
  assert.match(panel, /\$\{data\.counts\.total\} avisos · \$\{data\.counts\.no_leidos\} sin leer/);
  assert.doesNotMatch(panel, /críticos sin leer/);
  assert.doesNotMatch(panel, /bg-red-500/, 'el rojo sale de tono-estado, no de una clase escrita a mano');
});

test('B3: reorden crítico, alerta alta y falla alta de equipo ya no son críticos; el rechazo en inspección sí', () => {
  const inv = leer('apps/api/src/dominio/inventarios.js');
  assert.match(inv, /severity: sinExistencia \? 'critica' : 'advertencia'/);
  assert.match(inv, /const sinExistencia = critico && Number\(p\.l\) <= 0;/);
  const eq = leer('apps/api/src/modulos/equipos.js');
  assert.doesNotMatch(eq, /a\.level === 'alta' \? 'critica'/);
  assert.match(eq, /const SEVERIDAD_AVISO = \{alta: 'advertencia', media: 'advertencia', baja: 'info'\};/);
  // La no conformidad de un rechazo bloquea la unidad: siempre crítica.
  assert.match(leer('apps/api/src/modulos/calidad.js'), /kind: 'calidad\.rechazo', severity: 'critica'/);
});

test('B5 (David, 2026-12-05): ninguna nota «¿Cómo funciona?» ni «¿Cómo se calcula?» en todo el ERP', () => {
  const raiz = new URL('../apps/web/src/', import.meta.url);
  const hallados = readdirSync(raiz, { recursive: true })
    .filter((f) => /\.(jsx?|mjs)$/.test(f))
    .filter((f) => /¿\s*C[oó]mo (funciona|se calcula)/i.test(readFileSync(new URL(f, raiz), 'utf8')));
  assert.deepEqual(hallados, []);
});

// B5: ninguna pantalla explica con una fórmula cómo se obtiene una cifra: palabra, « − », « ÷ » o « = », palabra.
// Se analiza el árbol del .jsx (no el texto crudo): los comentarios no cuentan y solo se revisan los textos que
// se ven (texto JSX, y valores de title, description, microcopy, hint, nota, label, sub). Sin lista de excepciones.
// Los datos de celdas con número («2 × $450.00») no coinciden con el patrón.
const PATRON_FORMULA = /[\p{L})}] [−÷=] [{(]?\p{L}/u;
const CLAVES_VISIBLES = new Set(['title', 'description', 'descripcion', 'microcopy', 'hint', 'nota', 'label', 'sub']);

function textosDe(nodo, salida, dentroDeClave = false) {
  if (Array.isArray(nodo)) { for (const n of nodo) textosDe(n, salida, dentroDeClave); return; }
  if (!nodo || typeof nodo.type !== 'string') return;
  if (dentroDeClave) {
    if (nodo.type === 'StringLiteral') salida.push(nodo.value);
    else if (nodo.type === 'TemplateLiteral') salida.push(nodo.quasis.map((q) => q.value.cooked).join('{}'));
  }
  if (nodo.type === 'JSXElement' || nodo.type === 'JSXFragment') {
    const partes = nodo.children.map((c) => (c.type === 'JSXText' ? c.value : c.type === 'JSXExpressionContainer'
      && (c.expression.type === 'StringLiteral') ? c.expression.value : '{}'));
    salida.push(partes.join(''));
  }
  for (const [k, v] of Object.entries(nodo)) {
    if (k === 'loc' || k === 'leadingComments' || k === 'trailingComments' || k === 'innerComments') continue;
    if (!v || typeof v !== 'object') continue;
    const clave = (nodo.type === 'JSXAttribute' && k === 'value' && CLAVES_VISIBLES.has(nodo.name?.name))
      || (nodo.type === 'ObjectProperty' && k === 'value' && CLAVES_VISIBLES.has(nodo.key?.name ?? nodo.key?.value));
    textosDe(v, salida, dentroDeClave || Boolean(clave));
  }
}

test('B5 (David, 2026-12-05): ninguna fórmula («a − b», «a ÷ b», «a = b») en textos visibles de la web', () => {
  const raiz = new URL('../apps/web/src/', import.meta.url);
  const hallazgos = [];
  for (const f of readdirSync(raiz, { recursive: true }).filter((x) => /\.jsx$/.test(x))) {
    const ast = parse(readFileSync(new URL(f, raiz), 'utf8'), { sourceType: 'module', plugins: ['jsx'] });
    const textos = [];
    textosDe(ast.program, textos);
    for (const t of textos) {
      if (PATRON_FORMULA.test(t)) hallazgos.push(`${f}: ${t.trim().replace(/\s+/g, ' ').slice(0, 140)}`);
    }
  }
  assert.deepEqual(hallazgos, []);
});
