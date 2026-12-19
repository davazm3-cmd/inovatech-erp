// AUD-47 (David, 2026-10-07): el catálogo de avisos (apps/api/src/avisos-catalogo.js) es la única fuente de las reglas de fábrica que
// crean la instalación real y las semillas. Sin base de datos, esta prueba recorre el código de la API y exige que coincida con el
// catálogo: cada llamada a notify() usa un tipo del catálogo con su audiencia de fábrica (o es dirigida, si el catálogo lo dice), el
// catálogo no tiene tipos que nadie emite, el único aviso que escribe la base (disparador de la 025) está declarado y ninguna semilla
// crea reglas por su cuenta. Si alguien agrega un aviso sin su entrada en el catálogo, o con otra audiencia, falla. AUD-61: «Compra por
// aprobar» y «OC aprobada» son dos tipos con su audiencia; AUD-64: el migrador crea las reglas que falten desde este mismo catálogo.
// Tipos que no son un literal en la llamada: una constante del mismo archivo o exportada por otro (AVISO_PRECIOS, COSTOS), el `kind`
// que calcula Equipos justo antes de la llamada, y las alertas notificables de Logística (logistica/lecturas.js), que la evaluación
// de comandos-caja.js convierte en avisos con su propia audiencia o «logistica.leer».
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readdir, readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {CATALOGO_AVISOS, audienciaDeFabrica, reglasDeFabrica} from '../apps/api/src/avisos-catalogo.js';

const RAIZ = 'apps/api/src';
const TIPO = /^[a-z][a-z0-9_]*\.[a-z0-9_.]+$/;
const fuentes = async () => {
  const archivos = (await readdir(RAIZ, {recursive: true})).filter(f => f.endsWith('.js')).sort();
  return Promise.all(archivos.map(async f => ({archivo: f, src: await readFile(join(RAIZ, f), 'utf8')})));
};
const linea = (src, i) => src.slice(0, i).split('\n').length;
// Objeto literal balanceado que empieza en src[i] === '{' (los textos de los avisos no tienen llaves sueltas).
function objeto(src, i) {
  let profundidad = 0;
  for (let j = i; j < src.length; j++) {
    if (src[j] === '{') profundidad += 1;
    else if (src[j] === '}' && (profundidad -= 1) === 0) return src.slice(i, j + 1);
  }
  throw new Error('objeto sin cerrar');
}
const constante = (src, nombre) => new RegExp(`\\bconst ${nombre}\\s*=\\s*'([^']+)'`).exec(src)?.[1] ?? null;
const exportada = (todas, nombre) => todas.map(f => new RegExp(`\\bexport const ${nombre}\\s*=\\s*'([^']+)'`).exec(f.src)?.[1]).find(Boolean) ?? null;

