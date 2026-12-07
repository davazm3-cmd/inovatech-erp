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
//  3. Cada `CREATE POLICY` se valida por separado (también las de un bloque DO: una exacta no tapa otra distinta). `rls_laboratorio`
//     debe llevar exactamente la expresión esperada; cualquier otra política, o un `ALTER POLICY` que no deje la forma exacta, sobre
//     una tabla con `laboratory_id` avisa. En un bloque DO con `FOREACH`, la lista de tablas es solo la que alimenta ese `FOREACH`.
//  4. No se puede leer, así que avisa (después de la línea base): `CREATE TABLE … AS`, `(LIKE …)`, `PARTITION OF`, `INHERITS`,
//     `RENAME COLUMN … TO laboratory_id` fuera de un DO, y, dentro de un DO, una función o un `EXECUTE`: `CREATE TABLE` con
//     `laboratory_id`, `ADD COLUMN`/`RENAME COLUMN` `laboratory_id`, `DISABLE ROW LEVEL SECURITY`, `DROP POLICY` y `ALTER POLICY`.
//     `CREATE TABLE`, `ADD`/`RENAME COLUMN` y `ALTER POLICY` dinámicos solo los exime el marcador `-- RLS-DINAMICO: <motivo>` COMO COMENTARIO
//     real y con el archivo en la lista fija `rls-dinamico-excepciones.json` (hoy vacía); `DISABLE ROW LEVEL SECURITY` y `DROP POLICY` dinámicos
//     no los exime nada.
//  5. Los comentarios (también los de dentro de `$$`) no cuentan: ENABLE, DISABLE y las políticas salen del código.
// Límites del detector (es texto, no catálogo): no ejecuta SQL, así que no ve tablas creadas por SQL armado con `format()`/`EXECUTE`
// sin marcador, ni nombres construidos en tiempo de ejecución; no valida que la política FUNCIONE (eso lo hacen `rls-*.test.js` y
// `test-aislado`); el marcador `RLS-DINAMICO` (solo con el archivo en la lista fija) exime lo dinámico eximible de ese archivo entero; y una lista `FOREACH` no se cruza con lo que el bloque hace
// con cada elemento. Lo que pase de largo lo atrapa el oráculo del catálogo de `test-aislado` (tablas, políticas, vistas).
// Atrapa el olvido. Un laboratorio por
// instalación: no hay lista de excepciones, y `laboratory_context` no tiene columna `laboratory_id`.
export const LINEA_BASE = 249;
const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..', 'apps', 'api', 'migrations');
const normalizar = n => n.replace(/^public\./i, '').replace(/"/g, '').toLowerCase();

// Fin de una cadena entre comillas simples que abre en `i`: `''` es una comilla literal y, en una cadena `E'...'`, la barra invertida escapa
// el carácter siguiente (`E'a\'b -- c'` es una sola cadena). Devuelve el índice de la comilla de cierre.
function finCadena(sql, i) {
  const escapes = /^[Ee]$/.test(sql[i - 1] ?? '') && !/[A-Za-z0-9_$]/.test(sql[i - 2] ?? ' ');
  let j = i + 1;
  while (j < sql.length) {
    if (escapes && sql[j] === '\\') {j += 2; continue;}
    if (sql[j] === "'") {if (sql[j + 1] === "'") {j += 2; continue;} return j;}
    j++;
  }
  return sql.length - 1;
}

// Quita los comentarios `--` y `/* */`, también los de DENTRO de los cuerpos entre dólares (DO, funciones), sin tocar lo que va entre
// comillas simples (con la regla de `E'...'`): lo que dice un comentario no es código. Si se pasa `comentarios`, le agrega el texto de cada
// comentario real (nunca el de un literal), que es lo único donde vale el marcador `RLS-DINAMICO`.
export function quitarComentarios(sql, comentarios = null) {
  let salida = '', i = 0;
  while (i < sql.length) {
    const resto = sql.slice(i, i + 64);
    let m;
    if ((m = /^\$([A-Za-z_]*)\$/.exec(resto))) {
      const fin = sql.indexOf(m[0], i + m[0].length), hasta = fin < 0 ? sql.length : fin;
      salida += m[0] + quitarComentarios(sql.slice(i + m[0].length, hasta), comentarios) + (fin < 0 ? '' : m[0]);
      i = fin < 0 ? sql.length : fin + m[0].length;
    } else if (resto[0] === "'") {
      const j = finCadena(sql, i);
      salida += sql.slice(i, j + 1); i = j + 1;
    } else if (resto.startsWith('--')) {
      const fin = sql.indexOf('\n', i), hasta = fin < 0 ? sql.length : fin;
      comentarios?.push(sql.slice(i, hasta)); i = hasta;
    } else if (resto.startsWith('/*')) {
      const fin = sql.indexOf('*/', i + 2), hasta = fin < 0 ? sql.length : fin + 2;
      comentarios?.push(sql.slice(i, hasta)); i = hasta; salida += ' ';
    } else { salida += sql[i]; i++; }
  }
  return salida;
}

// Parte en sentencias por `;` fuera de comillas simples y de dólares (un DO o una función son una sola sentencia).
export function sentencias(sql) {
  const limpio = quitarComentarios(sql), salida = [];
  let ini = 0, i = 0;
  while (i < limpio.length) {
    const resto = limpio.slice(i, i + 64);
    let m;
    if ((m = /^\$([A-Za-z_]*)\$/.exec(resto))) {
      const fin = limpio.indexOf(m[0], i + m[0].length); i = fin < 0 ? limpio.length : fin + m[0].length;
    } else if (resto[0] === "'") {
      i = finCadena(limpio, i) + 1;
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
    if (ch === "'") {const j = finCadena(s, i); if (prof > 0) actual += s.slice(i, j + 1); i = j; continue;}
    if (ch === '(') {prof++; if (prof === 1) {ini = i; continue;}}
    if (ch === ')') {prof--; if (prof === 0) {el.push(actual.trim()); return el.filter(Boolean);}}
    if (prof === 1 && ch === ',') {el.push(actual.trim()); actual = ''; continue;}
    if (prof >= 1) actual += ch;
  }
  return ini < 0 ? [] : el.filter(Boolean);
}

const POLITICA_EXACTA = /FOR\s+ALL\s+TO\s+innovatech_api\s+USING\s*\(\s*laboratory_id\s*=\s*(?:public\.)?laboratorio_sesion\(\)\s*\)\s+WITH\s+CHECK\s*\(\s*laboratory_id\s*=\s*(?:public\.)?laboratorio_sesion\(\)\s*\)/i;

const EXPRESIONES_EXACTAS = /USING\s*\(\s*laboratory_id\s*=\s*(?:public\.)?laboratorio_sesion\(\)\s*\)\s+WITH\s+CHECK\s*\(\s*laboratory_id\s*=\s*(?:public\.)?laboratorio_sesion\(\)\s*\)/i;
// Marcador explícito para lo dinámico que el detector no puede leer: solo vale como COMENTARIO real (se evalúa sobre los comentarios
// extraídos, no sobre el SQL crudo ni sobre literales) y solo si el archivo está en la lista fija `rls-dinamico-excepciones.json`
// (hoy vacía). Nunca exime `DISABLE ROW LEVEL SECURITY`, `DROP POLICY` ni `CREATE POLICY` dinámicos.
export const MARCADOR_DINAMICO = /^(?:--|\/\*)\s*RLS-DINAMICO:\s*\S[^\n]{9,}/;
export const DINAMICO_PERMITIDO = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'rls-dinamico-excepciones.json'), 'utf8')).archivos;

