// Registro y entrega de la auditoría (dev/erp/auditoria/informe.mjs; SPEC-AUDITORIA RAU-11, RAU-12, RAU-14 a 18 y CAU-04, CAU-07).
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {decidir, huellaCodigo, registrar, revisarEntrega, semaforo, ultimo, validarCorrida} from '../dev/erp/auditoria/informe.mjs';

const h = (x = {}) => ({titulo: 'Suma mal el total', modulo: 'finanzas', area: 'bugs', gravedad: 'importante', certeza: 'cierto', archivo: 'a.js', linea: 3, ...x});
const corrida = (x = {}) => ({revisado: [{modulo: 'finanzas', area: 'bugs'}], hallazgos: [], piloto: [], requiere_david: [], no_revisado: ['Lo demás'], ...x});
const en = (informe, marca = 'x') => ({informe, fecha: '2026-12-15', huella: () => marca});

test('CAU-04: repetir la corrida no crea hallazgos nuevos, aunque cambien línea, acentos o mayúsculas', () => {
  const a = registrar([], corrida({hallazgos: [h()]}), en(1));
  assert.deepEqual(a.resumen.nuevos, ['HAL-001']);
  const b = registrar(a.registro, corrida({hallazgos: [h({titulo: 'SUMA mal el tótal.', linea: 9})]}), en(2));
  assert.deepEqual([b.resumen.nuevos, b.resumen.siguen, b.registro.length], [[], ['HAL-001'], 1]);
  assert.equal(b.registro[0].estado, 'abierto');
});

test('lo aceptado o descartado se calla mientras no cambie su código; lo corregido que reaparece se reabre', () => {
  const uno = registrar([], corrida({hallazgos: [h()]}), en(1)).registro;
  for (const estado of ['aceptado', 'descartado']) {
    const d = decidir(uno, 'HAL-001', estado, 'así lo quiere David', '2026-12-16');
    assert.deepEqual(registrar(d, corrida({hallazgos: [h()]}), en(2)).resumen.callados, ['HAL-001']);
    assert.deepEqual(registrar(d, corrida({hallazgos: [h()]}), en(2, 'otro')).resumen.reabiertos, ['HAL-001']);
  }
  const c = registrar(uno, corrida({corregidos: ['HAL-001']}), en(2));
  assert.deepEqual([c.resumen.corregidos, c.registro[0].estado], [['HAL-001'], 'corregido']);
  assert.deepEqual(registrar(c.registro, corrida({hallazgos: [h()]}), en(3)).resumen.reabiertos, ['HAL-001']);
  assert.throws(() => decidir(uno, 'HAL-001', 'aceptado', ' ', 'x'), /motivo/);
  assert.throws(() => registrar(uno, corrida({hallazgos: [h({hal: 'HAL-009'})]}), en(2)), /no está en el registro/);
});

test('lo que una corrida no vuelve a ver sigue abierto: no se da por corregido', () => {
  const uno = registrar([], corrida({hallazgos: [h()]}), en(1)).registro;
  const r = registrar(uno, corrida(), en(2));
  assert.deepEqual([r.registro[0].estado, r.resumen.corregidos], ['abierto', []]);
});

test('semáforo: rojo con importante cierto, amarillo con sospecha o piloto sin construir, gris si no se revisó', () => {
  const luz = (reg, piloto, hist) => semaforo(reg, piloto, hist).find(x => x.modulo === 'finanzas');
  const visto = {finanzas: {avance: 1, bugs: 1, seguridad: 1}};
  const con = x => registrar([], corrida({hallazgos: [h(x)]}), en(1)).registro;
  assert.equal(luz(con(), [], visto).bugs, 'rojo');
  assert.equal(luz(con({certeza: 'sospecha'}), [], visto).bugs, 'amarillo');
  assert.equal(luz(con({gravedad: 'menor'}), [], visto).bugs, 'verde');
  assert.deepEqual(luz([], [{modulo: 'finanzas', titulo: 'x', depende_de: 'construccion'}], visto), {modulo: 'finanzas', avance: 'amarillo', bugs: 'verde', seguridad: 'verde'});
  assert.equal(luz([], [], {}).bugs, 'gris');
  assert.equal(luz(decidir(con(), 'HAL-001', 'descartado', 'no aplica', 'x'), [], visto).bugs, 'verde');
});

