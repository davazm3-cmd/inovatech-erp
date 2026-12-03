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
// después del cuerpo) se toma el cuerpo entre sus delimitadores de dólares y se exige que mencione `laboratory_id` (fuera de
// los comentarios SQL), como filtro o como columna del NEW/OLD de un disparador. No prueba que el filtro sea correcto; solo
// atrapa el olvido total. Se revisa el cuerpo de TODA definición posterior a la línea base, también el de una función de la
// lista fija de excepciones (rls-security-definer-excepciones.json): la lista solo tolera las definiciones hasta la 242. Una
// función nueva que de verdad no toca datos del laboratorio lo declara con `-- RLS-SIN-LABORATORIO: <motivo de 10 o más
// caracteres>` dentro de su cuerpo. La lista no crece: una función nueva se corrige o se declara, no se añade. Avisan también
// `ALTER FUNCTION … SECURITY DEFINER` (una función que era invoker pasa a definer) y una definición cuyo cuerpo no va entre
// delimitadores de dólares dentro de la misma sentencia (el detector no la puede leer, así que falla en vez de saltarla).
// Excepción documentada (etapa 3): `accept_user_invitation` (057) no filtra `user_identities` por laboratory_id al comprobar que la cuenta
// (emisor, cuenta) no esté ya vinculada: una cuenta del proveedor de identidad pertenece a una sola persona de la instalación, que tiene un
// solo laboratorio; la unicidad es la clave primaria PRIMARY KEY(issuer,subject) de user_identities (001_capture.sql). Va en rls-security-definer-excepciones.json; no se redefine.
const LINEA_BASE = 242;
const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..', 'apps', 'api', 'migrations');
const EXCEPCIONES = new Set(JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'rls-security-definer-excepciones.json'), 'utf8')).funciones);
const normalizar = n => n.replace(/^public\./i, '').replace(/"/g, '').toLowerCase();

// Quita comentarios `--` y `/* */` sin tocar lo que va entre comillas simples o entre dólares.
export function sinComentarios(sql) {
  let salida = '', i = 0;
  while (i < sql.length) {
    const resto = sql.slice(i);
    let m;
    if ((m = /^\$([A-Za-z_]*)\$/.exec(resto))) {
      const fin = sql.indexOf(m[0], i + m[0].length), hasta = fin < 0 ? sql.length : fin + m[0].length;
      salida += sql.slice(i, hasta); i = hasta;
    } else if (resto[0] === "'") {
      let j = i + 1;
      while (j < sql.length && !(sql[j] === "'" && sql[j + 1] !== "'")) j += sql[j] === "'" ? 2 : 1;
      salida += sql.slice(i, j + 1); i = j + 1;
    } else if (resto.startsWith('--')) {
      const fin = sql.indexOf('\n', i); i = fin < 0 ? sql.length : fin;
    } else if (resto.startsWith('/*')) {
      const fin = sql.indexOf('*/', i + 2); i = fin < 0 ? sql.length : fin + 2; salida += ' ';
    } else { salida += sql[i]; i++; }
  }
  return salida;
}

// Devuelve {funciones, ilegibles, alter}: `ilegibles` son definiciones SECURITY DEFINER cuyo cuerpo no se pudo delimitar.
export function analizar(sql) {
  const funciones = [], ilegibles = [], alter = [], sinRuta = [], cuerpos = new Map();
  const re = /CREATE\s+(?:OR\s+REPLACE\s+)?(?:FUNCTION|PROCEDURE)\s+([\w."]+)\s*\(/gi;
  let m;
  while ((m = re.exec(sql))) {
    const inicio = m.index, nombre = normalizar(m[1]);
    // El cuerpo debe abrir antes del `;` de la sentencia: si no, el delimitador hallado sería de otra función.
    const abre = /\$([A-Za-z_]*)\$/g;
    abre.lastIndex = re.lastIndex;
    const a = abre.exec(sql);
    const finSentenciaCabecera = (() => {const k = sql.indexOf(';', re.lastIndex); return k < 0 ? sql.length : k;})();
    const cierre = a && a.index < finSentenciaCabecera + 1 ? sql.indexOf(a[0], abre.lastIndex) : -1;
    if (!a || a.index > finSentenciaCabecera || cierre < 0) {
      // Sin cuerpo con dólares dentro de la sentencia (comillas simples, BEGIN ATOMIC, …).
      const trozo = sql.slice(inicio, finSentenciaCabecera + 1);
      if (/SECURITY\s+DEFINER/i.test(trozo)) ilegibles.push(nombre);
      continue;
    }
    const fin = sql.indexOf(';', cierre + a[0].length);
    const cabecera = sql.slice(inicio, a.index), cola = sql.slice(cierre + a[0].length, fin < 0 ? undefined : fin);
    re.lastIndex = cierre + a[0].length;
    cuerpos.set(nombre, sql.slice(abre.lastIndex, cierre));
    if (!/SET\s+search_path/i.test(cabecera + ' ' + cola)) sinRuta.push(nombre);
    if (!/SECURITY\s+DEFINER/i.test(cabecera + ' ' + cola)) continue;
    funciones.push({nombre, cuerpo: sql.slice(abre.lastIndex, cierre)});
  }
  const reAlter = /ALTER\s+(?:FUNCTION|PROCEDURE|ROUTINE)\s+([\w."]+)\s*\([^)]*\)[^;]*?SECURITY\s+DEFINER/gi;
  while ((m = reAlter.exec(sql))) alter.push(normalizar(m[1]));
  const fijadas = [], reFija = /ALTER\s+(?:FUNCTION|PROCEDURE|ROUTINE)\s+([\w."]+)\s*\([^)]*\)\s+SET\s+search_path/gi;
  while ((m = reFija.exec(sql))) fijadas.push(normalizar(m[1]));
  const reseteadas = [], reReset = /ALTER\s+(?:FUNCTION|PROCEDURE|ROUTINE)\s+([\w."]+)\s*\([^)]*\)\s+RESET\s+search_path/gi;
  while ((m = reReset.exec(sql))) reseteadas.push(normalizar(m[1]));
  return {funciones, ilegibles, alter, sinRuta, fijadas, reseteadas, cuerpos};
}
export const funcionesDefiner = sql => analizar(sql).funciones;

export function revisar(nombre, cuerpo) {
  if (/--\s*RLS-SIN-LABORATORIO:\s*\S[^\n]{9,}/.test(cuerpo)) return null;
  return /laboratory_id/i.test(sinComentarios(cuerpo)) ? null : `${nombre}: función SECURITY DEFINER sin filtro por laboratory_id`;
}

// Avisos de una migración posterior a la línea base (las excepciones no eximen de revisar el cuerpo).
export function avisos(sql) {
  const {funciones, ilegibles, alter} = analizar(sql);
  return [
    ...funciones.map(fn => revisar(fn.nombre, fn.cuerpo)).filter(Boolean),
    ...ilegibles.map(n => `${n}: no se pudo leer el cuerpo (use $$ … $$ dentro de la misma sentencia)`),
    ...alter.map(n => `${n}: ALTER FUNCTION … SECURITY DEFINER; redefina la función con su filtro por laboratory_id`),
  ];
}

const migraciones = readdirSync(RAIZ).filter(f => /^\d{3}_.+\.sql$/.test(f)).sort();
const numero = f => Number(f.slice(0, 3));

test('ninguna función SECURITY DEFINER nueva o redefinida (migración posterior a la línea base) deja de filtrar por laboratory_id', () => {
  const hallazgos = [];
  for (const f of migraciones.filter(x => numero(x) > LINEA_BASE)) {
    for (const h of avisos(readFileSync(join(RAIZ, f), 'utf8'))) hallazgos.push(`${f}: ${h}`);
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

test('el detector no se deja evadir: redefinir una función de la lista, ALTER, cuerpo ilegible, comentarios y declaración vacía', () => {
  const nombreListado = [...EXCEPCIONES][0];
  // (a) Redefinir sin filtro una función que está en la lista de excepciones avisa, porque la lista solo cubre hasta la 242.
  const redefinida = `CREATE OR REPLACE FUNCTION public.${nombreListado}() RETURNS int LANGUAGE sql SECURITY DEFINER AS $$ SELECT 1 $$;`;
  assert.equal(avisos(redefinida).length, 1);
  assert.match(avisos(redefinida)[0], new RegExp(nombreListado));
  // (b) ALTER FUNCTION … SECURITY DEFINER avisa.
  assert.equal(avisos('ALTER FUNCTION public.f(uuid) SECURITY DEFINER;').length, 1);
  assert.equal(avisos('ALTER FUNCTION public.f(uuid) OWNER TO innovatech_owner;').length, 0);
  assert.equal(avisos('ALTER ROUTINE public.f(uuid) SECURITY DEFINER;').length, 1);
  assert.equal(avisos(`CREATE PROCEDURE public.p(lab uuid) LANGUAGE sql SECURITY DEFINER AS $$ DELETE FROM x $$;`).length, 1);
  // (c) Un cuerpo con comillas simples no se salta ni toma el delimitador de la función siguiente: falla.
  const comillas = `CREATE FUNCTION public.g(lab uuid) RETURNS int LANGUAGE sql SECURITY DEFINER AS 'SELECT count(*) FROM orders';
CREATE FUNCTION public.h(lab uuid) RETURNS int LANGUAGE sql SECURITY INVOKER AS $$ SELECT laboratory_id FROM orders $$;`;
  const a = avisos(comillas);
  assert.equal(a.length, 1);
  assert.match(a[0], /g: no se pudo leer el cuerpo/);
  // (d) `laboratory_id` solo en un comentario no cuenta.
  assert.equal(avisos(`CREATE FUNCTION public.i() RETURNS int LANGUAGE sql SECURITY DEFINER AS $$ SELECT 1 -- falta laboratory_id\n $$;`).length, 1);
  assert.equal(avisos(`CREATE FUNCTION public.j() RETURNS int LANGUAGE sql SECURITY DEFINER AS $$ SELECT 1 /* laboratory_id */ $$;`).length, 1);
  assert.equal(avisos(`CREATE FUNCTION public.k() RETURNS int LANGUAGE sql SECURITY DEFINER AS $$ SELECT count(*) FROM o WHERE laboratory_id=1 $$;`).length, 0);
  // (e) La declaración exige un motivo de al menos 10 caracteres.
  const decl = motivo => `CREATE FUNCTION public.l() RETURNS int LANGUAGE sql SECURITY DEFINER AS $$ SELECT 1 -- RLS-SIN-LABORATORIO: ${motivo}\n $$;`;
  assert.equal(avisos(decl('x')).length, 1);
  assert.equal(avisos(decl('corto')).length, 1);
  assert.equal(avisos(decl('solo calcula sobre sus argumentos')).length, 0);
});

// Seguridad (revisor-seguridad, PR #290; David, 2026-12-02): toda función (invoker o definer) creada o redefinida después de la línea base
// fija su `search_path` en su definición (`SET search_path = pg_catalog, public, pg_temp`), o una migración posterior la fija con
// `ALTER FUNCTION … SET search_path` (así se corrigieron las de la 246 y la 247 en la 250). Sin él, un esquema o una tabla temporal con el
// mismo nombre puede tapar un objeto de `public`.
// Única excepción (migración 251, CI completo 47010782792): una función `LANGUAGE sql` que existe para expandirse en la consulta que la usa
// (H-10 de lecturas-historia: «sin Function Scan»). PostgreSQL no expande en línea una función con `SET`, así que se queda sin él. Solo vale
// para las de esta lista y solo si todo objeto de su cuerpo va calificado con `public.` (el riesgo de suplantación se cierra por los nombres).
// Un `ALTER FUNCTION … RESET search_path` de una función que no esté aquí falla; añadir una exige justificarla en esta lista.
export const EN_LINEA = new Map([
  ['inventory_estimated_quantity', 'SQL de una fila que H-10 y los planes de lectura de demanda necesitan en línea'],
  ['inventory_material_line', 'línea de material D20 unida por LATERAL a cada reserva: H-10 exige que se expanda (sin Function Scan)'],
  ['unit_change_relevant', 'SQL de un booleano que usa el productor de cambios de Unidades dentro de consultas; se expande en línea'],
]);
// Tablas, vistas o funciones de FROM/JOIN sin calificar (ignora subconsultas y comentarios).
export function sinCalificar(cuerpo) {
  const limpio = sinComentarios(cuerpo);
  return [...limpio.matchAll(/\b(?:FROM|JOIN)\s+(?:LATERAL\s+)?(?!public\.|pg_catalog\.|\()([A-Za-z_"][\w"]*)/gi)].map(m => m[1]);
}
export function sinSearchPath(archivos) {
  const faltan = new Map(), fijadas = new Set(), enLinea = new Set(), cuerpos = new Map(), problemas = [];
  for (const {nombre, sql} of archivos) {
    const a = analizar(sql);
    for (const n of a.sinRuta) {faltan.set(n, nombre); fijadas.delete(n); enLinea.delete(n);}
    for (const [n, c] of a.cuerpos) cuerpos.set(n, c);
    for (const n of a.fijadas) {fijadas.add(n); enLinea.delete(n);}
    for (const n of a.reseteadas) {
      fijadas.delete(n);
      if (!EN_LINEA.has(n)) problemas.push(`${nombre}: ${n} se deja sin search_path y no está en EN_LINEA`);
      else enLinea.add(n);
    }
  }
  for (const n of enLinea) {
    const c = cuerpos.get(n);
    if (c === undefined) problemas.push(`${n}: no se encontró su cuerpo para comprobar los nombres calificados`);
    else for (const x of sinCalificar(c)) problemas.push(`${n}: «${x}» sin calificar con public. (sin SET es el único freno a la suplantación)`);
  }
  return [...faltan].filter(([n]) => !fijadas.has(n) && !enLinea.has(n)).map(([n, f]) => `${f}: ${n} no fija search_path`).concat(problemas);
}

test('toda función posterior a la línea base fija su search_path (en su definición o con un ALTER posterior)', () => {
  const archivos = migraciones.filter(x => numero(x) > LINEA_BASE).map(f => ({nombre: f, sql: readFileSync(join(RAIZ, f), 'utf8')}));
  assert.deepEqual(sinSearchPath(archivos), [], 'Fije `SET search_path = pg_catalog, public, pg_temp` en la función (o un ALTER FUNCTION posterior).');
});

test('el detector de search_path reconoce lo que debe', () => {
  const f = (n, attr = '') => ({nombre: `250_${n}.sql`, sql: `CREATE OR REPLACE FUNCTION public.${n}(lab uuid) RETURNS int LANGUAGE sql STABLE ${attr} AS $$ SELECT 1 $$;`});
  assert.equal(sinSearchPath([f('a')]).length, 1);
  assert.equal(sinSearchPath([f('b', 'SET search_path = pg_catalog, public, pg_temp')]).length, 0);
  assert.equal(sinSearchPath([f('c', 'SECURITY DEFINER')]).length, 1);
  assert.equal(sinSearchPath([f('d'), {nombre: '251_d.sql', sql: 'ALTER FUNCTION public.d(uuid) SET search_path = pg_catalog, public, pg_temp;'}]).length, 0);
  assert.equal(sinSearchPath([f('e'), {nombre: '251_x.sql', sql: 'ALTER FUNCTION public.otra(uuid) SET search_path = pg_catalog;'}]).length, 1);
  // En línea: solo la lista, y con los nombres calificados.
  const reset = n => ({nombre: '251_r.sql', sql: `ALTER FUNCTION public.${n}(uuid) RESET search_path;`});
  const def = (n, cuerpo) => ({nombre: '246_x.sql', sql: `CREATE OR REPLACE FUNCTION public.${n}(lab uuid) RETURNS int LANGUAGE sql STABLE AS $$ ${cuerpo} $$;`});
  assert.equal(sinSearchPath([def('otra', 'SELECT 1'), reset('otra')]).length, 2);
  assert.equal(sinSearchPath([def('inventory_material_line', 'SELECT 1 FROM public.works'), reset('inventory_material_line')]).length, 0);
  assert.equal(sinSearchPath([def('inventory_material_line', 'SELECT 1 FROM works'), reset('inventory_material_line')]).length, 1);
  assert.equal(sinSearchPath([def('inventory_material_line', 'SELECT 1 FROM public.works w JOIN stock_lots l ON true'), reset('inventory_material_line')]).length, 1);
  assert.equal(sinSearchPath([def('inventory_material_line', 'SELECT 1 FROM (SELECT 1) x'), reset('inventory_material_line')]).length, 0);
});
