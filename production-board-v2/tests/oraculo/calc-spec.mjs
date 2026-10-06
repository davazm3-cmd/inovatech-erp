#!/usr/bin/env node
// Calculadora de VERIFICACIÓN de las reglas de precio de la SPEC de Captura de orden (R-29, R-45, R-90 a R-111, R-130,
// R-235 y §7).
//
// NO es código del sistema: no importa nada de production-board-v2 ni de LABDEN y no es una implementación de referencia.
// Sirve para comprobar que las reglas de la SPEC, aplicadas a los 70 casos de Vértice, dan el dinero esperado y el
// desglose con la forma que pide la SPEC, y para correr las sondas de aceptación S-01 a S-44 de §7.10.
//
// Versión 2 (2026-10-05), rehecha según DEC-CAP-109 (aprobada por David el 2026-10-05). La versión 1 (2026-10-04) queda
// en calc-spec-v1.mjs y su resultado en resultados-spec-v1.json. Lo que cambia frente a v1:
//   · un trabajo por UP (R-29): cada trabajo tiene exactamente un concepto principal (línea 1) y sus extras; la corona
//     definitiva y su provisional, cada puente, cada prótesis por arcada (R-71), cada guarda por arcada (R-81) y cada
//     servicio (DP29) son trabajos distintos, y cada uno lleva su urgencia (DP14, R-130);
//   · las clases de concepto de §5.5 (R-60: principal, material, extra), también en el alcance del segmento (R-96), en
//     lugar de las categorías de Vértice;
//   · los materiales dados de alta en Implantes (C9, §7.4): la zirconia de una corona sobre implante es un concepto de
//     clase material del tipo Implantes, no el material de Fija;
//   · la forma (a) de DP4 en CASO-003 y CASO-028 (R-68, §7.3): «Puente provisional (incluye material)» (ejemplo), sin
//     línea de material en $0 (R-45, R-90);
//   · línea de trabajo y línea de precio (R-29, R-45, §5.8): el material es dato de la línea de trabajo y una línea de
//     precio aparte; los descuentos apuntan a la línea de precio por su clave (R-104) y se quitan si cambia el concepto,
//     el material o la celda (R-235);
//   · la base del removible es un concepto principal con su tabla; la celda deducida es su clave de precio (R-75, R-100);
//   · la arcada de un servicio por arcada que el caso no trae es un dato que falta (R-88, R-92), no se supone;
//   · el % de urgencia es texto de 0 a 100 con hasta 2 decimales: con más se rechaza, no se recorta (R-130, DEC-CAP-62);
//     el recargo es un renglón propio al final del trabajo (R-109, DEC-CAP-50);
//   · S-28 sigue R-115 (al guardar, precios vigentes, viendo la cotización inicial); S-38 a S-44 se corren aquí;
//   · (revisión del 2026-10-05) la reparación de guarda y la de aparato son conceptos de Servicios (R-88, DP29), y la
//     rebaja de Convenio a la reparación de aparato es una excepción explícita del segmento (R-97); el encerado
//     diagnóstico declara `restoration_kind` = no_aplica y no cuenta para el anti doble cobro (R-46); comprobación K-10.
// Lo que se conserva de v1 y de ../casos/calc-leeme.mjs: dinero en centavos enteros (BigInt), porcentajes escalados ×10^4,
// redondeo al centavo mitad hacia arriba al calcular cada importe que sale de un % (DP1, R-110), nunca flotantes.
//
// Uso: node calc-spec.mjs [carpeta_de_casos] [salida.json]
// Toda la configuración de Vértice que aparece aquí es de EJEMPLO («(ejemplo)»): Vértice es ficticio.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DIR = process.argv[2] ?? path.join(HERE, 'vertice');
const OUT = process.argv[3] ?? path.join(HERE, 'resultados-spec.json');
const V1 = path.join(HERE, 'resultados-spec-v1.json');

const LAB = JSON.parse(fs.readFileSync(path.join(DIR, '1_laboratorio_y_catalogo.json'), 'utf8'));
const { casos: CASOS } = JSON.parse(fs.readFileSync(path.join(DIR, '2_casos.json'), 'utf8'));

// ------------------------------------------------------------------ dinero exacto (de calc-leeme.mjs; R-110)
function toScaled(value, scale) {
    const s = typeof value === 'number' ? String(value) : String(value).trim();
    if (!/^-?\d+(\.\d+)?$/.test(s)) throw new Bloqueo('FORMATO_INVALIDO', `Número no válido: ${s}`);
    const neg = s.startsWith('-');
    const [ent, dec = ''] = s.replace('-', '').split('.');
    if (dec.length > scale) throw new Bloqueo('FORMATO_INVALIDO', `Demasiados decimales (${s}) para escala ${scale}: se rechaza, no se recorta (R-110)`);
    const v = BigInt(ent) * 10n ** BigInt(scale) + BigInt((dec + '0'.repeat(scale)).slice(0, scale) || '0');
    return neg ? -v : v;
}
const aCentavos = (v) => toScaled(v, 2);
const PCT_SCALE = 4;
const aPct = (v) => toScaled(v, PCT_SCALE); // R-110: porcentajes con hasta 4 decimales
const CIEN_PCT = 100n * 10n ** BigInt(PCT_SCALE);
function divHalfUp(num, den) {
    if (num < 0n || den <= 0n) throw new Error('divHalfUp solo con num ≥ 0 y den > 0');
    const q = num / den, r = num % den;
    return r * 2n >= den ? q + 1n : q;
}
// DP1 · R-110: importe × % / 100, en positivo, al centavo, mitad hacia arriba.
const porcentajeDe = (centavos, pct) => divHalfUp(centavos * pct, CIEN_PCT);
const PASOS = { centavo: 1n, peso: 100n, decena: 1000n };
// R-96: precio de segmento = lista × (100 − %) / 100, redondeado mitad hacia arriba al paso del segmento.
function precioPorRegla(listaCent, pct, paso) {
    if (!PASOS[paso]) throw new Error(`Paso de redondeo no válido: ${paso}`);
    return divHalfUp(listaCent * (CIEN_PCT - pct), CIEN_PCT * PASOS[paso]) * PASOS[paso];
}
const fmt = (c) => {
    if (c === null || c === undefined) return null;
    const neg = c < 0n; const a = neg ? -c : c;
    const s = `${a / 100n}.${String(a % 100n).padStart(2, '0')}`;
    return neg ? `-${s}` : s;
};
const fmtMiles = (c) => { const [e, d] = fmt(c < 0n ? -c : c).split('.'); return `${c < 0n ? '-' : ''}${e.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${d}`; };
const fmtPct = (p) => {
    const ent = p / 10n ** BigInt(PCT_SCALE), dec = p % 10n ** BigInt(PCT_SCALE);
    const d = String(dec).padStart(PCT_SCALE, '0').replace(/0+$/, '');
    return d ? `${ent}.${d}` : `${ent}`;
};
const suma = (xs) => xs.reduce((s, x) => s + x, 0n);

// R-130 · DEC-CAP-62 · V-089: el % de urgencia es un texto decimal de 0 a 100 con hasta 2 decimales. Uno con más
// decimales o fuera de rango se rechaza con mensaje; nunca se recorta.
function pctUrgencia(v) {
    const s = String(v).trim();
    if (!/^\d{1,3}(\.\d{1,2})?$/.test(s) || aPct(s) > CIEN_PCT) {
        throw new Bloqueo('FORMATO_INVALIDO', `% de recargo no válido: ${s}. Va de 0 a 100, con hasta 2 decimales; se rechaza, no se recorta (R-130, DEC-CAP-62, V-089)`);
    }
    return aPct(s);
}

// ------------------------------------------------------------------ rechazos y bloqueos
// Código de la calculadora → código de §8 (nota al pie de las sondas de §7.10 y tablas V-xxx de §8). La sonda pasa si
// el bloqueo coincide con el código que dice su fila de la tabla, sea el de la calculadora o el de §8.
const CODIGO_SPEC = {
    ESTADO_IMPOSIBLE: '422 › ESTADO_PAPEL_IMPOSIBLE', // V-104
    DESCUENTO_EXCEDE_LINEA: '422 › DESCUENTO_MAYOR_QUE_LINEA', // V-083
    CONCEPTO_INEXISTENTE: (d) => (d.enOtroTipo ? '422 › CONCEPTO_DE_OTRO_TIPO' : '422 › CONCEPTO_INEXISTENTE'), // V-073, V-074
    CONCEPTO_DESACTIVADO: '422 › CONCEPTO_INACTIVO', // V-075
    FALTA_BASE: '422 › CAMPO_OBLIGATORIO', // V-151
    FORMATO_INVALIDO: '400 › FORMATO_INVALIDO', // V-084, V-085, V-089
    URGENCIA_NO_MARCADA: '422 › URGENCIA_NO_MARCADA', // V-088
    PUENTE_INVALIDO: '422 › PUENTE_CORTO', // V-120
    PUENTE_SIN_PILAR: '422 › PUENTE_SIN_PILAR', // V-121
    PUENTE_DOS_ARCADAS: '422 › PUENTE_DOS_ARCADAS', // V-122
    PIEZA_DUPLICADA: '422 › PIEZA_DUPLICADA', // V-111
    FALTA_MATERIAL: '422 › MATERIAL_REQUERIDO', // V-126, V-141
    MATERIAL_INCLUIDO: '422 › MATERIAL_INCLUIDO', // V-142
    ARCADA_NO_ADMITIDA: '422 › ARCADA_NO_ADMITIDA', // V-171
    DIENTE_DE_OTRA_ARCADA: '422 › DIENTE_DE_OTRA_ARCADA', // V-154
    CANTIDAD_INVALIDA: '422 › CANTIDAD_INVALIDA', // V-176
    DESCUENTO_INVALIDO: '422 › DESCUENTO_DOBLE', // V-082
    MOTIVO_REQUERIDO: '422 › MOTIVO_REQUERIDO',
    CONFIGURACION_PENDIENTE: '409 · CONFIGURACION_PENDIENTE',
    PRECIO_CONGELADO: '409 · PRECIO_CONGELADO', // V-091
    PRECIOS_PENDIENTES: '409 · ACEPTACION_INCOMPLETA › PRECIOS_PENDIENTES', // V-080, V-092
    URGENCIA_SIN_PORCENTAJE: '409 · ACEPTACION_INCOMPLETA › URGENCIA_SIN_PORCENTAJE', // V-087
};
// Resultado que la SPEC exige como rechazo o bloqueo (no es un error del programa).
class Bloqueo extends Error {
    constructor(codigo, mensaje, datos = {}) {
        super(mensaje); this.codigo = codigo; this.datos = datos;
        const m = CODIGO_SPEC[codigo]; this.codigoSpec = typeof m === 'function' ? m(datos) : (m ?? null);
    }
}

// ------------------------------------------------------------------ FDI (R-73)
const cuadrante = (d) => Math.floor(d / 10);
const posicion = (d) => d % 10;
const arcadaDe = (d) => ([1, 2, 5, 6].includes(cuadrante(d)) ? 'superior' : 'inferior');
const ladoDe = (d) => ([1, 4, 5, 8].includes(cuadrante(d)) ? 'derecho' : 'izquierdo');
// Índice de izquierda a derecha en la boca (18…11 21…28 / 48…41 31…38): orden de boca del puente (R-67).
const ordenBoca = (d) => ([1, 4, 5, 8].includes(cuadrante(d)) ? 8 - posicion(d) : 7 + posicion(d));
const ARCADA_CAPTURADA = { maxilar: 'superior', mandibular: 'inferior', ambas: 'ambas' };

// ------------------------------------------------------------------ configuración de EJEMPLO para Vértice
// R-60 · DP29 (ejemplo): servicios digitales en el tipo Servicios; implantes como tipo propio.
const SERVICIOS_DIGITALES = new Set(['escaneo_intraoral', 'escaneo_modelos', 'diseno_cad', 'modelo_impreso', 'modelo_yeso',
    'montaje_articulador', 'mock_up', 'guia_quirurgica_1_2', 'guia_quirurgica_3_mas', 'cucharilla_individual']);
// R-88 · DP29 (ejemplo): la reparación, el rebase, el ajuste y la compostura son servicios sobre un trabajo existente, en
// el tipo Servicios. Vértice los tiene como extras de Guardas y de Ortodoncia; aquí pasan a Servicios, por cantidad.
const SERVICIOS_SOBRE_TRABAJO = new Set(['reparacion_guarda', 'reparacion_aparato']);
const IMPLANTES = new Set(['corona_implante_atornillada', 'corona_implante_cementada', 'pilar_personalizado', 'hibrida_pmma', 'hibrida_zirconia']);
const TIPO_SPEC = { fija: 'fija', removible: 'removible', oclusal: 'guardas', ortodoncia: 'ortodoncia' };
// R-91 · R-139: colores, tipo de removible y pruebas no son conceptos (no tienen precio posible).
const NO_SON_CONCEPTOS = new Set(['prueba', 'subtipo', 'color_diente', 'color_encia']);
// R-60 (ejemplo): en ortodoncia los aparatos son principales; la banda es extra de un aparato. La reparación de aparato
// es de Servicios (R-88).
const EXTRAS_ORTODONCIA = new Set(['banda_tubo']);
// R-63 · R-46 (ejemplo): papel «anclaje o componente»: no fabrica la pieza del diente, no cuenta para el anti doble cobro.
const PAPEL_COMPONENTE = new Set(['munon_colado', 'pilar_personalizado']);
// §5.5 `restoration_kind` · R-46 (ejemplo): el encerado diagnóstico no fabrica la pieza del diente: declara no_aplica y no
// cuenta para el anti doble cobro (un encerado y una corona en el mismo diente no se bloquean; K-10).
const NO_FABRICA_PIEZA = new Set(['encerado_diagnostico']);
// DEC-CAP-103 (ejemplo): cada conector mayor declara su arcada.
const ARCADA_CONECTOR = { barra_palatina: 'superior', placa_palatina: 'superior', herradura_palatina: 'superior',
    barra_lingual: 'inferior', placa_lingual: 'inferior', doble_barra_kennedy: 'inferior' };
// R-76 · §7.5 (ejemplo): la placa base con rodillos es un extra «por prótesis».
const UNIDAD_DECLARADA = { 'removible/placa_base_rodillos': 'protesis',
    // R-88 · R-91 (ejemplo): los servicios sobre un trabajo existente se cobran por cantidad.
    'oclusal/reparacion_guarda': 'cantidad', 'ortodoncia/reparacion_aparato': 'cantidad' };
// DP4 · R-68 · §7.3 (ejemplo): solo el «Material de provisional (incluido)» de Vértice sobre el puente genérico se lee
// como forma (a). Cualquier otro material «incluido» en un concepto que pide material es un material ficticio en $0 y se
// bloquea (R-45, V-141).
const MATERIAL_PROVISIONAL_VERTICE = 'material_provisional';

function tipoSpecDe(v) {
    if (v.tipo_trabajo === 'fija' && IMPLANTES.has(v.codigo)) return 'implantes';
    if (v.categoria === 'extra' && (SERVICIOS_DIGITALES.has(v.codigo) || SERVICIOS_SOBRE_TRABAJO.has(v.codigo))) return 'servicios';
    return TIPO_SPEC[v.tipo_trabajo];
}
// R-60 · §5.5: clase del concepto (principal, material o extra), deducida del catálogo de Vértice (ejemplo).
function claseDe(v, tipo) {
    if (tipo === 'servicios' || tipo === 'implantes') return v.categoria === 'material' ? 'material' : 'principal';
    if (v.tipo_trabajo === 'fija') return v.categoria === 'material' ? 'material' : v.categoria === 'tratamiento' ? 'principal' : 'extra';
    if (v.tipo_trabajo === 'removible' || v.tipo_trabajo === 'oclusal') return v.categoria === 'material' ? 'principal' : 'extra';
    return EXTRAS_ORTODONCIA.has(v.codigo) ? 'extra' : 'principal';
}
// R-91: unidad de cobro de la lista cerrada, deducida del catálogo de Vértice y de su LEEME (ejemplo).
function unidadDe(v) {
    const declarada = UNIDAD_DECLARADA[`${v.tipo_trabajo}/${v.codigo}`];
    if (declarada) return declarada;
    if (v.precio === 0 && /incluid/i.test(v.nombre)) return 'incluido';
    // R-93: conectores y retenedores del esquelético, ganchos incluibles y dientes de stock son «incluido» (LEEME: $0).
    if (v.tipo_trabajo === 'removible' && ['conector', 'gancho', 'repuesto'].includes(v.categoria) && v.precio === 0) return 'incluido';
    if (v.tipo_trabajo === 'removible' && v.categoria === 'material') return 'protesis'; // total y sobredentadura (DP8)
    if (v.tipo_trabajo === 'removible' && v.categoria === 'gancho') return 'gancho';
    if (v.tipo_trabajo === 'removible' && v.categoria === 'repuesto') return 'pieza';
    if (v.tipo_trabajo === 'fija' && ['puente', 'maryland'].includes(v.codigo)) return 'unidad_puente';
    if (v.tipo_trabajo === 'fija' && ['tratamiento', 'material'].includes(v.categoria)) return 'pieza';
    if (v.tipo_trabajo === 'oclusal' && v.categoria === 'material') return 'aparato';
    if (v.tipo_trabajo === 'ortodoncia') return /\(por pieza\)/i.test(v.nombre) ? 'pieza' : 'aparato';
    if (/\(por arcada\)/i.test(v.nombre)) return 'arcada';
    if (/\(por (pieza|unidad)\)/i.test(v.nombre)) return 'pieza';
    return 'cantidad';
}
// R-45 · §5.5 `material_mode`: provisionales, pilares, encerado e híbridas incluyen su material (catálogo de Vértice).
function materialModeDe(v, tipo, clase) {
    if (!['fija', 'implantes'].includes(tipo) || clase !== 'principal') return 'no_aplica';
    if (/incluye material/i.test(v.nombre) || v.codigo === 'encerado_diagnostico' || v.categoria !== 'tratamiento') return 'incluye_material';
    return 'pide_material';
}
// §5.5 `restoration_kind` (C8, DP4): el puente genérico sirve para las dos; aquí, sin material provisional, es definitiva.
function modalidadDe(v, mm) {
    if (mm === 'no_aplica' || NO_FABRICA_PIEZA.has(v.codigo)) return 'no_aplica';
    if (/^provisional/.test(v.codigo)) return 'provisional';
    if (v.codigo === 'puente') return 'ambas';
    return 'definitiva';
}

