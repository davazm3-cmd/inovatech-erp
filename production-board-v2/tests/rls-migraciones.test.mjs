import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync, readFileSync} from 'node:fs';
import {join, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';

// DV-1201-05 (David, 2026-12-01), etapa 3: ninguna migración puede dejar una tabla con `laboratory_id` sin RLS. Sin base de datos:
// se leen los `.sql` de `apps/api/migrations/` en orden y se sigue, tabla por tabla, si tiene la columna `laboratory_id`
// (CREATE TABLE, ALTER TABLE … ADD COLUMN, RENAME y DROP), si tiene `ENABLE ROW LEVEL SECURITY` y si tiene la política
// `rls_laboratorio` con la expresión exacta `laboratory_id = laboratorio_sesion()` en USING y en WITH CHECK, FOR ALL TO innovatech_api.
//
// Reglas:
//  1. Hasta la línea base (249, la última de la etapa 2) se exige el estado final: todas las tablas que tuvieron `laboratory_id`
//     y siguen existiendo tienen RLS y política al terminar la 249 (las migraciones 243 a 249 las encienden en bloque con listas
//     `ARRAY[...]` dentro de un bloque DO; la lista se lee de ahí). No hay excepciones.
//  2. Después de la línea base, una migración que CREA una tabla con `laboratory_id`, o que la AGREGA a una tabla existente, debe
//     encender RLS y crear la política en esa misma migración. Una migración posterior que haga `DISABLE ROW LEVEL SECURITY` o
//     `DROP POLICY rls_laboratorio` sobre una tabla con `laboratory_id` también avisa.
//  3. Toda sentencia `CREATE POLICY rls_laboratorio` (cualquier migración) debe llevar exactamente la expresión esperada.
//  4. No se puede leer, así que avisa (después de la línea base): `CREATE TABLE … AS`, `(LIKE …)`, `PARTITION OF`, `INHERITS`
//     y un `CREATE TABLE` con `laboratory_id` dentro de un DO o una función (SQL dinámico).
// No prueba que la política funcione (eso lo hacen `rls-*.test.js` y `test-aislado`); atrapa el olvido. Un laboratorio por
// instalación: no hay lista de excepciones, y `laboratory_context` no tiene columna `laboratory_id`.
export const LINEA_BASE = 249;
const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..', 'apps', 'api', 'migrations');
const normalizar = n => n.replace(/^public\./i, '').replace(/"/g, '').toLowerCase();

// Quita comentarios `--` y `/* */` sin tocar lo que va entre comillas simples o entre dólares.
export function sinComentarios(sql) {
  let salida = '', i = 0;
  while (i < sql.length) {
    const resto = sql.slice(i, i + 64);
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

// Parte en sentencias por `;` fuera de comillas simples y de dólares (un DO o una función son una sola sentencia).
export function sentencias(sql) {
  const limpio = sinComentarios(sql), salida = [];
  let ini = 0, i = 0;
  while (i < limpio.length) {
    const resto = limpio.slice(i, i + 64);
    let m;
    if ((m = /^\$([A-Za-z_]*)\$/.exec(resto))) {
      const fin = limpio.indexOf(m[0], i + m[0].length); i = fin < 0 ? limpio.length : fin + m[0].length;
    } else if (resto[0] === "'") {
      let j = i + 1;
      while (j < limpio.length && !(limpio[j] === "'" && limpio[j + 1] !== "'")) j += limpio[j] === "'" ? 2 : 1;
      i = j + 1;
    } else if (resto[0] === ';') {salida.push(limpio.slice(ini, i).trim()); ini = ++i;}
    else i++;
  }
  if (limpio.slice(ini).trim()) salida.push(limpio.slice(ini).trim());
  return salida.filter(Boolean);
}

// Columnas de nivel superior de un CREATE TABLE: el contenido entre el primer paréntesis y su pareja, partido por comas fuera de paréntesis.
function elementosTabla(s, desde) {
  let prof = 0, ini = -1, actual = '';
  const el = [];
  for (let i = desde; i < s.length; i++) {
    const ch = s[i];
    if (ch === "'") {let j = i + 1; while (j < s.length && !(s[j] === "'" && s[j + 1] !== "'")) j += s[j] === "'" ? 2 : 1; if (prof > 0) actual += s.slice(i, j + 1); i = j; continue;}
    if (ch === '(') {prof++; if (prof === 1) {ini = i; continue;}}
    if (ch === ')') {prof--; if (prof === 0) {el.push(actual.trim()); return el.filter(Boolean);}}
    if (prof === 1 && ch === ',') {el.push(actual.trim()); actual = ''; continue;}
    if (prof >= 1) actual += ch;
  }
  return ini < 0 ? [] : el.filter(Boolean);
}

const POLITICA_EXACTA = /FOR\s+ALL\s+TO\s+innovatech_api\s+USING\s*\(\s*laboratory_id\s*=\s*(?:public\.)?laboratorio_sesion\(\)\s*\)\s+WITH\s+CHECK\s*\(\s*laboratory_id\s*=\s*(?:public\.)?laboratorio_sesion\(\)\s*\)/i;

// Recibe [{nombre, sql}] ya ordenadas y devuelve {hallazgos, tablas}: `tablas` es el estado final (nombre → {rls, politica, desde}).
export function analizar(migraciones, lineaBase = LINEA_BASE) {
  const tablas = new Map(), hallazgos = [];
  const numero = n => Number(n.slice(0, 3));
  for (const {nombre: archivo, sql} of migraciones) {
    const posterior = numero(archivo) > lineaBase;
    const aviso = t => hallazgos.push(`${archivo}: ${t}`);
    const nuevas = new Set();   // tablas que esta migración crea o a las que agrega laboratory_id
    for (const s of sentencias(sql)) {
      let m;
      if ((m = /^CREATE\s+(?:UNLOGGED\s+)?TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([\w."]+)\s*(\(|AS\b|PARTITION\b|OF\b)/i.exec(s))) {
        const t = normalizar(m[1]);
        const elementos = m[2] === '(' ? elementosTabla(s, m.index + m[0].length - 1) : [];
        const ilegible = m[2] !== '(' || elementos.some(e => /^(LIKE|INHERITS)\b/i.test(e)) || /\)\s*(?:INHERITS|PARTITION)\b/i.test(s);
        if (posterior && ilegible && /laboratory_id|\bLIKE\b|INHERITS|PARTITION/i.test(s)) aviso(`${t}: CREATE TABLE que no se puede leer (AS, LIKE, PARTITION OF o INHERITS); declare las columnas`);
        if (elementos.some(e => /^"?laboratory_id"?\s/i.test(e))) {
          tablas.set(t, {rls: false, politica: false, desde: archivo}); nuevas.add(t);
        }
      } else if (/^CREATE\s+TABLE\b/i.test(s)) {
        aviso('CREATE TABLE con forma no reconocida');
      } else if ((m = /^ALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:ONLY\s+)?([\w."]+)\s+([\s\S]*)$/i.exec(s))) {
        const t = normalizar(m[1]), resto = m[2];
        if (/ADD\s+(?:COLUMN\s+)?(?:IF\s+NOT\s+EXISTS\s+)?"?laboratory_id"?\s/i.test(resto)) {
          const previa = tablas.get(t);
          tablas.set(t, previa ?? {rls: false, politica: false, desde: archivo}); nuevas.add(t);
        }
        if ((m = /^RENAME\s+TO\s+([\w."]+)/i.exec(resto)) && tablas.has(t)) {tablas.set(normalizar(m[1]), tablas.get(t)); tablas.delete(t);}
        if (/ENABLE\s+ROW\s+LEVEL\s+SECURITY/i.test(resto) && tablas.has(t)) tablas.get(t).rls = true;
        if (/(?:DISABLE|NO\s+FORCE)\s+ROW\s+LEVEL\s+SECURITY/i.test(resto) && tablas.has(t)) {
          tablas.get(t).rls = false;
          if (posterior) aviso(`${t}: DISABLE ROW LEVEL SECURITY sobre una tabla con laboratory_id`);
        }
      } else if ((m = /^DROP\s+TABLE\s+(?:IF\s+EXISTS\s+)?([\s\S]+?)(?:\s+(?:CASCADE|RESTRICT))?$/i.exec(s))) {
        for (const t of m[1].split(',')) tablas.delete(normalizar(t.trim()));
      } else if ((m = /^CREATE\s+POLICY\s+("?rls_laboratorio"?)\s+ON\s+([\w."%]+)/i.exec(s))) {
        if (!POLITICA_EXACTA.test(s)) aviso(`${normalizar(m[2])}: la política rls_laboratorio no es «FOR ALL TO innovatech_api USING/WITH CHECK (laboratory_id = laboratorio_sesion())»`);
        const t = normalizar(m[2]);
        if (tablas.has(t)) tablas.get(t).politica = true;
      } else if ((m = /^DROP\s+POLICY\s+(?:IF\s+EXISTS\s+)?"?rls_laboratorio"?\s+ON\s+([\w."]+)/i.exec(s))) {
        const t = normalizar(m[1]);
        if (tablas.has(t)) {tablas.get(t).politica = false; if (posterior) aviso(`${t}: DROP POLICY rls_laboratorio sobre una tabla con laboratory_id`);}
      } else if (/^DO\b/i.test(s) || /^CREATE\s+(?:OR\s+REPLACE\s+)?(?:FUNCTION|PROCEDURE)\b/i.test(s)) {
        // Bloques DO (y funciones): las listas ARRAY[...] de los bloques que encienden RLS y crean la política, y SQL dinámico.
        if (/ENABLE\s+ROW\s+LEVEL\s+SECURITY/i.test(s) && /CREATE\s+POLICY\s+rls_laboratorio/i.test(s)) {
          if (!POLITICA_EXACTA.test(s)) aviso('bloque DO: la política rls_laboratorio no es «FOR ALL TO innovatech_api USING/WITH CHECK (laboratory_id = laboratorio_sesion())»');
          for (const a of s.matchAll(/ARRAY\s*\[([^\]]*)\]/gi)) {
            for (const t of [...a[1].matchAll(/'([a-z_][a-z0-9_]*)'/g)].map(x => x[1])) {
              if (tablas.has(t)) {tablas.get(t).rls = true; tablas.get(t).politica = true;}
            }
          }
        }
        if (posterior && /CREATE\s+(?:UNLOGGED\s+)?TABLE/i.test(s) && /laboratory_id/i.test(s)) {
          aviso('CREATE TABLE con laboratory_id dentro de un DO o una función (SQL dinámico): no se puede leer; créela con CREATE TABLE directo');
        }
      }
    }
    if (posterior) {
      for (const t of nuevas) {
        const e = tablas.get(t);
        if (!e) continue;
        if (!e.rls) aviso(`${t}: tiene laboratory_id y la migración no hace ENABLE ROW LEVEL SECURITY`);
        if (!e.politica) aviso(`${t}: tiene laboratory_id y la migración no crea la política rls_laboratorio`);
      }
    }
  }
  // Estado final: ninguna tabla con laboratory_id sin RLS ni política (cubre las de la línea base y las posteriores).
  for (const [t, e] of tablas) {
    if (!e.rls && !hallazgos.some(h => h.includes(`${t}: tiene laboratory_id y la migración no hace ENABLE`))) hallazgos.push(`${e.desde}: ${t}: termina sin ENABLE ROW LEVEL SECURITY`);
    if (!e.politica && !hallazgos.some(h => h.includes(`${t}: tiene laboratory_id y la migración no crea`))) hallazgos.push(`${e.desde}: ${t}: termina sin la política rls_laboratorio`);
  }
  return {hallazgos, tablas};
}

const leer = () => readdirSync(RAIZ).filter(f => /^\d{3}_.+\.sql$/.test(f)).sort()
  .map(nombre => ({nombre, sql: readFileSync(join(RAIZ, nombre), 'utf8')}));

test('toda tabla con laboratory_id tiene ENABLE ROW LEVEL SECURITY y la política rls_laboratorio exacta al terminar las migraciones', () => {
  const {hallazgos, tablas} = analizar(leer());
  assert.deepEqual(hallazgos, [], 'Una tabla con laboratory_id sin RLS queda abierta a un filtro olvidado: encienda RLS y cree la política (migraciones 243 a 249 como modelo).');
  // Salvaguarda del propio detector: lee las 297 tablas que la etapa 2 cubrió (si baja, el análisis dejó de ver tablas).
  assert.ok(tablas.size >= 297, `el detector ve ${tablas.size} tablas con laboratory_id, esperadas al menos 297`);
});

const nueva = (cuerpo, nombre = '250_prueba.sql') => analizar([{nombre, sql: cuerpo}], 249);
const OK = `CREATE TABLE public.t1 (laboratory_id uuid NOT NULL, id uuid NOT NULL, PRIMARY KEY (laboratory_id,id));
ALTER TABLE public.t1 ENABLE ROW LEVEL SECURITY;
CREATE POLICY rls_laboratorio ON public.t1 AS PERMISSIVE FOR ALL TO innovatech_api
 USING (laboratory_id = public.laboratorio_sesion()) WITH CHECK (laboratory_id = public.laboratorio_sesion());`;

test('el detector acepta la forma correcta y avisa de cada olvido (casos sintéticos en memoria)', () => {
  assert.deepEqual(nueva(OK).hallazgos, []);
  // Sin RLS ni política.
  const sinNada = nueva('CREATE TABLE public.t2 (laboratory_id uuid NOT NULL, id uuid NOT NULL);').hallazgos;
  assert.equal(sinNada.length > 0, true);
  assert.match(sinNada.join('\n'), /t2: tiene laboratory_id y la migración no hace ENABLE ROW LEVEL SECURITY/);
  assert.match(sinNada.join('\n'), /t2: tiene laboratory_id y la migración no crea la política rls_laboratorio/);
  // RLS sin política.
  assert.match(nueva(`CREATE TABLE t3 (laboratory_id uuid, id uuid);\nALTER TABLE t3 ENABLE ROW LEVEL SECURITY;`).hallazgos.join('\n'), /t3: .*no crea la política/);
  // Política sin RLS.
  assert.match(nueva(OK.replace('ALTER TABLE public.t1 ENABLE ROW LEVEL SECURITY;', '')).hallazgos.join('\n'), /t1: .*no hace ENABLE/);
  // Política con otra expresión.
  assert.match(nueva(OK.replaceAll('laboratory_id = public.laboratorio_sesion()', 'true')).hallazgos.join('\n'), /no es «FOR ALL TO innovatech_api/);
  assert.match(nueva(OK.replace('WITH CHECK (laboratory_id = public.laboratorio_sesion())', 'WITH CHECK (true)')).hallazgos.join('\n'), /no es «FOR ALL/);
  assert.match(nueva(OK.replace('TO innovatech_api', 'TO PUBLIC')).hallazgos.join('\n'), /no es «FOR ALL/);
  // ALTER TABLE … ADD COLUMN laboratory_id sobre una tabla existente.
  const alter = analizar([
    {nombre: '100_base.sql', sql: 'CREATE TABLE public.viejo (id uuid PRIMARY KEY);'},
    {nombre: '250_alter.sql', sql: 'ALTER TABLE public.viejo ADD COLUMN laboratory_id uuid;'}], 249).hallazgos.join('\n');
  assert.match(alter, /250_alter\.sql: viejo: tiene laboratory_id y la migración no hace ENABLE/);
  // Quitar RLS o la política después de la línea base.
  const quita = analizar([{nombre: '249_x.sql', sql: OK}, {nombre: '250_quita.sql', sql: 'ALTER TABLE t1 DISABLE ROW LEVEL SECURITY;\nDROP POLICY rls_laboratorio ON t1;'}], 249).hallazgos.join('\n');
  assert.match(quita, /DISABLE ROW LEVEL SECURITY/);
  assert.match(quita, /DROP POLICY rls_laboratorio/);
  // Formas que no se pueden leer.
  assert.match(nueva('CREATE TABLE t4 AS SELECT laboratory_id FROM t1;').hallazgos.join('\n'), /no se puede leer/);
  assert.match(nueva('CREATE TABLE t5 (LIKE t1 INCLUDING ALL);').hallazgos.join('\n'), /no se puede leer/);
  assert.match(nueva(`DO $$ BEGIN EXECUTE 'CREATE TABLE t6 (laboratory_id uuid)'; END $$;`).hallazgos.join('\n'), /SQL dinámico/);
});

test('el detector reconoce el encendido en bloque con listas ARRAY y no se confunde con comentarios ni con tablas sin laboratory_id', () => {
  const lote = `CREATE TABLE a (laboratory_id uuid NOT NULL, id uuid); CREATE TABLE b (laboratory_id uuid NOT NULL, id uuid);
CREATE TABLE sin_lab (id uuid);
DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['a','b'] LOOP
 EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
 EXECUTE format('CREATE POLICY rls_laboratorio ON public.%I AS PERMISSIVE FOR ALL TO innovatech_api
  USING (laboratory_id = public.laboratorio_sesion()) WITH CHECK (laboratory_id = public.laboratorio_sesion())', t);
END LOOP; END $$;`;
  assert.deepEqual(analizar([{nombre: '250_lote.sql', sql: lote}], 249).hallazgos, []);
  // Una tabla que el bloque olvida en su lista queda señalada.
  const olvida = lote.replace("ARRAY['a','b']", "ARRAY['a']");
  assert.match(analizar([{nombre: '250_lote.sql', sql: olvida}], 249).hallazgos.join('\n'), /b: tiene laboratory_id y la migración no hace ENABLE/);
  // Comentarios con la palabra clave no cuentan; el estado final de una tabla ya existente (≤ línea base) también se exige.
  const comentado = `-- ALTER TABLE t7 ENABLE ROW LEVEL SECURITY;\nCREATE TABLE t7 (laboratory_id uuid, id uuid);`;
  assert.match(analizar([{nombre: '100_vieja.sql', sql: comentado}], 249).hallazgos.join('\n'), /t7: termina sin ENABLE ROW LEVEL SECURITY/);
  // Renombrar y borrar siguen a la tabla.
  assert.deepEqual(analizar([{nombre: '100_a.sql', sql: 'CREATE TABLE t8 (laboratory_id uuid);'}, {nombre: '101_b.sql', sql: 'DROP TABLE t8;'}], 249).hallazgos, []);
  assert.match(analizar([{nombre: '100_a.sql', sql: 'CREATE TABLE t9 (laboratory_id uuid);'}, {nombre: '101_b.sql', sql: 'ALTER TABLE t9 RENAME TO t10;'}], 249).hallazgos.join('\n'), /t10: termina sin ENABLE/);
});
