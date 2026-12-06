// Fase 1 del registro en la URL: contrato de Logística, Dentistas y Estados de cuenta (lectura del código fuente; el
// comportamiento en navegador lo cubren las suites de navegador).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const web = (r) => readFileSync(new URL(`../apps/web/src/components/${r}`, import.meta.url), 'utf8');

test('Logística: el envío abierto es un panel con el código en la dirección', () => {
  const p = web('logistica/LogisticaPage.jsx');
  assert.match(p, /useRegistro\(\{ pagina: false \}\)/);
  assert.match(p, /envioAbierto = tab === 'envios' \? registro : null/);
  assert.match(web('logistica/Envios.jsx'), /abrirEnvio\?\.\(c\.code\)/);
  assert.match(web('logistica/EnvioDetalle.jsx'), /e\.code === codigo/);
  assert.match(web('logistica/Tablero.jsx'), /cerrarRegistro/);
});

test('Dentistas: las fichas usan el id interno como registro y solo con su pestaña', () => {
  const p = web('dentistas/DentistasPage.jsx');
  // Paneles Fase 4: el panel reemplaza la entrada y `vista=completo` la agrega (página completa de la clínica o del doctor).
  assert.match(p, /useDireccion\(\)/);
  assert.match(p, /VISTA_COMPLETA = 'completo'/);
  assert.match(p, /\{ nueva: true, marcar: true \}/);
  assert.match(p, /tab === 'clinicas' && registro/);
  assert.match(p, /tab === 'doctores' && registro/);
  for (const f of ['FichaClinica', 'FichaDoctor']) assert.match(web(`dentistas/${f}.jsx`), /\[400, 403, 404\]\.includes\(q\.error\?\.status\)/);
});

test('Estados de cuenta: cliente y periodo en la dirección, validados', () => {
  const e = web('finanzas/EstadosCuenta.jsx');
  assert.match(e, /useDireccion\(\)/);
  assert.match(e, /escribir\(\{ cliente: null \}\)/);
  assert.match(e, /fechaValida/);
  assert.match(e, /escribir\(\{ cliente: clienteEnLista \? selected : null, desde: desdeUrl, hasta: hastaUrl \}\)/);
});