// DP23 · R-75 (ejemplo): tabla tipo × variante de Vértice en la estructura de la SPEC (cortes y celdas). La celda activa
// guarda como clave de precio el código de Vértice de esa celda (R-100); null = celda inactiva.
const TABLAS_REMOVIBLE = {
    pa: { nombre: 'Parcial acrílica · termocurable', cortes: [3, 7], separaExtension: true,
        celdas: { U: ['pa_uni_1_3', null, null], B: ['pa_bi_hasta_3', 'pa_bi_4_7', 'pa_bi_8_mas'] } },
    es: { nombre: 'Esquelético · Cr-Co', cortes: [3, 7], separaExtension: true,
        celdas: { U: ['es_uni_1_3', null, null], B: ['es_bi_hasta_3', 'es_bi_4_7', 'es_bi_8_mas'] } },
    es_peek: { nombre: 'Esquelético · PEEK', cortes: [], separaExtension: true, celdas: { U: [null], B: ['es_peek'] } },
    fx: { nombre: 'Flexible · sin metal', cortes: [3, 7], separaExtension: true,
        celdas: { U: ['fx_uni_1_3', null, null], B: ['fx_bi_hasta_3', 'fx_bi_4_7', 'fx_bi_8_mas'] } },
    fxc: { nombre: 'Flexible · con estructura Cr-Co', cortes: [3], separaExtension: true,
        celdas: { U: [null, null], B: ['fxc_bi_hasta_3', 'fxc_bi_4_mas'] } },
    prov: { nombre: 'Provisional · autocurable', cortes: [3], separaExtension: false, celdas: { '-': ['prov_1_3', 'prov_4_mas'] } },
};
const SIN_TAMANO = { total_termo: 'Total · termocurable', total_alto_impacto: 'Total · alto impacto', total_flexible: 'Total · flexible',
    total_provisional: 'Total · inmediata', sobredentadura_retencion: 'Sobredentadura · con sistema de retención' };
function varianteDe(codigoBase) {
    if (codigoBase === 'es_peek') return { clave: 'es_peek', ...TABLAS_REMOVIBLE.es_peek };
    const pref = codigoBase.startsWith('fxc_') ? 'fxc' : codigoBase.startsWith('fx_') ? 'fx' : codigoBase.startsWith('pa_') ? 'pa'
        : codigoBase.startsWith('es_') ? 'es' : codigoBase.startsWith('prov_') ? 'prov' : null;
    if (!pref) throw new Bloqueo('VARIANTE_DESCONOCIDA', `La base ${codigoBase} no pertenece a ninguna tabla configurada`);
    return { clave: pref, ...TABLAS_REMOVIBLE[pref] };
}
const rangoDe = (cortes, n) => { let i = 0; while (i < cortes.length && n > cortes[i]) i++; return i; };
const etiquetaRango = (cortes, i) => {
    const desde = i === 0 ? 1 : cortes[i - 1] + 1;
    return i === cortes.length ? `${desde} o más` : `${desde} a ${cortes[i]}`;
};

function concepto(def) {
    return { materialMode: 'no_aplica', modalidad: 'no_aplica', papel: 'unidad', precios: new Map(), sinCargo: new Set(),
        activo: true, origen_vertice: [], ...def };
}

export function construirConfiguracion(cambios = {}, lab = LAB) {
    const catalogo = new Map(), desdeVertice = new Map(), pruebas = new Set(), noConceptos = new Set();
    const alta = (c) => { catalogo.set(c.key, c); return c; };
    for (const v of lab.catalogo) {
        const vkey = `${v.tipo_trabajo}/${v.codigo}`;
        // R-94 · R-139 · DP27: las pruebas no admiten precio; el catálogo lo rechaza.
        if (v.categoria === 'prueba') {
            if (v.precio != null) throw new Bloqueo('PRUEBA_CON_PRECIO', `La prueba ${vkey} trae precio: las pruebas no se cobran (DP27)`);
            pruebas.add(vkey); continue;
        }
        if (NO_SON_CONCEPTOS.has(v.categoria)) { noConceptos.add(vkey); continue; }
        const tipo = tipoSpecDe(v), clase = claseDe(v, tipo);
        // R-75 · R-100: la base con tamaño es un concepto principal por variante; cada celda es una clave de precio.
        if (v.tipo_trabajo === 'removible' && v.categoria === 'material' && !SIN_TAMANO[v.codigo]) {
            const t = varianteDe(v.codigo);
            const key = `removible/${t.clave}`;
            const c = catalogo.get(key) ?? alta(concepto({ key, tipo: 'removible', codigo: t.clave, nombre: t.nombre, clase: 'principal',
                unidad: 'celda', tabla: t, papel: 'diente_repuesto' }));
            c.precios.set(v.codigo, v.precio == null ? null : aCentavos(v.precio)); c.origen_vertice.push(vkey);
            desdeVertice.set(vkey, { key, priceKey: v.codigo });
            continue;
        }
        const unidad = unidadDe(v);
        // R-93: un concepto «incluido» no tiene precio; la lista rechaza uno.
        if (unidad === 'incluido' && v.precio != null && v.precio !== 0) throw new Bloqueo('INCLUIDO_CON_PRECIO', `${vkey} es «incluido» y trae precio`);
        const key = `${tipo}/${v.codigo}`;
        const precio = unidad === 'incluido' || v.precio == null ? null : aCentavos(v.precio);
        const previo = catalogo.get(key);
        if (previo) { // LEEME regla 1: Vértice repite algunos servicios en varios tipos; en la SPEC es un concepto de Servicios (R-60).
            if (previo.precios.get('unico') !== precio) throw new Bloqueo('SERVICIO_CON_DOS_PRECIOS', `${key} tiene dos precios en Vértice`);
            previo.origen_vertice.push(vkey); desdeVertice.set(vkey, { key, priceKey: 'unico' });
            continue;
        }
        const mm = materialModeDe(v, tipo, clase);
        alta(concepto({ key, tipo, codigo: v.codigo, nombre: v.nombre, clase, unidad, materialMode: mm, modalidad: modalidadDe(v, mm),
            papel: PAPEL_COMPONENTE.has(v.codigo) ? 'anclaje_componente' : 'unidad',
            precios: unidad === 'incluido' ? new Map() : new Map([['unico', precio]]), origen_vertice: [vkey] }));
        desdeVertice.set(vkey, { key, priceKey: 'unico' });
    }
    // §7.4 · C9 (ejemplo): Vértice da de alta en Implantes los materiales de fija que usa sobre implante, con el mismo precio
    // de lista. La línea de una corona sobre implante toma su material del tipo Implantes, no de Fija (§5.7).
    for (const m of [...catalogo.values()].filter((x) => x.tipo === 'fija' && x.clase === 'material' && x.unidad === 'pieza')) {
        alta({ ...m, key: `implantes/${m.codigo}`, tipo: 'implantes', precios: new Map(m.precios), sinCargo: new Set(),
            origen_vertice: [...m.origen_vertice], alta_en_implantes: true });
    }
    // DP4 forma (a) · R-68 · §7.3 (ejemplo): «Puente provisional (incluye material)» a 450 por unidad, para CASO-003 y CASO-028.
    alta(concepto({ key: 'fija/puente_provisional', tipo: 'fija', codigo: 'puente_provisional', nombre: 'Puente provisional (incluye material)',
        clase: 'principal', unidad: 'unidad_puente', materialMode: 'incluye_material', modalidad: 'provisional',
        precios: new Map([['unico', aCentavos('450')]]), ejemplo: true, equivale_en_vertice: 'puente' }));
    // R-96 · C3 (ejemplo; evidencia: contexto/casos.json → segmentos_como_regla): regla con alcance en las clases de la SPEC.
    // Las híbridas, que Vértice no rebaja y que en la SPEC son implantes/principal, van como excepción a precio de lista (R-97).
    const excepcionesHibridas = () => new Map([['implantes/hibrida_pmma#unico', aCentavos('19500')], ['implantes/hibrida_zirconia#unico', aCentavos('34000')]]);
    // R-88 · R-97 (ejemplo): la lista de Convenio rebaja la reparación de aparato (400 → 360). En la SPEC es un concepto de
    // Servicios, fuera del alcance de la regla: la rebaja entra como excepción explícita del segmento.
    const excepcionesConvenio = () => new Map([...excepcionesHibridas(), ['servicios/reparacion_aparato#unico', aCentavos('360')]]);
    const segmentos = new Map([
        ['Convenio clínicas', { nombre: 'Convenio clínicas', revision: 1, activo: true, pct: aPct('10'), paso: 'decena',
            alcance: new Set(['fija/principal', 'fija/material', 'implantes/principal', 'implantes/material', 'removible/principal',
                'guardas/principal', 'ortodoncia/principal', 'ortodoncia/extra']), excepciones: excepcionesConvenio() }],
        ['Maquila laboratorios', { nombre: 'Maquila laboratorios', revision: 1, activo: true, pct: aPct('20'), paso: 'decena',
            alcance: new Set(['fija/principal', 'fija/material', 'implantes/principal', 'implantes/material']), excepciones: excepcionesHibridas() }],
    ]);
    const doctores = new Map(lab.doctores.map((d) => [d.id, { id: d.id, nombre: d.nombre, segmento: d.segmento,
        descuentoPct: aPct(d.descuento_pct ?? 0) }]));
    // R-107 · DP3 (ejemplo): Vértice no usa descuento del dentista (32 de 32 en 0 %): el laboratorio lo deja desactivado.
    const descuentoDentista = { activo: false, aplicaSobrePrecioEspecial: null };
    // R-82 · DP12 (ejemplo): Vértice no declara arcadas por guarda; se configuran las dos para sus 8 conceptos.
    const guardasArcadas = new Map(lab.catalogo.filter((c) => c.tipo_trabajo === 'oclusal' && c.categoria === 'material')
        .map((c) => [c.codigo, ['superior', 'inferior']]));
    const cfg = { catalogo, desdeVertice, pruebas, noConceptos, segmentos, doctores, descuentoDentista, guardasArcadas,
        puenteProvisional: 'fija/puente_provisional',
        especiales: new Map(), // R-98: cliente → Map(«clave#price_key» → centavos). Vértice no tiene listas especiales.
        motivosRepeticion: null, // R-111 · DP13: trato de cobro por motivo; Vértice no lo trae.
        elementos: new Set(lab.elementos_enviados.map((e) => e.codigo)) };
    return Object.assign(cfg, cambios);
}
// Cambia el precio de lista de un concepto (sondas).
function fijarPrecio(cfg, key, valor, pk = 'unico') { cfg.catalogo.get(key).precios.set(pk, valor === null ? null : aCentavos(valor)); }

// ------------------------------------------------------------------ precio de una línea (R-95 a R-103)
function resolverPrecio(ctx, c, pk = 'unico') {
    if (c.unidad === 'incluido') return { estado: 'incluido' };
    const id = `${c.key}#${pk}`;
    if (!c.activo) { // R-59: al recotizar, la línea de un concepto desactivado conserva su precio anterior.
        const previo = ctx.opciones.preciosPrevios?.get(id);
        if (previo) return { estado: 'precio', centavos: previo.centavos, origen: previo.origen, ref: { ...previo.ref, nota: 'concepto desactivado: conserva el precio de la cotización anterior (R-59)' } };
        throw new Bloqueo('CONCEPTO_DESACTIVADO', `${c.nombre} está desactivado: no se puede agregar a una línea nueva (R-61, V-075)`);
    }
    const esp = ctx.especiales?.get(id) ?? (pk === 'unico' ? ctx.especiales?.get(c.key) : undefined);
    if (esp != null) return { estado: 'precio', centavos: esp, origen: 'especial', ref: { cliente: ctx.doctor.id } }; // R-98
    const lista = c.precios.get(pk) ?? null;
    const seg = ctx.segmento;
    if (seg && seg.activo) { // R-101: inactivo no aplica
        const exc = seg.excepciones.get(id) ?? (pk === 'unico' ? seg.excepciones.get(c.key) : undefined);
        if (exc != null) return { estado: 'precio', centavos: exc, origen: 'segmento (excepción)', ref: { segmento: seg.nombre, revision: seg.revision } }; // R-97
        if (seg.alcance.has(`${c.tipo}/${c.clase}`) && lista != null && lista > 0n) { // R-96: alcance por (tipo, clase)
            return { estado: 'precio', centavos: precioPorRegla(lista, seg.pct, seg.paso), origen: 'segmento (regla)',
                ref: { segmento: seg.nombre, revision: seg.revision, alcance: `${c.tipo}/${c.clase}`, pct: `-${fmtPct(seg.pct)} %`, paso: seg.paso, lista: fmt(lista) } };
        }
    }
    if (lista == null) return { estado: 'sin_precio', motivo: pk === 'unico' ? 'el concepto no tiene precio en la lista (R-102)' : `no hay precio para la clave ${pk} (R-100, V-092)` };
    if (lista === 0n) return c.sinCargo.has(pk) ? { estado: 'sin_cargo', centavos: 0n, origen: 'lista (sin cargo declarado)', ref: {} }
        : { estado: 'sin_precio', motivo: 'precio 0 no declarado «sin cargo» (R-103, C2)' };
    return { estado: 'precio', centavos: lista, origen: 'lista', ref: {} };
}

// ------------------------------------------------------------------ trabajos y líneas de trabajo (R-29, §5.7)
function conceptoDe(ctx, tipoVertice, codigo) {
    const ref = ctx.cfg.desdeVertice.get(`${tipoVertice}/${codigo}`);
    const c = ref && ctx.cfg.catalogo.get(ref.key);
    if (!c) {
        const otro = [...ctx.cfg.catalogo.values()].find((x) => x.codigo === codigo);
        throw new Bloqueo('CONCEPTO_INEXISTENTE', `Concepto inexistente en el catálogo de ${tipoVertice}: ${codigo}${otro ? ` (está en ${otro.tipo})` : ''} (R-61, C9)`, { enOtroTipo: !!otro });
    }
    return { c, priceKey: ref.priceKey };
}
// R-45 · §5.7: el material es un concepto de clase material, activo y del mismo tipo que la línea (C9).
function materialDe(ctx, tipo, codigo, donde) {
    if (!codigo) throw new Bloqueo('FALTA_MATERIAL', `${donde}: el concepto pide material y no lo trae (R-45, V-141)`);
    const m = ctx.cfg.catalogo.get(`${tipo}/${codigo}`);
    if (!m || m.clase !== 'material') {
        const otro = [...ctx.cfg.catalogo.values()].find((x) => x.codigo === codigo && x.clase === 'material');
        throw new Bloqueo('CONCEPTO_INEXISTENTE', `${donde}: ${codigo} no es un material del tipo ${tipo} (C9, §5.7)`, { enOtroTipo: !!otro });
    }
    if (m.unidad === 'incluido') throw new Bloqueo('FALTA_MATERIAL', `${donde}: «${m.nombre}» no es un material con precio; el concepto pide uno (R-45: no hay materiales ficticios en $0)`);
    return m;
}
function trabajo(ctx, clave, def) {
    let w = ctx.porClave.get(clave);
    if (!w) {
        w = { n: ctx.trabajos.length + 1, clave, keyBase: def.keyBase ?? clave, tipo: def.tipo, etiqueta: def.etiqueta, modalidad: def.modalidad ?? null,
            arcada: def.arcada ?? null, lineas: [], avisos: [], deduccion: [] };
        ctx.trabajos.push(w); ctx.porClave.set(clave, w);
    }
    return w;
}
// R-29 · §5.7: la línea 1 es la principal (su concepto es el del trabajo, de clase principal); las demás son extras del
// mismo tipo. El material va en la línea: obligatorio con «pide material», prohibido con «incluye material» (V-141, V-142).
function linea(ctx, w, def) {
    const c = def.concepto, n = w.lineas.length + 1;
    if (c.tipo !== w.tipo) throw new Bloqueo('CONCEPTO_INEXISTENTE', `${c.nombre} es de ${c.tipo} y el trabajo es de ${w.tipo} (C9, V-073)`, { enOtroTipo: true });
    if (n === 1 && c.clase !== 'principal') throw new Bloqueo('LINEA_PRINCIPAL', `La línea 1 del trabajo ${w.n} es «${c.nombre}», de clase ${c.clase}: la línea 1 es el concepto principal (R-29)`);
    if (n > 1 && c.clase !== 'extra') throw new Bloqueo('LINEA_EXTRA', `«${c.nombre}» es de clase ${c.clase}: solo puede ser la línea 1 de su propio trabajo (R-29)`);
    if (c.materialMode === 'pide_material' && !def.material) throw new Bloqueo('FALTA_MATERIAL', `«${c.nombre}» pide material (R-45, V-141)`);
    if (def.material && c.materialMode !== 'pide_material') throw new Bloqueo('MATERIAL_INCLUIDO', `«${c.nombre}» ya incluye su material (R-45, V-142)`);
    const l = { line_key: def.line_key ?? `${w.keyBase}#${n}`, line_no: n, concepto: c, priceKey: def.priceKey ?? 'unico', material: def.material ?? null,
        modalidad: def.modalidad ?? (c.modalidad === 'no_aplica' ? null : c.modalidad), dientes: def.dientes ?? [], papeles: def.papeles ?? null,
        arcada: def.arcada ?? null, cantidad: def.cantidad ?? null, celda: def.celda ?? null, sinCelda: def.sinCelda ?? null,
        nombreCelda: def.nombreCelda ?? null, incluido: [], forma: def.forma ?? null, material_omitido: def.material_omitido ?? null };
    w.lineas.push(l);
    return l;
}
// Una línea extra por concepto dentro del trabajo (R-29).
function lineaExtra(ctx, w, c, def = {}) {
    return w.lineas.find((l) => l.concepto.key === c.key && l.line_no > 1) ?? linea(ctx, w, { concepto: c, line_key: `${w.keyBase}:${c.codigo}`, ...def });
}
// R-93: «incluido» se anota en la línea que lo incluye, sin importe. En una total no hay cantidad (R-65, R-74).
function anotar(l, a) {
    let x = l.incluido.find((y) => y.codigo === a.codigo);
    if (!x) { x = { codigo: a.codigo, concepto: a.concepto, cantidad: a.cantidad === null ? null : 0, dientes: [], incluido_en: a.incluido_en, ...(a.nota ? { nota: a.nota } : {}) }; l.incluido.push(x); }
    if (x.cantidad !== null && a.cantidad !== null) x.cantidad += a.cantidad;
    x.dientes.push(...(a.dientes ?? []));
}
// R-46 · V-111: un diente no está en dos líneas definitivas que fabriquen su pieza, ni en dos provisionales, en toda la orden.
// Un concepto con `restoration_kind` = no_aplica (modalidad null; p. ej. el encerado) no fabrica la pieza: no cuenta.
function registrarPieza(ctx, diente, modalidad, c) {
    if (c.papel === 'anclaje_componente' || !modalidad) return;
    const k = `${diente}:${modalidad}`;
    if (ctx.piezas.has(k)) throw new Bloqueo('PIEZA_DUPLICADA', `El diente ${diente} ya tiene una pieza ${modalidad} en «${ctx.piezas.get(k)}» (R-46, V-111)`);
    ctx.piezas.set(k, c.nombre);
}
function faltante(ctx, dato, regla, detalle) { ctx.datosFaltantes.push({ dato, regla, detalle }); }