// Recibe [{nombre, sql}] ya ordenadas y devuelve {hallazgos, tablas}: `tablas` es el estado final (nombre → {rls, politica, desde}).
export function analizar(migraciones, lineaBase = LINEA_BASE, dinamicoPermitido = DINAMICO_PERMITIDO) {
  const tablas = new Map(), hallazgos = [];
  const numero = n => Number(n.slice(0, 3));
  for (const {nombre: archivo, sql} of migraciones) {
    const posterior = numero(archivo) > lineaBase;
    const aviso = t => hallazgos.push(`${archivo}: ${t}`);
    const nuevas = new Set();   // tablas que esta migración crea o a las que agrega laboratory_id
    const comentarios = [];
    quitarComentarios(sql, comentarios);
    const marcador = comentarios.some(c => MARCADOR_DINAMICO.test(c));
    if (marcador && !Object.hasOwn(dinamicoPermitido, archivo)) aviso('lleva el marcador RLS-DINAMICO y el archivo no está en tests/rls-dinamico-excepciones.json (lista fija, con su motivo)');
    const exime = marcador && Object.hasOwn(dinamicoPermitido, archivo);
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
        if (/^RENAME\s+(?:COLUMN\s+)?"?\w+"?\s+TO\s+"?laboratory_id"?\s*$/i.test(resto)) {
          tablas.set(t, tablas.get(t) ?? {rls: false, politica: false, desde: archivo}); nuevas.add(t);
        }
        if ((m = /^RENAME\s+TO\s+([\w."]+)/i.exec(resto)) && tablas.has(t)) {tablas.set(normalizar(m[1]), tablas.get(t)); tablas.delete(t);}
        if (/ENABLE\s+ROW\s+LEVEL\s+SECURITY/i.test(resto) && tablas.has(t)) tablas.get(t).rls = true;
        if (/DISABLE\s+ROW\s+LEVEL\s+SECURITY/i.test(resto) && tablas.has(t)) {
          tablas.get(t).rls = false;
          if (posterior) aviso(`${t}: DISABLE ROW LEVEL SECURITY sobre una tabla con laboratory_id`);
        }
      } else if ((m = /^DROP\s+TABLE\s+(?:IF\s+EXISTS\s+)?([\s\S]+?)(?:\s+(?:CASCADE|RESTRICT))?$/i.exec(s))) {
        for (const t of m[1].split(',')) tablas.delete(normalizar(t.trim()));
      } else if ((m = /^CREATE\s+POLICY\s+"?(\w+)"?\s+ON\s+([\w."]+)/i.exec(s))) {
        // Cada CREATE POLICY se valida por separado.
        const t = normalizar(m[2]), nombrePolitica = m[1].toLowerCase();
        if (nombrePolitica !== 'rls_laboratorio') {
          if (tablas.has(t)) aviso(`${t}: CREATE POLICY ${nombrePolitica} sobre una tabla con laboratory_id; la única política es rls_laboratorio (las permisivas se suman)`);
        } else if (!POLITICA_EXACTA.test(s)) {
          aviso(`${t}: la política rls_laboratorio no es «FOR ALL TO innovatech_api USING/WITH CHECK (laboratory_id = laboratorio_sesion())»`);
        } else if (tablas.has(t)) tablas.get(t).politica = true;
      } else if ((m = /^ALTER\s+POLICY\s+"?(\w+)"?\s+ON\s+([\w."]+)\s+([\s\S]*)$/i.exec(s))) {
        const t = normalizar(m[2]);
        if (tablas.has(t) && !(m[1].toLowerCase() === 'rls_laboratorio' && EXPRESIONES_EXACTAS.test(m[3]) && !/\bTO\b/i.test(m[3].replace(/\bTO\s+innovatech_api\b/i, '')))) {
          aviso(`${t}: ALTER POLICY ${m[1]} sobre una tabla con laboratory_id que no deja la forma exacta (USING y WITH CHECK con laboratory_id = laboratorio_sesion(), TO innovatech_api)`);
          if (tablas.get(t)) tablas.get(t).politica = false;
        }
      } else if ((m = /^DROP\s+POLICY\s+(?:IF\s+EXISTS\s+)?"?rls_laboratorio"?\s+ON\s+([\w."]+)/i.exec(s))) {
        const t = normalizar(m[1]);
        if (tablas.has(t)) {tablas.get(t).politica = false; if (posterior) aviso(`${t}: DROP POLICY rls_laboratorio sobre una tabla con laboratory_id`);}
      } else if (/^DO\b/i.test(s) || /^CREATE\s+(?:OR\s+REPLACE\s+)?(?:FUNCTION|PROCEDURE)\b/i.test(s)) {
        // Bloques DO (y funciones), ya sin comentarios. Cada CREATE POLICY del bloque se valida por separado (texto hasta la comilla o el `;`
        // que la cierra): una exacta no tapa otra distinta.
        const politicas = [...s.matchAll(/CREATE\s+POLICY\b/gi)].map(x => {
          const fin = s.slice(x.index).search(/['";]/);
          return s.slice(x.index, fin < 0 ? undefined : x.index + fin);
        });
        let todasExactas = politicas.length > 0;
        for (const q of politicas) {
          const nombrePolitica = /^CREATE\s+POLICY\s+"?(\w+)"?/i.exec(q)?.[1]?.toLowerCase();
          if (nombrePolitica !== 'rls_laboratorio') {
            todasExactas = false;
            if (posterior) aviso(`bloque DO: CREATE POLICY ${nombrePolitica} dentro de un DO o una función; la única política es rls_laboratorio`);
          } else if (!POLITICA_EXACTA.test(q)) {
            todasExactas = false;
            aviso('bloque DO: una política rls_laboratorio no es «FOR ALL TO innovatech_api USING/WITH CHECK (laboratory_id = laboratorio_sesion())»');
          }
        }
        // Encendido en bloque: la lista de tablas es solo la que alimenta el FOREACH del bloque.
        const foreach = /FOREACH\s+\w+\s+IN\s+ARRAY\s+ARRAY\s*\[([^\]]*)\]/i.exec(s);
        if (todasExactas && foreach && /ENABLE\s+ROW\s+LEVEL\s+SECURITY/i.test(s)) {
          for (const t of [...foreach[1].matchAll(/'([a-z_][a-z0-9_]*)'/g)].map(x => x[1])) {
            if (tablas.has(t)) {tablas.get(t).rls = true; tablas.get(t).politica = true;}
          }
        }
        if (posterior) {
          if (!exime && /CREATE\s+(?:UNLOGGED\s+)?TABLE/i.test(s) && /laboratory_id/i.test(s)) aviso('CREATE TABLE con laboratory_id dentro de un DO o una función (SQL dinámico): no se puede leer; créela con CREATE TABLE directo');
          if (!exime && /ADD\s+(?:COLUMN\s+)?(?:IF\s+NOT\s+EXISTS\s+)?"?laboratory_id"?\b|RENAME\s+(?:COLUMN\s+)?"?\w+"?\s+TO\s+"?laboratory_id"?\b/i.test(s)) aviso('ADD COLUMN o RENAME COLUMN laboratory_id dentro de un DO o un EXECUTE: no se puede leer; hágalo con ALTER TABLE directo');
          if (!exime && /ALTER\s+POLICY\b/i.test(s)) aviso('ALTER POLICY dentro de un DO o un EXECUTE: hágalo directo');
          // Estos dos no los exime ningún marcador.
          if (/DISABLE\s+ROW\s+LEVEL\s+SECURITY/i.test(s)) aviso('DISABLE ROW LEVEL SECURITY dentro de un DO o un EXECUTE: hágalo directo (ningún marcador lo permite)');
          if (/DROP\s+POLICY\b/i.test(s)) aviso('DROP POLICY dentro de un DO o un EXECUTE: hágalo directo (ningún marcador lo permite)');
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
  // Salvaguarda del propio detector: lee las tablas que la etapa 2 cubrió, 297 menos las 2 que la 257 borró (customer_urgency_versions y capture_urgency_changes); si baja, el análisis dejó de ver tablas.
  assert.ok(tablas.size >= 295, `el detector ve ${tablas.size} tablas con laboratory_id, esperadas al menos 295`);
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

test('política por sentencia: una exacta en un bloque DO no tapa otra distinta, y la lista es la del FOREACH', () => {
  const bloque = (lista, politicas, extra = '') => `CREATE TABLE a (laboratory_id uuid NOT NULL, id uuid); CREATE TABLE b (laboratory_id uuid NOT NULL, id uuid);
DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY[${lista}] LOOP
 EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);${politicas}${extra}
END LOOP; END $$;`;
  const exacta = `\n EXECUTE format('CREATE POLICY rls_laboratorio ON public.%I AS PERMISSIVE FOR ALL TO innovatech_api USING (laboratory_id = public.laboratorio_sesion()) WITH CHECK (laboratory_id = public.laboratorio_sesion())', t);`;
  const mala = `\n EXECUTE format('CREATE POLICY rls_laboratorio ON public.%I AS PERMISSIVE FOR ALL TO innovatech_api USING (true) WITH CHECK (true)', t);`;
  assert.deepEqual(analizar([{nombre: '250_x.sql', sql: bloque("'a','b'", exacta)}], 249).hallazgos, []);
  const r = analizar([{nombre: '250_x.sql', sql: bloque("'a','b'", exacta + mala)}], 249).hallazgos.join('\n');
  assert.match(r, /una política rls_laboratorio no es/);
  assert.match(r, /a: termina sin ENABLE|a: tiene laboratory_id y la migración no hace ENABLE/);
  // Otra ARRAY en el bloque (no la del FOREACH) no suma tablas.
  const otra = bloque("'a'", exacta, `\n PERFORM 1 WHERE t = ANY(ARRAY['b']);`);
  assert.match(analizar([{nombre: '250_x.sql', sql: otra}], 249).hallazgos.join('\n'), /b: tiene laboratory_id y la migración no hace ENABLE/);
});

test('los comentarios, también los de dentro de $$, no cuentan como ENABLE, DISABLE ni política', () => {
  const comentado = `CREATE TABLE a (laboratory_id uuid NOT NULL);
DO $$ BEGIN
 -- ALTER TABLE a ENABLE ROW LEVEL SECURITY;
 /* CREATE POLICY rls_laboratorio ON a FOR ALL TO innovatech_api USING (laboratory_id = laboratorio_sesion()) WITH CHECK (laboratory_id = laboratorio_sesion()); */
 NULL;
END $$;`;
  assert.match(analizar([{nombre: '250_c.sql', sql: comentado}], 249).hallazgos.join('\n'), /a: tiene laboratory_id y la migración no hace ENABLE/);
  // Un DISABLE comentado dentro de un DO no avisa.
  assert.deepEqual(analizar([{nombre: '250_d.sql', sql: `DO $$ BEGIN -- ALTER TABLE a DISABLE ROW LEVEL SECURITY;\n NULL; END $$;`}], 249).hallazgos, []);
});

test('avisa de otra política, ALTER POLICY, RENAME COLUMN y de lo dinámico en DO/EXECUTE, salvo marcador explícito', () => {
  const base = {nombre: '249_base.sql', sql: OK};
  const con = sql => analizar([base, {nombre: '250_z.sql', sql}], 249).hallazgos.join('\n');
  assert.match(con('CREATE POLICY otra ON t1 AS PERMISSIVE FOR SELECT TO innovatech_api USING (true);'), /CREATE POLICY otra sobre una tabla con laboratory_id/);
  assert.match(con('ALTER POLICY rls_laboratorio ON t1 USING (true);'), /ALTER POLICY rls_laboratorio sobre una tabla/);
  assert.match(con('ALTER POLICY otra ON t1 USING (laboratory_id = laboratorio_sesion()) WITH CHECK (laboratory_id = laboratorio_sesion());'), /ALTER POLICY otra/);
  assert.equal(con('ALTER POLICY rls_laboratorio ON t1 USING (laboratory_id = laboratorio_sesion()) WITH CHECK (laboratory_id = laboratorio_sesion());'), '', 'ALTER POLICY que deja la forma exacta no avisa');
  assert.match(con('ALTER POLICY rls_laboratorio ON t1 TO PUBLIC;'), /ALTER POLICY rls_laboratorio sobre una tabla/);
  assert.equal(con('ALTER POLICY rls_laboratorio ON sin_lab USING (true);'), '');
  // RENAME COLUMN … TO laboratory_id convierte la tabla en una de laboratorio.
  const ren = analizar([{nombre: '100_a.sql', sql: 'CREATE TABLE r1 (lab uuid, id uuid);'}, {nombre: '250_r.sql', sql: 'ALTER TABLE r1 RENAME COLUMN lab TO laboratory_id;'}], 249).hallazgos.join('\n');
  assert.match(ren, /250_r\.sql: r1: tiene laboratory_id y la migración no hace ENABLE/);
  // Dentro de un DO o un EXECUTE, sin marcador: todo avisa.
  const eximibles = [
    [`DO $$ BEGIN EXECUTE 'ALTER TABLE x ADD COLUMN laboratory_id uuid'; END $$;`, /ADD COLUMN o RENAME COLUMN laboratory_id dentro de un DO/],
    [`DO $$ BEGIN EXECUTE 'ALTER TABLE x RENAME COLUMN a TO laboratory_id'; END $$;`, /ADD COLUMN o RENAME COLUMN laboratory_id dentro de un DO/],
    [`DO $$ BEGIN EXECUTE 'ALTER POLICY rls_laboratorio ON t1 USING (true)'; END $$;`, /ALTER POLICY dentro de un DO/],
    [`DO $$ BEGIN EXECUTE 'CREATE TABLE y (laboratory_id uuid)'; END $$;`, /CREATE TABLE con laboratory_id dentro de un DO/],
  ];
  const noEximibles = [
    [`DO $$ BEGIN EXECUTE 'ALTER TABLE t1 DISABLE ROW LEVEL SECURITY'; END $$;`, /DISABLE ROW LEVEL SECURITY dentro de un DO/],
    [`DO $$ BEGIN EXECUTE 'DROP POLICY rls_laboratorio ON t1'; END $$;`, /DROP POLICY dentro de un DO/],
    [`DO $$ BEGIN EXECUTE 'CREATE POLICY otra ON t1 FOR SELECT USING (true)'; END $$;`, /CREATE POLICY otra dentro de un DO/],
  ];
  const MARCA = '-- RLS-DINAMICO: migración de mantenimiento revisada a mano';
  const conLista = (nombre, sql) => analizar([base, {nombre, sql}], 249, {[nombre]: 'motivo de prueba'}).hallazgos.join('\n');
  for (const [sql, esperado] of [...eximibles, ...noEximibles]) assert.match(con(sql), esperado, sql);
  // Regla 1: el marcador sin estar el archivo en la lista fija es un aviso en sí mismo (y no exime nada).
  for (const [sql, esperado] of eximibles) {
    const r = con(`${MARCA}\n${sql}`);
    assert.match(r, /lleva el marcador RLS-DINAMICO y el archivo no está en tests\/rls-dinamico-excepciones\.json/, sql);
    assert.match(r, esperado, `${sql}: sin lista no exime`);
  }
  // Regla 2: con el archivo en la lista, el marcador exime lo eximible...
  for (const [sql] of eximibles) assert.equal(conLista('250_z.sql', `${MARCA}\n${sql}`), '', sql);
  // Regla 3: ...pero NUNCA DISABLE, DROP POLICY ni CREATE POLICY dinámicos, ni con marcador ni con lista.
  for (const [sql, esperado] of noEximibles) assert.match(conLista('250_z.sql', `${MARCA}\n${sql}`), esperado, sql);
  // Regla 4: el marcador solo vale como comentario real, no dentro de un literal, y debe llevar motivo.
  const literal = `SELECT '${MARCA}';\n`;
  const esperadoAdd = /ADD COLUMN o RENAME COLUMN laboratory_id dentro de un DO/;
  assert.match(conLista('250_z.sql', `${literal}${eximibles[0][0]}`), esperadoAdd, 'un literal con el texto del marcador no exime');
  assert.doesNotMatch(conLista('250_z.sql', `${literal}SELECT 1;`), /lleva el marcador/, 'un literal tampoco cuenta como marcador');
  assert.match(conLista('250_z.sql', `-- RLS-DINAMICO: corto\n${eximibles[0][0]}`), /ADD COLUMN o RENAME COLUMN laboratory_id dentro de un DO/, 'sin motivo suficiente no es marcador');
  assert.match(conLista('250_z.sql', `/* RLS-DINAMICO: bloque con motivo suficiente */\n${eximibles[0][0]}`), /^$/, 'un comentario de bloque también vale');
  // El marcador dentro de un comentario de un cuerpo $$ también cuenta como comentario real.
  assert.match(con(`DO $$ BEGIN -- RLS-DINAMICO: dentro del cuerpo con motivo\n EXECUTE 'ALTER TABLE x ADD COLUMN laboratory_id uuid'; END $$;`), /lleva el marcador/);
  // NO FORCE ya no se trata como apagado.
  assert.equal(con('ALTER TABLE t1 NO FORCE ROW LEVEL SECURITY;'), '');
});

test('los literales E\'a\\\'b -- c\' y \'\' no se confunden con comentarios ni parten la sentencia', () => {
  const sql = "SELECT E'a\\'b -- c', 'x''y -- z';\nCREATE TABLE e1 (laboratory_id uuid NOT NULL); -- comentario real\n";
  const comentarios = [];
  const limpio = quitarComentarios(sql, comentarios);
  assert.deepEqual(comentarios, ['-- comentario real']);
  assert.ok(limpio.includes("E'a\\'b -- c'") && limpio.includes("'x''y -- z'"));
  const ss = sentencias(sql);
  assert.equal(ss.length, 2);
  assert.match(ss[1], /^CREATE TABLE e1/);
  // Un marcador dentro de una cadena E'...' no cuenta como comentario.
  const lit = analizar([{nombre: '250_e.sql', sql: "SELECT E'\\' -- RLS-DINAMICO: dentro de una cadena E larga';\nCREATE TABLE e2 (id uuid);"}], 249, {'250_e.sql': 'x'}).hallazgos;
  assert.deepEqual(lit, []);
  // Sin el escape de E'...', la comilla simple cierra la cadena (SQL estándar): `'a\\'` y luego un comentario real.
  const comentarios2 = [];
  quitarComentarios("SELECT 'a\\' -- real\n", comentarios2);
  assert.deepEqual(comentarios2, ['-- real']);
});

test('la lista fija de marcadores RLS-DINAMICO es consistente: cada archivo listado existe, lleva el marcador y tiene motivo', () => {
  const migraciones = leer();
  for (const [archivo, motivo] of Object.entries(DINAMICO_PERMITIDO)) {
    const m = migraciones.find(x => x.nombre === archivo);
    assert.ok(m, `${archivo}: no existe`);
    assert.ok(String(motivo).length >= 10, `${archivo}: falta el motivo`);
    const comentarios = []; quitarComentarios(m.sql, comentarios);
    assert.ok(comentarios.some(c => MARCADOR_DINAMICO.test(c)), `${archivo}: está en la lista pero no lleva el marcador (excepción obsoleta)`);
  }
});