// Alertas notificables de Logística: cada add({...}) con notificable: true declara su tipo y, si no es la de la llamada, su audiencia.
function alertasLogistica(todas, audienciaPorDefecto) {
  const {src} = todas.find(f => f.archivo === join('modulos', 'logistica', 'lecturas.js'));
  const alertas = [];
  for (const m of src.matchAll(/\badd\(\{/g)) {
    const o = objeto(src, m.index + 4);
    if (!/\bnotificable:\s*true\b/.test(o)) continue;
    alertas.push({kind: /\bkind:\s*'([^']+)'/.exec(o)[1], audiencia: /\baudiencia:\s*'([^']+)'/.exec(o)?.[1] ?? audienciaPorDefecto});
  }
  assert.ok(alertas.length >= 5, `alertas notificables de Logística encontradas: ${alertas.length}`);
  return alertas;
}

// Cada llamada a notify(c, config, {...}) del código, con su tipo (o tipos) y su audiencia: {kind, audiencia} o {kind, dirigido}.
async function emitidos() {
  const todas = await fuentes();
  const out = [];
  for (const {archivo, src} of todas) {
    const llamadas = [...src.matchAll(/(?<!function )\bnotify\(\s*c\s*,\s*config\s*,\s*\{/g)];
    // Ninguna llamada con otra forma (que esta prueba no sabría leer); las menciones en comentarios son «notify()» o «(notify)».
    const todasLasMenciones = [...src.matchAll(/(?<!function )\bnotify\((?!\))/g)].length;
    assert.equal(todasLasMenciones, llamadas.length, `${archivo}: llamadas a notify() con una forma distinta de notify(c, config, {...})`);
    for (const m of llamadas) {
      const o = objeto(src, m.index + m[0].length - 1), donde = `${archivo}:${linea(src, m.index)}`;
      let tipos;
      let k = /\bkind:\s*'([^']+)'/.exec(o);
      if (k) tipos = [k[1]];
      else if (/\bkind:\s*a\.kind\b/.test(o)) tipos = 'alertas';
      else if ((k = /\bkind:\s*([A-Za-z_$][\w$]*)\s*[,}]/.exec(o))) tipos = [constante(src, k[1]) ?? exportada(todas, k[1])];
      else if (/[{,]\s*kind\s*[,}]/.test(o)) {
        // `kind` abreviado: la última `const kind = …;` antes de la llamada.
        const desde = src.lastIndexOf('const kind =', m.index);
        assert.ok(desde >= 0, `${donde}: kind abreviado sin «const kind =» antes de la llamada`);
        tipos = [...src.slice(desde, src.indexOf(';', desde)).matchAll(/'([^']+)'/g)].map(x => x[1]).filter(x => TIPO.test(x));
      }
      assert.ok(tipos === 'alertas' || (tipos?.length && tipos.every(t => t && TIPO.test(t))), `${donde}: no se pudo leer el tipo del aviso`);
      let destino;
      if (/\baudienceUserId:/.test(o)) destino = {dirigido: true};
      else if ((k = /\baudience:\s*'([^']+)'/.exec(o))) destino = {audiencia: k[1]};
      else if ((k = /\baudience:\s*a\.audiencia\s*\?\?\s*'([^']+)'/.exec(o))) destino = {porAlerta: k[1]};
      else if ((k = /\baudience:\s*([A-Za-z_$][\w$]*)\s*[,}]/.exec(o))) destino = {audiencia: constante(src, k[1]) ?? exportada(todas, k[1])};
      assert.ok(destino && (destino.dirigido || destino.audiencia || destino.porAlerta), `${donde}: no se pudo leer la audiencia del aviso`);
      if (tipos === 'alertas') {
        assert.ok(destino.porAlerta && /\bcalcularAlertas\b/.test(src), `${donde}: el tipo a.kind solo viene de las alertas de Logística`);
        for (const a of alertasLogistica(todas, destino.porAlerta)) out.push({donde, kind: a.kind, audiencia: a.audiencia});
      } else {
        assert.ok(!destino.porAlerta, `${donde}: audiencia por alerta fuera de las alertas de Logística`);
        for (const kind of tipos) out.push({donde, kind, ...destino});
      }
    }
  }
  return out;
}