// Un extra o un servicio capturado en `servicios_extra` de Vértice. Un concepto principal (servicio digital, DP29) es su
// propio trabajo (R-29, R-88); un extra va en un trabajo de su tipo que ya tenga su principal.
function agregarExtraOServicio(ctx, tipoVertice, s) {
    const { c } = conceptoDe(ctx, tipoVertice, s.codigo);
    if (c.clase === 'principal') {
        const w = trabajo(ctx, `${c.tipo}:${c.codigo}#${ctx.trabajos.length + 1}`, { tipo: c.tipo, etiqueta: c.nombre });
        linea(ctx, w, { concepto: c, cantidad: s.cantidad });
        return;
    }
    const destinos = ctx.trabajos.filter((w) => w.tipo === c.tipo);
    if (!destinos.length) throw new Bloqueo('TRABAJO_SIN_PRINCIPAL', `«${c.nombre}» es un extra y la orden no tiene un trabajo de ${c.tipo} (R-29, V-072)`);
    if (c.unidad === 'protesis') { // R-76 · R-71: extra «por prótesis»: uno en cada prótesis (cada una es un trabajo)
        if (s.cantidad !== destinos.length) throw new Bloqueo('CANTIDAD_INVALIDA', `«${c.nombre}» se cobra por prótesis: ${s.cantidad} para ${destinos.length} prótesis (R-76, V-163)`);
        for (const w of destinos) lineaExtra(ctx, w, c, { cantidad: 1 });
        return;
    }
    const w = destinos[0];
    if (destinos.length > 1) w.avisos.push(`«${c.nombre}» se liga al trabajo ${w.n} (${w.etiqueta}); el caso no dice a cuál (R-29, aviso)`);
    const l = lineaExtra(ctx, w, c);
    l.cantidad = (l.cantidad ?? 0) + s.cantidad;
}

// ------------------------------------------------------------------ Fija e Implantes (R-66, R-67, R-68, R-69)
function armarFija(caso, ctx) {
    const t = caso.trabajo;
    const ausentes = new Set((t.dientes ?? []).filter((d) => d.ausente).map((d) => d.diente));
    for (const p of t.puentes ?? []) armarPuente(ctx, p, ausentes); // R-29: cada puente es un trabajo
    for (const d of t.dientes ?? []) {
        const trs = d.tratamientos ?? [];
        if (d.ausente) {
            // R-40 · R-94 · DP24: el estado nunca cobra. Ausente + unidad (corona, etc.) es imposible: se bloquea (V-104).
            if (trs.length) throw new Bloqueo('ESTADO_IMPOSIBLE', `Diente ${d.diente} ausente con ${trs.map((x) => x.codigo).join(', ')}: un diente ausente no lleva unidad (R-94, V-104)`);
            continue;
        }
        if (!trs.length) continue;
        const cs = trs.map((tr) => conceptoDe(ctx, 'fija', tr.codigo).c);
        const piden = cs.filter((c) => c.materialMode === 'pide_material');
        if (piden.length > 1) throw new Bloqueo('MATERIAL_POR_LINEA', `Diente ${d.diente}: dos conceptos piden material y el caso trae uno (C8, R-45)`);
        let wPrincipal = null; const extras = [];
        for (const c of cs) {
            if (c.clase !== 'principal') { extras.push(c); continue; }
            if (c.tipo === 'implantes' && !ctx.implanteDeducido.has(d.diente)) {
                ctx.implanteDeducido.add(d.diente);
                faltante(ctx, 'estado Implante del diente', 'R-40 · R-69 · V-146', `Diente ${d.diente}: «${c.nombre}» va en un diente con estado Implante; el caso no trae el estado (RL-73) y la calculadora lo toma del concepto`);
            }
            const mat = c.materialMode === 'pide_material' ? materialDe(ctx, c.tipo, d.material?.codigo, `Diente ${d.diente}`) : null;
            // §5.5 `restoration_kind`: no_aplica (p. ej. el encerado) no es definitiva ni provisional: modalidad null.
            const modalidad = c.modalidad === 'ambas' ? 'definitiva' : c.modalidad === 'no_aplica' ? null : c.modalidad;
            registrarPieza(ctx, d.diente, modalidad, c);
            // R-29: un trabajo por concepto principal, material y modalidad (avanzan aparte: C8, DP14).
            const clave = `${c.tipo}:${c.codigo}:${mat?.codigo ?? 'incluido'}:${modalidad ?? 'no_aplica'}`;
            // R-29 · §5.7: la clave de la línea no depende del material: si el material cambia, la línea es la misma y su
            // descuento se quita «porque cambió el material» (R-235), no porque la línea desaparezca.
            let keyBase = ctx.porClave.get(clave)?.keyBase;
            if (!keyBase) {
                const raiz = `${c.tipo}:${c.codigo}:${modalidad ?? 'no_aplica'}`;
                const k = (ctx.raices.get(raiz) ?? 0) + 1; ctx.raices.set(raiz, k);
                keyBase = k > 1 ? `${raiz}~${k}` : raiz;
            }
            const w = trabajo(ctx, clave, { tipo: c.tipo, modalidad, keyBase,
                etiqueta: `${c.tipo === 'implantes' ? 'Implantes' : 'Fija'}${modalidad ? ` ${modalidad}` : ''} · ${c.nombre}${mat ? ` + ${mat.nombre}` : ''}` });
            const l = w.lineas[0] ?? linea(ctx, w, { concepto: c, material: mat, modalidad });
            l.dientes.push(d.diente);
            if (c.materialMode === 'incluye_material' && d.material?.codigo) {
                // R-45: el concepto incluye su material. Si otro concepto del diente pide material, el material del caso es
                // de esa otra línea (C8) y aquí no se anota nada. El «incluido» de Vértice se muestra «incluido» (R-93);
                // un material con precio en una línea que lo incluye se bloquea, no se ignora (V-142).
                const m = ctx.cfg.catalogo.get(`fija/${d.material.codigo}`);
                if (m && m.unidad === 'incluido') {
                    anotar(l, { codigo: m.codigo, concepto: m.nombre, cantidad: 1, dientes: [d.diente], incluido_en: c.nombre,
                        nota: 'material incluido en el concepto (R-45, R-93)' });
                } else if (!piden.length) {
                    throw new Bloqueo('MATERIAL_INCLUIDO', `Diente ${d.diente}: «${c.nombre}» ya incluye su material; «${m?.nombre ?? d.material.codigo}» no va aparte (R-45, V-142)`);
                }
            }
            wPrincipal ??= w;
        }
        for (const c of extras) {
            if (!wPrincipal) throw new Bloqueo('TRABAJO_SIN_PRINCIPAL', `Diente ${d.diente}: «${c.nombre}» es un extra sin concepto principal (R-29)`);
            lineaExtra(ctx, wPrincipal, c).dientes.push(d.diente);
        }
    }
    for (const s of t.servicios_extra ?? []) agregarExtraOServicio(ctx, 'fija', s);
}

function armarPuente(ctx, p, ausentes) {
    const dientes = p.dientes;
    if (dientes.length < 2) throw new Bloqueo('PUENTE_INVALIDO', 'Un puente necesita al menos 2 dientes (R-67, V-120)');
    if (new Set(dientes.map(arcadaDe)).size > 1) throw new Bloqueo('PUENTE_DOS_ARCADAS', `Puente ${dientes.join('-')} con dientes de dos arcadas (R-67, V-122)`);
    const enBoca = [...dientes].sort((a, b) => ordenBoca(a) - ordenBoca(b));
    const papel = (x) => (ausentes.has(x) ? 'pontico' : 'pilar_puente');
    const pilares = enBoca.filter((x) => papel(x) === 'pilar_puente'), ponticos = enBoca.filter((x) => papel(x) === 'pontico');
    const etiqueta = enBoca.join('-');
    if (!pilares.length) throw new Bloqueo('PUENTE_SIN_PILAR', `Puente ${etiqueta} sin pilar (R-67, V-121)`);
    const avisos = [];
    if (!ponticos.length) avisos.push(`Puente ${etiqueta}: ningún póntico; ¿coronas ferulizadas o falta marcar un ausente? (R-67, V-125, aviso)`);
    if (papel(enBoca[0]) === 'pontico' || papel(enBoca.at(-1)) === 'pontico') avisos.push(`Puente ${etiqueta}: póntico en extremo (extensión) (R-67, V-124, aviso)`);
    for (let i = 1; i < enBoca.length; i++) if (ordenBoca(enBoca[i]) - ordenBoca(enBoca[i - 1]) !== 1) { avisos.push(`Puente ${etiqueta}: dientes no seguidos (R-67, V-123, aviso)`); break; }
    let { c } = conceptoDe(ctx, 'fija', 'puente');
    let mat = null, forma = null, omitido = null;
    const mCaso = p.material?.codigo;
    if (!mCaso && c.materialMode === 'pide_material') throw new Bloqueo('FALTA_MATERIAL', `Puente ${etiqueta} sin material (R-45, V-126)`);
    const mv = mCaso ? ctx.cfg.catalogo.get(`fija/${mCaso}`) : null;
    if (mv && mv.unidad === 'incluido' && c.materialMode === 'pide_material' && mv.codigo === MATERIAL_PROVISIONAL_VERTICE) {
        // DP4 · R-68 · §7.3 (ejemplo): Vértice capturó el puente provisional con el puente genérico más «Material de
        // provisional (incluido)» en $0. En la SPEC es la forma (a): un concepto de puente provisional que incluye su
        // material. No hay línea de material en $0 (R-45, R-90).
        c = ctx.cfg.catalogo.get(ctx.cfg.puenteProvisional);
        if (!c) throw new Bloqueo('CONFIGURACION_PENDIENTE', 'No hay concepto de puente provisional con su material incluido (DP4)');
        forma = 'a'; omitido = { codigo: mv.codigo, concepto: mv.nombre, cantidad: enBoca.length };
    } else if (c.materialMode === 'pide_material') mat = materialDe(ctx, c.tipo, mCaso, `Puente ${etiqueta}`);
    const modalidad = c.modalidad === 'ambas' ? 'definitiva' : c.modalidad;
    for (const x of enBoca) registrarPieza(ctx, x, modalidad, c);
    const w = trabajo(ctx, `puente:${etiqueta}`, { tipo: c.tipo, modalidad, etiqueta: `Puente ${etiqueta}${forma ? ' provisional (forma a)' : ''}` });
    w.avisos.push(...avisos);
    linea(ctx, w, { line_key: `puente:${etiqueta}#1`, concepto: c, material: mat, modalidad, dientes: enBoca,
        papeles: Object.fromEntries(enBoca.map((x) => [x, papel(x)])), forma, material_omitido: omitido });
}

// ------------------------------------------------------------------ Removible (R-71 a R-79)
function deducirRemovible(dientes, ganchos, disenoBilateral = {}) {
    const porArcada = {};
    for (const d of dientes) (porArcada[arcadaDe(d)] ??= { reponer: [], ganchos: [] }).reponer.push(d);
    for (const g of ganchos) (porArcada[arcadaDe(g)] ??= { reponer: [], ganchos: [] }).ganchos.push(g);
    const out = {};
    for (const [arc, v] of Object.entries(porArcada)) {
        const lados = new Set([...v.reponer, ...v.ganchos].map(ladoDe));
        const extension = lados.size === 2 || disenoBilateral[arc] ? 'B' : 'U';
        const marcadas = new Set(v.reponer.map((d) => `${ladoDe(d)}:${posicion(d)}`));
        let todas = true;
        for (const lado of ['derecho', 'izquierdo']) for (let p = 1; p <= 7; p++) if (!marcadas.has(`${lado}:${p}`)) todas = false;
        out[arc] = { reponer: v.reponer, ganchos: v.ganchos, extension, por_diseno_bilateral: !!disenoBilateral[arc] && lados.size < 2,
            piezas: v.reponer.length, terceros_molares: v.reponer.filter((d) => posicion(d) === 8),
            sugiere_total: todas && v.ganchos.length === 0 }; // R-74: un gancho (en el tercer molar) impide sugerir «total»
    }
    return out;
}

function armarRemovible(caso, ctx) {
    const t = caso.trabajo;
    const capt = ARCADA_CAPTURADA[t.arcada];
    if (!capt) throw new Bloqueo('ARCADA_INVALIDA', `Arcada no válida: ${t.arcada}`);
    const arcadas = capt === 'ambas' ? ['superior', 'inferior'] : [capt];
    const bases = { [arcadas[0]]: t.material_base?.codigo ?? null };
    if (capt === 'ambas') bases.inferior = t.material_base_inferior?.codigo ?? null; // R-71: «ambas» = dos prótesis; no se copia la superior
    const dientes = (t.dientes_a_reponer ?? []).map((x) => x.diente);
    const ganchos = (t.ganchos ?? []).map((x) => x.diente);
    const ded = deducirRemovible(dientes, ganchos, ctx.opciones.disenoBilateral);
    for (const a of Object.keys(ded)) if (!arcadas.includes(a)) {
        // R-71 · V-154 · §5.7 (work_line_teeth: dientes de la arcada de la línea): una parcial guarda sus dientes y sus
        // ganchos, y el servidor no guarda una prótesis con dientes de otra arcada. Una total no guarda dientes (R-74):
        // ahí la deducción solo avisa (R-73, sonda S-17).
        const parciales = arcadas.filter((x) => bases[x] && !SIN_TAMANO[bases[x]]);
        if (parciales.length) throw new Bloqueo('DIENTE_DE_OTRA_ARCADA', `Prótesis ${parciales.join(' y ')} con dientes o ganchos de la arcada ${a} (${[...ded[a].reponer, ...ded[a].ganchos].join(', ')}): ¿son dos prótesis? Use «Ambas» (R-71, V-154)`);
        ctx.avisos.push(`Hay dientes o ganchos de la arcada ${a} y la prótesis capturada es ${capt}: se proponen dos prótesis o corregir la arcada (R-71, R-73, aviso)`);
    }
    if (ganchos.length && arcadas.some((a) => bases[a] && SIN_TAMANO[bases[a]])) ctx.avisos.push(`Una ${SIN_TAMANO[bases[arcadas[0]]] ?? 'total'} no lleva ganchos (${ganchos.join(', ')}): ¿es una parcial? (H-28, V-157, aviso)`);
    const P = {};
    for (const a of arcadas) {
        const codigoBase = bases[a];
        if (!codigoBase) throw new Bloqueo('FALTA_BASE', `Prótesis ${a} sin tipo ni variante de base: «ambas» son dos prótesis y cada una lleva sus datos (R-71, V-151)`);
        const { c } = conceptoDe(ctx, 'removible', codigoBase);
        const w = trabajo(ctx, `removible:${a}`, { tipo: 'removible', arcada: a, etiqueta: `Prótesis ${a}` }); // R-71: una prótesis por arcada
        const d = ded[a];
        const registro = { arcada: a, variante: c.nombre, base_capturada: codigoBase };
        let l;
        if (c.unidad === 'protesis') { // DP8 · R-74: total y sobredentadura van por arcada, sin tamaño
            registro.tamano = 'sin tamaño (por arcada)';
            if (d?.ganchos.length) w.avisos.push(`${c.nombre} ${a} con ganchos: ¿es una parcial? (R-74, V-157, aviso)`);
            if (d && !d.sugiere_total) w.avisos.push(`${c.nombre} ${a}: no están marcadas las posiciones 1 a 7 de ambos lados; ¿quedan dientes? (R-74, V-157, aviso)`);
            l = linea(ctx, w, { line_key: `removible:${a}#1`, concepto: c, arcada: a });
            registro.coherente = true;
        } else {
            const v = c.tabla;
            if (!d || d.piezas === 0) {
                l = linea(ctx, w, { line_key: `removible:${a}#1`, concepto: c, arcada: a, sinCelda: 'parcial sin dientes: no se puede deducir la celda (R-73, V-153)', nombreCelda: `${c.nombre} ${a} sin dientes a reponer` });
                w.deduccion.push(registro); P[a] = { w, l, sinTamano: false }; continue;
            }
            const ext = v.separaExtension ? d.extension : '-';
            const r = rangoDe(v.cortes, d.piezas);
            const celda = v.celdas[ext]?.[r] ?? null;
            Object.assign(registro, { extension: ext === 'U' ? 'unilateral' : ext === 'B' ? 'bilateral' : 'sin extensión',
                por_diseno_bilateral: d.por_diseno_bilateral, piezas: d.piezas, rango: etiquetaRango(v.cortes, r), celda });
            if (d.sugiere_total) w.avisos.push(`Prótesis ${a}: están marcadas las posiciones 1 a 7 de ambos lados; se sugiere «total» (R-74, V-158, aviso)`);
            if (d.extension === 'U' && t.conector_mayor?.codigo) w.avisos.push(`Prótesis ${a}: hay conector mayor y la deducción es unilateral; ¿«diseño bilateral»? (R-79, V-160, aviso)`);
            if (d.terceros_molares.length) w.avisos.push(`Prótesis ${a}: tercer molar ${d.terceros_molares.join(', ')} marcado para reponer; cuenta como pieza (R-74, V-159, aviso)`);
            const nombreCelda = `${c.nombre} · ${registro.extension} ${registro.rango} · prótesis ${a}`;
            if (!celda) {
                l = linea(ctx, w, { line_key: `removible:${a}#1`, concepto: c, arcada: a, dientes: d.reponer, nombreCelda: `${nombreCelda} (celda inactiva)`,
                    sinCelda: 'celda inexistente o inactiva: modal de DP9; sin precio hasta que quien administra el catálogo la active (R-75, V-155)' });
                registro.celda = null; w.deduccion.push(registro); P[a] = { w, l, sinTamano: false }; continue;
            }
            if (celda !== codigoBase) w.avisos.push(`Prótesis ${a}: la celda deducida (${celda}) no coincide con la capturada (${codigoBase}); se avisa y se cotiza la deducida (R-73, C5)`);
            registro.coherente = celda === codigoBase;
            l = linea(ctx, w, { line_key: `removible:${a}#1`, concepto: c, priceKey: celda, celda, arcada: a, dientes: d.reponer, nombreCelda });
        }
        w.deduccion.push(registro); P[a] = { w, l, sinTamano: c.unidad === 'protesis' };
    }
    const destino = (diente) => P[arcadaDe(diente)] ?? P[arcadas[0]];
    for (const x of t.dientes_a_reponer ?? []) {
        const D = destino(x.diente);
        const { c } = conceptoDe(ctx, 'removible', x.material_reposicion.codigo);
        if (c.unidad === 'pieza' && D.sinTamano) throw new Bloqueo('UNIDAD_NO_ADMITIDA', `En una ${D.l.concepto.nombre} los dientes no se cobran por diente marcado (R-74, H-28): use un extra por prótesis o por cantidad`);
        if (c.unidad === 'incluido') anotar(D.l, { codigo: c.codigo, concepto: c.nombre, cantidad: D.sinTamano ? null : 1, dientes: D.sinTamano ? [] : [x.diente], incluido_en: 'la prótesis' });
        else lineaExtra(ctx, D.w, c).dientes.push(x.diente);
    }
    for (const g of t.ganchos ?? []) {
        const D = destino(g.diente);
        const { c } = conceptoDe(ctx, 'removible', g.gancho.codigo);
        if (c.unidad === 'incluido') anotar(D.l, { codigo: c.codigo, concepto: c.nombre, cantidad: 1, dientes: [g.diente], incluido_en: 'la prótesis' });
        else lineaExtra(ctx, D.w, c).dientes.push(g.diente); // R-65: cada gancho cobrable es una línea extra, unidad «gancho»
    }
    if (t.conector_mayor?.codigo) {
        const { c } = conceptoDe(ctx, 'removible', t.conector_mayor.codigo);
        const arc = ARCADA_CONECTOR[c.codigo] ?? null;
        const D = (arc && P[arc]) ?? P[arcadas[0]];
        if (arc && D.w.arcada !== arc) D.w.avisos.push(`El conector «${c.nombre}» es de la arcada ${arc} y esta prótesis es ${D.w.arcada} (R-79, V-358, aviso)`);
        if (c.unidad === 'incluido') anotar(D.l, { codigo: c.codigo, concepto: c.nombre, cantidad: 1, dientes: [], incluido_en: 'el esquelético' });
        else lineaExtra(ctx, D.w, c, { cantidad: 1 });
    }
    for (const s of t.servicios_extra ?? []) agregarExtraOServicio(ctx, 'removible', s);
}

