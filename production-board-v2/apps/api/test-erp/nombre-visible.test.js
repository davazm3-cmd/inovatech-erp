import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, config, esperarBloqueadas} from './helpers.js';

// SEG-12 (H-75) con la clave normalizada de la 064 (revisión de la etapa 3 del 2026-10-06, R10 y R29), sobre PostgreSQL
// real y con el comando real (POST /api/v1/cuenta/perfil): nadie se pone el nombre visible de otro usuario activo, tampoco
// escrito de otra forma que se ve igual (espacio duro, forma descompuesta, caracteres invisibles, letras cirílicas o griegas
// que se dibujan como latinas, ancho completo, espacios Unicode); un nombre que queda vacío al quitar espacios e invisibles,
// o que cambia la dirección del texto, se rechaza con 422. Lo que se ve distinto sigue libre.
// Los caracteres especiales se escriben por su código (U): ninguno aparece tal cual en este archivo.
let app, http;
const lab = config.labId;
const sufijo = randomUUID().slice(0, 6).toUpperCase();
const creados = [];
const uno = async (sql, params = []) => (await owner.query(sql, params)).rows[0];
const U = (...codigos) => String.fromCodePoint(...codigos);
const NBSP = U(0xa0), ZWSP = U(0x200b), ZWNJ = U(0x200c), WJ = U(0x2060), SHY = U(0xad), BOM = U(0xfeff), TAB = U(0x09);
const IDEOGRAFICO = U(0x3000), RELLENO_HANGUL = U(0x3164), BRAILLE_BLANCO = U(0x2800), RLO = U(0x202e), RLE = U(0x202b), PDF = U(0x202c);
const ACENTO = U(0x301);

before(async () => {app = await nuevaApp(); http = cliente(app);});
after(async () => {
  // Las cuentas de la prueba quedan inactivas: sus nombres no ocupan nada en las suites que siguen.
  if (creados.length) await owner.query('UPDATE users SET active=false WHERE laboratory_id=$1 AND id=ANY($2::uuid[])', [lab, creados]);
  await app.close(); await owner.end();
});

// Usuario sintético activo, sin roles: Mi cuenta solo pide una sesión válida.
async function usuario(nombre) {
  const id = randomUUID();
  await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)', [lab, id, nombre]);
  creados.push(id);
  return sesion(id);
}
const nombreDe = async s => (await uno('SELECT display_name FROM users WHERE laboratory_id=$1 AND id=$2', [lab, s.user])).display_name;
const revisionDe = async s => (await uno('SELECT revision::text AS r FROM user_profiles WHERE laboratory_id=$1 AND user_id=$2', [lab, s.user]))?.r ?? '0';
const perfil = async (s, display_name) => http.post(s, '/api/v1/cuenta/perfil', {expected_revision: await revisionDe(s), display_name});
const clave = async nombre => (await uno('SELECT public.display_name_key($1) AS k', [nombre])).k;