test('AUD-47: cada aviso que emite notify() está en el catálogo con su audiencia de fábrica (o dirigido), y el catálogo no tiene tipos sin emisor', async () => {
  const lista = await emitidos();
  // Cota de cordura del lector (cada llamada de cada archivo se lee: lo exige `todasLasMenciones`). Desde AUD-62 los tres avisos
  // «OC-… por aprobar» salen de una sola llamada (avisarOcPorAprobar, abastecimiento.js): hoy son 59.
  assert.ok(lista.length >= 55, `llamadas leídas: ${lista.length}`);
  const fuera = lista.filter(e => !CATALOGO_AVISOS[e.kind]).map(e => `${e.kind} (${e.donde})`);
  assert.deepEqual(fuera, [], 'tipos de aviso sin entrada en avisos-catalogo.js');
  const distintos = [];
  for (const e of lista) {
    const t = CATALOGO_AVISOS[e.kind];
    assert.ok(!t.base, `${e.donde}: ${e.kind} está declarado como aviso de la base, pero lo emite notify()`);
    const esperado = t.dirigido ? 'dirigido' : t.audiencia ?? `una de ${t.audiencias.join(', ')}`;
    const ok = t.dirigido ? e.dirigido === true : t.audiencia ? e.audiencia === t.audiencia : t.audiencias.includes(e.audiencia);
    if (!ok) distintos.push(`${e.kind} (${e.donde}): el código usa ${e.dirigido ? 'un aviso dirigido' : e.audiencia}, el catálogo ${esperado}`);
  }
  assert.deepEqual(distintos, [], 'audiencias distintas entre el código y el catálogo');
  // Sin tipos de más: cada tipo (salvo el de la base) lo emite alguna llamada y, si declara varias audiencias, todas se usan.
  const emitidosPorTipo = new Map();
  for (const e of lista) emitidosPorTipo.set(e.kind, [...(emitidosPorTipo.get(e.kind) ?? []), e]);
  for (const [kind, t] of Object.entries(CATALOGO_AVISOS)) {
    if (t.base) continue;
    assert.ok(emitidosPorTipo.has(kind), `${kind}: en el catálogo pero ninguna llamada a notify() lo emite`);
    if (t.audiencias) {
      assert.ok(t.audiencias.length >= 2, `${kind}: «audiencias» es para tipos con varias`);
      assert.deepEqual([...new Set(emitidosPorTipo.get(kind).map(e => e.audiencia))].sort(), [...t.audiencias].sort(), `${kind}: audiencias usadas`);
    }
  }
  // Los avisos nuevos de AUD-48 y AUD-50 están en el código y en el catálogo.
  assert.deepEqual(emitidosPorTipo.get('nomina.cancelacion_resuelta').map(e => e.audiencia), ['nomina.aprobar']);
  assert.deepEqual(emitidosPorTipo.get('inventario.solicitud_por_cotizar').map(e => e.audiencia), ['inventario.costos']);
  // AUD-61: «Compra por aprobar» (inventario.compra: la solicitud y la orden de compra por aprobar) solo va a quien aprueba compras, y
  // «OC aprobada» es su propio tipo, a quien compra. Ninguna llamada manda ya un aviso de «inventario.compra» a quien compra.
  assert.deepEqual(emitidosPorTipo.get('inventario.compra').map(e => [e.donde.split(':')[0], e.audiencia]),
    [[join('modulos', 'inventarios', 'abastecimiento.js'), 'inventario.aprobar_compras'], [join('modulos', 'inventarios', 'abastecimiento.js'), 'inventario.aprobar_compras']]);
  assert.deepEqual(emitidosPorTipo.get('inventario.oc_aprobada').map(e => e.audiencia), ['inventario.comprar']);
  assert.deepEqual(Object.entries(CATALOGO_AVISOS).filter(([, t]) => t.audiencias).map(([k]) => k), [], 'ningún tipo con varias audiencias (AUD-61)');
});

test('AUD-47: el único aviso que escribe la base es el de cuarentena del destajo (025), declarado en el catálogo; su regla lo enciende o lo apaga', async () => {
  const dir = 'apps/api/migrations';
  const migraciones = (await readdir(dir)).filter(f => f.endsWith('.sql')).sort();
  const conAvisos = [];
  for (const f of migraciones) {
    const sql = await readFile(join(dir, f), 'utf8');
    for (const m of sql.matchAll(/INSERT INTO public\.notifications\b[\s\S]*?;/g)) conAvisos.push({f, sql: m[0]});
  }
  assert.deepEqual(conAvisos.map(x => x.f), ['025_destajo.sql', '180_captura_destajo_urgencia_trabajo.sql', '227_prioridad_normal_alta.sql', '257_retiro_urgencia.sql'], 'migraciones que escriben avisos (173, 180, 227 y 257 redefinen la función de 025 con el mismo aviso) (una nueva exige declararla en el catálogo y aquí)');
  const [{sql}] = conAvisos;
  assert.match(sql, /'destajo\.cuarentena'/);
  assert.match(sql, /'destajo\.registrar'\s*\n?\s*WHERE NOT EXISTS\(SELECT 1 FROM public\.notification_rules r WHERE r\.laboratory_id=NEW\.laboratory_id AND r\.kind='destajo\.cuarentena' AND NOT r\.panel\)/);
  const base = Object.entries(CATALOGO_AVISOS).filter(([, t]) => t.base);
  assert.deepEqual(base, [['destajo.cuarentena', {audiencia: 'destajo.registrar', base: true}]]);
});

