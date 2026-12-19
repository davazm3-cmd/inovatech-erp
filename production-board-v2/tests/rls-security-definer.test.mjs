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

// Firma de una función: nombre + tipos de sus argumentos de entrada (sin nombres, valores por defecto ni precisión), para que
// `ALTER FUNCTION f(uuid)` no cuente como `f(text)`. Los tipos se normalizan a su nombre largo (int → integer, etc.).
const TIPOS = new Set(['uuid', 'text', 'integer', 'int', 'int2', 'int4', 'int8', 'bigint', 'smallint', 'boolean', 'bool', 'numeric', 'decimal', 'real',
  'double', 'float4', 'float8', 'timestamp', 'timestamptz', 'date', 'time', 'timetz', 'interval', 'jsonb', 'json', 'bytea', 'character', 'varchar',
  'char', 'name', 'oid', 'regclass', 'record', 'anyelement', 'anyarray', 'citext', 'inet']);
const ALIAS_TIPO = {int: 'integer', int4: 'integer', int2: 'smallint', int8: 'bigint', bool: 'boolean', varchar: 'character varying', char: 'character',
  timestamptz: 'timestamp with time zone', timetz: 'time with time zone', float8: 'double precision', float4: 'real', decimal: 'numeric'};
const primeraPalabra = t => t.split(/\s+/)[0].replace(/^(?:public|pg_catalog)\./, '').replace(/[\[(].*$/, '');
function tipoArg(arg) {
  let t = arg.replace(/\s+(?:DEFAULT\s|=).*$/is, '').trim().toLowerCase().replace(/"/g, '');
  const modo = /^(in|out|inout|variadic)\s+/.exec(t);
  if (modo) {if (modo[1] === 'out') return null; t = t.slice(modo[0].length);}
  const palabras = t.split(/\s+/);
  if (palabras.length > 1 && (!TIPOS.has(primeraPalabra(t)) || TIPOS.has(primeraPalabra(palabras.slice(1).join(' '))))) t = palabras.slice(1).join(' ');
  t = t.replace(/\b(?:public|pg_catalog)\./g, '').replace(/\(\s*\d+(?:\s*,\s*\d+)?\s*\)/g, '').replace(/\s*\[\s*\]/g, '[]').replace(/\s+/g, ' ');
  const base = t.replace(/\[\]/g, '');
  return (ALIAS_TIPO[base] ?? base) + t.slice(base.length);
}
// Lee los argumentos entre el paréntesis que abre en `desde` (índice del `(`) y su cierre balanceado.
function leerArgumentos(sql, desde) {
  let prof = 0, k = desde, trozo = '', partes = [];
  for (; k < sql.length; k++) {
    const c = sql[k];
    if (c === '(') {prof++; if (prof === 1) continue;}
    else if (c === ')') {prof--; if (prof === 0) break;}
    else if (c === ',' && prof === 1) {partes.push(trozo); trozo = ''; continue;}
    trozo += c;
  }
  partes.push(trozo);
  const tipos = partes.map(x => x.trim()).filter(Boolean).map(tipoArg).filter(t => t !== null);
  return {firma: `(${tipos.join(',')})`, fin: k + 1};
}
// Valor de un `SET search_path`: sin espacios ni comillas ni mayúsculas; `null` si no hay SET.
const valorRuta = texto => {
  const m = /\bSET\s+search_path\b\s*(?:(?:=|TO)\s*)?([^;]*?)(?=\s+(?:AS|LANGUAGE|SECURITY|STABLE|VOLATILE|IMMUTABLE|PARALLEL|COST|ROWS|STRICT|RETURNS|SET|LEAKPROOF|CALLED|WINDOW|SUPPORT|RESET)\b|;|$)/i.exec(texto);
  return m ? m[1].replace(/["\s]/g, '').toLowerCase() : null;
};

// Devuelve {funciones, ilegibles, alter, definidas, alteraciones, cuerpos}: `ilegibles` son definiciones SECURITY DEFINER cuyo cuerpo no se pudo
// delimitar; `definidas` lleva el valor de `search_path` de cada CREATE (por firma) y `alteraciones` los ALTER … SET/RESET search_path.
export function analizar(sqlConComentarios) {
  // Un CREATE o ALTER dentro de un comentario fuera de los cuerpos no cuenta (los comentarios de dentro de un cuerpo se conservan: ahí vive `RLS-SIN-LABORATORIO`).
  const sql = sinComentarios(sqlConComentarios);
  const funciones = [], ilegibles = [], alter = [], definidas = [], alteraciones = [], cuerpos = new Map();
  const re = /CREATE\s+(?:OR\s+REPLACE\s+)?(?:FUNCTION|PROCEDURE)\s+([\w."]+)\s*\(/gi;
  let m;
  while ((m = re.exec(sql))) {
    const inicio = m.index, nombre = normalizar(m[1]);
    const {firma, fin: tras} = leerArgumentos(sql, re.lastIndex - 1);
    // El cuerpo debe abrir antes del `;` de la sentencia: si no, el delimitador hallado sería de otra función.
    const abre = /\$([A-Za-z_]*)\$/g;
    abre.lastIndex = tras;
    const a = abre.exec(sql);
    const finSentenciaCabecera = (() => {const k = sql.indexOf(';', tras); return k < 0 ? sql.length : k;})();
    const cierre = a && a.index < finSentenciaCabecera + 1 ? sql.indexOf(a[0], abre.lastIndex) : -1;
    if (!a || a.index > finSentenciaCabecera || cierre < 0) {
      // Sin cuerpo con dólares dentro de la sentencia (comillas simples, BEGIN ATOMIC, …).
      const trozo = sql.slice(inicio, finSentenciaCabecera + 1);
      if (/SECURITY\s+DEFINER/i.test(trozo)) ilegibles.push(nombre);
      continue;
    }
    const fin = sql.indexOf(';', cierre + a[0].length);
    const cabecera = sql.slice(tras, a.index), cola = sql.slice(cierre + a[0].length, fin < 0 ? undefined : fin);
    re.lastIndex = cierre + a[0].length;
    cuerpos.set(nombre + firma, sql.slice(abre.lastIndex, cierre));
    definidas.push({nombre, firma: nombre + firma, valor: valorRuta(cabecera + ' ' + cola), definer: /SECURITY\s+DEFINER/i.test(cabecera + ' ' + cola)});
    if (!/SECURITY\s+DEFINER/i.test(cabecera + ' ' + cola)) continue;
    funciones.push({nombre, cuerpo: sql.slice(abre.lastIndex, cierre)});
  }
  const reAlter = /ALTER\s+(?:FUNCTION|PROCEDURE|ROUTINE)\s+([\w."]+)\s*\(/gi;
  while ((m = reAlter.exec(sql))) {
    const nombre = normalizar(m[1]), {firma, fin} = leerArgumentos(sql, reAlter.lastIndex - 1);
    const fs = sql.indexOf(';', fin), resto = sql.slice(fin, fs < 0 ? undefined : fs);
    if (/SECURITY\s+DEFINER/i.test(resto)) alter.push(nombre);
    if (/^\s*RESET\s+search_path\b/i.test(resto)) alteraciones.push({tipo: 'reset', nombre, firma: nombre + firma});
    else if (/^\s*SET\s+search_path\b/i.test(resto)) alteraciones.push({tipo: 'set', nombre, firma: nombre + firma, valor: valorRuta(resto)});
  }
  return {funciones, ilegibles, alter, definidas, alteraciones, cuerpos};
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
// fija su `search_path` EXACTO en su definición (`SET search_path = pg_catalog, public, pg_temp`), o una migración POSTERIOR a la del
// CREATE vigente la fija con `ALTER FUNCTION f(tipos) SET search_path` (así se corrigieron las de la 246 y la 247 en la 250). Se compara por
// firma (nombre y tipos de argumentos: un ALTER de f(uuid) no cubre f(text)) y por valor (sin distinguir mayúsculas ni espacios): `pg_temp`
// en medio o al principio deja que una tabla temporal tape a `public`. Un CREATE OR REPLACE posterior sin `SET` borra la configuración
// anterior, y un ALTER de la misma migración que el CREATE no cuenta (el ALTER va en una migración posterior). Sin el valor, un esquema o una
// tabla temporal con el mismo nombre puede tapar un objeto de `public`.
export const VALOR_RUTA = 'pg_catalog,public,pg_temp';
// Único otro valor visto tras la 242 (migración 244, `guard_logistics_cash`, que conserva el de la 028 y la 073): `pg_catalog, pg_temp`, sin
// `public`, con `pg_temp` al final y con todo objeto de su cuerpo calificado con `public.`. Es más estricto que el valor general, por eso se
// acepta, pero solo para esa función (por nombre); cualquier otra función con ese valor falla.
export const VALOR_POR_FUNCION = new Map([['guard_logistics_cash()', 'pg_catalog,pg_temp']]);
// Única excepción (migración 251, CI completo 47010782792): una función `LANGUAGE sql` que existe para expandirse en la consulta que la usa
// (H-10 de lecturas-historia: «sin Function Scan»). PostgreSQL no expande en línea una función con `SET`, así que se queda sin él. Solo vale
// para las de esta lista (por firma) y solo si todo objeto de su cuerpo va calificado con `public.` (el riesgo de suplantación se cierra por los nombres).
// Un `ALTER FUNCTION … RESET search_path` de una función que no esté aquí falla; añadir una exige justificarla en esta lista.
export const EN_LINEA = new Map([
  ['inventory_estimated_quantity(uuid,uuid,uuid)', 'SQL de una fila que H-10 y los planes de lectura de demanda necesitan en línea'],
  ['inventory_material_line(uuid,uuid,uuid)', 'línea de material D20 unida por LATERAL a cada reserva: H-10 exige que se expanda (sin Function Scan)'],
  ['unit_change_relevant(uuid,text,uuid)', 'SQL de un booleano que usa el productor de cambios de Unidades dentro de consultas; se expande en línea'],
  ['inventory_lot_costs(uuid,text)', 'valuación por lote que H-10 exige expandida en las lecturas de costo (054/067); la 270 la redefine con la familia del lote en revisión'],
  ['inventory_material_charges(uuid,text,uuid)', 'cargos de material que H-10 exige expandidos en Rentabilidad, Reportes y Consumo (054, PRU-02); la 278 la redefine con la merma repartida (D13)'],
  ['laboratorio_sesion()', 'la usan las 295 políticas rls_laboratorio; en línea se evalúa como filtro barato (242, cuerpo nuevo en la 253)'],
]);
// Funciones y palabras de SQL o de `pg_catalog` que un cuerpo en línea puede llamar sin calificar: PostgreSQL busca `pg_catalog` siempre primero, así
// que un objeto de `public` o `pg_temp` no las suplanta. Todo identificador seguido de `(` que no esté aquí ni lleve `public.`/`pg_catalog.` falla.
const SQL_Y_PG_CATALOG = new Set(`select from where and or not in on using as values any all some exists case when then else end over partition order by group
  filter within lateral join left right inner outer cross full natural union intersect except limit offset having distinct array row between like ilike similar
  is null returning set insert into update delete with recursive cast coalesce nullif least greatest count sum avg min max extract position substring overlay
  trim lower upper length char_length octet_length abs round ceil ceiling floor trunc mod power sqrt sign now date_trunc date_part to_char to_date to_timestamp
  to_number concat concat_ws replace split_part btrim ltrim rtrim lpad rpad md5 initcap reverse repeat translate format regexp_replace regexp_match regexp_matches
  jsonb_build_object jsonb_build_array jsonb_agg jsonb_array_elements jsonb_array_elements_text jsonb_each jsonb_extract_path jsonb_extract_path_text jsonb_typeof
  jsonb_array_length jsonb_object_keys jsonb_set jsonb_strip_nulls to_jsonb to_json row_to_json json_build_object array_agg array_length array_position
  array_to_string array_cat array_append array_remove cardinality unnest string_agg generate_series bool_and bool_or every row_number rank dense_rank lag lead
  first_value last_value make_date make_interval age date isfinite justify_days gen_random_uuid current_setting set_config nextval currval convert_from
  encode decode numeric decimal varchar char character timestamp timestamptz time interval bit varbit int integer bigint smallint real text boolean`.split(/\s+/));
// Tablas, vistas o funciones sin calificar en un cuerpo SQL en línea (ignora comentarios y literales): FROM/JOIN a un nombre sin `public.`, FROM con coma
// (cada tabla va con JOIN y calificada), llamadas a funciones que no son de `pg_catalog` ni van con `public.`, y UPDATE o INSERT INTO sin calificar.
export function sinCalificar(cuerpo) {
  const limpio = sinComentarios(cuerpo).replace(/'(?:[^']|'')*'/g, "''");
  const hallazgos = [];
  // `extract(x FROM y)`, `substring(x FROM n)`, `trim(… FROM x)` e `IS DISTINCT FROM` usan FROM sin ser una cláusula de tablas.
  const fromDeFuncion = i => {
    if (/\bDISTINCT\s+$/i.test(limpio.slice(0, i))) return true;
    for (let k = i - 1, prof = 0; k >= 0; k--) {
      if (limpio[k] === ')') prof++;
      else if (limpio[k] === '(' && prof-- === 0) return /\b(?:extract|substring|trim|overlay|position)\s*$/i.test(limpio.slice(0, k));
    }
    return false;
  };
  for (const m of limpio.matchAll(/\b(FROM|JOIN|USING)\s+(?:LATERAL\s+)?(?!public\.|pg_catalog\.|LATERAL\b|\()([A-Za-z_"][\w"]*)(?![\w"]|\s*\()/gi)) {
    if (!(m[1].toUpperCase() === 'FROM' && fromDeFuncion(m.index))) hallazgos.push(`«${m[2]}» sin calificar con public.`);
  }
  // Una llamada calificada solo vale con `public.` o `pg_catalog.`: `otro.f(` y `pg_temp.f(` fallan.
  for (const m of limpio.matchAll(/(?<![\w.$])(?:([A-Za-z_]\w*)\.)?([A-Za-z_]\w*)\s*\(/g)) {
    if (m[1] ? !/^(?:public|pg_catalog)$/i.test(m[1]) : !SQL_Y_PG_CATALOG.has(m[2].toLowerCase())) hallazgos.push(`llamada «${m[1] ? m[1] + '.' : ''}${m[2]}(» sin calificar con public. ni de pg_catalog`);
  }
  for (const m of limpio.matchAll(/(?<!\bDO\s)(?<!\bFOR\s)\bUPDATE\s+(?:ONLY\s+)?(?!public\.|pg_catalog\.|SET\b)([A-Za-z_"][\w"]*)/gi)) hallazgos.push(`UPDATE «${m[1]}» sin calificar con public.`);
  for (const m of limpio.matchAll(/\bINSERT\s+INTO\s+(?!public\.|pg_catalog\.)([A-Za-z_"][\w"]*)/gi)) hallazgos.push(`INSERT INTO «${m[1]}» sin calificar con public.`);
  // FROM con coma: una coma fuera de paréntesis dentro de la cláusula FROM (la lista separada por comas se une sin JOIN y sin calificar a la vista).
  for (const m of limpio.matchAll(/\bFROM\b/gi)) {
    if (fromDeFuncion(m.index)) continue;
    let prof = 0;
    for (let i = m.index + 4; i < limpio.length; i++) {
      const c = limpio[i];
      if (c === '(') prof++;
      else if (c === ')') {if (--prof < 0) break;}
      else if (c === ';') break;
      else if (c === ',' && prof === 0) {hallazgos.push('FROM con coma (use JOIN y califique cada tabla)'); break;}
      else if (prof === 0 && /^(?:WHERE|GROUP|ORDER|LIMIT|HAVING|UNION|INTERSECT|EXCEPT|WINDOW|OFFSET|FETCH|FOR|RETURNING)\b/i.test(limpio.slice(i)) && /\W/.test(limpio[i - 1])) break;
    }
  }
  return hallazgos;
}
// `archivos`: [{nombre, sql}] en orden de migración. Estado por firma: creada en el archivo N con su valor, o puesta en línea (RESET).
export function sinSearchPath(archivos) {
  const estado = new Map(), problemas = [];
  archivos.forEach(({nombre, sql}, n) => {
    const a = analizar(sql);
    // Los ALTER de este archivo solo cuentan para lo creado en uno anterior; se aplican antes que los CREATE de este mismo archivo.
    for (const x of a.alteraciones) {
      const e = estado.get(x.firma);
      if (!e || e.archivo >= n) continue;
      if (x.tipo === 'set') {e.valor = x.valor; e.enLinea = false;}
      else {
        e.valor = null;
        if (EN_LINEA.has(x.firma)) e.enLinea = true;
        else problemas.push(`${nombre}: ${x.firma} se deja sin search_path y no está en EN_LINEA`);
      }
    }
    // Una función de EN_LINEA redefinida sin SET (y SECURITY INVOKER: una definer no se expande) sigue en línea; su cuerpo debe ir calificado.
    for (const d of a.definidas) estado.set(d.firma, {archivo: n, nombre, valor: d.valor, enLinea: d.valor === null && !d.definer && EN_LINEA.has(d.firma), simple: d.nombre});
    for (const [f, c] of a.cuerpos) if (estado.has(f)) estado.get(f).cuerpo = c;
  });
  const faltas = [];
  for (const [firma, e] of estado) {
    if (e.enLinea) {
      for (const x of sinCalificar(e.cuerpo ?? '')) problemas.push(`${firma}: ${x} (sin SET es el único freno a la suplantación)`);
      continue;
    }
    const esperado = VALOR_POR_FUNCION.get(firma) ?? VALOR_RUTA;
    if (VALOR_POR_FUNCION.has(firma) && e.valor === esperado) {
      // La excepción de valor exige que todo objeto del cuerpo vaya calificado.
      for (const x of sinCalificar(e.cuerpo ?? '')) problemas.push(`${firma}: ${x} (su search_path sin public solo se acepta con el cuerpo calificado)`);
    }
    if (e.valor === null) faltas.push(`${e.nombre}: ${firma} no fija search_path`);
    else if (e.valor !== esperado) faltas.push(`${e.nombre}: ${firma} fija search_path en «${e.valor}», no en «${esperado}»`);
  }
  return faltas.concat(problemas);
}

test('toda función posterior a la línea base fija su search_path (en su definición o con un ALTER posterior)', () => {
  const archivos = migraciones.filter(x => numero(x) > LINEA_BASE).map(f => ({nombre: f, sql: readFileSync(join(RAIZ, f), 'utf8')}));
  assert.deepEqual(sinSearchPath(archivos), [], 'Fije `SET search_path = pg_catalog, public, pg_temp` en la función (o un ALTER FUNCTION posterior).');
});

test('el detector de search_path reconoce lo que debe', () => {
  const OK = 'SET search_path = pg_catalog, public, pg_temp';
  const f = (n, attr = '', args = 'lab uuid', num = 250) => ({nombre: `${num}_${n}.sql`, sql: `CREATE OR REPLACE FUNCTION public.${n}(${args}) RETURNS int LANGUAGE sql STABLE ${attr} AS $$ SELECT 1 $$;`});
  const alter = (n, clausula, args = 'uuid', num = 251) => ({nombre: `${num}_a_${n}.sql`, sql: `ALTER FUNCTION public.${n}(${args}) ${clausula};`});
  assert.equal(sinSearchPath([f('a')]).length, 1);
  assert.equal(sinSearchPath([f('b', OK)]).length, 0);
  assert.equal(sinSearchPath([f('c', 'SECURITY DEFINER')]).length, 1);
  // Una función de EN_LINEA definida sin SET se acepta solo con el cuerpo calificado.
  const enLinea = cuerpo => ({nombre: '253_x.sql', sql: `CREATE OR REPLACE FUNCTION public.laboratorio_sesion() RETURNS uuid LANGUAGE sql STABLE AS $$ ${cuerpo} $$;`});
  assert.deepEqual(sinSearchPath([enLinea("SELECT nullif(pg_catalog.current_setting('x',true),'')::uuid")]), []);
  assert.equal(sinSearchPath([enLinea('SELECT id FROM laboratory_context')]).length, 1);
  const definer = {nombre: '253_y.sql', sql: "CREATE OR REPLACE FUNCTION public.laboratorio_sesion() RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT pg_catalog.current_setting('x',true)::uuid $$;"};
  assert.equal(sinSearchPath([definer]).length, 1, 'una SECURITY DEFINER no se acepta como en línea');
  assert.equal(sinSearchPath([f('d'), alter('d', OK)]).length, 0);
  assert.equal(sinSearchPath([f('e'), alter('otra', 'SET search_path = pg_catalog')]).length, 1);
  // (1) Firma: un ALTER de f(uuid) no fija f(text); con los tipos iguales (aunque el CREATE lleve nombres, valores por defecto o alias) sí.
  assert.equal(sinSearchPath([f('g'), alter('g', OK, 'text')]).length, 1);
  assert.equal(sinSearchPath([f('g'), alter('g', OK, 'uuid, uuid')]).length, 1);
  assert.equal(sinSearchPath([f('g', '', 'lab uuid, n int DEFAULT 3'), alter('g', OK, 'uuid, integer')]).length, 0);
  assert.equal(sinSearchPath([f('g', '', 'lab uuid, n int'), alter('g', OK, 'uuid, text')]).length, 1);
  assert.equal(sinSearchPath([f('g', '', 'name text, at timestamptz'), alter('g', OK, 'text, timestamp with time zone')]).length, 0);
  assert.equal(sinSearchPath([f('g', '', 'ids uuid[]'), alter('g', OK, 'uuid[]')]).length, 0);
  assert.equal(sinSearchPath([f('g', '', 'ids uuid[]'), alter('g', OK, 'uuid')]).length, 1);
  assert.equal(sinSearchPath([f('g', '', 'x numeric(12,2)'), alter('g', OK, 'numeric')]).length, 0);
  assert.equal(sinSearchPath([f('g', '', ''), alter('g', OK, '')]).length, 0);
  // Una sobrecarga fijada no cubre a la otra.
  assert.equal(sinSearchPath([f('h', OK, 'uuid'), f('h', '', 'text')]).length, 1);
  // (1) Orden: un ALTER solo cuenta si su migración es posterior a la del CREATE vigente.
  assert.equal(sinSearchPath([{nombre: '250_i.sql', sql: f('i').sql + '\n' + alter('i', OK).sql}]).length, 1, 'mismo archivo');
  assert.equal(sinSearchPath([alter('i', OK, 'uuid', 249), f('i')]).length, 1, 'ALTER anterior al CREATE');
  assert.equal(sinSearchPath([{nombre: '250_i.sql', sql: alter('i', OK).sql + '\n' + f('i').sql}]).length, 1, 'ALTER antes del CREATE en el mismo archivo');
  assert.equal(sinSearchPath([f('i'), alter('i', OK, 'uuid', 251)]).length, 0);
  // Un CREATE OR REPLACE posterior sin SET borra el ALTER; con SET lo repone.
  assert.equal(sinSearchPath([f('j'), alter('j', OK), f('j', '', 'lab uuid', 252)]).length, 1);
  assert.equal(sinSearchPath([f('j'), alter('j', OK), f('j', OK, 'lab uuid', 252)]).length, 0);
  // (2) Valor exacto, sin distinguir mayúsculas ni espacios; pg_temp antes del final no se acepta.
  for (const v of ['pg_catalog,public,pg_temp', 'PG_CATALOG , Public ,  PG_TEMP', 'pg_catalog, "public", pg_temp']) {
    assert.equal(sinSearchPath([f('k', `SET search_path=${v}`)]).length, 0, v);
    assert.equal(sinSearchPath([f('k'), alter('k', `SET search_path TO ${v}`)]).length, 0, v);
  }
  for (const v of ['pg_catalog', 'public', 'pg_catalog, public', 'pg_temp, pg_catalog, public', 'pg_catalog, pg_temp, public', 'pg_catalog, pg_temp',
    'public, pg_catalog, pg_temp', 'pg_catalog, public, pg_temp, extra', 'pg_catalog, public, pg_temp, public']) {
    assert.equal(sinSearchPath([f('l', `SET search_path = ${v}`)]).length, 1, v);
    assert.equal(sinSearchPath([f('l'), alter('l', `SET search_path = ${v}`)]).length, 1, v);
  }
  assert.equal(sinSearchPath([f('l'), alter('l', 'SET search_path FROM CURRENT')]).length, 1);
  // El valor corto solo lo acepta guard_logistics_cash (por nombre).
  const guarda = n => ({nombre: '244_g.sql', sql: `CREATE OR REPLACE FUNCTION public.${n}() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$ BEGIN RETURN NEW; END $$;`});
  assert.equal(sinSearchPath([guarda('guard_logistics_cash')]).length, 0);
  assert.equal(sinSearchPath([guarda('otra_guarda')]).length, 1);
  // La excepción de valor exige el cuerpo calificado.
  const guardaCuerpo = c => ({nombre: '244_g.sql', sql: `CREATE OR REPLACE FUNCTION public.guard_logistics_cash() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$ BEGIN ${c} RETURN NEW; END $$;`});
  assert.equal(sinSearchPath([guardaCuerpo('PERFORM 1 FROM public.t;')]).length, 0);
  assert.equal(sinSearchPath([guardaCuerpo('PERFORM 1 FROM t;')]).length, 1);
  assert.equal(sinSearchPath([guardaCuerpo('PERFORM mi_funcion(1);')]).length, 1);
  assert.equal(sinSearchPath([guardaCuerpo('UPDATE t SET a = 1;')]).length, 1);
  // (3) En línea: solo la lista, y con los nombres calificados.
  const reset = (n, args = 'uuid') => alter(n, 'RESET search_path', args);
  const def = (n, cuerpo, args = 'lab uuid') => ({nombre: '246_x.sql', sql: `CREATE OR REPLACE FUNCTION public.${n}(${args}) RETURNS int LANGUAGE sql STABLE AS $$ ${cuerpo} $$;`});
  const linea = cuerpo => sinSearchPath([def('inventory_material_line', cuerpo, 'a uuid, b uuid, c uuid'), reset('inventory_material_line', 'uuid, uuid, uuid')]);
  assert.equal(sinSearchPath([def('otra', 'SELECT 1'), reset('otra')]).length, 2);
  assert.equal(sinSearchPath([def('inventory_material_line', 'SELECT 1', 'a uuid'), reset('inventory_material_line')]).length, 2, 'otra firma, no está en la lista');
  assert.equal(linea('SELECT 1 FROM public.works').length, 0);
  assert.equal(linea('SELECT 1 FROM works').length, 1);
  assert.equal(linea('SELECT 1 FROM public.works w JOIN stock_lots l ON true').length, 1);
  assert.equal(linea('SELECT 1 FROM (SELECT 1) x').length, 0);
  // Llamadas sin calificar: marcan; las de public., pg_catalog. y las funciones de pg_catalog o SQL no.
  assert.equal(linea('SELECT mi_funcion(1) FROM public.works').length, 1);
  assert.equal(linea('SELECT public.mi_funcion(1) FROM public.works').length, 0);
  assert.equal(linea('SELECT pg_catalog.lower(x) FROM public.works').length, 0);
  assert.equal(linea("SELECT coalesce(sum(a),0), least(a,b), greatest(a,b), count(*), cast(a AS numeric), numeric(1) FROM public.works WHERE exists (SELECT 1 FROM public.w2) AND a IN (1,2)").length, 0);
  assert.equal(linea('SELECT lower(a), round(b, 2), jsonb_build_object(1, 2) FROM public.works WHERE c = ANY(d)').length, 0);
  assert.equal(linea("SELECT 1 FROM public.works WHERE a = 'texto_con(parentesis'").length, 0);
  assert.equal(linea('SELECT 1 FROM public.works -- otra_funcion(1)\n').length, 0);
  assert.equal(linea('SELECT 1 FROM public.works WHERE foo.bar(1) = 2').length, 1);
  assert.equal(linea('SELECT pg_temp.f(1) FROM public.works').length, 1);
  assert.equal(linea('SELECT 1 FROM public.works w WHERE w.a = 1 AND public.f(2) AND pg_catalog.abs(3) > 0').length, 0);
  // USING sin calificar, y CREATE/ALTER dentro de un comentario fuera de un cuerpo.
  assert.equal(linea('DELETE FROM public.works USING otra WHERE true').length, 1);
  assert.equal(linea('DELETE FROM public.works USING public.otra WHERE true').length, 0);
  assert.equal(sinSearchPath([{nombre: '250_c.sql', sql: '-- CREATE FUNCTION public.zz() RETURNS int LANGUAGE sql AS $$ SELECT 1 $$;\n/* CREATE FUNCTION public.yy() RETURNS int LANGUAGE sql AS $$ SELECT 1 $$; */'}]).length, 0);
  // FROM con coma.
  assert.equal(linea('SELECT 1 FROM public.works w, public.stock_lots l WHERE w.id = l.id').length, 1);
  assert.equal(linea('SELECT 1 FROM public.works w, unnest(w.ids) u').length, 1);
  assert.equal(linea('SELECT 1 FROM public.works w CROSS JOIN LATERAL unnest(w.a, w.b) u').length, 0);
  assert.equal(linea('SELECT extract(epoch FROM w.at) FROM public.works w WHERE w.a IN (1, 2)').length, 0);
  assert.equal(linea('SELECT 1 FROM public.works w WHERE w.a IN (1, 2) ORDER BY w.a, w.b').length, 0);
  assert.equal(linea('SELECT (SELECT max(x) FROM public.a), 2 FROM public.works w').length, 0);
  // UPDATE e INSERT sin calificar.
  assert.equal(linea('UPDATE works SET a = 1').length, 1);
  assert.equal(linea('UPDATE public.works SET a = 1').length, 0);
  assert.equal(linea('INSERT INTO works SELECT 1 FROM public.w2').length, 1);
  assert.equal(linea('INSERT INTO public.works SELECT 1 FROM public.w2').length, 0);
  assert.equal(linea('SELECT 1 FROM public.works FOR UPDATE').length, 0);
  assert.equal(linea('INSERT INTO public.works SELECT 1 FROM public.w2 ON CONFLICT DO UPDATE SET a = 1').length, 0);
});