test('CAU-07: la entrega a Duet no lleva datos ni el detalle de una falla de seguridad', () => {
  const c = corrida({hallazgos: [h(), h({titulo: 'La ruta secreta no pide permiso', area: 'seguridad', archivo: 'b.js'})]});
  const r = registrar([], c, en(1));
  const arma = x => ultimo({informe: 1, fecha: '2026-12-15', commit: 'abcdef1234', corrida: {...c, ...x}, ...r, luces: semaforo(r.registro, [], {})});
  const texto = arma({});
  assert.match(texto, /Suma mal el total/);
  assert.doesNotMatch(texto, /ruta secreta|b\.js/);
  assert.match(texto, /HAL-002 \| finanzas \| importante \| cierto \| Falla de seguridad/);
  for (const malo of ['escribe a ana@ejemplo.test', 'debe $1,200', 'debe 300 pesos', 'llama al 442 123 4567', 'RFC XAXX010101000', 'id 0b0e6f0a-1111-4222-8333-444455556666', 'ghp_abcdefghijklmnop']) {
    assert.throws(() => arma({requiere_david: [malo]}), /no se publica/, malo);
  }
  assert.ok(revisarEntrega('Informe 3 · 2026-12-15: 33 hallazgos, 1260 pruebas, migración 268, piloto 2027-01-15, 26 000 órdenes'));
});

test('una corrida sin «no revisado», o con más de 5 puntos para David, no se publica', () => {
  assert.throws(() => validarCorrida(corrida({no_revisado: []})), /no_revisado/);
  assert.throws(() => validarCorrida(corrida({requiere_david: ['1', '2', '3', '4', '5', '6']})), /0 a 5/);
  assert.throws(() => validarCorrida(corrida({hallazgos: [h({modulo: 'otro'})]})), /incompleto/);
});

test('de punta a punta: en curso → completo; si algo falla al cerrar, no queda como completo', () => {
  const carpeta = mkdtempSync(join(tmpdir(), 'auditoria-'));
  const guion = fileURLToPath(new URL('../dev/erp/auditoria/informe.mjs', import.meta.url));
  const correr = (...a) => spawnSync(process.execPath, [guion, ...a, '--carpeta', carpeta], {encoding: 'utf8'});
  const estado = () => JSON.parse(readFileSync(join(carpeta, 'duet/estado.json'), 'utf8'));
  assert.equal(correr('iniciar').status, 0);
  assert.deepEqual([estado().estado, estado().informe], ['en curso', 1]);
  const dir = join(carpeta, 'x'), archivo = join(dir, 'corrida.json');
  mkdirSync(dir);
  writeFileSync(join(dir, 'INFORME.md'), '# x');
  writeFileSync(archivo, JSON.stringify(corrida({requiere_david: ['escribe a ana@ejemplo.test']})));
  assert.equal(correr('cerrar', archivo).status, 1);
  assert.equal(estado().estado, 'en curso');
  writeFileSync(archivo, JSON.stringify(corrida({hallazgos: [h({archivo: 'REVIEW.md'})]})));
  assert.equal(correr('cerrar', archivo).status, 0);
  assert.deepEqual([estado().estado, estado().abiertos, estado().nuevos], ['completo', {importantes: 1, menores: 0}, 1]);
  assert.equal(correr('iniciar').status, 0);
  assert.equal(estado().informe, 2);
  assert.equal(correr('fallar', 'se cortó la sesión').status, 0);
  assert.equal(estado().estado, 'incompleto');
  assert.equal(huellaCodigo('no-existe.js', 1), null);
});