test('AUD-47: forma del catálogo y reglas de fábrica (panel encendido, correo apagado, audiencia de fábrica); ninguna semilla crea reglas por su cuenta', async () => {
  for (const [kind, t] of Object.entries(CATALOGO_AVISOS)) {
    assert.match(kind, /^[a-z][a-z0-9_.]{1,80}$/, 'el formato de notification_rules.kind');
    const formas = ['audiencia', 'audiencias', 'dirigido'].filter(x => t[x] !== undefined);
    assert.equal(formas.length, 1, `${kind}: una sola forma (audiencia, audiencias o dirigido)`);
    assert.deepEqual(Object.keys(t).filter(x => !['audiencia', 'audiencias', 'dirigido', 'base', 'fijo'].includes(x)), [], `${kind}: claves desconocidas`);
    // 276 (David, 2026-12-18): «fijo» marca los avisos que se quedan en el recuadro de arriba a la derecha.
    if (t.fijo !== undefined) assert.equal(t.fijo, true, `${kind}: fijo solo se declara en true`);
    if (t.base) assert.ok(t.audiencia, `${kind}: un aviso de la base declara la audiencia que fija la base`);
  }
  const reglas = reglasDeFabrica();
  assert.deepEqual(reglas.map(r => r.kind), Object.keys(CATALOGO_AVISOS).sort(), 'una regla por tipo');
  for (const r of reglas) {
    const t = CATALOGO_AVISOS[r.kind];
    assert.deepEqual([r.panel, r.email], [true, false], r.kind);
    assert.equal(r.audience_permission, t.audiencia ?? null, `${r.kind}: audiencia de la regla de fábrica`);
    assert.equal(audienciaDeFabrica(r.kind), r.audience_permission);
  }
  // Dirigidos: la regla de fábrica no fija ninguna (la audiencia de una regla no redirige un aviso dirigido). Desde AUD-61 ningún tipo
  // usa varias audiencias: «Compra por aprobar» fija la de quien aprueba compras y «OC aprobada», la de quien compra.
  assert.deepEqual(reglas.filter(r => r.audience_permission === null).map(r => r.kind), ['captura.cambio_clinica','captura.compromiso_recorrido','captura.mensaje_clinica','captura.pedido_aceptado','captura.prueba_enviada','captura.solicitud_cambio_aplicada','captura.solicitud_cambio_rechazada','captura.solicitud_cambio_retirada','inventario.diferencia_contradicha','nomina.ajustes_descartados','nomina.cancelacion_rechazada']);
  assert.deepEqual(['inventario.compra', 'inventario.oc_aprobada'].map(k => reglas.find(r => r.kind === k)?.audience_permission),
    ['inventario.aprobar_compras', 'inventario.comprar']);
  assert.throws(() => audienciaDeFabrica('no.existe'), /fuera del catálogo/);
  // Las semillas usan el catálogo (010_base_erp.js) y no repiten audiencias.
  const semillas = (await readdir(join(RAIZ, 'semillas'))).filter(f => f.endsWith('.js'));
  for (const f of semillas) {
    assert.doesNotMatch(await readFile(join(RAIZ, 'semillas', f), 'utf8'), /INSERT INTO notification_rules/, `${f}: crea reglas de aviso fuera del catálogo`);
  }
  assert.match(await readFile(join(RAIZ, 'semillas', '010_base_erp.js'), 'utf8'), /crearReglasDeFabrica\(c, lab,/);
  assert.match(await readFile(join(RAIZ, 'instalar.js'), 'utf8'), /crearReglasDeFabrica\(c, lab\)/);
  // AUD-64: cada actualización (el migrador, como dueño) crea las que falten desde el mismo catálogo; ningún otro código crea reglas.
  assert.match(await readFile(join(RAIZ, 'migrate.js'), 'utf8'), /crearReglasDeFabrica\(client, labId\)/);
  const conInsert = (await fuentes()).filter(f => /INSERT INTO notification_rules/.test(f.src)).map(f => f.archivo);
  assert.deepEqual(conInsert, ['avisos-catalogo.js'], 'solo crearReglasDeFabrica inserta reglas de aviso');
});