// ------------------------------------------------------------------ Guardas (R-80 a R-85) y Ortodoncia (R-86)
function armarGuarda(caso, ctx) {
    const t = caso.trabajo;
    const capt = ARCADA_CAPTURADA[t.arcada];
    if (!capt) throw new Bloqueo('ARCADA_INVALIDA', `Arcada no válida: ${t.arcada}`);
    const arcadas = capt === 'ambas' ? ['superior', 'inferior'] : [capt]; // R-81 · DEC-CAP-111: «ambas» crea dos trabajos
    for (const a of arcadas) {
        const codigo = a === 'inferior' && capt === 'ambas' && t.material_base_inferior?.codigo ? t.material_base_inferior.codigo : t.material_base?.codigo;
        if (!codigo) throw new Bloqueo('FALTA_CONCEPTO', 'Guarda sin concepto');
        const { c } = conceptoDe(ctx, 'oclusal', codigo);
        const admite = ctx.cfg.guardasArcadas.get(c.codigo);
        if (!admite?.includes(a)) throw new Bloqueo('ARCADA_NO_ADMITIDA', `${c.codigo} no admite la arcada ${a} (R-82, V-171: se bloquea)`);
        const w = trabajo(ctx, `guardas:${a}`, { tipo: 'guardas', arcada: a, etiqueta: `Guarda ${a}` });
        linea(ctx, w, { line_key: `guardas:${a}#1`, concepto: c, arcada: a, cantidad: 1 });
    }
    for (const s of t.servicios_extra ?? []) agregarExtraOServicio(ctx, 'oclusal', s);
}

function armarOrtodoncia(caso, ctx) {
    (caso.trabajo.aparatos ?? []).forEach((a, i) => {
        const { c } = conceptoDe(ctx, 'ortodoncia', a.codigo);
        if (c.clase === 'principal') { // R-86 · R-29: cada aparato es su trabajo; su clave de línea es su posición
            const w = trabajo(ctx, `ortodoncia:aparato#${i}`, { tipo: 'ortodoncia', etiqueta: c.nombre });
            linea(ctx, w, { line_key: `ortodoncia:aparato#${i}`, concepto: c, cantidad: a.cantidad });
        } else agregarExtraOServicio(ctx, 'ortodoncia', a);
    });
}

// ------------------------------------------------------------------ líneas de precio de una línea de trabajo (R-91, R-92, §5.8)
function cantidadCapturada(c, valor) { // R-92 · C17: entero mayor que 0; no se corrige ni se recorta
    if (!Number.isInteger(valor) || valor < 1) throw new Bloqueo('CANTIDAD_INVALIDA', `Cantidad no válida para ${c.nombre}: ${valor}; se rechaza con mensaje, no se corrige (R-92, C17)`);
    return valor;
}
function cotizarLinea(ctx, w, l) {
    const c = l.concepto, out = [];
    const base = { trabajo: w.clave, trabajo_n: w.n, line_key: l.line_key, line_no: l.line_no, conceptoKey: c.key, materialKey: l.material?.key ?? null, celda: l.celda };
    const agregarPrecio = (kind, cc, pk, unidad, cantidad, dientes, extra = {}) => {
        const p = extra.sinPrecio ? { estado: 'sin_precio', motivo: extra.sinPrecio } : resolverPrecio(ctx, cc, pk);
        out.push({ ...base, kind, price_key: pk, codigo: cc.codigo, codigo_comparable: extra.comparable ?? cc.codigo, concepto: extra.nombre ?? cc.nombre,
            unidad, cantidad, dientes, ...(extra.papeles ? { papeles: extra.papeles } : {}), ...(extra.arcadas ? { arcadas: extra.arcadas } : {}),
            estado: p.estado, precio_unitario: p.centavos ?? null, origen: p.origen ?? null, ref: p.ref ?? null, motivo_sin_precio: p.motivo ?? null,
            ...(cc.alta_en_implantes ? { alta_en_implantes: true } : {}), ...(cc.ejemplo ? { ejemplo: true } : {}) });
    };
    const porDato = (que, regla, detalle) => { faltante(ctx, que, regla, `Trabajo ${w.n} (${w.etiqueta}): ${detalle}`); };
    switch (c.unidad) {
        case 'pieza': {
            let n = l.dientes.length;
            if (!n) { n = cantidadCapturada(c, l.cantidad); porDato('dientes', 'R-88 · R-92', `«${c.nombre}» se cobra por pieza y el caso trae cantidad ${n} sin dientes`); }
            agregarPrecio('concepto', c, 'unico', 'pieza', n, l.dientes);
            break;
        }
        case 'unidad_puente': {
            const nombre = l.papeles ? `${c.nombre} ${l.dientes.join('-')} (por unidad: ${Object.values(l.papeles).filter((x) => x === 'pilar_puente').length} pilar(es), ${Object.values(l.papeles).filter((x) => x === 'pontico').length} póntico(s))` : c.nombre;
            agregarPrecio('concepto', c, 'unico', 'unidad_puente', l.dientes.length, l.dientes, { nombre, papeles: l.papeles, comparable: c.equivale_en_vertice });
            break;
        }
        case 'papel_puente': { // R-100 · DP24: un precio por papel; si falta uno, «sin precio» (V-092)
            for (const [papel, nombrePapel] of [['pilar_puente', 'pilares'], ['pontico', 'pónticos']]) {
                const ds = l.dientes.filter((x) => l.papeles?.[x] === papel);
                if (ds.length) agregarPrecio('concepto', c, papel, 'papel_puente', ds.length, ds, { nombre: `${c.nombre} ${l.dientes.join('-')} · ${nombrePapel}` });
            }
            break;
        }
        case 'arcada': { // R-92: cantidad = arcadas elegidas en la línea
            let n, arcadas;
            if (l.arcada) { n = l.arcada === 'ambas' ? 2 : 1; arcadas = l.arcada; }
            else {
                n = cantidadCapturada(c, l.cantidad); arcadas = `sin dato (el caso trae ${n} y no dice cuál)`;
                porDato('arcada', 'R-88 · R-92', `«${c.nombre}» se cobra por arcada; el caso trae cantidad ${n} y no dice qué arcada: la SPEC exige elegirla, no se supone`);
            }
            agregarPrecio('concepto', c, 'unico', 'arcada', n, [], { arcadas });
            break;
        }
        case 'aparato': case 'cantidad':
            agregarPrecio('concepto', c, 'unico', c.unidad, cantidadCapturada(c, l.cantidad), l.dientes);
            break;
        case 'protesis':
            agregarPrecio('concepto', c, 'unico', 'protesis', l.cantidad == null ? 1 : cantidadCapturada(c, l.cantidad), [], { nombre: l.arcada ? `${c.nombre} · prótesis ${l.arcada}` : c.nombre });
            break;
        case 'gancho':
            agregarPrecio('concepto', c, 'unico', 'gancho', l.dientes.length, l.dientes);
            break;
        case 'celda': // R-75 · R-76: la celda decide el precio; las celdas de Vértice cobran «por prótesis»
            agregarPrecio('concepto', c, l.celda ?? 'sin_celda', 'celda (por prótesis)', 1, l.dientes,
                { nombre: l.nombreCelda ?? c.nombre, comparable: l.celda ?? `base:${l.arcada}`, sinPrecio: l.celda ? null : l.sinCelda });
            break;
        default: throw new Error(`Unidad sin cálculo: ${c.unidad}`);
    }
    // R-45 · R-114: el material es una línea de precio propia, por pieza (o por unidad del puente), ligada a su línea.
    if (l.material) agregarPrecio('material', l.material, 'unico', 'pieza', l.dientes.length, l.dientes);
    return out;
}

// ------------------------------------------------------------------ descuentos por línea de precio (R-104, R-105, R-235)
function aplicarDescuento(r, d, origen) {
    const tienePct = d.porcentaje != null, tieneMonto = d.monto != null;
    if (tienePct === tieneMonto) throw new Bloqueo('DESCUENTO_INVALIDO', 'Un descuento lleva porcentaje o monto, uno solo (R-104, V-082)');
    // §7.0 · R-104 · R-114: restante = importe − trato de repetición; el % se calcula sobre él. Lo que queda para el
    // rechazo de R-105 descuenta además los descuentos ya puestos en la línea.
    const restanteBase = r.importe - r.trato;
    const restante = restanteBase - r.descuento;
    let imp;
    if (tienePct) {
        const pct = aPct(d.porcentaje); // R-104: hasta 4 decimales (V-084)
        if (pct < 0n || pct > CIEN_PCT) throw new Bloqueo('FORMATO_INVALIDO', `Porcentaje fuera de 0 a 100: ${d.porcentaje} (V-084)`);
        imp = porcentajeDe(restanteBase, pct);
    } else imp = aCentavos(d.monto);
    if (imp < 0n) throw new Bloqueo('FORMATO_INVALIDO', 'Descuento negativo (V-085)');
    if (imp > restante) {
        throw new Bloqueo('DESCUENTO_EXCEDE_LINEA', origen === 'heredado'
            ? `Con el nuevo precio, el descuento de ${fmt(imp)} de «${r.concepto}» deja la línea en negativo (queda ${fmt(restante)}): se rechaza, nunca se recorta (R-105, V-083)`
            : `El descuento (${fmt(imp)}) es mayor que lo que queda de la línea «${r.concepto}» (${fmt(restante)}): se bloquea (R-105, DP6)`);
    }
    const motivo = d.motivo ?? '(el caso no trae motivo; la SPEC lo exige al capturar: R-104, V-324)';
    r.descuento += imp;
    r.descuentos.push({ tipo: origen === 'heredado' ? 'por línea (heredado de la cotización anterior)' : 'por línea',
        regla: tienePct ? `${d.porcentaje} %` : `monto ${d.monto}`, importe: imp, motivo });
    // R-104 · §5.8: el descuento se identifica por la línea de precio (work_line_key, line_kind, price_key) y guarda lo
    // que la define (concepto, material y celda) para saber si pasa a la cotización siguiente (R-235).
    return { objetivo: { trabajo: r.trabajo, line_key: r.line_key, kind: r.kind, price_key: r.price_key }, linea: r.concepto,
        concepto: r.conceptoKey, material: r.materialKey, celda: r.celda, porcentaje: d.porcentaje ?? null, monto: d.monto ?? null, motivo };
}

// ------------------------------------------------------------------ cálculo de una orden (§7.0)
export function calcularCaso(caso, cfg, opciones = {}) {
    const doctor = cfg.doctores.get(caso.doctor);
    if (!doctor) throw new Bloqueo('DENTISTA_REQUERIDO', `Dentista inexistente: ${caso.doctor} (R-31, DP20: no hay órdenes sin dentista)`);
    if (!cfg.descuentoDentista) throw new Bloqueo('CONFIGURACION_PENDIENTE', 'comercial.descuento_dentista no está configurado (R-111)');
    if (opciones.congelado) throw new Bloqueo('PRECIO_CONGELADO', 'La orden ya pasó a producción: su precio está congelado (R-117, DP22)');
    const segmento = doctor.segmento ? cfg.segmentos.get(doctor.segmento) : null;
    if (doctor.segmento && !segmento) throw new Bloqueo('SEGMENTO_INEXISTENTE', `Segmento inexistente: ${doctor.segmento}`);
    const ctx = { cfg, doctor, segmento, especiales: cfg.especiales.get(doctor.id) ?? null, opciones,
        trabajos: [], porClave: new Map(), raices: new Map(), avisos: [], datosFaltantes: [], piezas: new Map(), implanteDeducido: new Set() };
    if (!(caso.elementos_enviados ?? []).length) throw new Bloqueo('ELEMENTO_REQUERIDO', 'Al menos un elemento enviado (R-132, DP28)');
    for (const e of caso.elementos_enviados) if (!cfg.elementos.has(e.codigo)) throw new Bloqueo('ELEMENTO_INVALIDO', `Elemento enviado fuera de la lista: ${e.codigo} (C4)`);
    if (caso.tipo_trabajo === 'fija') armarFija(caso, ctx);
    else if (caso.tipo_trabajo === 'removible') armarRemovible(caso, ctx);
    else if (caso.tipo_trabajo === 'oclusal') armarGuarda(caso, ctx);
    else if (caso.tipo_trabajo === 'ortodoncia') armarOrtodoncia(caso, ctx);
    else throw new Bloqueo('TIPO_DESCONOCIDO', `Tipo de trabajo desconocido: ${caso.tipo_trabajo}`);
    if (!ctx.trabajos.length) throw new Bloqueo('ORDEN_SIN_TRABAJOS', 'La orden no tiene ningún trabajo (V-070)');
    // R-117 · V-091: con incorporación «Por trabajos», la orden completa se congela en el primer paso a producción; desde
    // entonces tampoco se recotiza un trabajo que aún no entra.
    const enProduccion = opciones.enProduccion ? ctx.trabajos.filter(opciones.enProduccion) : [];
    if (enProduccion.length) {
        const aun = opciones.recotizar ? ctx.trabajos.filter(opciones.recotizar).filter((w) => !enProduccion.includes(w)) : [];
        throw new Bloqueo('PRECIO_CONGELADO', `El trabajo ${enProduccion.map((w) => w.n).join(', ')} ya pasó a producción: la orden completa quedó congelada${aun.length ? `; el trabajo ${aun.map((w) => w.n).join(', ')}, que aún no entra, tampoco se recotiza` : ''} (R-117, V-091)`);
    }
    // R-94 · DP27: las pruebas son parte de la orden y nunca se cobran; solo se valida que estén en el catálogo de pruebas.
    for (const p of caso.pruebas ?? []) if (!cfg.pruebas.has(`${caso.tipo_trabajo}/${p.codigo}`)) throw new Bloqueo('PRUEBA_INVALIDA', `Prueba fuera del catálogo de pruebas: ${p.codigo}`);
    for (const w of ctx.trabajos) w.precios = w.lineas.flatMap((l) => cotizarLinea(ctx, w, l));
    const todas = ctx.trabajos.flatMap((w) => w.precios);
    for (const r of todas) {
        r.importe = r.precio_unitario == null ? null : r.precio_unitario * BigInt(r.cantidad); // R-91: precio × cantidad
        r.descuentos = []; r.descuento = 0n; r.ajuste = 0n; r.trato = 0n;
    }
    // R-202 · R-203 · DP13: trato de repetición por línea, con origen visible; va antes del descuento de la línea (§7.0).
    if (opciones.repeticion) {
        const motivos = cfg.motivosRepeticion;
        if (!motivos) throw new Bloqueo('CONFIGURACION_PENDIENTE', 'No hay trato de cobro configurado para los motivos de repetición (R-111, DP13)');
        const m = motivos.get(opciones.repeticion.motivo);
        if (!m) throw new Bloqueo('MOTIVO_INVALIDO', `Motivo de repetición fuera del catálogo: ${opciones.repeticion.motivo}`);
        for (const r of todas) {
            if (r.importe == null) continue;
            const d = m.trato === 'sin_cargo' ? r.importe : m.trato === 'descuento' ? porcentajeDe(r.importe, aPct(m.pct)) : 0n;
            r.repeticion = `repetición de ${opciones.repeticion.original} · ${m.nombre} · ${m.trato === 'descuento' ? `descuento ${m.pct} %` : m.trato.replace('_', ' ')}`;
            r.trato = d; // R-203 · R-114: el trato de repetición va antes del descuento de la línea, como monto propio
        }
    }
    // R-104 · R-105: descuento por línea de precio. Los casos de Vértice lo apuntan por código; aquí se traduce a la única
    // línea de precio con ese código (en CASO-021: puente, material, único). Más de una o ninguna: no se adivina.
    const descuentos = [], quitados = [];
    for (const d of [...(caso.trabajo.descuentos_por_linea ?? []), ...(opciones.descuentosExtra ?? [])]) {
        const objetivo = todas.filter((r) => (r.codigo === d.concepto.codigo || r.codigo_comparable === d.concepto.codigo) && r.importe != null);
        if (objetivo.length !== 1) throw new Bloqueo('DESCUENTO_SIN_LINEA', `El descuento no apunta a una sola línea de precio: ${d.concepto.codigo} (${objetivo.length})`);
        descuentos.push(aplicarDescuento(objetivo[0], d, 'captura'));
    }
    // R-104 · R-235 · V-319: un descuento heredado pasa a la cotización siguiente mientras su línea de precio exista y no
    // cambien su concepto, su material ni su celda; si cambian, se quita con aviso. Si el nuevo precio lo deja por debajo
    // de 0, se rechaza (R-105, sonda S-41).
    for (const rec of opciones.descuentosHeredados ?? []) {
        const r = todas.find((x) => x.line_key === rec.objetivo.line_key && x.kind === rec.objetivo.kind && x.price_key === rec.objetivo.price_key);
        const cambios = !r ? ['la línea (ya no existe)'] : [
            ...(r.conceptoKey !== rec.concepto ? ['el concepto'] : []), ...(r.materialKey !== rec.material ? ['el material'] : []),
            ...(r.celda !== rec.celda ? ['la celda'] : [])];
        if (cambios.length) {
            ctx.avisos.push(`El descuento de ${rec.linea} se quitará porque cambió ${cambios.join(' y ')}. (R-235, V-319, aviso)`);
            quitados.push({ ...rec, porque_cambio: cambios }); continue;
        }
        if (r.importe == null) { quitados.push({ ...rec, porque_cambio: ['el precio (la línea quedó sin precio)'] }); continue; }
        descuentos.push(aplicarDescuento(r, rec, 'heredado'));
    }
    for (const a of opciones.ajustes ?? []) { // R-106: ajuste por línea con motivo
        const r = todas.find((x) => (x.codigo === a.codigo || x.codigo_comparable === a.codigo) && x.importe != null);
        if (!r) throw new Bloqueo('AJUSTE_SIN_LINEA', a.codigo);
        if (!a.motivo) throw new Bloqueo('MOTIVO_REQUERIDO', 'Un ajuste exige motivo (R-106)');
        r.ajuste += aCentavos(a.monto); r.motivo_ajuste = a.motivo;
    }
    for (const r of todas) {
        r.neto = r.importe == null ? null : r.importe - r.trato - r.descuento + r.ajuste; // R-114: bruto → repetición → descuento → ajuste
        if (r.neto != null && r.neto < 0n) throw new Bloqueo('DESCUENTO_EXCEDE_LINEA', `La línea ${r.concepto} quedaría negativa: se bloquea, no se recorta (R-105, DP6, C17)`);
    }
    const pendientes = [];
    const pol = cfg.descuentoDentista;
    if (!caso.urgente && !opciones.urgencia && caso.recargo_urgencia_pct != null) throw new Bloqueo('URGENCIA_NO_MARCADA', 'Un % de recargo en una orden que no está marcada urgente (R-130, V-088)');
    for (const w of ctx.trabajos) {
        const cot = w.precios.filter((r) => r.neto != null);
        w.subtotal = suma(cot.map((r) => r.neto)); // §7.0 paso 6
        // R-107 · DP3: descuento del dentista solo si el laboratorio lo activa; sobre el subtotal de cada trabajo.
        w.descuento_dentista = 0n;
        if (pol.activo && doctor.descuentoPct > 0n) {
            if (pol.aplicaSobrePrecioEspecial === null || pol.aplicaSobrePrecioEspecial === undefined) throw new Bloqueo('CONFIGURACION_PENDIENTE', 'Falta decidir si el descuento del dentista aplica sobre el precio especial (R-107, R-111)');
            const base = suma(cot.filter((r) => pol.aplicaSobrePrecioEspecial || r.origen !== 'especial').map((r) => r.neto));
            w.descuento_dentista = porcentajeDe(base, doctor.descuentoPct);
            w.descuento_dentista_regla = `Descuento del dentista ${fmtPct(doctor.descuentoPct)} % sobre $${fmtMiles(base)}`;
        }
        w.base_recargo = w.subtotal - w.descuento_dentista; // R-108
        // R-130 · DP14: urgencia por trabajo, % fijado por el laboratorio, sin % por defecto. En los casos, la orden
        // urgente marca urgentes todos sus trabajos con el % que trae; las sondas lo eligen trabajo por trabajo.
        const urg = opciones.urgencia ? opciones.urgencia(w) : (caso.urgente ? { pct: caso.recargo_urgencia_pct ?? null } : null);
        w.urgente = !!urg; w.recargo = 0n; w.recargo_regla = null;
        if (urg) {
            if (urg.pct === null || urg.pct === undefined) pendientes.push({ codigo: 'URGENCIA_SIN_PORCENTAJE', trabajo: w.n, mensaje: `El trabajo ${w.n} es urgente y no tiene % de recargo; no hay % por defecto (R-130, V-087)` });
            else {
                const pct = pctUrgencia(urg.pct);
                w.recargo = porcentajeDe(w.base_recargo, pct); // R-108 · R-110: base × % / 100, al centavo, mitad hacia arriba
                w.recargo_regla = `Urgencia ${fmtPct(pct)} % sobre $${fmtMiles(w.base_recargo)} = $${fmtMiles(w.recargo)}`; // R-109 · DEC-CAP-50: «Urgencia x % sobre $base = $recargo»
            }
        }
        w.total = w.base_recargo + w.recargo;
        // R-90 · R-109 · §5.8: el descuento del dentista y el recargo son las últimas líneas del desglose del trabajo.
        w.renglones_finales = [{ renglon: 'Subtotal', importe: w.subtotal },
            ...(w.descuento_dentista ? [{ renglon: w.descuento_dentista_regla, importe: -w.descuento_dentista }] : []),
            ...(w.recargo_regla ? [{ renglon: w.recargo_regla, importe: w.recargo }] : []),
            { renglon: 'Total del trabajo', importe: w.total }];
    }
    const faltan = todas.filter((r) => r.estado === 'sin_precio').map((r) => ({ trabajo: r.trabajo_n, concepto: r.concepto, motivo: r.motivo_sin_precio }));
    if (faltan.length) pendientes.push({ codigo: 'PRECIOS_PENDIENTES', mensaje: 'Hay líneas sin precio: la orden se guarda «sin cotizar» y no se acepta (R-102, V-080)', lineas: faltan });
    const estado = pendientes.length ? 'sin_cotizar' : 'cotizada';
    const ws = ctx.trabajos;
    const res = { estado, pendientes, trabajos: ws, descuentos, descuentos_quitados: quitados,
        avisos: [...ctx.avisos, ...ws.flatMap((w) => w.avisos.map((a) => `Trabajo ${w.n}: ${a}`))], datos_faltantes: ctx.datosFaltantes,
        subtotal: suma(ws.map((w) => w.subtotal)), descuento_dentista: suma(ws.map((w) => w.descuento_dentista)),
        recargo: suma(ws.map((w) => w.recargo)), total: estado === 'cotizada' ? suma(ws.map((w) => w.total)) : null }; // R-110: sin otro redondeo
    // R-115 · DEC-CAP-36: al editar antes de producción, el laboratorio ve la cotización inicial junto a la nueva, línea por
    // línea, y guarda con los precios vigentes; si el total cambia, indica el motivo.
    if (opciones.cotizacionInicial) {
        const ini = opciones.cotizacionInicial;
        const clave = (r) => `${r.line_key}|${r.kind}|${r.price_key}`;
        const antes = new Map(ini.trabajos.flatMap((w) => w.precios).map((r) => [clave(r), r]));
        res.frente_a_inicial = { total_inicial: ini.total, total_nuevo: res.total,
            lineas: todas.map((r) => ({ concepto: r.concepto, inicial: antes.get(clave(r))?.neto ?? null, nueva: r.neto })) };
        if (ini.total !== res.total && !opciones.motivoCambio) throw new Bloqueo('MOTIVO_REQUERIDO', 'El total cambia: el laboratorio indica el motivo (R-115, C16)');
        res.frente_a_inicial.motivo = opciones.motivoCambio ?? null;
    }
    return res;
}