test('064: la clave de comparación iguala lo que se ve igual y separa lo que se ve distinto', async () => {
  const base = 'Ana López';
  const iguales = {
    'espacio duro': `Ana${NBSP}López`,
    'forma descompuesta (NFD)': base.normalize('NFD'),
    'espacio de ancho cero dentro': `Ana L${ZWSP}ópez`,
    'unión de palabras al inicio': `${WJ}Ana López`,
    'guion suave dentro': `Ana Ló${SHY}pez`,
    'BOM dentro': `Ana${BOM} López`,
    'tabulador': `Ana${TAB}López`,
    'espacio ideográfico': `Ana${IDEOGRAFICO}López`,
    'relleno hangul como espacio': `Ana${RELLENO_HANGUL}López`,
    'braille en blanco como espacio': `Ana${BRAILLE_BLANCO}López`,
    'espacios repetidos': 'Ana    López',
    'mayúsculas con acento': 'ANA LÓPEZ',
    'A cirílica': `${U(0x410)}na López`,
    'a y e cirílicas': `An${U(0x430)} Lóp${U(0x435)}z`,
    'o cirílica con acento combinado': `Ana L${U(0x43e)}${ACENTO}pez`,
    'A griega y ómicron con tonos': `${U(0x391)}na L${U(0x3cc)}pez`,
    'ancho completo': `${U(0xff21)}na L${U(0xff4f)}${ACENTO}pez`,
    'negrita matemática': `${U(0x1d400)}na López`,
    'carácter de etiqueta Unicode': `Ana López${U(0xe0041)}`,
  };
  for (const [caso, nombre] of Object.entries(iguales)) assert.equal(await clave(nombre), 'ana lópez', caso);
  // Lo que se ve distinto no se iguala: sin acento u otra letra.
  assert.equal(await clave('Ana Lopez'), 'ana lopez');
  assert.notEqual(await clave('Ana Lópes'), await clave(base));
  assert.equal(await clave(`${U(0x41d)}ugo`), 'hugo', 'la H cirílica mayúscula se dibuja como H');
  // La clave no distingue mayúsculas: la minúscula de una letra cuenta igual que su mayúscula, en cualquier alfabeto (la 061
  // comparaba así y la 064 no lo rebaja).
  assert.equal(await clave(`${U(0x43d)}ugo`), 'hugo', 'su minúscula cuenta igual que la mayúscula');
  const ruso = [U(0x422, 0x438, 0x43c, 0x443, 0x440), U(0x422, 0x418, 0x41c, 0x423, 0x420)];   // «Тимур» y «ТИМУР»
  assert.equal(await clave(ruso[0]), await clave(ruso[1]), 'cirílico: mayúsculas y minúsculas dan la misma clave');
  const natalia = [U(0x41d, 0x430, 0x442, 0x430, 0x43b, 0x44c, 0x44f, 0x20, 0x418, 0x432, 0x430, 0x43d, 0x43e, 0x432, 0x430),
    U(0x41d, 0x410, 0x422, 0x410, 0x41b, 0x42c, 0x42f, 0x20, 0x418, 0x412, 0x410, 0x41d, 0x41e, 0x412, 0x410)];  // «Наталья Иванова» y en mayúsculas
  assert.equal(await clave(natalia[0]), await clave(natalia[1]), 'cirílico con varias palabras');
  const griego = [U(0x395, 0x3bb, 0x3ad, 0x3bd, 0x3b7), U(0x395, 0x39b, 0x388, 0x39d, 0x397)];   // «Ελένη» y «ΕΛΈΝΗ»
  assert.equal(await clave(griego[0]), await clave(griego[1]), 'griego con acento: mayúsculas y minúsculas dan la misma clave');
  assert.notEqual(await clave(ruso[0]), await clave(U(0x422, 0x438, 0x43c, 0x43e, 0x440)), 'otra letra cirílica sigue siendo otro nombre');
  // Tres letras se parecen a una latina en mayúscula y a otra en minúscula (griegas N/ν, Y/υ; cirílica Ӏ/ӏ): cada nombre lleva
  // las dos lecturas (display_name_keys) y choca con quien comparta cualquiera de ellas.
  const comparten = async (x, y) => (await uno('SELECT public.display_name_keys($1) && public.display_name_keys($2) AS c', [x, y])).c;
  assert.ok(await comparten(`${U(0x39d)}uria`, 'Nuria'), 'N griega mayúscula y N latina');
  assert.ok(await comparten(`I${U(0x3bd)}an`, 'Ivan'), 'nu griega minúscula y v latina');
  assert.ok(await comparten(`${U(0x3a5)}olanda`, 'Yolanda'), 'ípsilon griega mayúscula e Y latina');
  assert.ok(await comparten(`Ra${U(0x3c5)}l`, 'Raul'), 'ípsilon griega minúscula y u latina');
  assert.ok(await comparten(`${U(0x4c0)}rene`, 'Irene'), 'palochka mayúscula e I latina');
  assert.ok(await comparten(`Ange${U(0x4cf)}a`, 'Angela'), 'palochka minúscula y l latina');
  assert.ok(!(await comparten('Nuria', 'Vuria')), 'N y V latinas siguen siendo nombres distintos');
  assert.deepEqual((await uno('SELECT public.display_name_keys($1) AS k', ['Ana López'])).k, ['ana lópez'], 'sin letras ambiguas, una sola clave');
  // Solo espacios o invisibles: clave vacía.
  for (const nombre of [ZWSP, `${WJ}${ZWNJ}`, SHY, RELLENO_HANGUL, BRAILLE_BLANCO, `${NBSP}${ZWSP}${TAB}`]) {
    assert.equal(await clave(nombre), '', JSON.stringify(nombre));
  }
});

