// Sedes apagadas (David, 2026-12-03; INV-26: el laboratorio trabaja en un solo local).
// Un interruptor por lado (web y API) oculta todo lo relativo a sedes sin borrar código ni datos.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const leer = f => readFileSync(path.join(root, f), 'utf8');

const INTERRUPTORES = ['apps/web/src/lib/sedes.js', 'apps/api/src/dominio/sedes.js'];

// Archivos que muestran algo de sedes y por eso deben consultar el interruptor.
// Si se agrega una pantalla o informe con sedes, se agrega aquí.
const PROTEGIDOS = [
  'apps/api/src/dominio/inteligencia-hechos.js',
  'apps/api/src/dominio/inteligencia.js',
  'apps/api/src/modulos/inteligencia.js',
  'apps/web/src/components/captura/altaDirectaAceptacion.mjs',
  'apps/web/src/components/configuracion/Almacenes.jsx',
  'apps/web/src/components/configuracion/Estaciones.jsx',
  'apps/web/src/components/configuracion/Laboratorio.jsx',
  'apps/web/src/components/configuracion/estructura.js',
  'apps/web/src/components/dentistas/AltaClinica.jsx',
  'apps/web/src/components/dentistas/Dialogos.jsx',
  'apps/web/src/components/dentistas/FichaClinica.jsx',
  'apps/web/src/components/equipos/Catalogo.jsx',
  'apps/web/src/components/equipos/FichaEquipo.jsx',
  'apps/web/src/components/equipos/dialogos.jsx',
  'apps/web/src/components/inteligencia/Rentabilidad.jsx',
  'apps/web/src/components/inventarios/RefaccionesEquipos.jsx',
  'apps/web/src/components/layout/summaries/ConfiguracionSummary.jsx',
  'apps/web/src/components/logistica/Entregas.jsx',
  'apps/web/src/components/logistica/Envios.jsx',
  'apps/web/src/components/logistica/Rutas.jsx',
  'apps/web/src/components/ordenes/impresion.js',
  'apps/web/src/components/produccion/Inspeccion.jsx',
  'apps/web/src/components/produccion/OrdenDetalle.jsx',
  'apps/web/src/components/produccion/orden/Resumen.jsx',
];

test('los dos interruptores de sedes existen y están apagados', () => {
  for (const f of INTERRUPTORES) assert.match(leer(f), /export const SEDES_ACTIVAS = false;/, f);
});

test('cada archivo que muestra sedes importa el interruptor y lo usa', () => {
  for (const f of PROTEGIDOS) {
    const t = leer(f);
    assert.match(t, /import\s*\{\s*SEDES_ACTIVAS\s*\}\s*from\s*['"][^'"]*sedes(\.js)?['"]/, `${f} no importa SEDES_ACTIVAS`);
    assert.ok((t.match(/SEDES_ACTIVAS/g) ?? []).length >= 2, `${f} importa SEDES_ACTIVAS pero no lo usa`);
  }
});

test('ambos interruptores valen lo mismo (web y API no se desfasan)', async () => {
  const [web, api] = await Promise.all(INTERRUPTORES.map(f => import(path.join(root, f))));
  assert.equal(typeof web.SEDES_ACTIVAS, 'boolean');
  assert.equal(web.SEDES_ACTIVAS, api.SEDES_ACTIVAS, 'el interruptor de la web y el de la API deben coincidir');
});

test('la sección «Sedes» de Configuración se filtra de las categorías con el interruptor apagado', () => {
  const t = leer('apps/web/src/components/configuracion/estructura.js');
  // Con el interruptor apagado, CATEGORIAS sale de CATEGORIAS_COMPLETAS sin la sección de id «sedes» (y sin mencionarlas en la descripción).
  const bloque = t.slice(t.indexOf('export const CATEGORIAS ='));
  assert.match(bloque, /^export const CATEGORIAS = SEDES_ACTIVAS\s*\?\s*CATEGORIAS_COMPLETAS\s*:\s*CATEGORIAS_COMPLETAS\.map\(/);
  assert.match(bloque, /sections:\s*c\.sections\?\.filter\(\(s\) => s\.id !== 'sedes'\)/);
  // La sección existe en el catálogo completo: el filtro quita algo real y no es una condición vacía.
  assert.match(t, /id:\s*'sedes'/, 'la sección «sedes» sigue en el catálogo completo (se conserva el código)');
});