// ------------------------------------------------------------------ presentación
function precioJSON(r) {
    return { linea_de_trabajo: r.line_no, clave_de_linea: r.line_key, tipo_de_linea: r.kind, clave_de_precio: r.price_key,
        concepto: r.concepto, codigo: r.codigo, concepto_clave: r.kind === 'material' ? r.materialKey : r.conceptoKey,
        ...(r.codigo_comparable !== r.codigo ? { equivale_en_vertice: r.codigo_comparable } : {}),
        ...(r.alta_en_implantes ? { material: 'dado de alta en Implantes (ejemplo, §7.4)' } : {}), ...(r.ejemplo ? { ejemplo: true } : {}),
        unidad: r.unidad, cantidad: r.cantidad, ...(r.dientes?.length ? { dientes: r.dientes } : {}), ...(r.papeles ? { papeles: r.papeles } : {}),
        ...(r.arcadas ? { arcadas: r.arcadas } : {}), estado: r.estado,
        precio_unitario: fmt(r.precio_unitario), origen: r.origen, ...(r.ref && Object.keys(r.ref).length ? { origen_detalle: r.ref } : {}),
        importe: fmt(r.importe), ...(r.descuentos.length ? { descuentos: r.descuentos.map((d) => ({ ...d, importe: fmt(d.importe) })) } : {}),
        ...(r.ajuste ? { ajuste: fmt(r.ajuste), motivo_ajuste: r.motivo_ajuste } : {}), neto: fmt(r.neto),
        ...(r.repeticion ? { repeticion: r.repeticion, trato_repeticion: fmt(r.trato) } : {}),
        ...(r.motivo_sin_precio ? { motivo_sin_precio: r.motivo_sin_precio } : {}) };
}
function lineaTrabajoJSON(l) {
    return { linea: l.line_no, clave: l.line_key, concepto: l.concepto.nombre, concepto_clave: l.concepto.key, clase: l.concepto.clase,
        unidad: l.concepto.unidad, material: l.material ? l.material.key : l.concepto.materialMode === 'incluye_material' ? 'incluido en el concepto (R-45)' : null,
        ...(l.modalidad ? { modalidad: l.modalidad } : {}), ...(l.dientes.length ? { dientes: l.dientes } : {}), ...(l.papeles ? { papeles: l.papeles } : {}),
        ...(l.arcada ? { arcada: l.arcada } : {}), ...(l.cantidad != null ? { cantidad: l.cantidad } : {}), ...(l.celda ? { celda: l.celda } : {}),
        ...(l.forma ? { forma: `(${l.forma}) de DP4: puente provisional con su material incluido (R-68, §7.3)` } : {}),
        ...(l.incluido.length ? { incluido: l.incluido } : {}) };
}
function resultadoJSON(res) {
    return { estado: res.estado, ...(res.pendientes.length ? { pendientes: res.pendientes } : {}),
        trabajos: res.trabajos.map((w) => ({ trabajo: w.n, tipo: w.tipo, etiqueta: w.etiqueta, ...(w.modalidad ? { modalidad: w.modalidad } : {}),
            ...(w.arcada ? { arcada: w.arcada } : {}), concepto_principal: w.lineas[0].concepto.key,
            lineas_de_trabajo: w.lineas.map(lineaTrabajoJSON), lineas_de_precio: w.precios.map(precioJSON),
            renglones_finales: w.renglones_finales.map((x) => ({ renglon: x.renglon, importe: fmt(x.importe) })),
            subtotal: fmt(w.subtotal), ...(w.descuento_dentista ? { descuento_dentista: fmt(w.descuento_dentista) } : {}),
            base_recargo: fmt(w.base_recargo), urgente: w.urgente, recargo: fmt(w.recargo), total_trabajo: fmt(w.total),
            ...(w.deduccion.length ? { deduccion_removible: w.deduccion } : {}), ...(w.avisos.length ? { avisos: w.avisos } : {}) })),
        subtotal: fmt(res.subtotal), descuento_dentista: fmt(res.descuento_dentista), recargo: fmt(res.recargo), total: fmt(res.total) };
}

// ------------------------------------------------------------------ comparación con el esperado de Vértice
// Agrupa las líneas de precio por el código con que Vértice las escribe (la celda en el removible; «puente» en la forma (a)).
// Cada diferencia de forma lleva la regla que la causa; las de dinero deben ser cero.
function reglaVariosTrabajos(res) {
    const tipos = res.trabajos.map((w) => w.tipo);
    const r = [];
    if (tipos.includes('servicios') || (tipos.includes('implantes') && tipos.includes('fija'))) r.push('DP29 · R-60 · R-88');
    if (new Set(res.trabajos.filter((w) => w.tipo === 'fija' && w.modalidad).map((w) => w.modalidad)).size > 1) r.push('R-29 · C8 · DP14');
    if (tipos.filter((x) => x === 'removible').length > 1) r.push('R-71 · R-29');
    if (tipos.filter((x) => x === 'guardas').length > 1) r.push('R-81 · R-29');
    if (!r.length) r.push('R-29');
    return r.join(' · ');
}
function compararDesglose(res, esperado) {
    const nuestras = new Map(), anot = new Map(), omitidos = new Map();
    for (const w of res.trabajos) {
        for (const r of w.precios) {
            const x = nuestras.get(r.codigo_comparable) ?? { cantidad: 0, importe: 0n, neto: 0n, lineas: 0, trabajos: new Set(), codigos: new Set() };
            x.cantidad += r.cantidad; x.importe += r.importe ?? 0n; x.neto += r.neto ?? 0n; x.lineas++; x.trabajos.add(w.n); x.codigos.add(r.codigo);
            nuestras.set(r.codigo_comparable, x);
        }
        for (const l of w.lineas) {
            for (const a of l.incluido) { const x = anot.get(a.codigo) ?? { cantidad: 0, sinCantidad: false }; if (a.cantidad === null) x.sinCantidad = true; else x.cantidad += a.cantidad; anot.set(a.codigo, x); }
            if (l.material_omitido) omitidos.set(l.material_omitido.codigo, (omitidos.get(l.material_omitido.codigo) ?? 0) + l.material_omitido.cantidad);
        }
    }
    const esp = new Map();
    for (const e of esperado.desglose) {
        const x = esp.get(e.codigo) ?? { cantidad: 0, importe: 0n, neto: 0n, renglones: 0 };
        x.cantidad += e.cantidad; x.importe += aCentavos(e.importe); x.neto += aCentavos(e.neto ?? e.importe); x.renglones++;
        esp.set(e.codigo, x);
    }
    const difs = [], forma = [];
    const F = (tipo, regla, detalle) => forma.push({ tipo, regla, detalle });
    for (const [codigo, e] of esp) {
        if (e.importe === 0n) {
            if (anot.has(codigo)) {
                const a = anot.get(codigo);
                F('renglón de $0 → «incluido»', a.sinCantidad ? 'R-93 · R-103 · R-65 · R-74' : 'R-93 · R-103',
                    `${codigo}: el esperado lo trae como renglón de $0 (×${e.cantidad}); la SPEC lo muestra «incluido»${a.sinCantidad ? ' en la prótesis, sin cantidad (la total no lleva dientes)' : ` (×${a.cantidad})`}, sin importe`);
            } else if (omitidos.has(codigo)) {
                F('forma (a) del puente provisional', 'DP4 · R-68 · R-45 · §7.3', `${codigo}: el renglón de $0 (×${e.cantidad}) deja de existir: el puente provisional incluye su material`);
            } else if (nuestras.has(codigo) && nuestras.get(codigo).importe === 0n) F('renglón «sin cargo» declarado', 'R-103', codigo);
            else difs.push(`${codigo}: renglón de $0 sin equivalente`);
            continue;
        }
        const n = nuestras.get(codigo);
        if (!n) { difs.push(`${codigo}: falta en la SPEC`); continue; }
        const c = [];
        if (n.cantidad !== e.cantidad) c.push(`cantidad ${n.cantidad}≠${e.cantidad}`);
        if (n.importe !== e.importe) c.push(`importe ${fmt(n.importe)}≠${fmt(e.importe)}`);
        if (n.neto !== e.neto) c.push(`neto ${fmt(n.neto)}≠${fmt(e.neto)}`);
        if (c.length) difs.push(`${codigo}: ${c.join(', ')}`);
        if (![...n.codigos].every((x) => x === codigo) && !(n.codigos.size === 1 && res.trabajos.some((w) => w.precios.some((r) => r.codigo_comparable === codigo && r.celda)))) {
            F('forma (a) del puente provisional', 'DP4 · R-68 · §7.3', `${codigo} → ${[...n.codigos].join(', ')}: el puente genérico pasa a «Puente provisional (incluye material)» (ejemplo), misma cantidad e importe`);
        }
        if (n.lineas !== e.renglones) {
            F('un trabajo por UP: el concepto queda en varias líneas', n.trabajos.size > 1 ? reglaVariosTrabajos(res) : 'R-29 · R-45',
                `${codigo}: ${e.renglones} renglón(es) en el esperado y ${n.lineas} línea(s) de precio en ${n.trabajos.size} trabajo(s) (misma suma)`);
        }
    }
    for (const [codigo, n] of nuestras) if (!esp.has(codigo)) difs.push(`${codigo}: línea de la SPEC que el esperado no trae (${fmt(n.neto)})`);
    if (res.trabajos.length > 1) {
        F('orden con varios trabajos', reglaVariosTrabajos(res), res.trabajos.map((w) => `trabajo ${w.n}: ${w.etiqueta} = ${fmt(w.total)}`).join(' · '));
    }
    return { difs, forma };
}

// Cambios de forma frente a la versión 1 (resultados-spec-v1.json), con la regla que los causa. El dinero no cambia.
function cambiosFrenteAV1(fila, res, v1) {
    if (!v1) return [];
    const out = [];
    const C = (que, regla, detalle) => out.push({ que, regla, detalle });
    const tiposV1 = v1.trabajos_spec ?? [];
    if (tiposV1.length !== res.trabajos.length) {
        C('trabajos', reglaVariosTrabajos(res), `v1: ${tiposV1.join(' + ')} (un trabajo por tipo) · v2: ${res.trabajos.map((w) => w.etiqueta).join(' + ')} (un trabajo por UP)`);
    }
    const llave = (codigo, cantidad, importe, neto) => `${codigo} ×${cantidad} · ${importe} → ${neto}`;
    const multiset = (xs) => xs.reduce((m, k) => m.set(k, (m.get(k) ?? 0) + 1), new Map());
    const antes = multiset((v1.spec?.trabajos ?? []).flatMap((w) => w.lineas.map((l) => llave(l.codigo, l.cantidad, l.importe, l.neto))));
    const ahora = multiset(res.trabajos.flatMap((w) => w.precios.map((r) => llave(r.celda ? r.price_key : r.codigo, r.cantidad, fmt(r.importe), fmt(r.neto)))));
    const resta = (a, b) => [...a].flatMap(([k, n]) => Array(Math.max(0, n - (b.get(k) ?? 0))).fill(k));
    const quitadas = resta(antes, ahora), nuevas = resta(ahora, antes);
    if (quitadas.length || nuevas.length) {
        const forma = res.trabajos.some((w) => w.lineas.some((l) => l.forma === 'a'));
        C('líneas de precio', forma ? 'DP4 · R-68 · R-45 · §7.3' : reglaVariosTrabajos(res),
            `v1: ${quitadas.join(' | ')} · v2: ${nuevas.join(' | ')}${forma ? ' (forma a)' : ' (el extra por prótesis va en cada prótesis)'}`);
    }
    const anotAntes = multiset((v1.spec?.trabajos ?? []).flatMap((w) => (w.incluido_o_sin_cobro ?? []).map((a) => `${a.codigo} ×${a.cantidad}`)));
    const anotAhora = multiset(res.trabajos.flatMap((w) => w.lineas.flatMap((l) => l.incluido.map((a) => `${a.codigo} ×${a.cantidad ?? 'sin cantidad'}`))));
    const aq = resta(anotAntes, anotAhora), an = resta(anotAhora, anotAntes);
    if (aq.length || an.length) {
        const forma = res.trabajos.some((w) => w.lineas.some((l) => l.forma === 'a'));
        const total = res.trabajos.some((w) => w.lineas.some((l) => l.incluido.some((a) => a.cantidad === null)));
        const dos = res.trabajos.filter((w) => w.tipo === 'removible').length > 1;
        C('«incluido»', forma ? 'DP4 · R-45 · §7.3' : total ? `R-65 · R-74${dos ? ' · R-71' : ''}` : 'R-93',
            `v1: ${aq.join(' | ') || '—'} · v2: ${an.join(' | ') || '—'}${forma ? ' (sin material de provisional: el puente lo incluye)' : total ? ` (en la total, «incluido en la prótesis» sin cantidad${dos ? '; una anotación por prótesis' : ''})` : ''}`);
    }
    for (const w of res.trabajos) for (const r of w.precios) {
        if (r.alta_en_implantes) C('material de Implantes', 'C9 · R-60 · §7.4 · §5.7', `${r.codigo} del trabajo ${w.n}: v1 cobraba el material de Fija; v2, el dado de alta en Implantes (${r.materialKey}), mismo precio`);
    }
    for (const d of res.datos_faltantes) if (d.dato === 'arcada') C('dato que falta', d.regla, `${d.detalle}; v1 suponía cantidad 1 sin decirlo`);
    for (const w of res.trabajos) if (w.recargo_regla) C('renglón de urgencia', 'R-109 · DEC-CAP-50', `trabajo ${w.n}: «${w.recargo_regla}» = ${fmt(w.recargo)}, al final del trabajo`);
    return out;
}

