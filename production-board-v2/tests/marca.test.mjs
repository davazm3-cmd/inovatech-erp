// Identidad visual del laboratorio (apps/web/src/lib/marca.js, bloque G · IMP-07): prueba de unidad de las reglas de estilo.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hexAHsl, reglasMarca } from '../apps/web/src/lib/marca.js';

test('hexAHsl convierte #rrggbb al formato «H S% L%» de las variables de la interfaz', () => {
  assert.equal(hexAHsl('#1a73e8'), '214.08 81.75% 50.59%', 'H-109: con dos decimales, el color que se eligió');
  assert.equal(hexAHsl('#ffffff'), '0 0% 100%');
  assert.equal(hexAHsl('#000000'), '0 0% 0%');
  assert.equal(hexAHsl('azul'), null);
  assert.equal(hexAHsl(null), null);
});

test('reglas: primario a botones y acentos, secundario a encabezados, tipografía al cuerpo; sin ajuste, ninguna', () => {
  const css = reglasMarca({ color_primario: '#1a73e8', color_secundario: '#0f4c81', fuente: 'system' });
  assert.match(css, /:root:not\(\.dark\)\{--primary:214\.08 81\.75% 50\.59%;--ring:214\.08 81\.75% 50\.59%;/);
  assert.match(css, /:root:not\(\.dark\) h1\{color:hsl\(207\.89 79\.17% 28\.24%\);\}/);
  assert.match(css, /body\{font-family:ui-sans-serif, system-ui, sans-serif;\}/);
  assert.equal(reglasMarca(null), '');
  assert.equal(reglasMarca({ color_primario: null, color_secundario: null, fuente: 'otra' }), '');
});