test('SEG-12 (064): el nombre de otro usuario activo, escrito de cualquier forma que se ve igual, responde 409 NOMBRE_EN_USO', async () => {
  const a = await usuario(`Álvaro Núñez ${sufijo} · SINTÉTICO`), b = await usuario(`Otra persona ${sufijo} · SINTÉTICO`);
  const nombreA = await nombreDe(a), nombreB = await nombreDe(b);
  const intentos = {
    'espacio duro en lugar de cada espacio': nombreA.replaceAll(' ', NBSP),
    'forma descompuesta (NFD)': nombreA.normalize('NFD'),
    'espacio de ancho cero tras la primera letra': `${nombreA[0]}${ZWSP}${nombreA.slice(1)}`,
    'espacio de ancho cero al final': `${nombreA}${ZWSP}`,
    'unión de palabras al inicio': `${WJ}${nombreA}`,
    'guion suave dentro': nombreA.replace('Núñez', `Nú${SHY}ñez`),
    'A cirílica con acento combinado': nombreA.replace('Á', `${U(0x410)}${ACENTO}`),
    'a y o cirílicas': nombreA.replace('Álvaro', `Álv${U(0x430)}r${U(0x43e)}`),
    'N griega': nombreA.replace('Núñez', `${U(0x39d)}úñez`),
    'l de ancho completo': nombreA.replace('Álvaro', `Á${U(0xff4c)}varo`),
    'N en negrita matemática': nombreA.replace('Núñez', `${U(0x1d40d)}úñez`),
    'espacio ideográfico': nombreA.replace(' ', IDEOGRAFICO),
    'relleno hangul como espacio': nombreA.replace(' ', RELLENO_HANGUL),
    'mayúsculas y espacio duro': nombreA.toUpperCase().replaceAll(' ', NBSP),
    'tabulador': nombreA.replace(' ', TAB),
  };
  for (const [caso, intento] of Object.entries(intentos)) {
    assert.notEqual(intento, nombreA, `${caso}: el intento es otro texto`);
    const r = await perfil(b, intento);
    assert.deepEqual([r.status, r.body.code], [409, 'NOMBRE_EN_USO'], `${caso}: ${JSON.stringify(r.body)}`);
    assert.match(r.body.message, /se ve igual/);
  }
  assert.equal(await nombreDe(b), nombreB, 'el nombre de B no cambió');
  // El propio nombre, escrito de otra forma que se ve igual, sí (no choca consigo mismo).
  const r = await perfil(a, nombreA.normalize('NFD'));
  assert.deepEqual([r.status, r.body.changed], [200, true], JSON.stringify(r.body));
  // Lo que se ve distinto sigue libre.
  const libre = await perfil(b, `Persona libre ${sufijo} · SINTÉTICO`);
  assert.equal(libre.status, 200, JSON.stringify(libre.body));
});

test('SEG-12 (064): un nombre que queda vacío al quitar espacios e invisibles, o que cambia la dirección del texto, responde 422', async () => {
  const s = await usuario(`Sin nombre invisible ${sufijo} · SINTÉTICO`);
  const antes = await nombreDe(s);
  for (const nombre of [ZWSP, `${WJ}${ZWNJ}`, SHY, RELLENO_HANGUL, BRAILLE_BLANCO, `${BOM}${ZWSP}`]) {
    const r = await perfil(s, nombre);
    assert.deepEqual([r.status, r.body.code], [422, 'DATOS_INVALIDOS'], `${JSON.stringify(nombre)}: ${JSON.stringify(r.body)}`);
    assert.match(r.body.message, /solo espacios o caracteres invisibles/);
  }
  // Con caracteres de dirección el nombre se vería en otro orden: RLO seguido de «zeuqsáV aíraM» se ve «María Vásquez».
  for (const nombre of [`${RLO}zeuqsáV aíraM`, `${RLE}Vásquez María${PDF}`, `María ${U(0x2067)}Vásquez${U(0x2069)}`]) {
    const r = await perfil(s, nombre);
    assert.deepEqual([r.status, r.body.code], [422, 'DATOS_INVALIDOS'], `${JSON.stringify(nombre)}: ${JSON.stringify(r.body)}`);
    assert.match(r.body.message, /dirección del texto/);
  }
  assert.equal(await nombreDe(s), antes, 'ningún rechazo cambia el nombre');
  assert.equal((await uno("SELECT count(*)::int AS n FROM audit_entries WHERE laboratory_id=$1 AND actor_id=$2 AND action='nombre_propio_cambiado'", [lab, s.user])).n, 0);
});

test('SEG-12 (064): dos cambios simultáneos a un nombre libre escrito de dos formas que se ven iguales esperan el mismo candado; solo uno lo obtiene', async () => {
  const c1 = await usuario(`Carrera uno ${sufijo} · SINTÉTICO`), c2 = await usuario(`Carrera dos ${sufijo} · SINTÉTICO`);
  const libre = `Nombre en disputa ${sufijo} · SINTÉTICO`, parecido = libre.replaceAll(' ', NBSP);
  // El candado consultivo de self_set_display_name va por la clave normalizada; la prueba lo toma antes que los dos cambios.
  const {k} = await uno("SELECT hashtextextended('nombre_visible:'||$1::text||':'||public.display_name_key($2),0)::text AS k", [lab, libre]);
  const candado = await owner.connect();
  try {
    await candado.query('SELECT pg_advisory_lock($1::bigint)', [k]);
    const p1 = perfil(c1, libre), p2 = perfil(c2, parecido);
    await esperarBloqueadas(e => e.tablas.includes('advisory'), {n: 2, ms: 8000, que: 'cambios de nombre esperando el candado de la misma clave'});
    await candado.query('SELECT pg_advisory_unlock($1::bigint)', [k]);
    const r = await Promise.all([p1, p2]);
    assert.deepEqual(r.map(x => x.status).sort(), [200, 409], JSON.stringify(r.map(x => x.body)));
    assert.equal(r.find(x => x.status === 409).body.code, 'NOMBRE_EN_USO');
    const objetivo = await clave(libre);
    const claves = await Promise.all([c1, c2].map(async s => clave(await nombreDe(s))));
    assert.equal(claves.filter(x => x === objetivo).length, 1, 'solo una de las dos cuentas quedó con el nombre');
  } finally {
    await candado.query('SELECT pg_advisory_unlock_all()').catch(() => {});
    candado.release();
  }
});