function finanzas(caso, res) {
    // R-194 · DP7: una orden cancelada no tiene importe ni saldo para finanzas; su desglose queda en la historia.
    const pagado = suma((caso.pagos ?? []).map((p) => aCentavos(p.monto)));
    if (caso.estado_final === 'cancelada') return { importe_para_finanzas: null, pagado: fmt(pagado), saldo: null,
        nota: pagado > 0n ? 'Cancelada con pagos: decide cobranza (DP7)' : 'Cancelada: no cuenta para finanzas (DP7); el desglose queda en la historia' };
    if (res.total === null) return { importe_para_finanzas: null, pagado: fmt(pagado), saldo: null, nota: 'Sin cotizar' };
    return { importe_para_finanzas: fmt(res.total), pagado: fmt(pagado), saldo: fmt(res.total - pagado) };
}

// ------------------------------------------------------------------ verificación del segmento como regla (R-96, R-97)
function verificarSegmentos(cfg) {
    const out = [];
    for (const s of LAB.laboratorio.segmentos) {
        const regla = cfg.segmentos.get(s.nombre);
        const precioSegmento = (c, pk) => { // excepción > regla (R-97)
            const exc = regla.excepciones.get(`${c.key}#${pk}`);
            if (exc != null) return { precio: exc, por: 'excepción' };
            if (!regla.alcance.has(`${c.tipo}/${c.clase}`)) return null;
            const lista = c.precios.get(pk);
            return lista > 0n ? { precio: precioPorRegla(lista, regla.pct, regla.paso), por: 'regla' } : null;
        };
        const lista = new Map(s.precios.map((p) => [`${p.tipo_trabajo}/${p.codigo}`, aCentavos(p.precio)]));
        let coinciden = 0; const distintos = [], fueraDeAlcance = [], cubiertos = new Set(), excepciones = [];
        for (const [vkey, precio] of lista) {
            const ref = cfg.desdeVertice.get(vkey); const c = cfg.catalogo.get(ref.key);
            cubiertos.add(`${c.key}#${ref.priceKey}`);
            const ps = precioSegmento(c, ref.priceKey);
            if (!ps) { fueraDeAlcance.push(`${vkey} → ${c.tipo}/${c.clase}`); continue; }
            // R-97 · R-88 (ejemplo): un precio de la lista del segmento que la regla no da (concepto fuera del alcance, como
            // la reparación de aparato en Servicios) se reproduce solo como excepción explícita, y se cuenta como tal.
            if (ps.por === 'excepción') excepciones.push({ concepto: c.key, clase: `${c.tipo}/${c.clase}`, lista: fmt(c.precios.get(ref.priceKey)), excepcion: fmt(ps.precio), en_la_lista_del_segmento: vkey, motivo: `la lista de ${s.nombre} lo rebaja y el concepto queda fuera del alcance de la regla: excepción explícita (R-97) (ejemplo)` });
            if (ps.precio === precio) coinciden++; else distintos.push({ concepto: vkey, clase: `${c.tipo}/${c.clase}`, lista: fmt(c.precios.get(ref.priceKey)), spec: fmt(ps.precio), lista_segmento: fmt(precio) });
        }
        // Conceptos con precio dentro del alcance que la lista de Vértice no trae: deben ser las excepciones declaradas o los
        // materiales dados de alta en Implantes (su gemelo de Fija sí está en la lista, con el mismo precio por regla).
        const copiasImplantes = [], faltan = [];
        for (const c of cfg.catalogo.values()) for (const [pk, p] of c.precios) {
            if (!(p > 0n) || cubiertos.has(`${c.key}#${pk}`)) continue;
            const ps = precioSegmento(c, pk);
            if (!ps) continue;
            if (ps.por === 'excepción') excepciones.push({ concepto: c.key, clase: `${c.tipo}/${c.clase}`, lista: fmt(p), excepcion: fmt(ps.precio), motivo: 'Vértice no la rebaja: a precio de lista (R-97) (ejemplo)' });
            else if (c.alta_en_implantes) {
                const gemelo = lista.get(`fija/${c.codigo}`);
                copiasImplantes.push({ concepto: c.key, regla: fmt(ps.precio), lista_segmento_de_fija: fmt(gemelo ?? null), coincide: gemelo === ps.precio });
            } else if (!c.ejemplo) faltan.push(c.key);
        }
        out.push({ segmento: s.nombre, ejemplo: 'configuración de ejemplo de Vértice (R-96, §7.10)', regla: `-${fmtPct(regla.pct)} %`, redondeo: `a la ${regla.paso}, mitad hacia arriba`, alcance: [...regla.alcance],
            precios_en_lista: lista.size, reproducidos: coinciden, distintos, precios_de_segmento_fuera_del_alcance: fueraDeAlcance,
            excepciones, excepciones_declaradas: regla.excepciones.size, materiales_dados_de_alta_en_implantes: copiasImplantes, conceptos_en_alcance_sin_precio_de_segmento: faltan });
    }
    return out;
}

// ------------------------------------------------------------------ sondas (lo que los 70 casos no cubren; §7.10)
const clonar = (x) => JSON.parse(JSON.stringify(x));
const caso = (id) => clonar(CASOS.find((c) => c.id === id));
const ejecutar = (c, cfg, opciones) => {
    try { return { ok: true, res: calcularCaso(c, cfg, opciones) }; } catch (e) {
        if (e instanceof Bloqueo) return { ok: false, bloqueo: e.codigo, bloqueo_spec: e.codigoSpec, mensaje: e.message }; throw e;
    }
};
const bloqueo = (r) => ({ bloqueo: r.bloqueo, ...(r.bloqueo_spec ? { bloqueo_spec: r.bloqueo_spec } : {}) });
const MOTIVOS_EJEMPLO = new Map([
    ['falla_laboratorio', { codigo: 'falla_laboratorio', nombre: 'Falla del laboratorio (ejemplo)', trato: 'sin_cargo' }],
    ['cambio_clinica', { codigo: 'cambio_clinica', nombre: 'Cambio pedido por la clínica (ejemplo)', trato: 'cobro_completo' }],
    ['ajuste_compartido', { codigo: 'ajuste_compartido', nombre: 'Ajuste compartido (ejemplo)', trato: 'descuento', pct: '50' }],
]);
function preciosDe(res) { // precios de una cotización por concepto y clave de precio (R-59)
    const m = new Map();
    for (const w of res.trabajos) for (const r of w.precios) if (r.precio_unitario != null) {
        m.set(`${r.kind === 'material' ? r.materialKey : r.conceptoKey}#${r.price_key}`, { centavos: r.precio_unitario, origen: r.origen, ref: r.ref ?? {} });
    }
    return m;
}
function darDeAlta(cfg, tipoVertice, def) { // concepto de sonda (ejemplo)
    const c = concepto({ clase: 'principal', ...def, precios: new Map([['unico', aCentavos(def.precio)]]) });
    cfg.catalogo.set(c.key, c); cfg.desdeVertice.set(`${tipoVertice}/${c.codigo}`, { key: c.key, priceKey: 'unico' });
}
// La sonda pasa si lo obtenido es lo esperado; un bloqueo coincide con el código de la calculadora o con el de §8.
function coincide(esperado, obtenido) {
    if (esperado === null || typeof esperado !== 'object') return JSON.stringify(esperado) === JSON.stringify(obtenido);
    if (obtenido === null || typeof obtenido !== 'object' || Array.isArray(esperado) !== Array.isArray(obtenido)) return false;
    if (Array.isArray(esperado)) return esperado.length === obtenido.length && esperado.every((x, i) => coincide(x, obtenido[i]));
    const ko = Object.keys(obtenido).filter((k) => k !== 'bloqueo_spec');
    if (ko.length !== Object.keys(esperado).length) return false;
    return Object.entries(esperado).every(([k, v]) => (k === 'bloqueo'
        ? obtenido.bloqueo === v || (obtenido.bloqueo_spec ?? '').split(' › ').at(-1) === v
        : coincide(v, obtenido[k])));
}

