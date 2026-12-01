import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync, readFileSync} from 'node:fs';
import {join, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';

// DV-1201-05 (David, 2026-12-01, opción 1), sobre DV-1130-04: las funciones SECURITY DEFINER corren con su dueño
// (innovatech_owner, superusuario) y se saltan RLS. Quedan como están, con su filtro explícito por laboratorio; RLS cubre lo que
// la API consulta directamente. Esta prueba, sin base de datos, avisa si una función SECURITY DEFINER NUEVA no filtra por
// `laboratory_id`.
//
// Heurística (estática, sobre el texto de las migraciones): se recorren las migraciones con número mayor que LINEA_BASE (la
// última que existía al construir la etapa 1: 242). De cada CREATE [OR REPLACE] FUNCTION que declare SECURITY DEFINER (antes o
// después del cuerpo) se toma el cuerpo entre sus delimitadores de dólares y se exige que mencione `laboratory_id`, como
// filtro o como columna del NEW/OLD de un disparador. No prueba que el filtro sea correcto; solo atrapa el olvido total. Las
// funciones que existían en la línea base están en la lista fija de excepciones (rls-security-definer-excepciones.json): no
// se revisan, ni siquiera si una migración posterior las redefine. Una función nueva que de verdad no toca datos del
// laboratorio (p. ej. solo calcula sobre sus argumentos) lo declara con un comentario `-- RLS-SIN-LABORATORIO: <motivo>` dentro
// de su cuerpo. La lista de excepciones no crece: una función nueva se corrige o se declara, no se añade a la lista.
const LINEA_BASE = 242;
const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..', 'apps', 'api', 'migrations');
const EXCEPCIONES = new Set(JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'rls-security-definer-excepciones.json'), 'utf8')).funciones);

export function funcionesDefiner(sql) {
  const salida = [];
  const re = /CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+([\w."]+)\s*\(/gi;
  let m;
  while ((m = re.exec(sql))) {
    const inicio = m.index;
    const abre = /\$([A-Za-z_]*)\$/g;
    abre.lastIndex = re.lastIndex;
    const a = abre.exec(sql);
    if (!a) continue;
    const cierre = sql.indexOf(a[0], abre.lastIndex);
    if (cierre < 0) continue;
    const fin = sql.indexOf(';', cierre + a[0].length);
    const cabecera = sql.slice(inicio, a.index), cola = sql.slice(cierre + a[0].length, fin < 0 ? undefined : fin);
    if (!/SECURITY\s+DEFINER/i.test(cabecera + ' ' + cola)) continue;
    salida.push({nombre: m[1].replace(/^public\./i, '').replace(/"/g, '').toLowerCase(), cuerpo: sql.slice(abre.lastIndex, cierre)});
    re.lastIndex = cierre + a[0].length;
  }
  return salida;
}
export const revisar = (nombre, cuerpo) => /laboratory_id/i.test(cuerpo) || /--\s*RLS-SIN-LABORATORIO:\s*\S/.test(cuerpo)
  ? null : `${nombre}: función SECURITY DEFINER sin filtro por laboratory_id`;

const migraciones = readdirSync(RAIZ).filter(f => /^\d{3}_.+\.sql$/.test(f)).sort();
const numero = f => Number(f.slice(0, 3));

test('ninguna función SECURITY DEFINER nueva (migración posterior a la línea base) deja de filtrar por laboratory_id', () => {
  const hallazgos = [];
  for (const f of migraciones.filter(x => numero(x) > LINEA_BASE)) {
    for (const fn of funcionesDefiner(readFileSync(join(RAIZ, f), 'utf8'))) {
      if (EXCEPCIONES.has(fn.nombre)) continue;
      const h = revisar(fn.nombre, fn.cuerpo);
      if (h) hallazgos.push(`${f}: ${h}`);
    }
  }
  assert.deepEqual(hallazgos, [], 'Una función SECURITY DEFINER se salta RLS: filtra por laboratory_id o declara `-- RLS-SIN-LABORATORIO: motivo`.');
});

test('la lista de excepciones es exactamente lo que existía hasta la línea base', () => {
  const existentes = new Set();
  for (const f of migraciones.filter(x => numero(x) <= LINEA_BASE)) {
    for (const fn of funcionesDefiner(readFileSync(join(RAIZ, f), 'utf8'))) existentes.add(fn.nombre);
  }
  assert.deepEqual([...existentes].sort(), [...EXCEPCIONES].sort());
});

test('el detector reconoce lo que debe: sin filtro avisa, con filtro, disparador o declaración no', () => {
  const sql = (nombre, cuerpo, attr = 'SECURITY DEFINER') => `CREATE FUNCTION public.${nombre}(lab uuid) RETURNS int LANGUAGE sql ${attr} AS $f$ ${cuerpo} $f$;`;
  const casos = [
    [sql('a', 'SELECT count(*) FROM orders'), true],
    [sql('b', 'SELECT count(*) FROM orders WHERE laboratory_id=lab'), false],
    [sql('c', 'SELECT 1 -- RLS-SIN-LABORATORIO: solo calcula sobre sus argumentos'), false],
    [sql('d', 'SELECT count(*) FROM orders', 'SECURITY INVOKER'), null],
    [`CREATE OR REPLACE FUNCTION public.e() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN DELETE FROM x; RETURN NULL; END $$ SECURITY DEFINER;`, true],
  ];
  for (const [texto, avisa] of casos) {
    const fns = funcionesDefiner(texto);
    if (avisa === null) {assert.equal(fns.length, 0); continue;}
    assert.equal(fns.length, 1, texto);
    assert.equal(Boolean(revisar(fns[0].nombre, fns[0].cuerpo)), avisa, texto);
  }
});
