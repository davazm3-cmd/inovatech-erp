import test from 'node:test';
import assert from 'node:assert/strict';
import {tiemposPrueba,rotuloTiemposPrueba} from '../shared/captura-pruebas.mjs';
import * as T from '../shared/captura-textos-pruebas.mjs';

const t = (min, seg = 0) => new Date(Date.UTC(2026, 9, 15, 10, min, seg)).toISOString();

test('CA-139: tiempo con el dentista y en el laboratorio, por intento', () => {
  const r = tiemposPrueba({creada: t(0), events: [
    {kind: 'enviada', attempt: 1, at: t(10)}, {kind: 'de_regreso', attempt: 1, at: t(70)},
    {kind: 'requiere_ajuste', attempt: 1, at: t(80)}, {kind: 'enviada', attempt: 2, at: t(100)}, {kind: 'aprobada', attempt: 2, at: t(160)}]});
  assert.equal(r.intentos.length, 2);
  assert.equal(r.intentos[0].con_dentista.segundos, 3600);
  assert.equal(r.intentos[0].en_laboratorio.segundos, 600 + 600 + 1200);
  assert.equal(r.intentos[1].con_dentista.segundos, 3600);
  assert.equal(r.con_dentista_segundos, 7200);
  assert.equal(r.en_laboratorio_segundos, 2400);
});

test('CA-139: el segundo ajuste no borra el primero y el tramo abierto usa ahora', () => {
  const r = tiemposPrueba({creada: t(0), events: [{kind: 'enviada', attempt: 1, at: t(1)}, {kind: 'requiere_ajuste', attempt: 1, at: t(2)},
    {kind: 'enviada', attempt: 2, at: t(3)}, {kind: 'requiere_ajuste', attempt: 2, at: t(4)}]}, {ahora: t(10)});
  assert.deepEqual(r.intentos.map(i => i.attempt), [1, 2]);
  const ultimo = r.intentos[1].en_laboratorio.tramos.at(-1);
  assert.equal(ultimo.abierto, true);
  assert.equal(ultimo.segundos, 360);
});

test('CA-139: sin eventos solo corre el laboratorio y sin ahora el tramo abierto queda sin medir', () => {
  const r = tiemposPrueba({creada: t(0), events: []});
  assert.equal(r.intentos[0].en_laboratorio.tramos[0].segundos, null);
  assert.equal(tiemposPrueba({creada: t(0), events: []}, {ahora: t(5)}).en_laboratorio_segundos, 300);
});

test('V-230..V-236 y V-331..V-336: textos literales de la SPEC', () => {
  assert.equal(T.textoPruebaNoValida({prueba: 'Metal', tipoYSubtipo: 'Fija · Corona'}), 'Metal no está en el catálogo de pruebas de Fija · Corona.');
  assert.equal(T.textoSinCatalogoPruebas({tipo: 'Fija'}), 'No hay catálogo de pruebas para Fija. Quien administra el catálogo puede crearlo.');
  assert.equal(T.textoAjusteSinNota(), 'Escriba qué hay que ajustar.');
  assert.equal(T.textoOtroNoAdmitido(), 'El laboratorio no admite «Otro» en las pruebas. Elija una prueba de su catálogo.');
  assert.equal(T.textoOtroSinConfigurar(), 'Falta configurar si las pruebas admiten «Otro».');
  assert.equal(T.textoOtroSinTexto(), 'Escriba qué prueba es en «Otro».');
  assert.equal(T.textoLimitePruebas({n: 2, maximo: 3}), 'El trabajo 2 admite hasta 3 pruebas en su plan. Quite una para agregar otra.');
  assert.equal(T.textoDentistaConPortal({dentista: 'Dra. Ana'}), 'Dra. Ana tiene cuenta en el portal: solo él puede aprobar o pedir ajuste de sus pruebas.');
  assert.equal(T.textoCanalRespuesta({dentista: 'Dra. Ana'}), 'Elija por qué canal respondió Dra. Ana.');
  assert.equal(T.textoTransicionPrueba({estado: 'aprobada', accion: 'enviada'}), 'La prueba ya está aprobada: no se puede enviar al dentista. Actualice la pantalla.');
});

test('decisión 27: rótulo de los tiempos de prueba en días, singular «1 día»', () => {
  assert.equal(rotuloTiemposPrueba({con_dentista_segundos: 3 * 86400 + 100, en_laboratorio_segundos: 2 * 86400}), 'Con el dentista: 3 días · En el laboratorio: 2 días');
  assert.equal(rotuloTiemposPrueba({con_dentista_segundos: 86400, en_laboratorio_segundos: 0}), 'Con el dentista: 1 día · En el laboratorio: 0 días');
});
test('decisión 26: V-230 con «Fija · Corona» y V-235 literal de la SPEC', () => {
  assert.equal(T.textoPruebaNoValida({prueba: 'Metal', tipoYSubtipo: 'Fija · Corona'}), 'Metal no está en el catálogo de pruebas de Fija · Corona.');
  assert.equal(T.textoTransicionPrueba({estado: 'aprobada', accion: 'de_regreso'}), 'La prueba ya está aprobada: no se puede registrar regreso al laboratorio. Actualice la pantalla.');
});