function sondas() {
    const S = [];
    const add = (id, reglas, que, fn, esperado) => {
        let obtenido; try { obtenido = fn(); } catch (e) { obtenido = { error_programa: e.message }; }
        S.push({ id, reglas, que_prueba: que, esperado, obtenido, pasa: coincide(esperado, obtenido) });
    };
    const total = (r) => (r.ok ? (r.res.total === null ? { estado: r.res.estado, pendientes: r.res.pendientes.map((p) => p.codigo) } : { estado: r.res.estado, total: fmt(r.res.total) }) : bloqueo(r));
    const precios = (r) => r.res.trabajos.flatMap((w) => w.precios);

    add('S-01', 'R-102 · C2', 'Concepto sin precio: la orden queda «sin cotizar» y no se acepta; nunca suma $0 (CASO-004 sin precio de metal-porcelana)', () => {
        const cfg = construirConfiguracion(); fijarPrecio(cfg, 'fija/metal_porcelana', null);
        return total(ejecutar(caso('CASO-004'), cfg));
    }, { estado: 'sin_cotizar', pendientes: ['PRECIOS_PENDIENTES'] });
    add('S-02', 'R-103 · C2', 'Precio 0 sin declarar «sin cargo» cuenta como sin precio (CASO-004 con metal-porcelana en 0)', () => {
        const cfg = construirConfiguracion(); fijarPrecio(cfg, 'fija/metal_porcelana', '0');
        return total(ejecutar(caso('CASO-004'), cfg));
    }, { estado: 'sin_cotizar', pendientes: ['PRECIOS_PENDIENTES'] });
    add('S-03', 'R-103 · C2', '«Sin cargo» declarado se ve en la línea y suma 0 a propósito (CASO-004: corona 400 + metal-porcelana sin cargo)', () => {
        const cfg = construirConfiguracion(); fijarPrecio(cfg, 'fija/metal_porcelana', '0'); cfg.catalogo.get('fija/metal_porcelana').sinCargo.add('unico');
        return total(ejecutar(caso('CASO-004'), cfg));
    }, { estado: 'cotizada', total: '400.00' });
    add('S-04', 'R-94 · DP24', 'Diente ausente con corona se bloquea (variante de CASO-010; LABDEN cobraba 3,300, sonda S3)', () => {
        const c = caso('CASO-010'); const d = c.trabajo.dientes.find((x) => x.diente === 14);
        d.tratamientos = [{ codigo: 'corona' }]; d.material = { codigo: 'metal_porcelana' };
        return total(ejecutar(c, construirConfiguracion()));
    }, { bloqueo: 'ESTADO_IMPOSIBLE' });
    add('S-05', 'R-130 · C11', 'Trabajo urgente sin % no se acepta (no hay % por defecto): CASO-007 sin %', () => {
        const c = caso('CASO-007'); c.recargo_urgencia_pct = null;
        return total(ejecutar(c, construirConfiguracion()));
    }, { estado: 'sin_cotizar', pendientes: ['URGENCIA_SIN_PORCENTAJE'] });
    add('S-06', 'R-107 y R-108 · DP2, DP3', 'Recargo después del descuento del dentista: CASO-007 con 10 % del dentista activo → 900 − 90 = 810; 30 % = 243; total 1,053 (LABDEN: 1,080)', () => {
        const cfg = construirConfiguracion({ descuentoDentista: { activo: true, aplicaSobrePrecioEspecial: true } });
        cfg.doctores.get('DOC-01').descuentoPct = aPct('10');
        const r = ejecutar(caso('CASO-007'), cfg);
        return r.ok ? { descuento_dentista: fmt(r.res.descuento_dentista), recargo: fmt(r.res.recargo), total: fmt(r.res.total) } : bloqueo(r);
    }, { descuento_dentista: '90.00', recargo: '243.00', total: '1053.00' });
    add('S-07', 'R-108 · DP2 · C3', 'Recargo después del precio de segmento: CASO-007 de un dentista de Convenio → 2 × 410 = 820; 30 % = 246; total 1,066', () => {
        const cfg = construirConfiguracion(); cfg.doctores.get('DOC-01').segmento = 'Convenio clínicas';
        const r = ejecutar(caso('CASO-007'), cfg);
        return r.ok ? { subtotal: fmt(r.res.subtotal), recargo: fmt(r.res.recargo), total: fmt(r.res.total) } : bloqueo(r);
    }, { subtotal: '820.00', recargo: '246.00', total: '1066.00' });
    add('S-08', 'R-108 · DP2', 'Recargo después del descuento por línea: CASO-007 con 10 % en la línea de provisionales → 810; 30 % = 243; total 1,053', () => {
        const r = ejecutar(caso('CASO-007'), construirConfiguracion(), { descuentosExtra: [{ concepto: { codigo: 'provisional_pmma' }, porcentaje: 10, motivo: 'sonda' }] });
        return r.ok ? { subtotal: fmt(r.res.subtotal), recargo: fmt(r.res.recargo), total: fmt(r.res.total) } : bloqueo(r);
    }, { subtotal: '810.00', recargo: '243.00', total: '1053.00' });
    add('S-09', 'R-105 · DP6', 'Descuento mayor que la línea se bloquea con mensaje (CASO-069 con 1,500 sobre 1,400)', () => {
        const c = caso('CASO-069'); c.trabajo.descuentos_por_linea[0].monto = 1500;
        return total(ejecutar(c, construirConfiguracion()));
    }, { bloqueo: 'DESCUENTO_EXCEDE_LINEA' });
    add('S-10', 'R-110 · DP1', 'Redondeo al centavo, mitad hacia arriba: 55.00 × 7.3 % = 4.015 → 4.02; recargo 4.35 × 50 % = 2.175 → 2.18', () => {
        const cfg = construirConfiguracion();
        darDeAlta(cfg, 'ortodoncia', { key: 'ortodoncia/sonda_55', tipo: 'ortodoncia', codigo: 'sonda_55', nombre: 'Aparato de sonda (55.00)', unidad: 'aparato', precio: '55' });
        darDeAlta(cfg, 'ortodoncia', { key: 'ortodoncia/sonda_435', tipo: 'ortodoncia', codigo: 'sonda_435', nombre: 'Aparato de sonda (4.35)', unidad: 'aparato', precio: '4.35' });
        const a = caso('CASO-048'); a.trabajo.aparatos = [{ codigo: 'sonda_55', cantidad: 1 }]; a.trabajo.descuentos_por_linea = [{ concepto: { codigo: 'sonda_55' }, porcentaje: 7.3 }];
        const b = caso('CASO-048'); b.trabajo.aparatos = [{ codigo: 'sonda_435', cantidad: 1 }]; b.urgente = true; b.recargo_urgencia_pct = 50;
        const ra = ejecutar(a, cfg), rb = ejecutar(b, cfg);
        return { descuento: fmt(precios(ra)[0].descuento), neto: fmt(ra.res.total), recargo: fmt(rb.res.recargo) };
    }, { descuento: '4.02', neto: '50.98', recargo: '2.18' });
    add('S-11', 'R-98 y R-99 · C3', 'Precio especial gana sobre el segmento: CASO-008 (Convenio) con zirconia especial 850 → 3 × 850 (especial) + 3 × 410 (segmento) = 3,780', () => {
        const cfg = construirConfiguracion(); cfg.especiales.set('DOC-04', new Map([['fija/zirconia_monolitica', aCentavos('850')]]));
        const r = ejecutar(caso('CASO-008'), cfg);
        return r.ok ? { total: fmt(r.res.total), origenes: precios(r).map((l) => `${l.codigo}:${l.origen}`) } : bloqueo(r);
    }, { total: '3780.00', origenes: ['puente:segmento (regla)', 'zirconia_monolitica:especial'] });
    add('S-12', 'R-97 · C3', 'Excepción del segmento gana sobre la regla: CASO-054 (Convenio) con corona en 350 → 350 + 810 = 1,160', () => {
        const cfg = construirConfiguracion(); cfg.segmentos.get('Convenio clínicas').excepciones.set('fija/corona#unico', aCentavos('350'));
        return total(ejecutar(caso('CASO-054'), cfg));
    }, { estado: 'cotizada', total: '1160.00' });
    add('S-13', 'R-101 · H-17', 'Un segmento inactivo no aplica: CASO-054 con Convenio desactivado → 400 + 900 = 1,300', () => {
        const cfg = construirConfiguracion(); cfg.segmentos.get('Convenio clínicas').activo = false;
        return total(ejecutar(caso('CASO-054'), cfg));
    }, { estado: 'cotizada', total: '1300.00' });
    add('S-14', '§7.5 · C5', 'CASO-019 capturado como en el original («bilateral hasta 3»): se avisa y se cotiza la celda deducida, unilateral 1 a 3 = 1,500', () => {
        const c = caso('CASO-019'); c.trabajo.material_base = { codigo: 'pa_bi_hasta_3' };
        const r = ejecutar(c, construirConfiguracion());
        return r.ok ? { total: fmt(r.res.total), aviso: r.res.avisos.some((a) => a.includes('no coincide')) } : bloqueo(r);
    }, { total: '1500.00', aviso: true });
    add('S-15', '§7.5 · C5, DP23', 'CASO-019 con «diseño bilateral» marcado: bilateral hasta 3 = 1,900', () => {
        const c = caso('CASO-019'); c.trabajo.material_base = { codigo: 'pa_bi_hasta_3' };
        return total(ejecutar(c, construirConfiguracion(), { disenoBilateral: { superior: true } }));
    }, { estado: 'cotizada', total: '1900.00' });
    add('S-16', '§7.5 · DP9', 'Celda inactiva (parcial acrílica unilateral de 4 piezas: 14 a 17) → modal de DP9; sin precio y no se acepta', () => {
        const c = caso('CASO-019'); c.trabajo.dientes_a_reponer = [14, 15, 16, 17].map((d) => ({ diente: d, material_reposicion: { codigo: 'dientes_stock' } }));
        return total(ejecutar(c, construirConfiguracion()));
    }, { estado: 'sin_cotizar', pendientes: ['PRECIOS_PENDIENTES'] });
    add('S-17', '§7.5 · C5, H-28', 'CASO-025 como en el original («total mandibular» con 11 a 25 y gancho en 26): avisa arcada y ganchos', () => {
        const c = caso('CASO-025'); c.trabajo.arcada = 'mandibular'; c.trabajo.subtipo = { codigo: 'total' }; c.trabajo.material_base = { codigo: 'total_termo' };
        const r = ejecutar(c, construirConfiguracion());
        const av = r.ok ? r.res.avisos : [];
        return { avisa_arcada: av.some((a) => a.includes('arcada superior')), avisa_ganchos_o_remanentes: av.some((a) => a.includes('H-28') || a.includes('V-157')) };
    }, { avisa_arcada: true, avisa_ganchos_o_remanentes: true });
    add('S-18', '§7.6 · DP12 · R-81', 'Guarda «ambas» = dos guardas (dos trabajos), sin multiplicador: CASO-046 en ambas → 2 × 1,800 = 3,600', () => {
        const c = caso('CASO-046'); c.trabajo.arcada = 'ambas';
        const r = ejecutar(c, construirConfiguracion());
        return r.ok ? { total: fmt(r.res.total), trabajos: r.res.trabajos.length, lineas_por_trabajo: r.res.trabajos.map((w) => w.lineas.length) } : bloqueo(r);
    }, { total: '3600.00', trabajos: 2, lineas_por_trabajo: [1, 1] });
    add('S-19', '§7.6 · DP12', 'Arcada que el concepto no admite se bloquea (férula configurada solo superior, pedida inferior)', () => {
        const cfg = construirConfiguracion(); cfg.guardasArcadas.set('ferula_fresada', ['superior']);
        const c = caso('CASO-046'); c.trabajo.arcada = 'mandibular';
        return total(ejecutar(c, cfg));
    }, { bloqueo: 'ARCADA_NO_ADMITIDA' });
    add('S-20', 'R-203 · C19, DP13', 'Repetición con motivo «sin cargo» (ejemplo): CASO-004 repetido → cada línea muestra su precio y el trato de repetición; total 0.00 explicado', () => {
        const r = ejecutar(caso('CASO-004'), construirConfiguracion({ motivosRepeticion: MOTIVOS_EJEMPLO }), { repeticion: { original: 'V-0004', motivo: 'falla_laboratorio' } });
        return r.ok ? { estado: r.res.estado, total: fmt(r.res.total), origen: precios(r)[0].repeticion } : bloqueo(r);
    }, { estado: 'cotizada', total: '0.00', origen: 'repetición de V-0004 · Falla del laboratorio (ejemplo) · sin cargo' });
    add('S-21', 'R-203 · C19, DP13', 'Repetición con motivo «cobro completo» (ejemplo): CASO-004 → 1,100; con «descuento 50 %» (ejemplo) → 550', () => {
        const cfg = construirConfiguracion({ motivosRepeticion: MOTIVOS_EJEMPLO });
        const a = ejecutar(caso('CASO-004'), cfg, { repeticion: { original: 'V-0004', motivo: 'cambio_clinica' } });
        const b = ejecutar(caso('CASO-004'), cfg, { repeticion: { original: 'V-0004', motivo: 'ajuste_compartido' } });
        return { cobro_completo: fmt(a.res.total), descuento_50: fmt(b.res.total) };
    }, { cobro_completo: '1100.00', descuento_50: '550.00' });
    add('S-22', 'R-111 y R-203', 'Repetición sin catálogo de motivos configurado → 409 CONFIGURACION_PENDIENTE', () => total(ejecutar(caso('CASO-004'), construirConfiguracion(), { repeticion: { original: 'V-0004', motivo: 'falla_laboratorio' } })),
        { bloqueo: 'CONFIGURACION_PENDIENTE' });
    add('S-23', 'R-194 · DP7', 'Orden cancelada (CASO-037): la cotización de 1,300 queda en la historia; para finanzas no hay importe ni saldo', () => {
        const c = caso('CASO-037'); const r = ejecutar(c, construirConfiguracion());
        const f = finanzas(c, r.res);
        return { cotizacion_en_historia: fmt(r.res.total), importe_para_finanzas: f.importe_para_finanzas, saldo: f.saldo };
    }, { cotizacion_en_historia: '1300.00', importe_para_finanzas: null, saldo: null });
    add('S-24', 'R-94 · DP27', 'Una prueba con precio en el catálogo se rechaza: las pruebas nunca se cobran', () => {
        const lab = clonar(LAB); lab.catalogo.find((c) => c.codigo === 'prueba_estructura').precio = 100;
        try { construirConfiguracion({}, lab); return { rechazada: false }; } catch (e) { return { rechazada: e.codigo }; }
    }, { rechazada: 'PRUEBA_CON_PRECIO' });
    add('S-25', 'R-94 · C4', 'Los elementos enviados nunca entran al cálculo: CASO-001 con los 11 elementos de la lista sigue en 1,550', () => {
        const c = caso('CASO-001'); c.elementos_enviados = LAB.elementos_enviados.map((e) => ({ codigo: e.codigo }));
        return total(ejecutar(c, construirConfiguracion()));
    }, { estado: 'cotizada', total: '1550.00' });
    add('S-26', 'R-91 · C9', 'Un concepto de otro tipo de trabajo se bloquea (guía quirúrgica pedida en ortodoncia; existe en Servicios)', () => {
        const c = caso('CASO-048'); c.trabajo.aparatos = [{ codigo: 'guia_quirurgica_1_2', cantidad: 1 }];
        return total(ejecutar(c, construirConfiguracion()));
    }, { bloqueo: 'CONCEPTO_INEXISTENTE' });
    add('S-27', 'R-130 · DP14', 'Urgencia por trabajo: CASO-057 (implante 15 + corona 36) con 30 % solo en el trabajo de implantes → 2,100 × 30 % = 630; total 4,430', () => {
        const r = ejecutar(caso('CASO-057'), construirConfiguracion(), { urgencia: (w) => (w.tipo === 'implantes' ? { pct: 30 } : null) });
        return r.ok ? { trabajos: r.res.trabajos.map((w) => `${w.tipo}:${fmt(w.total)}`), total: fmt(r.res.total) } : bloqueo(r);
    }, { trabajos: ['implantes:2730.00', 'fija:1700.00'], total: '4430.00' });
    add('S-28', 'R-115 · DP22, DEC-CAP-36, H-4', 'CASO-004 cotizado en 1,100; la corona sube a 450: el laboratorio edita antes de producción, ve la cotización inicial junto a la nueva y guarda con el precio vigente y motivo', () => {
        const inicial = ejecutar(caso('CASO-004'), construirConfiguracion()).res;
        const cfg1 = construirConfiguracion(); fijarPrecio(cfg1, 'fija/corona', '450');
        const nueva = ejecutar(caso('CASO-004'), cfg1, { cotizacionInicial: inicial, motivoCambio: 'precio de lista actualizado (ejemplo)' });
        return nueva.ok ? { inicial: fmt(nueva.res.frente_a_inicial.total_inicial), nueva: fmt(nueva.res.total) } : bloqueo(nueva);
    }, { inicial: '1100.00', nueva: '1150.00' });
    add('S-29', 'R-59 · C2, H-32', 'Concepto desactivado: al recotizar conserva su precio anterior; en una captura nueva se bloquea', () => {
        const previo = ejecutar(caso('CASO-004'), construirConfiguracion()).res;
        const cfg = construirConfiguracion(); cfg.catalogo.get('fija/metal_porcelana').activo = false;
        const recot = ejecutar(caso('CASO-004'), cfg, { preciosPrevios: preciosDe(previo) });
        const nueva = ejecutar(caso('CASO-004'), cfg);
        return { recotizacion: fmt(recot.res.total), captura_nueva: nueva.ok ? 'acepta' : nueva.bloqueo };
    }, { recotizacion: '1100.00', captura_nueva: 'CONCEPTO_DESACTIVADO' });
    add('S-30', 'R-117 · DP22, DEC-CAP-36', 'Recotizar una orden ya en producción se rechaza (precio congelado); con «Por trabajos», también un trabajo que aún no entra (CASO-057: implantes en producción, se recotiza el trabajo de fija)', () => {
        const cfg = construirConfiguracion();
        return { orden_en_produccion: total(ejecutar(caso('CASO-004'), cfg, { congelado: true })),
            trabajo_que_aun_no_entra: total(ejecutar(caso('CASO-057'), cfg, { enProduccion: (w) => w.tipo === 'implantes', recotizar: (w) => w.tipo === 'fija' })) };
    }, { orden_en_produccion: { bloqueo: 'PRECIO_CONGELADO' }, trabajo_que_aun_no_entra: { bloqueo: 'PRECIO_CONGELADO' } });
    add('S-31', 'R-111', 'Sin la política del descuento del dentista configurada, no se cotiza (409 CONFIGURACION_PENDIENTE)', () => total(ejecutar(caso('CASO-004'), construirConfiguracion({ descuentoDentista: null }))),
        { bloqueo: 'CONFIGURACION_PENDIENTE' });
    add('S-32', 'R-107 · DP3', 'Descuento del dentista con precio especial: si no aplica sobre el especial, la base excluye esas líneas (S-11 + 10 % → 3,780 − 123 = 3,657; si aplica: 3,780 − 378 = 3,402)', () => {
        const run = (sobreEspecial) => {
            const cfg = construirConfiguracion({ descuentoDentista: { activo: true, aplicaSobrePrecioEspecial: sobreEspecial } });
            cfg.especiales.set('DOC-04', new Map([['fija/zirconia_monolitica', aCentavos('850')]]));
            cfg.doctores.get('DOC-04').descuentoPct = aPct('10');
            return fmt(ejecutar(caso('CASO-008'), cfg).res.total);
        };
        return { no_aplica_sobre_especial: run(false), aplica_sobre_especial: run(true) };
    }, { no_aplica_sobre_especial: '3657.00', aplica_sobre_especial: '3402.00' });
    add('S-33', '§7.5 · H-24', '«Ambas» sin base inferior se bloquea: cada prótesis lleva sus datos (CASO-063 sin base inferior; LABDEN copiaba la superior, sonda S7)', () => {
        const c = caso('CASO-063'); delete c.trabajo.material_base_inferior;
        return total(ejecutar(c, construirConfiguracion()));
    }, { bloqueo: 'FALTA_BASE' });
    add('S-34', '§7.2 · DP24', 'Puente sin pilar se bloquea (CASO-042 con 45, 46 y 47 ausentes)', () => {
        const c = caso('CASO-042'); c.trabajo.dientes = [45, 46, 47].map((d) => ({ diente: d, ausente: true }));
        return total(ejecutar(c, construirConfiguracion()));
    }, { bloqueo: 'PUENTE_SIN_PILAR' });
    add('S-35', '§7.5 · DP11, DP23', 'Posiciones 1 a 7 de ambos lados + gancho en el 18: no se sugiere «total»; 14 piezas → parcial acrílica bilateral 8 o más = 2,700', () => {
        const c = caso('CASO-019');
        c.trabajo.dientes_a_reponer = [11, 12, 13, 14, 15, 16, 17, 21, 22, 23, 24, 25, 26, 27].map((d) => ({ diente: d, material_reposicion: { codigo: 'dientes_stock' } }));
        c.trabajo.ganchos = [{ diente: 18, gancho: { codigo: 'gancho_forjado' } }];
        const r = ejecutar(c, construirConfiguracion());
        return r.ok ? { total: fmt(r.res.total), sugiere_total: r.res.avisos.some((a) => a.includes('se sugiere «total»')) } : bloqueo(r);
    }, { total: '2700.00', sugiere_total: false });
    add('S-36', 'R-92 · C17', 'Cantidad no válida se rechaza con mensaje, no se corrige (aparato con cantidad 0)', () => {
        const c = caso('CASO-048'); c.trabajo.aparatos[0].cantidad = 0;
        return total(ejecutar(c, construirConfiguracion()));
    }, { bloqueo: 'CANTIDAD_INVALIDA' });
    add('S-37', 'R-106 · H-13', 'Ajuste por línea con motivo en lugar de importe manual: CASO-048 + 150 por ajuste («dificultad», ejemplo) = 1,050; sin motivo se rechaza', () => {
        const a = ejecutar(caso('CASO-048'), construirConfiguracion(), { ajustes: [{ codigo: 'hawley_tornillo', monto: '150', motivo: 'dificultad (ejemplo)' }] });
        const b = ejecutar(caso('CASO-048'), construirConfiguracion(), { ajustes: [{ codigo: 'hawley_tornillo', monto: '150' }] });
        return { con_motivo: fmt(a.res.total), sin_motivo: b.ok ? 'acepta' : b.bloqueo };
    }, { con_motivo: '1050.00', sin_motivo: 'MOTIVO_REQUERIDO' });
    // ---- S-38 a S-44: «a mano (pendiente en la calculadora)» en v1; aquí se corren (DEC-CAP-109).
    add('S-38', 'R-29 y R-130 · C8, DP14', 'CASO-029 como dos trabajos, con 30 % de urgencia solo en la provisional: 2,700 × 30 % = 810 → 7,800 + 3,510 = 11,310', () => {
        const r = ejecutar(caso('CASO-029'), construirConfiguracion(), { urgencia: (w) => (w.modalidad === 'provisional' ? { pct: 30 } : null) });
        return r.ok ? { trabajos: r.res.trabajos.map((w) => `${w.tipo} ${w.modalidad}:${fmt(w.total)}`), recargo: fmt(r.res.recargo), total: fmt(r.res.total) } : bloqueo(r);
    }, { trabajos: ['fija definitiva:7800.00', 'fija provisional:3510.00'], recargo: '810.00', total: '11310.00' });
    const porPapel = (pontico) => { // R-100 · DP24 (ejemplo): el puente cobra por papel: pilar 450 y póntico 400
        const cfg = construirConfiguracion();
        const p = cfg.catalogo.get('fija/puente'); p.unidad = 'papel_puente';
        p.precios = new Map([['pilar_puente', aCentavos('450')], ...(pontico ? [['pontico', aCentavos('400')]] : [])]);
        cfg.doctores.get('DOC-04').segmento = null; // a precio de lista, sin el segmento Convenio
        return ejecutar(caso('CASO-008'), cfg);
    };
    add('S-39', 'R-100 y R-99 · DP24', 'CASO-008 a precio de lista, con el puente cobrado por papel: pilar 450 y póntico 400 (ejemplo); 46 y 48 pilares, 47 póntico: 2 × 450 + 1 × 400 + 3 × 900 de zirconia = 4,000', () => {
        const r = porPapel(true);
        return r.ok ? { lineas: precios(r).map((l) => `${l.price_key === 'unico' ? l.codigo : l.price_key} ${l.cantidad} × ${fmt(l.precio_unitario)}`), total: fmt(r.res.total) } : bloqueo(r);
    }, { lineas: ['pilar_puente 2 × 450.00', 'pontico 1 × 400.00', 'zirconia_monolitica 3 × 900.00'], total: '4000.00' });
    add('S-40', 'R-100 y R-102 · C2, DP24', 'S-39 sin precio de póntico: «sin cotizar» (V-092)', () => total(porPapel(false)),
        { estado: 'sin_cotizar', pendientes: ['PRECIOS_PENDIENTES'] });
    add('S-41', 'R-104 y R-105 · DP6', 'CASO-069 con su descuento de 800; el precio del Hyrax baja a 700 en el catálogo (ejemplo) y se recotiza: el descuento heredado no se recorta', () => {
        const previo = ejecutar(caso('CASO-069'), construirConfiguracion()).res;
        const cfg = construirConfiguracion(); fijarPrecio(cfg, 'ortodoncia/hyrax_2_bandas', '700');
        const c = caso('CASO-069'); c.trabajo.descuentos_por_linea = [];
        return total(ejecutar(c, cfg, { descuentosHeredados: previo.descuentos }));
    }, { bloqueo: 'DESCUENTO_MAYOR_QUE_LINEA' });
    add('S-42', 'R-108 y R-109 · DP2, DEC-CAP-50', 'Un trabajo urgente cuyo importe ya calculado es 1,500 (CASO-054 de Convenio: corona 360 + zirconia 810 por segmento, + 330 de ajuste con motivo, ejemplo), con 20 %: 1,500 + 300 = 1,800, con el renglón «Urgencia 20 % sobre $1,500» al final (forma de R-109: «… = $300»)', () => {
        const r = ejecutar(caso('CASO-054'), construirConfiguracion(), { urgencia: () => ({ pct: 20 }), ajustes: [{ codigo: 'corona', monto: '330', motivo: 'ejemplo de David (DEC-CAP-50)' }] });
        if (!r.ok) return bloqueo(r);
        const w = r.res.trabajos[0], rf = w.renglones_finales;
        return { base: fmt(w.base_recargo), recargo: fmt(w.recargo), total: fmt(r.res.total), renglon: w.recargo_regla,
            al_final: rf.at(-2).renglon === w.recargo_regla && rf.at(-1).renglon === 'Total del trabajo' };
    }, { base: '1500.00', recargo: '300.00', total: '1800.00', renglon: 'Urgencia 20 % sobre $1,500.00 = $300.00', al_final: true });
    add('S-43', 'R-130 · DP1, DEC-CAP-62', 'CASO-007 con 30.5 % y con 30.125 %: 900 × 30.5 % = 274.50 → 1,174.50; 30.125 se rechaza, sin recortar', () => {
        const a = caso('CASO-007'); a.recargo_urgencia_pct = '30.5';
        const b = caso('CASO-007'); b.recargo_urgencia_pct = '30.125';
        const ra = ejecutar(a, construirConfiguracion()), rb = ejecutar(b, construirConfiguracion());
        return { con_30_5: ra.ok ? { recargo: fmt(ra.res.recargo), total: fmt(ra.res.total) } : bloqueo(ra), con_30_125: rb.ok ? { total: fmt(rb.res.total) } : bloqueo(rb) };
    }, { con_30_5: { recargo: '274.50', total: '1174.50' }, con_30_125: { bloqueo: 'FORMATO_INVALIDO' } });
    add('S-44', 'R-235 · DP6, DEC-CAP-110', 'CASO-069 con su descuento de 800; se cambia el aparato por otro de 700 (Placa Hawley simple, ejemplo) y se guarda: el descuento se quita con aviso (V-319); 700, sin bloqueo', () => {
        const previo = ejecutar(caso('CASO-069'), construirConfiguracion()).res;
        const c = caso('CASO-069'); c.trabajo.descuentos_por_linea = []; c.trabajo.aparatos = [{ codigo: 'hawley_simple', cantidad: 1 }];
        const r = ejecutar(c, construirConfiguracion(), { descuentosHeredados: previo.descuentos });
        return r.ok ? { total: fmt(r.res.total), descuento_quitado: r.res.descuentos_quitados.length === 1,
            aviso: r.res.avisos.find((a) => a.includes('V-319')) ?? null } : bloqueo(r);
    }, { total: '700.00', descuento_quitado: true, aviso: 'El descuento de Hyrax con 2 bandas se quitará porque cambió el concepto. (R-235, V-319, aviso)' });
    return S;
}

// ------------------------------------------------------------------ comprobaciones de DEC-CAP-109 (no son sondas de §7.10)
// Lo que el 70/70 no prueba porque cuadra por construcción: el material dado de alta en Implantes y el puente provisional
// tienen el mismo precio que su gemelo de Vértice. Se cambia uno solo y se mira qué casos se mueven. También R-235 con el
// material (CA-235, CASO-021), V-142, R-45 (material ficticio en $0) y V-154. K-10 (revisión del 2026-10-05): el encerado
// con restoration_kind = no_aplica no cuenta para el anti doble cobro (R-46). Ninguna es sonda de §7.10.
function comprobaciones() {
    const C = [];
    const add = (id, reglas, que, fn, esperado) => {
        let obtenido; try { obtenido = fn(); } catch (e) { obtenido = { error_programa: e.message }; }
        C.push({ id, reglas, que_prueba: que, esperado, obtenido, pasa: coincide(esperado, obtenido) });
    };
    const tot = (id, cfg, op) => { const r = ejecutar(caso(id), cfg, op); return r.ok ? fmt(r.res.total) : r.bloqueo; };
    add('K-01', 'C9 · §7.4 · §5.7', 'Zirconia de Implantes a 1,000 (ejemplo): CASO-017 pasa a 6,600; CASO-043 (Fija) sigue en 6,500', () => {
        const cfg = construirConfiguracion(); fijarPrecio(cfg, 'implantes/zirconia_monolitica', '1000');
        return { 'CASO-017': tot('CASO-017', cfg), 'CASO-043': tot('CASO-043', cfg) };
    }, { 'CASO-017': '6600.00', 'CASO-043': '6500.00' });
    add('K-02', 'C9 · §7.4 · §5.7', 'Zirconia de Fija a 1,000 (ejemplo): CASO-043 pasa a 7,000; CASO-017 (Implantes) sigue en 6,300', () => {
        const cfg = construirConfiguracion(); fijarPrecio(cfg, 'fija/zirconia_monolitica', '1000');
        return { 'CASO-017': tot('CASO-017', cfg), 'CASO-043': tot('CASO-043', cfg) };
    }, { 'CASO-017': '6300.00', 'CASO-043': '7000.00' });
    add('K-03', 'DP4 · R-68 · §7.3', 'Puente provisional a 500 (ejemplo): CASO-003 pasa a 4,000; el puente genérico a 500 no lo mueve y sí mueve CASO-042', () => {
        const a = construirConfiguracion(); fijarPrecio(a, 'fija/puente_provisional', '500');
        const b = construirConfiguracion(); fijarPrecio(b, 'fija/puente', '500');
        return { provisional_500: tot('CASO-003', a), generico_500: { 'CASO-003': tot('CASO-003', b), 'CASO-042': tot('CASO-042', b) } };
    }, { provisional_500: '4000.00', generico_500: { 'CASO-003': '3600.00', 'CASO-042': '4200.00' } });
    add('K-04', 'R-235 · R-104 · CA-235', 'CASO-021 con su 16.7 % en la zirconia del puente; se cambia el material a zirconia multicapa: el descuento se quita con aviso «cambió el material»; 1,800 + 4 × 1,200 = 6,600', () => {
        const previo = ejecutar(caso('CASO-021'), construirConfiguracion()).res;
        const c = caso('CASO-021'); c.trabajo.descuentos_por_linea = []; c.trabajo.puentes[0].material = { codigo: 'zirconia_multicapa' };
        const r = ejecutar(c, construirConfiguracion(), { descuentosHeredados: previo.descuentos });
        return r.ok ? { total: fmt(r.res.total), quitado_porque: r.res.descuentos_quitados.map((q) => q.porque_cambio.join(' y ')) } : bloqueo(r);
    }, { total: '6600.00', quitado_porque: ['el material'] });
    add('K-05', 'R-235 · R-29 · §5.7', 'CASO-004 con 10 % en el metal-porcelana (ejemplo); se cambia a zirconia monolítica: la línea conserva su clave y el descuento se quita «porque cambió el material»; 400 + 900 = 1,300', () => {
        const previo = ejecutar(caso('CASO-004'), construirConfiguracion(), { descuentosExtra: [{ concepto: { codigo: 'metal_porcelana' }, porcentaje: 10, motivo: 'ejemplo' }] }).res;
        const c = caso('CASO-004'); c.trabajo.dientes[0].material = { codigo: 'zirconia_monolitica' };
        const r = ejecutar(c, construirConfiguracion(), { descuentosHeredados: previo.descuentos });
        return r.ok ? { total: fmt(r.res.total), quitado_porque: r.res.descuentos_quitados.map((q) => q.porque_cambio.join(' y ')) } : bloqueo(r);
    }, { total: '1300.00', quitado_porque: ['el material'] });
    add('K-06', 'R-45 · V-142', 'CASO-002 con zirconia en el provisional impreso (que incluye su material): se bloquea, no se ignora', () => {
        const c = caso('CASO-002'); c.trabajo.dientes[0].material = { codigo: 'zirconia_monolitica' };
        return total1(ejecutar(c, construirConfiguracion()));
    }, { bloqueo: 'MATERIAL_INCLUIDO' });
    add('K-07', 'R-45 · V-126 · DP4', 'CASO-042 con «Cera o resina de diagnóstico (incluida)» como material del puente: material ficticio en $0, no es la forma (a)', () => {
        const c = caso('CASO-042'); c.trabajo.puentes[0].material = { codigo: 'cera_diagnostico' };
        return total1(ejecutar(c, construirConfiguracion()));
    }, { bloqueo: 'MATERIAL_REQUERIDO' });
    add('K-08', 'R-71 · V-154', 'CASO-019 (parcial superior) con el 36 marcado para reponer: el servidor no guarda una prótesis con dientes de dos arcadas', () => {
        const c = caso('CASO-019'); c.trabajo.dientes_a_reponer.push({ diente: 36, material_reposicion: { codigo: 'dientes_stock' } });
        return total1(ejecutar(c, construirConfiguracion()));
    }, { bloqueo: 'DIENTE_DE_OTRA_ARCADA' });
    add('K-09', 'R-114 · R-104 · §7.0', 'Repetición de CASO-004 con «descuento 50 %» (ejemplo) y 60 % de descuento en la corona: el 60 % es de la mitad que queda (200 → 120); 400 − 200 − 120 + 700 − 350 = 430', () => {
        const r = ejecutar(caso('CASO-004'), construirConfiguracion({ motivosRepeticion: MOTIVOS_EJEMPLO }),
            { repeticion: { original: 'V-0004', motivo: 'ajuste_compartido' }, descuentosExtra: [{ concepto: { codigo: 'corona' }, porcentaje: 60, motivo: 'ejemplo' }] });
        return r.ok ? { descuento_corona: fmt(precios1(r)[0].descuento), total: fmt(r.res.total) } : bloqueo(r);
    }, { descuento_corona: '120.00', total: '430.00' });
    add('K-10', 'R-46 · §5.5 restoration_kind · V-111', 'CASO-004 con encerado diagnóstico en el mismo diente que la corona: el encerado declara restoration_kind = no_aplica (ejemplo), no fabrica la pieza y no cuenta para el anti doble cobro; 400 + 700 + 150 = 1,250. Control: si el encerado se declarara «definitiva», se bloquearía PIEZA_DUPLICADA', () => {
        const c = caso('CASO-004'); c.trabajo.dientes[0].tratamientos.push({ codigo: 'encerado_diagnostico' });
        const control = construirConfiguracion(); control.catalogo.get('fija/encerado_diagnostico').modalidad = 'definitiva';
        return { encerado_no_aplica: total1(ejecutar(c, construirConfiguracion())), encerado_definitiva: total1(ejecutar(clonar(c), control)) };
    }, { encerado_no_aplica: { estado: 'cotizada', total: '1250.00' }, encerado_definitiva: { bloqueo: 'PIEZA_DUPLICADA' } });
    return C;
}
const total1 = (r) => (r.ok ? (r.res.total === null ? { estado: r.res.estado, pendientes: r.res.pendientes.map((p) => p.codigo) } : { estado: r.res.estado, total: fmt(r.res.total) }) : bloqueo(r));
const precios1 = (r) => r.res.trabajos.flatMap((w) => w.precios);

// ------------------------------------------------------------------ lote de los 70 casos
function main() {
    const cfg = construirConfiguracion();
    let v1 = null;
    try { v1 = new Map(JSON.parse(fs.readFileSync(V1, 'utf8')).casos.map((x) => [x.id, x])); } catch { v1 = null; }
    const filas = [];
    for (const c of CASOS) {
        const esp = c.esperado;
        const fila = { id: c.id, tipo_vertice: c.tipo_trabajo, estado_final: c.estado_final,
            esperado: { subtotal: fmt(aCentavos(esp.subtotal)), recargo: fmt(aCentavos(esp.recargo_urgencia ?? 0)), total: fmt(aCentavos(esp.total)), saldo: fmt(aCentavos(esp.saldo)) } };
        const r = ejecutar(c, cfg);
        if (!r.ok) { fila.bloqueo = { codigo: r.bloqueo, codigo_spec: r.bloqueo_spec, mensaje: r.mensaje }; fila.coincide = { total: false }; filas.push(fila); continue; }
        const res = r.res;
        const { difs, forma } = compararDesglose(res, esp);
        fila.spec = resultadoJSON(res);
        fila.finanzas = finanzas(c, res);
        fila.coincide = {
            subtotal: res.subtotal === aCentavos(esp.subtotal),
            recargo: res.recargo === aCentavos(esp.recargo_urgencia ?? 0),
            total: res.total === aCentavos(esp.total),
            desglose_por_concepto: difs.length === 0,
            saldo: fila.finanzas.saldo === fmt(aCentavos(esp.saldo)),
        };
        fila.trabajos_spec = res.trabajos.map((w) => w.etiqueta);
        fila.diferencias_de_dinero = difs;
        fila.diferencias_de_forma = forma;
        fila.cambios_frente_a_v1 = cambiosFrenteAV1(fila, res, v1?.get(c.id));
        fila.datos_que_el_caso_no_trae = [
            ...(c.trabajo.descuentos_por_linea ?? []).map((d) => ({ dato: 'motivo del descuento', regla: 'R-104 · R-236 · V-324', detalle: `descuento de ${d.concepto.codigo}` })),
            ...res.datos_faltantes];
        filas.push(fila);
    }
    const n = filas.length;
    const cuenta = (k) => filas.filter((x) => x.coincide[k]).length;
    const diferenciasTotal = filas.filter((x) => !x.coincide.total).map((x) => ({ id: x.id, esperado: x.esperado.total, spec: x.spec?.total ?? null, bloqueo: x.bloqueo ?? null }));
    const diferenciasSaldo = filas.filter((x) => x.finanzas && !x.coincide.saldo).map((x) => ({ id: x.id, esperado: x.esperado.saldo, spec: x.finanzas.saldo, motivo: x.finanzas.nota }));
    const agrupar = (lista) => {
        const g = {};
        for (const [id, f] of lista) { const k = f.tipo ?? f.que; (g[k] ??= { regla: new Set(), casos: [], detalle: [] }); g[k].regla.add(f.regla); if (!g[k].casos.includes(id)) g[k].casos.push(id); g[k].detalle.push(`${id} · ${f.detalle}`); }
        return Object.fromEntries(Object.entries(g).map(([k, v]) => [k, { regla: [...v.regla].join(' | '), casos: v.casos, renglones: v.detalle.length, detalle: v.detalle }]));
    };
    const forma = agrupar(filas.flatMap((x) => (x.diferencias_de_forma ?? []).map((f) => [x.id, f])));
    const frenteV1 = agrupar(filas.flatMap((x) => (x.cambios_frente_a_v1 ?? []).map((f) => [x.id, f])));
    const faltan = agrupar(filas.flatMap((x) => (x.datos_que_el_caso_no_trae ?? []).map((f) => [x.id, { tipo: f.dato, regla: f.regla, detalle: f.detalle }])));
    const multiTrabajo = filas.filter((x) => (x.trabajos_spec ?? []).length > 1).map((x) => `${x.id}: ${x.trabajos_spec.join(' + ')}`);
    const avisos = filas.flatMap((x) => (x.spec?.trabajos ?? []).flatMap((w) => (w.avisos ?? []).map((a) => `${x.id} · trabajo ${w.trabajo} · ${a}`)));
    const S = sondas();
    const K = comprobaciones();
    const segmentos = verificarSegmentos(cfg);
    const resumen = {
        casos: n, subtotal: `${cuenta('subtotal')}/${n}`, recargo: `${cuenta('recargo')}/${n}`, total: `${cuenta('total')}/${n}`,
        desglose_por_concepto: `${cuenta('desglose_por_concepto')}/${n}`, saldo: `${cuenta('saldo')}/${n}`,
        bloqueos: filas.filter((x) => x.bloqueo).length, trabajos: filas.reduce((s, x) => s + (x.trabajos_spec?.length ?? 0), 0),
        ordenes_con_varios_trabajos: multiTrabajo.length,
        sondas: `${S.filter((s) => s.pasa).length}/${S.length}`,
        comprobaciones_dec_cap_109: `${K.filter((k) => k.pasa).length}/${K.length}`,
        segmentos: segmentos.map((s) => `${s.segmento} ${s.reproducidos}/${s.precios_en_lista} con ${s.excepciones.length} excepciones`).join(' · '),
    };
    const salida = {
        clave: 'calc-spec', version: 2, fecha: '2026-10-05',
        descripcion: 'Verificación de las reglas de precio de la SPEC de Captura de orden (R-29, R-45, R-90 a R-111, R-130, R-235 y §7) sobre los 70 casos de Vértice, con un trabajo por UP y las clases de §5.5 (DEC-CAP-109). No es código del sistema. Configuración de Vértice: (ejemplo).',
        fuentes: { casos: path.relative(HERE, path.join(DIR, '2_casos.json')), catalogo: path.relative(HERE, path.join(DIR, '1_laboratorio_y_catalogo.json')), base: 'calc-leeme.mjs (archivado fuera del repositorio)', version_anterior: 'calc-spec-v1.mjs · resultados-spec-v1.json (archivados fuera del repositorio)' },
        configuracion_de_ejemplo: {
            clases: Object.fromEntries(['principal', 'material', 'extra'].map((k) => [k, [...cfg.catalogo.values()].filter((c) => c.clase === k).length])),
            conceptos_por_tipo: [...cfg.catalogo.values()].reduce((m, c) => ({ ...m, [c.tipo]: (m[c.tipo] ?? 0) + 1 }), {}),
            materiales_dados_de_alta_en_implantes: [...cfg.catalogo.values()].filter((c) => c.alta_en_implantes).map((c) => c.key),
            conceptos_de_ejemplo: [...cfg.catalogo.values()].filter((c) => c.ejemplo).map((c) => `${c.key}: ${c.nombre}, ${fmt(c.precios.get('unico'))} (ejemplo)`),
            segmentos: [...cfg.segmentos.values()].map((g) => ({ segmento: `${g.nombre} (ejemplo)`, regla: `-${fmtPct(g.pct)} %`, paso: g.paso, alcance: [...g.alcance],
                excepciones: [...g.excepciones].map(([k, v]) => `${k} = ${fmt(v)} (ejemplo)`) })),
            servicios_digitales: `${[...SERVICIOS_DIGITALES].join(', ')} → tipo Servicios (ejemplo, DP29)`,
            servicios_sobre_un_trabajo: `${[...SERVICIOS_SOBRE_TRABAJO].join(', ')} → tipo Servicios, por cantidad (ejemplo, R-88, DP29)`,
            no_fabrican_pieza: `${[...NO_FABRICA_PIEZA].join(', ')}: restoration_kind = no_aplica, no cuentan para el anti doble cobro (ejemplo, R-46)`,
            implantes: `${[...IMPLANTES].join(', ')} → tipo Implantes (ejemplo, DP29, C9)`,
            removible: Object.values(TABLAS_REMOVIBLE).map((t) => `${t.nombre}: cortes [${t.cortes.join(', ')}] (ejemplo)`),
            guardas_arcadas: `las ${cfg.guardasArcadas.size} guardas admiten superior e inferior (ejemplo: Vértice no lo declara)`,
            descuento_dentista: 'desactivado (ejemplo: los 32 dentistas de Vértice tienen 0 %)',
            forma_a_del_puente_provisional: `«${MATERIAL_PROVISIONAL_VERTICE}» sobre el puente genérico → ${cfg.puenteProvisional} (ejemplo, DP4)`,
            unidades_declaradas: Object.entries(UNIDAD_DECLARADA).map(([k, v]) => `${k}: ${v} (ejemplo)`),
        },
        resumen,
        diferencias_de_total: diferenciasTotal,
        diferencias_de_saldo: diferenciasSaldo,
        diferencias_de_forma: forma,
        cambios_frente_a_v1: frenteV1,
        datos_que_los_casos_no_traen: faltan,
        ordenes_con_varios_trabajos: multiTrabajo,
        avisos_en_los_casos: avisos,
        segmentos_como_regla: segmentos,
        sondas: S,
        comprobaciones_dec_cap_109: K,
        casos: filas,
    };
    fs.writeFileSync(OUT, JSON.stringify(salida, (k, v) => (typeof v === 'bigint' ? fmt(v) : v), 2));
    console.log(`calc-spec v2 · ${n} casos · ${resumen.trabajos} trabajos · subtotal ${resumen.subtotal} · recargo ${resumen.recargo} · total ${resumen.total} · desglose por concepto ${resumen.desglose_por_concepto} · saldo ${resumen.saldo} · bloqueos ${resumen.bloqueos} · sondas ${resumen.sondas} · comprobaciones ${resumen.comprobaciones_dec_cap_109}`);
    for (const d of diferenciasTotal) console.log(`TOTAL ${d.id}: esperado ${d.esperado} · SPEC ${d.spec}${d.bloqueo ? ` · bloqueo ${d.bloqueo.codigo}: ${d.bloqueo.mensaje}` : ''}`);
    for (const d of diferenciasSaldo) console.log(`SALDO ${d.id}: esperado ${d.esperado} · SPEC ${d.spec} · ${d.motivo}`);
    for (const x of filas) if (x.diferencias_de_dinero?.length) console.log(`DESGLOSE ${x.id}: ${x.diferencias_de_dinero.join(' | ')}`);
    for (const [k, v] of Object.entries(forma)) console.log(`FORMA ${k} [${v.regla}]: ${v.casos.join(', ')}`);
    for (const [k, v] of Object.entries(frenteV1)) console.log(`FRENTE A V1 ${k} [${v.regla}]: ${v.casos.join(', ')}`);
    for (const [k, v] of Object.entries(faltan)) console.log(`FALTA ${k} [${v.regla}]: ${v.casos.join(', ')}`);
    for (const k of K) if (!k.pasa) console.log(`COMPROBACIÓN ${k.id} NO PASA: esperado ${JSON.stringify(k.esperado)} · obtenido ${JSON.stringify(k.obtenido)}`);
    for (const s of S) if (!s.pasa) console.log(`SONDA ${s.id} NO PASA: esperado ${JSON.stringify(s.esperado)} · obtenido ${JSON.stringify(s.obtenido)}`);
    for (const sg of segmentos) console.log(`SEGMENTO ${sg.segmento}: ${sg.reproducidos}/${sg.precios_en_lista} reproducidos · distintos ${sg.distintos.length} · excepciones ${sg.excepciones.length} · fuera de alcance ${sg.precios_de_segmento_fuera_del_alcance.length} · materiales en Implantes ${sg.materiales_dados_de_alta_en_implantes.filter((x) => x.coincide).length}/${sg.materiales_dados_de_alta_en_implantes.length} · faltan ${sg.conceptos_en_alcance_sin_precio_de_segmento.length}`);
}

export { Bloqueo, precioPorRegla, porcentajeDe, aCentavos, aPct, fmt };
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
