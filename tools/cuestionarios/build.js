// Genera html/<area>.html desde json/<area>.json (Node, sin dependencias)
const fs = require('fs'), path = require('path');
const D = __dirname;
fs.mkdirSync(path.join(D, 'html'), { recursive: true });
// Sin lo ya contestado (David, 2026-11-27): el laboratorio solo ve lo que le falta contestar; el registro completo sigue en
// docs/PREGUNTAS-LABORATORIO.md. Tampoco ve ids de otras preguntas, archivos, letras de opción ni estados internos.
const CSS = `
/* Layout: una columna de lectura con lo que falta contestar; cada pregunta es una ficha con opciones y campo libre. */
:root{
  --bg:#f5f7f8; --panel:#ffffff; --ink:#18232a; --muted:#5b6a73; --line:#d9e1e5;
  --accent:#0d6e7a; --accent-soft:#e2f1f2; --accent-ink:#ffffff;
  --ok:#2f7d4f; --ok-soft:#e3f2e8; --warn:#9a6a12; --warn-soft:#f8efd9;
  --font-display:"Bricolage Grotesque","Avenir Next","Segoe UI",system-ui,sans-serif;
  --font-body:"Atkinson Hyperlegible","Segoe UI",system-ui,sans-serif;
  --r:10px;
}
@media (prefers-color-scheme: dark){:root:not([data-theme="light"]){
  --bg:#10171b; --panel:#172126; --ink:#e3eaed; --muted:#97a8b0; --line:#2a3840;
  --accent:#5cc3cd; --accent-soft:#16343a; --accent-ink:#0b1c20;
  --ok:#74c895; --ok-soft:#183324; --warn:#e2b45c; --warn-soft:#3a2e15; color-scheme:dark}}
:root[data-theme="dark"]{
  --bg:#10171b; --panel:#172126; --ink:#e3eaed; --muted:#97a8b0; --line:#2a3840;
  --accent:#5cc3cd; --accent-soft:#16343a; --accent-ink:#0b1c20;
  --ok:#74c895; --ok-soft:#183324; --warn:#e2b45c; --warn-soft:#3a2e15; color-scheme:dark}
*{box-sizing:border-box}
body{background:var(--bg);color:var(--ink);font-family:var(--font-body);font-size:16px;line-height:1.55;
  padding-left:max(16px,env(safe-area-inset-left,0px));padding-right:max(16px,env(safe-area-inset-right,0px));padding-block:20px 56px}
h1,h2,h3{font-family:var(--font-display);text-wrap:balance;margin:0;line-height:1.2}
.wrap{max-width:860px;margin:0 auto;display:flex;flex-direction:column;gap:18px}
header.top h1{font-size:1.75rem;font-weight:700}
header.top p{margin:6px 0 0;color:var(--muted);max-width:64ch}
.progreso{display:flex;gap:8px 16px;flex-wrap:wrap;align-items:center;font-size:.92rem;color:var(--muted)}
.progreso b{color:var(--ink);font-variant-numeric:tabular-nums}
.barra{flex:1 1 160px;height:8px;background:var(--line);border-radius:99px;overflow:hidden;min-width:120px}
.barra i{display:block;height:100%;background:var(--ok);width:0;transition:width .3s}
.guardado{font-size:.85rem}
.progreso [hidden]{display:none}
.aviso{background:var(--warn-soft);border-radius:var(--r);padding:10px 14px;font-size:.92rem}
.grupo{display:grid;gap:14px}
.grupo>.rotulo{display:grid;gap:2px;padding-top:10px}
.grupo>.rotulo h2{font-size:1.25rem}
.grupo>.rotulo p{margin:0;color:var(--muted);font-size:.92rem}
article.ficha{background:var(--panel);border:1px solid var(--line);border-radius:var(--r);padding:22px clamp(14px,3vw,28px);display:grid;gap:16px;min-width:0}
.meta{display:flex;flex-wrap:wrap;gap:8px;align-items:center;font-size:.82rem}
.chip{border:1px solid var(--line);border-radius:999px;padding:2px 10px;color:var(--muted);font-variant-numeric:tabular-nums}
article.ficha h3{font-size:1.3rem}
.pregunta{margin:0;font-size:1.05rem;font-weight:700;max-width:66ch}
.hoy{background:var(--bg);border-radius:8px;padding:10px 14px;font-size:.93rem;max-width:72ch;overflow-wrap:anywhere}
.hoy h4,.sub h4{margin:0 0 2px;font-family:var(--font-body);font-size:.76rem;text-transform:uppercase;letter-spacing:.07em;color:var(--accent)}
.hoy p{margin:0}
.explica{border-left:3px solid var(--accent);padding:2px 0 2px 14px;max-width:70ch;display:grid;gap:8px}
.explica h4{margin:0;font-family:var(--font-body);font-size:.76rem;text-transform:uppercase;letter-spacing:.07em;color:var(--accent)}
.explica p{margin:0}
.subs{display:grid;gap:12px}
.sub{display:grid;gap:6px;min-width:0}
.sub label{font-weight:700;display:flex;gap:8px;max-width:66ch}
.sub label .k{color:var(--accent);flex:none}
.opciones{display:grid;gap:8px}
.opciones h4{margin:0;font-family:var(--font-body);font-size:.76rem;text-transform:uppercase;letter-spacing:.07em;color:var(--muted)}
.op{font:inherit;text-align:left;display:flex;gap:12px;align-items:flex-start;width:100%;color:var(--ink);background:var(--panel);
  border:1.5px solid var(--line);border-radius:var(--r);padding:12px 14px;cursor:pointer;min-width:0}
.op:hover{border-color:var(--accent)}
.op[aria-checked="true"]{border-color:var(--accent);background:var(--accent-soft)}
.op .letra{flex:none;width:28px;height:28px;border-radius:50%;border:1.5px solid var(--line);display:grid;place-items:center;font-weight:700;font-size:.9rem}
.op[aria-checked="true"] .letra{background:var(--accent);color:var(--accent-ink);border-color:var(--accent)}
.op .txt{overflow-wrap:anywhere;min-width:0}
.rec{margin-left:8px;font-size:.7rem;text-transform:uppercase;letter-spacing:.06em;background:var(--ok-soft);color:var(--ok);border-radius:999px;padding:1px 8px;vertical-align:middle}
.nota-op{margin:0;font-size:.88rem;color:var(--muted)}
.comentario label{font-weight:700;display:block;margin-bottom:6px}
textarea,input[type=text]{width:100%;font:inherit;color:var(--ink);background:var(--bg);border:1px solid var(--line);border-radius:8px;padding:10px;resize:vertical}
textarea{min-height:76px}
.sub textarea{min-height:60px}
textarea:focus-visible,button:focus-visible,input:focus-visible,a:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
.pie-ficha{display:flex;flex-wrap:wrap;gap:6px 16px;justify-content:space-between;font-size:.85rem;color:var(--muted)}
.estado.err{color:var(--warn);font-weight:700}
.rel{font-size:.85rem;color:var(--muted)}
.pista{margin:0;color:var(--muted);max-width:70ch}
.entrega{background:var(--panel);border:1px solid var(--line);border-radius:var(--r);padding:14px 16px;display:grid;gap:10px;min-width:0}
.entrega.listo{border-color:var(--ok)}
.entrega .ck{display:flex;gap:12px;align-items:flex-start;cursor:pointer}
.entrega .ck input{accent-color:var(--accent);width:20px;height:20px;margin-top:3px;flex:none}
.entrega .ck .cab{display:grid;gap:2px;min-width:0}
.entrega .ck .cab b{font-variant-numeric:tabular-nums}
.entrega .ck .cab span{overflow-wrap:anywhere}
.duda{border:1px dashed var(--accent);border-radius:var(--r);padding:0;background:var(--accent-soft)}
.duda>summary{cursor:pointer;padding:12px 14px;font-weight:700;color:var(--ink);list-style-position:inside;min-height:44px}
.duda[open]>summary{border-bottom:1px solid var(--line)}
.duda .cuerpo{padding:12px 14px;display:grid;gap:10px}
.duda .nota{margin:0;font-size:.85rem;color:var(--muted)}
.duda .hilo{display:grid;gap:10px}
.duda .msg{border-radius:8px;padding:10px 12px;white-space:pre-wrap;overflow-wrap:anywhere;font-size:.95rem}
.duda .msg.yo{background:var(--panel);border:1px solid var(--line)}
.duda .msg.claude{background:var(--bg)}
.duda .msg small{display:block;font-size:.75rem;color:var(--muted);margin-bottom:2px;white-space:normal}
.duda .acciones{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.duda button{font:inherit;min-height:44px;padding:8px 16px;border-radius:8px;border:1.5px solid var(--accent);cursor:pointer}
.duda button.prim{background:var(--accent);color:var(--accent-ink)}
.duda button.sec{background:transparent;color:var(--ink)}
.duda button[disabled]{opacity:.55;cursor:default}
footer.pie{color:var(--muted);font-size:.85rem;border-top:1px solid var(--line);padding-top:14px}
/* Modo wizard (David, 2026-12-17): una pregunta a la vez, con pasos numerados y botones Anterior/Siguiente. */
.wiz-pasos{display:flex;flex-wrap:wrap;gap:6px}
.wiz-pasos button{font:inherit;font-variant-numeric:tabular-nums;min-width:40px;min-height:40px;border-radius:999px;border:1.5px solid var(--line);background:var(--panel);color:var(--ink);cursor:pointer}
.wiz-pasos button.hecha{border-color:var(--ok);background:var(--ok-soft);color:var(--ok);font-weight:700}
.wiz-pasos button[aria-current="step"]{border-color:var(--accent);background:var(--accent);color:var(--accent-ink)}
.wiz-nav{display:flex;gap:10px;justify-content:space-between;align-items:center;flex-wrap:wrap}
.wiz-nav button,.wiz-fin button{font:inherit;min-height:48px;padding:10px 22px;border-radius:8px;border:1.5px solid var(--accent);cursor:pointer}
.wiz-nav button.prim,.wiz-fin button.prim{background:var(--accent);color:var(--accent-ink)}
.wiz-nav button.sec,.wiz-fin button.sec{background:transparent;color:var(--ink)}
.wiz-nav button[disabled]{opacity:.4;cursor:default}
.wiz-fin{background:var(--panel);border:1px solid var(--line);border-radius:var(--r);padding:22px clamp(14px,3vw,28px);display:grid;gap:12px}
.wiz-fin ul{margin:0;padding-left:20px;display:grid;gap:6px}
.wiz-fin li button{min-height:0;padding:2px 0;border:0;background:none;color:var(--accent);text-decoration:underline;text-align:left}
/* Dictado (David, 2026-12-17): micrófono junto a cada campo de respuesta libre; escribe lo que se dicta. */
.dictar{display:flex;gap:6px 12px;align-items:center;flex-wrap:wrap;margin-top:8px}
.mic{font:inherit;min-height:44px;padding:8px 16px;border-radius:999px;border:1.5px solid var(--accent);background:transparent;color:var(--ink);cursor:pointer;display:inline-flex;gap:8px;align-items:center}
.mic svg{width:20px;height:20px;flex:none}
.mic[aria-pressed="true"]{background:#b93a32;border-color:#b93a32;color:#fff}
.mic[aria-pressed="true"] svg{animation:latido 1.2s ease-in-out infinite}
.mic[disabled]{opacity:.45;cursor:default}
.dictar .nota{font-size:.85rem;color:var(--muted)}
@keyframes latido{50%{opacity:.35}}
[hidden]{display:none!important}
@media (prefers-reduced-motion:reduce){*{transition:none!important}}
`;
const JS = `
(function(){
  const DATA = JSON.parse(document.getElementById('datos').textContent);
  const ROL = DATA.rol || 'laboratorio';
  const $ = s => document.querySelector(s);
  const el = (tag, attrs = {}, ...hijos) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'class') n.className = v; else if (k === 'text') n.textContent = v;
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), v); else n.setAttribute(k, v);
    }
    for (const h of hijos) if (h != null) n.append(h);
    return n;
  };
  let db = null, puedeEscribir = true;
  const docs = {};      // respuestas leídas de la base, por id de documento
  const fichas = {};    // docId -> {aplicar, contada, ...}
  const cola = {};      // docId -> promesa (una escritura a la vez por documento)
  const docId = k => k + '--' + ROL;
  let wizPintar = null; // modo wizard: repinta pasos y resumen
  const hora = () => new Date().toLocaleTimeString('es-MX', {hour: '2-digit', minute: '2-digit'});

  function estadoGlobal(txt, err){ const g = $('#guardado'); g.textContent = txt; g.style.color = err ? 'var(--warn)' : 'var(--muted)'; }

  async function escribir(key, datos, estadoEl){
    if (!db || !puedeEscribir){ estadoEl.textContent = 'No se pudo guardar: esta página no tiene acceso para escribir.'; estadoEl.className = 'estado err'; return; }
    estadoEl.className = 'estado'; estadoEl.textContent = 'Guardando…'; estadoGlobal('Guardando…');
    const previa = cola[key] || Promise.resolve();
    cola[key] = previa.then(async () => {
      try {
        await db.collection('respuestas').doc(docId(key)).set(datos);
        docs[docId(key)] = datos;
        estadoEl.textContent = 'Guardado a las ' + hora() + '.'; estadoGlobal('Todo guardado a las ' + hora());
      } catch (e) {
        const c = e && e.code;
        if (c === 'permission_denied' || c === 'invalid_argument') puedeEscribir = false;
        estadoEl.className = 'estado err';
        estadoEl.textContent = c === 'permission_denied' ? 'Esta cuenta solo puede leer. Pida acceso de edición a David.' : 'No se guardó (' + (c || 'error') + '). Intente de nuevo en un momento.';
        estadoGlobal('Algo no se guardó', true);
      }
      pintarCuenta();
    });
  }

  // ---------- Dudas con Claude (David, 2026-12-08) ----------
  // Claude explica la pregunta con el expediente que viene en la página (no lee el repositorio); cada duda y su respuesta
  // se guardan en la colección «dudas» para que David las vea. Si la página no puede preguntar a Claude, el recuadro no aparece.
  const DUDAS = DATA.dudas || null;
  const hilos = {};       // key -> {pintar, cajas}
  const dudasDocs = {};   // id -> datos
  let sample = null;
  function cajaDuda(key, titulo, texto, expediente, tipo){
    if (!DUDAS || !expediente) return null;
    const hilo = el('div', {class: 'hilo', 'aria-live': 'polite'});
    const id = 'd-' + key;
    const ta = el('textarea', {id, placeholder: 'Escriba su duda sobre esta ' + (tipo === 'entrega' ? 'entrega' : 'pregunta') + '.', maxlength: '1500'});
    const btn = el('button', {type: 'button', class: 'prim', text: 'Preguntar a Claude'});
    const stop = el('button', {type: 'button', class: 'sec', text: 'Detener', hidden: ''});
    const msg = el('span', {class: 'nota'});
    const det = el('details', {class: 'duda', hidden: ''},
      el('summary', {text: '¿Tiene dudas de esta ' + (tipo === 'entrega' ? 'entrega' : 'pregunta') + '? Pregúntele a Claude'}),
      el('div', {class: 'cuerpo'},
        el('p', {class: 'nota', text: 'Claude le explica qué se pide y por qué, con lo que sabemos de este punto. No contesta por ustedes: ' + (tipo === 'entrega' ? 'lo que se pide lo mandan ustedes.' : 'la respuesta la escriben ustedes arriba.') + ' Su duda y la respuesta se guardan para que David las vea. Usa su propia cuenta de Claude.'}),
        hilo,
        el('label', {for: id, class: 'nota', text: 'Su duda'}), ta,
        el('div', {class: 'acciones'}, btn, stop, msg)));
    const propias = () => Object.values(dudasDocs).filter(d => d.tema === key).sort((a, b) => (a.fecha || '').localeCompare(b.fecha || ''));
    const burbuja = (cls, quien, txt) => el('div', {class: 'msg ' + cls}, el('small', {text: quien}), document.createTextNode(txt));
    let enCurso = false;
    const pintar = () => {
      if (enCurso) return;
      hilo.replaceChildren();
      for (const d of propias()){
        hilo.append(burbuja('yo', 'Su duda', d.duda));
        hilo.append(burbuja('claude', d.estado === 'para-david' ? 'Claude · pasa a David' : 'Claude', d.respuesta));
      }
    };
    let ctl = null;
    stop.addEventListener('click', () => ctl && ctl.abort());
    btn.addEventListener('click', async () => {
      const duda = ta.value.trim(); if (!duda || !sample) return;
      enCurso = true; btn.disabled = true; stop.hidden = false; msg.textContent = '';
      const yo = burbuja('yo', 'Su duda', duda); const resp = burbuja('claude', 'Claude', 'Pensando…');
      hilo.append(yo, resp);
      const previas = propias().slice(-4);
      const turnos = [{role: 'user', content: DUDAS.reglas + '\\n\\nCONTEXTO GENERAL:\\n' + DUDAS.contexto + '\\n\\n' + (tipo === 'entrega' ? 'ENTREGA' : 'PREGUNTA') + ': ' + titulo + '\\n' + texto + '\\n\\nEXPEDIENTE DE ESTE PUNTO:\\n' + expediente}];
      for (const p of previas) turnos.push({role: 'user', content: 'DUDA DEL LABORATORIO: ' + p.duda}, {role: 'assistant', content: p.respuesta});
      turnos.push({role: 'user', content: 'DUDA DEL LABORATORIO: ' + duda});
      ctl = new AbortController();
      const limpiar = t => t.replace(/\\s*ESTADO:\\s*(RESUELTA|PARA DAVID)\\s*$/i, '').trim();
      const nodoTxt = resp.lastChild;
      try {
        const r = await sample(turnos, {cache: false, signal: ctl.signal, onText: ({text}) => { nodoTxt.textContent = limpiar(text); }});
        const paraDavid = /ESTADO:\\s*PARA DAVID\\s*$/i.test(r.text.trim());
        const respuesta = limpiar(r.text);
        nodoTxt.textContent = respuesta;
        if (paraDavid) resp.firstChild.textContent = 'Claude · pasa a David';
        ta.value = '';
        const datos = {tema: key, rol: ROL, area: DATA.slug, tipo, duda, respuesta, estado: paraDavid ? 'para-david' : 'resuelta', recortada: !!r.truncated, fecha: new Date().toISOString()};
        if (db && puedeEscribir){
          try { const did = key + '--' + ROL + '--' + Date.now().toString(36); await db.collection('dudas').doc(did).set(datos); dudasDocs[did] = datos; msg.textContent = 'Guardada para David.'; }
          catch (e) { msg.textContent = 'La respuesta no se guardó; copie su duda en el recuadro de respuesta.'; }
        } else msg.textContent = 'La respuesta no se guardó: esta cuenta no puede guardar.';
      } catch (e) {
        const c = e && e.code;
        if (c === 'not_granted' || c === 'sampling_disabled' || c === 'not_declared' || c === 'capability_disabled' || c === 'capability_removed'){
          for (const h of Object.values(hilos)) h.det.hidden = true; sample = null; return;
        }
        nodoTxt.textContent = (e && e.text) || '';
        if (c !== 'cancelled') msg.textContent = c === 'rate_limited' ? 'Claude está ocupado o se llegó al límite de uso. Intente más tarde.' : 'Claude no pudo responder. Intente de nuevo en un momento.';
        if (!nodoTxt.textContent) resp.remove();
        ta.value = duda;
      } finally { enCurso = false; btn.disabled = false; stop.hidden = true; }
    });
    hilos[key] = {det, pintar};
    return det;
  }
  function pintarDudas(){ for (const h of Object.values(hilos)) h.pintar(); }

  // ---------- Dictado (David, 2026-12-17) ----------
  // Un micrófono junto a cada campo de respuesta libre: lo dictado se agrega al texto y se guarda como si se escribiera.
  // Primero la capacidad «dictation» del artefacto; si no está (cuentas de fuera de la organización, otros navegadores), el
  // reconocimiento de voz del navegador. Sin ninguno de los dos el micrófono no aparece y se sigue escribiendo.
  const ICONO_MIC = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10a7 7 0 0 0 14 0"/><path d="M12 17v4"/><path d="M8 21h8"/></svg>';
  const mics = [];
  let dict = null, dictModo = '', dictActivo = null, recWeb = null;
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition || null;
  function micPara(ta){
    const txt = el('span', {text: 'Dictar'});
    const b = el('button', {type: 'button', class: 'mic', 'aria-pressed': 'false', 'aria-label': 'Dictar la respuesta con el micrófono'});
    const ico = el('span'); ico.innerHTML = ICONO_MIC; b.append(ico.firstChild, txt);
    const nota = el('span', {class: 'nota', 'aria-live': 'polite'});
    const caja = el('div', {class: 'dictar', hidden: ''}, b, nota);
    const m = {b, txt, nota, caja, ta, base: ''};
    b.addEventListener('click', () => { if (dictActivo === m) detenerDictado(); else if (!dictActivo) empezarDictado(m); });
    mics.push(m);
    return caja;
  }
  function pintarMics(){
    for (const m of mics){
      const activo = dictActivo === m;
      m.b.setAttribute('aria-pressed', String(activo));
      m.txt.textContent = activo ? 'Detener' : 'Dictar';
      m.b.disabled = !!dictActivo && !activo;
      if (activo) m.nota.textContent = 'Escuchando… hable con calma; toque «Detener» al terminar.';
      else if (m.nota.dataset.fija !== '1') m.nota.textContent = '';
    }
  }
  function mostrarMics(si){ for (const m of mics) m.caja.hidden = !si; }
  const ponerTexto = (m, extra) => { m.ta.value = m.base + extra; m.ta.dispatchEvent(new Event('input', {bubbles: true})); };
  const sumarFinal = (m, frase) => { frase = (frase || '').trim(); if (!frase) return; m.base += frase + ' '; ponerTexto(m, ''); };
  function terminarDictado(){
    const m = dictActivo; if (!m) return;
    dictActivo = null; recWeb = null;
    m.ta.value = m.ta.value.replace(/\\s+$/, ''); m.ta.dispatchEvent(new Event('input', {bubbles: true})); m.ta.dispatchEvent(new Event('blur'));
    pintarMics();
  }
  function fallaDictado(m, texto, ocultar){
    if (ocultar){ mostrarMics(false); }
    else { m.nota.dataset.fija = '1'; m.nota.textContent = texto; setTimeout(() => { m.nota.dataset.fija = ''; if (dictActivo !== m) m.nota.textContent = ''; }, 8000); }
    terminarDictado();
  }
  function empezarDictado(m){
    m.base = m.ta.value && !/\\s$/.test(m.ta.value) ? m.ta.value + ' ' : m.ta.value;
    m.nota.dataset.fija = '';
    dictActivo = m; pintarMics();
    if (dictModo === 'claude'){
      dict.start().catch(e => {
        const c = e && e.code;
        if (c === 'not_granted') fallaDictado(m, '', true);
        else fallaDictado(m, c === 'dismissed' ? 'No se dio permiso al micrófono. Toque «Dictar» de nuevo para intentarlo.' : 'No se pudo usar el micrófono. Puede escribir su respuesta.');
      });
      return;
    }
    try {
      const r = new SR(); recWeb = r;
      r.lang = 'es-MX'; r.continuous = true; r.interimResults = true;
      r.onresult = ev => {
        if (dictActivo !== m) return;
        let parcial = '';
        for (let i = ev.resultIndex; i < ev.results.length; i++){
          const res = ev.results[i];
          if (res.isFinal) sumarFinal(m, res[0].transcript); else parcial += res[0].transcript;
        }
        ponerTexto(m, parcial);
      };
      r.onerror = ev => {
        if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') fallaDictado(m, '', true);
        else if (ev.error !== 'no-speech' && ev.error !== 'aborted') fallaDictado(m, 'No se pudo usar el micrófono. Puede escribir su respuesta.');
      };
      r.onend = () => { if (dictActivo === m && recWeb === r) terminarDictado(); };
      r.start();
    } catch (e) { fallaDictado(m, '', true); }
  }
  function detenerDictado(){
    const m = dictActivo; if (!m) return;
    if (dictModo === 'claude') dict.stop().catch(() => {}).finally(() => { if (dictActivo === m) terminarDictado(); });
    else if (recWeb) recWeb.stop(); else terminarDictado();
  }
  function prepararDictado(d){
    if (d){
      dict = d; dictModo = 'claude';
      d.onPartial(({text}) => { if (dictActivo) ponerTexto(dictActivo, text || ''); });
      d.onFinal(({text}) => { if (dictActivo) sumarFinal(dictActivo, text); });
      d.onState(({state}) => { if (state === 'idle') terminarDictado(); else pintarMics(); });
      mostrarMics(true);
    } else if (SR){ dictModo = 'web'; mostrarMics(true); }
  }

  // ---------- Fichas de preguntas ----------
  function fichaPregunta(q){
    const key = q.docId;
    const est = {opcion: '', comentario: '', incisos: {}};
    let temp = null, sucio = false;
    const estado = el('span', {class: 'estado', text: 'Sin respuesta todavía.'});
    const guardar = () => {
      clearTimeout(temp); sucio = false;
      const vacia = !est.opcion && !est.comentario.trim() && !Object.values(est.incisos).some(v => v.trim());
      if (vacia && !docs[docId(key)]) { estado.textContent = 'Sin respuesta todavía.'; pintarCuenta(); return; }
      const d = {tema: key, rol: ROL, area: DATA.slug, opcion: est.opcion, comentario: est.comentario.trim(), actualizado: new Date().toISOString()};
      if (q.incisos.length) d.incisos = Object.fromEntries(q.incisos.map(i => [i.k, (est.incisos[i.k] || '').trim()]));
      escribir(key, d, estado);
    };
    const programar = () => { sucio = true; estado.className = 'estado'; estado.textContent = 'Escribiendo…'; clearTimeout(temp); temp = setTimeout(guardar, 900); pintarCuenta(); };

    const art = el('article', {class: 'ficha', id: 'p-' + key});
    art.append(el('div', {class: 'meta'}, el('span', {class: 'chip', text: q.id}), DATA.grupos ? (q.ficha ? el('span', {class: 'chip', text: 'Ficha: ' + q.ficha}) : null) : el('span', {class: 'chip', text: 'Prioridad ' + q.prioridad})));
    art.append(el('h3', {text: q.titulo}));
    if (q.explica && q.explica.length) art.append(el('div', {class: 'explica'}, el('h4', {text: 'Para entender la pregunta'}), ...q.explica.map(t => { const m = t.match(/^\\*\\*(.+?)\\*\\*\\s*/); return m ? el('p', {}, el('b', {text: m[1]}), ' ' + t.slice(m[0].length)) : el('p', {text: t}); })));
    if (q.pregunta) art.append(el('p', {class: 'pregunta', text: q.pregunta}));
    const refs = {};
    if (q.incisos.length){
      const subs = el('div', {class: 'subs'});
      for (const i of q.incisos){
        const id = 'i-' + key + '-' + i.k;
        const ta = el('textarea', {id, placeholder: 'Su respuesta al inciso (' + i.k + ')'});
        ta.addEventListener('input', () => { est.incisos[i.k] = ta.value; programar(); });
        ta.addEventListener('blur', () => { if (sucio) guardar(); });
        refs['i' + i.k] = ta;
        subs.append(el('div', {class: 'sub'}, el('label', {for: id}, el('span', {class: 'k', text: '(' + i.k + ')'}), el('span', {text: i.texto})), ta, micPara(ta)));
      }
      art.append(subs);
    }
    if (q.hoy) art.append(el('div', {class: 'hoy'}, el('h4', {text: 'Hoy el sistema…'}), el('p', {text: q.hoy})));
    const botones = [];
    if (q.opciones.length){
      const cont = el('div', {class: 'opciones', role: 'radiogroup', 'aria-label': 'Opciones para ' + q.id});
      cont.append(el('h4', {text: DATA.rol === 'david' ? 'Elige una' : 'Elija una opción'}));
      for (const o of q.opciones){
        const b = el('button', {type: 'button', class: 'op', role: 'radio', 'aria-checked': 'false', 'data-k': o.clave},
          el('span', {class: 'letra', 'aria-hidden': 'true'}),
          el('span', {class: 'txt'}, o.titulo, o.sugerida ? el('span', {class: 'rec', text: 'Sugerida'}) : null));
        b.addEventListener('click', () => { est.opcion = est.opcion === o.clave ? '' : o.clave; marcar(); guardar(); });
        botones.push(b); cont.append(b);
      }
      if (q.notaOpciones) cont.append(el('p', {class: 'nota-op', text: 'Además: ' + q.notaOpciones + '.'}));
      art.append(cont);
    }
    const marcar = () => botones.forEach(b => b.setAttribute('aria-checked', String(b.dataset.k === est.opcion)));
    const cid = 'c-' + key;
    const com = el('textarea', {id: cid, placeholder: DATA.rol === 'david' ? 'Tu propia opción, o lo que quieras agregar.' : 'Escriba aquí su propia respuesta, excepciones o lo que falte.'});
    com.addEventListener('input', () => { est.comentario = com.value; programar(); });
    com.addEventListener('blur', () => { if (sucio) guardar(); });
    art.append(el('div', {class: 'comentario'}, el('label', {for: cid, text: DATA.rol === 'david' ? 'Otra opción / comentario' : 'Otra / comentario'}), com, micPara(com)));
    art.append(el('div', {class: 'pie-ficha'}, estado));
    const vista = [].concat(q.explica && q.explica.length ? ['Para entender la pregunta: ' + q.explica.join(' ')] : [], q.pregunta ? [q.pregunta] : [], q.incisos.map(i => 'Inciso (' + i.k + '): ' + i.texto), q.hoy ? ['Hoy el sistema: ' + q.hoy] : [], q.opciones.length ? ['Opciones para elegir: ' + q.opciones.map(o => '«' + o.titulo + '»' + (o.sugerida ? ' (marcada «Sugerida»)' : '')).join('; ')] : []);
    const cd = cajaDuda(key, q.titulo, vista.join('\\n'), q.expediente, 'pregunta'); if (cd) art.append(cd);

    const contada = () => !!(est.opcion || est.comentario.trim() || Object.values(est.incisos).some(v => v.trim()));
    const aplicar = d => {
      if (sucio || (d && document.activeElement && art.contains(document.activeElement) && document.activeElement.tagName === 'TEXTAREA')) { pintarCuenta(); return; }
      est.opcion = d ? d.opcion || '' : ''; est.comentario = d ? d.comentario || '' : ''; est.incisos = Object.assign({}, d && d.incisos);
      com.value = est.comentario; for (const i of q.incisos) refs['i' + i.k].value = est.incisos[i.k] || '';
      marcar();
      if (d && d.actualizado){ estado.className = 'estado'; estado.textContent = 'Guardado el ' + new Date(d.actualizado).toLocaleString('es-MX', {dateStyle: 'medium', timeStyle: 'short'}) + '.'; }
    };
    fichas[key] = {contada, aplicar};
    return art;
  }

  // ---------- Entregas (casilla «ya lo mandé») ----------
  const entregas = {};
  function fichaEntrega(e){
    const key = e.key; const est = {enviado: false, nota: ''}; let temp = null;
    const estado = el('span', {class: 'estado', text: ''});
    const caja = el('div', {class: 'entrega'});
    const guardar = () => { clearTimeout(temp);
      escribir(key, {tema: key, rol: ROL, area: DATA.slug, tipo: 'entrega', enviado: est.enviado, nota: est.nota.trim(), actualizado: new Date().toISOString()}, estado); };
    const ck = el('input', {type: 'checkbox', id: 'k-' + key});
    ck.addEventListener('change', () => { est.enviado = ck.checked; caja.classList.toggle('listo', est.enviado); guardar(); });
    const nota = el('input', {type: 'text', id: 'n-' + key, maxlength: '300', placeholder: 'Opcional: fecha de envío o comentario'});
    nota.addEventListener('input', () => { est.nota = nota.value; estado.textContent = 'Escribiendo…'; clearTimeout(temp); temp = setTimeout(guardar, 900); });
    nota.addEventListener('blur', () => { if (temp) guardar(); });
    caja.append(el('label', {class: 'ck', for: 'k-' + key}, ck, el('span', {class: 'cab'}, e.id ? el('b', {text: e.id}) : null, el('span', {text: e.texto}))),
      nota, micPara(nota), el('div', {class: 'pie-ficha'}, estado, el('span', {class: 'rel', text: 'Marque «Ya lo mandé» cuando lo envíe.'})));
    const cd = cajaDuda(key, e.texto, e.texto, e.expediente, 'entrega'); if (cd) caja.append(cd);
    entregas[key] = {enviado: () => est.enviado, aplicar: d => {
      if (temp || (document.activeElement === nota)) { pintarCuenta(); return; }
      est.enviado = !!(d && d.enviado); est.nota = d ? d.nota || '' : ''; ck.checked = est.enviado; nota.value = est.nota; caja.classList.toggle('listo', est.enviado);
      if (d && d.actualizado) estado.textContent = 'Guardado el ' + new Date(d.actualizado).toLocaleString('es-MX', {dateStyle: 'medium', timeStyle: 'short'}) + '.';
    }};
    return caja;
  }

  function pintarCuenta(){
    const total = DATA.abiertas.length;
    // Sin preguntas no se muestra «0 de 0»; el aviso de guardado (#guardado) sigue visible para las entregas.
    $('#cuenta').hidden = !total; $('#barra').parentNode.hidden = !total;
    const hechas = DATA.abiertas.filter(q => fichas[q.docId] && fichas[q.docId].contada()).length;
    $('#cuenta').textContent = hechas + ' de ' + total + ' contestadas';
    $('#barra').style.width = (total ? 100 * hechas / total : 0) + '%';
    if (DATA.entregas.length){
      const n = DATA.entregas.filter(e => entregas[e.key] && entregas[e.key].enviado()).length;
      $('#cuenta-ent').textContent = n + ' de ' + DATA.entregas.length + ' entregas enviadas';
    }
    if (wizPintar) wizPintar();
  }

  // ---------- Pintar ----------
  const GRUPOS = DATA.grupos ? DATA.grupos.map(g => [g.clave, g.titulo, g.explica]) : [['P1', 'Necesarias para arrancar', 'Sin estas respuestas el sistema no puede arrancar.'],
                  ['P2', 'Después del arranque', 'Mejoras que se pueden contestar con más calma.'],
                  ['P3', 'Si da tiempo', 'Deseables; no detienen nada.']];
  const porContestar = $('#panel-contestar');
  for (const [p, tit, expl] of GRUPOS){
    const qs = DATA.abiertas.filter(q => q.prioridad === p); if (!qs.length) continue;
    const g = el('section', {class: 'grupo', 'aria-label': tit}, el('div', {class: 'rotulo'}, el('h2', {text: tit}), el('p', {text: (expl ? expl + ' ' : '') + '(' + qs.length + ')'})));
    for (const q of qs) g.append(fichaPregunta(q));
    porContestar.append(g);
  }
  if (!DATA.abiertas.length) porContestar.append(el('p', {class: 'pista', text: DATA.entregas.length ? 'No hay preguntas abiertas; abajo está lo que falta mandar.' : 'Por ahora no hay preguntas pendientes en esta área. Gracias.'}));
  if (DATA.entregas.length){
    const g = el('section', {class: 'grupo', 'aria-label': 'Lo que el laboratorio debe mandar'},
      el('div', {class: 'rotulo'}, el('h2', {text: 'Lo que el laboratorio debe mandar'}),
        el('p', {text: 'Son archivos y datos, no preguntas. Marque cada uno cuando lo mande.'}), el('p', {id: 'cuenta-ent', class: 'estado'})));
    for (const e of DATA.entregas) g.append(fichaEntrega(e));
    porContestar.append(g);
  }
  pintarCuenta();

  // ---------- Modo wizard (David, 2026-12-17) ----------
  // Una pregunta a la vez: pasos numerados (verdes si ya tienen respuesta), Anterior/Siguiente y un resumen final.
  if (DATA.modo === 'wizard' && DATA.abiertas.length){
    const qs = DATA.abiertas.slice();
    const arts = qs.map(q => document.getElementById('p-' + q.docId));
    porContestar.querySelectorAll('.grupo>.rotulo').forEach(r => { r.hidden = true; });
    const pasos = el('div', {class: 'wiz-pasos', role: 'list', 'aria-label': 'Preguntas'});
    const bPasos = qs.map((q, n) => { const b = el('button', {type: 'button', role: 'listitem', title: q.titulo, 'aria-label': 'Pregunta ' + (n + 1) + ': ' + q.titulo, text: String(n + 1), onclick: () => ir(n)}); pasos.append(b); return b; });
    const bFin = el('button', {type: 'button', role: 'listitem', 'aria-label': 'Resumen', text: '✓', onclick: () => ir(qs.length)}); pasos.append(bFin);
    const prev = el('button', {type: 'button', class: 'sec', text: '← Anterior', onclick: () => ir(i - 1)});
    const pos = el('span', {class: 'estado'});
    const next = el('button', {type: 'button', class: 'prim', text: 'Siguiente →', onclick: () => ir(i + 1)});
    const nav = el('div', {class: 'wiz-nav'}, prev, pos, next);
    const faltan = el('ul');
    const finTxt = el('p', {class: 'pista'});
    const fin = el('section', {class: 'wiz-fin', 'aria-label': 'Resumen'}, el('h2', {text: 'Resumen'}), finTxt, faltan,
      el('p', {class: 'pista', text: 'Todo se guarda solo; puede cerrar la página cuando quiera y volver después.'}),
      el('div', {}, el('button', {type: 'button', class: 'sec', text: '← Volver a la primera pregunta', onclick: () => ir(0)})));
    porContestar.prepend(pasos);
    porContestar.append(fin, nav);
    let i = 0;
    const ir = n => { i = Math.max(0, Math.min(qs.length, n)); wizPintar(); window.scrollTo({top: 0, behavior: 'smooth'}); };
    wizPintar = () => {
      arts.forEach((a, n) => { if (a) a.hidden = n !== i; });
      fin.hidden = i !== qs.length;
      bPasos.forEach((b, n) => { b.classList.toggle('hecha', !!(fichas[qs[n].docId] && fichas[qs[n].docId].contada())); if (n === i) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current'); });
      if (i === qs.length) bFin.setAttribute('aria-current', 'step'); else bFin.removeAttribute('aria-current');
      prev.disabled = i === 0;
      next.hidden = i === qs.length;
      next.textContent = i === qs.length - 1 ? 'Ver resumen →' : 'Siguiente →';
      pos.textContent = i < qs.length ? 'Pregunta ' + (i + 1) + ' de ' + qs.length : 'Resumen';
      const sin = qs.map((q, n) => [q, n]).filter(([q]) => !(fichas[q.docId] && fichas[q.docId].contada()));
      finTxt.textContent = sin.length ? 'Faltan ' + sin.length + ' de ' + qs.length + ' preguntas. Puede volver a cualquiera:' : '¡Listo! Contestó las ' + qs.length + ' preguntas. Muchas gracias.';
      faltan.replaceChildren(...sin.map(([q, n]) => el('li', {}, el('button', {type: 'button', text: (n + 1) + '. ' + q.titulo, onclick: () => ir(n)}))));
      faltan.hidden = !sin.length;
    };
    wizPintar();
  }

  // ---------- Base ----------
  const aviso = $('#aviso');
  if (mics.length){ if (window.claude) window.claude.use('dictation').then(prepararDictado, () => prepararDictado(null)); else prepararDictado(null); }
  if (DUDAS && window.claude) window.claude.use('sample').then(s => { sample = s; if (s) for (const h of Object.values(hilos)) h.det.hidden = false; });
  (async () => {
    db = window.claude ? await window.claude.use('db') : null;
    if (!db){ aviso.hidden = false; aviso.textContent = 'Para guardar sus respuestas abra esta página con su cuenta de Claude. Mientras tanto puede leer las preguntas.'; return; }
    const user = await window.claude.use('user');
    const p = user && user.can ? await user.can('data.write') : null;
    if (p === false){ puedeEscribir = false; aviso.hidden = false; aviso.textContent = 'Esta cuenta solo puede leer. Para guardar respuestas pida a David acceso de edición.'; }
    db.collection('dudas').onSnapshot(snap => {
      for (const k of Object.keys(dudasDocs)) delete dudasDocs[k];
      snap.docs.forEach(d => { if (d.exists) dudasDocs[d.id] = d.data(); });
      pintarDudas();
    }, () => {});
    db.collection('respuestas').onSnapshot(snap => {
      for (const k of Object.keys(docs)) delete docs[k];
      snap.docs.forEach(d => { if (d.exists) docs[d.id] = d.data(); });
      for (const q of DATA.abiertas) fichas[q.docId].aplicar(docs[docId(q.docId)]);
      for (const e of DATA.entregas) entregas[e.key].aplicar(docs[docId(e.key)]);
      pintarCuenta();
    }, () => { aviso.hidden = false; aviso.textContent = 'Se perdió la conexión con las respuestas guardadas. Recargue la página.'; });
  })();
})();
`;

// ---- Limpieza de referencias técnicas (el cliente no las ve) ----
const REEMPLAZOS = [
  ['PLA-08 ya se respondió (conservar todo, ver 10-30 §1) y el aviso debe decirlo.', 'Ya se decidió conservar todos los datos, y el aviso debe decirlo.'],
  ['Los 4 almacenes de la semilla', 'Los 4 almacenes de ejemplo'],
  ['La semilla trae promedio ponderado; sin método elegido, la API responde 409 CONFIGURACION_PENDIENTE.', 'El sistema trae de ejemplo el promedio ponderado; mientras no se elija un método queda como «configuración pendiente».'],
  [', AUD-09;', ';'],
  ['Depende de los roles de N5 (', 'Depende de los roles nuevos ('],
  ['con una sola aleación (semilla). En metal-ruta (solo en rama) la captura incluye', 'con una sola aleación (de ejemplo). En Metal-Porcelana la captura incluye'],
  ['solo la semilla 055_inventarios.js trae', 'solo el ejemplo del sistema trae'],
  ['Valores de la semilla:', 'Valores de ejemplo:'],
  ['La semilla acepta', 'El ejemplo del sistema acepta'],
  [' (useful_life_years)', ''],
  [' (antes X12)', ''],
  ['Ejemplos de dev', 'Ejemplos del sistema'],
  ['Depende de N5', 'Depende de los roles nuevos'],
  ['Decididas (D10, D12, D13 y D14 sustituyen a los FIN-13 a FIN-16 viejos del cuestionario)', 'Decididas'],
  ['Construido (D8)', 'Construido'],
  ['No aplican (migración 218)', 'No aplican'],
  [' (sin suplentes, 11-09 §5)', ' (sin suplentes)'],
  ['; D5 ya definió piezas enteras)', '; ya se definió que se usan piezas enteras)'],
  [' (D6)', ''],
  ['(se relaciona con D14, fletes)', '(se relaciona con los fletes)'],
  ['ya decidido en D22 (', 'ya decidido ('],
  [' (el criterio sale del archivo COM-03)', ' (el criterio sale del archivo de compras)'],
  ['Hay 5 umbrales en ajustes/logistica.js:40-45 y ninguno', 'Hay 5 avisos con tiempo definido y ninguno'],
  ['Decidido (HR-3)', 'Decidido'], ['Decidido (HR-4)', 'Decidido'], ['N4/N5', 'Decidido'],
  ['(reabrirConciliacionEfectivo, comandos-caja.js, con pruebas)', '(ya está en el sistema, con pruebas)'],
  ['50 x 25 mm (etiquetaUnidad.js).', '50 x 25 mm.'],
  ['ventana; etiquetaUnidad.js, 50 x 25 mm)', 'ventana; 50 x 25 mm)'],
  ['La fuente de esos colores no está en el repo.', 'Los colores aún no están definidos en el sistema.'],
  ['Diseño (HR-5) (2026-11-10)', 'Diseño (2026-11-10)'],
  ['docs/ERP-PRODUCCION.md:229-233 los exige; paso 15 de 11-09 §4', 'el plan de producción los exige'],
  [', DEC-CAP-47', ''],
  ['efectivas, N9; los dos turnos, de 8:00 a 18:30 y de 9:00 a 19:30, ya constan en 11-09 §7)', 'efectivas; los dos turnos, de 8:00 a 18:30 y de 9:00 a 19:30, ya están decididos)'],
  ['La API ya acepta anotar', 'El sistema ya permite anotar'],
  ['Ninguna ruta alterna declarada en dev; en la rama metal-ruta, Metal-Porcelana', 'Ninguna ruta alterna declarada; Metal-Porcelana'],
  ['Las semillas de 015_catalogo_flujo.js solo ligan', 'Los datos de ejemplo del sistema solo ligan'],
  ['lo decide David (CAP-01)', 'ya está decidido: la fecha compromiso se recorre los días en prueba'], ['QR (David, 2026-11-03)', 'QR (2026-11-03)'],
  [' (11-09 §7)', ''], [' (11-09 §5)', ''],
  ['se ajusta la semilla 010_base_erp.js:121 (hoy 6/8/9)', 'se ajusta el valor de ejemplo del sistema (hoy 6/8/9)'],
  ['Metal-porcelana ya está en dev (PR #142, migración 220, commits 2014786 y 0e1b265)', 'Metal-porcelana ya está en el sistema'],
  ['Se aplica el turno de 9.5 h (N9)', 'Se aplica el turno de 9.5 h'],
  ['Decidida (ver ActualizadoHace.jsx; el valor de 15 minutos del informe no se encontró en el código, parcial)', 'Decidida (parcial: el valor de 15 minutos del informe no está en el sistema)'],
  [' (lista única, C1)', ' (lista única)'],
  ['«Pago semanal», C11)', '«Pago semanal»)'],
  ['Hoy el sistema resta (d) y (e). La especificación de Producción (RP-24) pedía restar (a), (b) y (c). David eligió preguntarlo (2026-11-28); mientras tanto se muestra lo que hace hoy el sistema.', 'Hoy el sistema resta solo (d) y (e).'],
  ['Grupo «Pago semanal» decidido (C11) y no construido;', 'El grupo «Pago semanal» todavía no está en el sistema;'],
  [' costo (N3)', ' costo'],
  // Sin ids de otras preguntas (David, 2026-11-27): las referencias se dicen con palabras.
  ['(la respuesta de INV-12 b hablaba de caducidad)', '(su respuesta anterior hablaba de caducidad)'],
  ['La respuesta al inciso a de REC-07 habló de ortodoncia', 'Una respuesta anterior habló de ortodoncia'],
  ['Los de las barras se piden aparte en BAR-11', 'Los de las barras ya nos los dieron aparte'],
  // Una opción no remite a otra por su letra: el laboratorio ya no la ve.
  ['B más paso formal de caja completa', 'Inspección registrada por etapa, reinspección obligatoria tras cualquier retoque y paso formal de caja completa'],
  [' (TIE-07: revisar los del memo y completar)', ' (revisar los que ya nos dieron y completar)'],
  // «Hoy el sistema…» en lenguaje del laboratorio, sin jerga del equipo.
  ['Hoy el portal tiene 11 estaciones (10 más Cerámica)', 'Hoy el sistema tiene 11 áreas (10 más Cerámica)'],
  ['Verificado: no hay validación de datos obligatorios por producto; la orden se aprueba sin comprobarlos.', 'Hoy el sistema no revisa qué datos trae cada producto: la orden se aprueba sin comprobarlos.'],
  ['Las horas de «en riesgo» son un ajuste sin valor del laboratorio.', 'Las horas para marcar un trabajo «en riesgo» todavía no las ha dado el laboratorio.'],
  ['Datos de ejemplo, no del laboratorio:', 'Hoy el sistema solo tiene valores de muestra, no los del laboratorio:'],
  ['aplica la mecánica de pruebas', 'se maneja como una prueba'],
  ['El portal tiene la ruta Resina / Provi de 8 pasos de su lámina del 16 de octubre; sus hojas del 31 de octubre no la traen y Notion confirma que hacen provisionales.', 'El sistema tiene la ruta Resina / Provi de 8 pasos de su lámina del 16 de octubre; sus hojas del 31 de octubre no la traen, y ustedes nos confirmaron que hacen provisionales.'],
  ['(30 % de ejemplo)', '(hoy 30 %, un valor de muestra)'],
  ['La ruta de Barras no está publicada; la de prueba no tiene esa prueba.', 'El recorrido de Barras todavía no está en el sistema y no incluye esa prueba.'],
  ['Barras tiene su plazo en Configuración, sin valor de fábrica.', 'El plazo de Barras todavía no está fijado en el sistema.'],
  [' efectivas (N9)', ' efectivas'],
  // Captura (2026-12-06): sin ids, archivos ni decisiones internas.
  [' (g2)', ''],
  [', más allá de lo ya dicho en BAR-01, BAR-07 y la «prueba de CI» (BAR-13)?', ', más allá de lo que ya nos dijeron (prueba de rodillo en la removible, prueba según el acabado en PF2/PF3 y la «prueba de CI»)?'],
  ['BAR-01 y BAR-07 fijan pruebas solo para las barras', 'Lo que ya nos dijeron fija pruebas solo para las barras'],
  ['; el PLAN ya las daba como pendientes (PLAN-CAPTURA-SIMPLIFICADA.md:102).', '.'],
  ['f8 da una revisión del diseño al diseño diagnóstico, pero la ruta corta de o2 (recepción', 'Nos dijeron que el diseño diagnóstico lleva una revisión del diseño, pero la ruta corta que nos dieron (recepción'],
  [' Ya está decidido y no se pregunta: MXP no existe (David, 2026-10-31), las guardas se quitaron del catálogo (David, 2026-11-10) y en r8 el laboratorio dijo que no maneja estampados.', ' No preguntamos por guardas ni estampados: ya nos dijeron que no los manejan.'],
  ['Rutas por construir con las de Fija y Removible;', 'Las rutas se arman con las de Fija y Removible;'],
];
function limpia(s){
  for (const [a, b] of REEMPLAZOS) s = s.split(a).join(b);
  return s.replace(/ \((?:N\d|C\d+|D\d+|HR-\d)\)/g, '').replace(/ \((?:[A-Z]-)?[A-Z]{2,4}-\d+[a-z]?(?: [a-f])?\)/g, '').replace(/\s{2,}/g, ' ').trim();
}
const SIN_LIMPIAR = new Set(['id', 'docId', 'key', 'k', 'clave', 'prioridad', 'slug', 'generado', 'area']);
function limpiaTodo(o, k) {
  if (typeof o === 'string') return SIN_LIMPIAR.has(k) ? o : limpia(o);
  if (Array.isArray(o)) return o.map(x => limpiaTodo(x, k));
  if (o && typeof o === 'object') return Object.fromEntries(Object.entries(o).map(([kk, v]) => [kk, limpiaTodo(v, kk)]));
  return o;
}
function ajustes(d) {
  if (d.tecnico) return d; // La página de David conserva ids y fichas: él sí los usa.
  for (const q of d.abiertas) { delete q.nota; delete q.relacionadas; }
  delete d.resueltas;
  // Entregas: sin rótulo de ids (son ids del registro); la clave de guardado (key) no cambia.
  for (const e of d.entregas) e.id = '';
  return limpiaTodo(d);
}
const TECNICO = /"titulo":"[A-D] |\bNotion\b|\bmemo\b|sin valor de fábrica|Verificado:|mecánica de|\b[A-Z]{2,4}-\d+[a-z]?\b|\.mdx?\b|por construir|\.jsx?\b|PR #|migraci|commit|rama |_[a-z]+_|origin\/|semilla|\bdev\b|§|[a-z]+_[a-z_0-9]+/i;

function pagina(d) {
  const titulo = d.titulo || d.area + ' Inovatech · Preguntas';
  const json = JSON.stringify(d).replace(/</g, '\\u003c').split(String.fromCharCode(0x2028)).join('\\u2028').split(String.fromCharCode(0x2029)).join('\\u2029');
  return `<title>${titulo}</title>
<meta name="claude:search" content="Cuestionario del laboratorio dental para el sistema de órdenes. Cada pregunta trae opciones para elegir y un campo para escribir; todo se guarda solo y se puede preguntar dudas a Claude.">
<meta name="claude:viewport-fit-sides" content="cover">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Atkinson+Hyperlegible:ital,wght@0,400;0,700;1,400&family=Bricolage+Grotesque:opsz,wght@12..96,500;12..96,700&display=swap">
<style>${CSS}</style>
<div class="wrap">
  <header class="top">
    <h1>${d.titulo || d.area + ': preguntas para el laboratorio'}</h1>
    <p>${d.intro}</p>
  </header>
  <div class="progreso"><b id="cuenta">…</b><div class="barra" aria-hidden="true"><i id="barra"></i></div><span class="guardado" id="guardado" aria-live="polite">Se guarda solo</span></div>
  <div class="aviso" id="aviso" hidden></div>
  <div id="panel-contestar" style="display:flex;flex-direction:column;gap:22px"></div>
  <footer class="pie">Actualizado el ${d.generado}</footer>
</div>
<script id="datos" type="application/json">${json}</script>
<script>${JS}</script>
`;
}
// Recuadro de dudas (David, 2026-12-08): cada pregunta o entrega con expediente lo lleva; Claude solo usa ese texto.
const EXP = JSON.parse(fs.readFileSync(path.join(D, 'expedientes.json'), 'utf8'));
const REGLAS_DUDA = [
  'Eres el asistente de un cuestionario que el equipo de David manda al laboratorio dental Inovatech. Quien te escribe es personal del laboratorio y tiene una duda sobre una pregunta o una entrega del cuestionario.',
  'Reglas:',
  '1. Responde en español de México, de usted, claro y breve (de 60 a 180 palabras), sin tecnicismos ni formato Markdown.',
  '2. Usa solo la información del CONTEXTO GENERAL y del EXPEDIENTE DE ESTE PUNTO. No inventes reglas, precios, plazos, fechas, formatos ni cómo funciona el sistema, no agregues requisitos o condiciones que el expediente no pide, y no anuncies qué se hará en el sistema con lo que el laboratorio ya mandó si el expediente no lo dice. Puedes explicar con palabras sencillas un término de uso común (por ejemplo, qué es la razón social). No menciones claves internas, archivos ni documentos.',
  '3. Explica qué se pregunta o qué se pide, por qué se necesita y qué tipo de respuesta sirve; si hay opciones, explica en qué se distingue cada una. No contestes la pregunta por el laboratorio, no elijas ni recomiendes una opción y no supongas datos del laboratorio: la respuesta es de ellos. Si una opción viene marcada «Sugerida» y preguntan por ella, di la verdad: es la que propone el equipo de David, pero no es obligatoria; manda lo que el laboratorio elija o escriba.',
  '4. Distingue quién decide. Si lo que preguntan lo decide el propio laboratorio (cómo acomodan a sus clientes, qué correo usan, a quién ponen de contacto), dilo con claridad: es decisión de ustedes y cualquier opción que cumpla lo que se pide sirve. Si la duda pide información que no está en el expediente, una regla del sistema que no conoces, o algo que el expediente dice que revisa David, dilo con honestidad: explica lo que sí sabes y di que David la verá y les responderá.',
  '5. Termina indicando dónde va su respuesta. Si es una PREGUNTA: si tiene opciones, elegir una o escribir la suya en «Otra / comentario»; si tiene incisos, en el recuadro de cada inciso; si no, en «Otra / comentario». Si es una ENTREGA: lo que se pide se manda y se marca la casilla «Ya lo mandé»; un dato corto también puede escribirse en el campo «fecha de envío o comentario» de esa entrega. No menciones recuadros que la entrega no tiene. No pidas que escriban datos personales en la duda.',
  '6. La última línea de tu mensaje debe ser exactamente «ESTADO: PARA DAVID» solo si en tu respuesta dijiste que David la verá y les responderá; en cualquier otro caso, «ESTADO: RESUELTA».',
].join('\n');
for (const f of fs.readdirSync(path.join(D, 'json'))) {
  const base = JSON.parse(fs.readFileSync(path.join(D, 'json', f), 'utf8'));
  if (!base.tecnico) {
    for (const q of base.abiertas) if (EXP[q.docId]) q.expediente = EXP[q.docId];
    for (const e of base.entregas) if (EXP[e.key]) e.expediente = EXP[e.key];
    if (base.abiertas.some(q => q.expediente) || base.entregas.some(e => e.expediente)) base.dudas = {contexto: EXP._general};
  }
  const d = ajustes(base);
  // Solo el texto que ve el laboratorio: el id propio de cada pregunta y las claves internas no cuentan.
  const rest = !d.tecnico && JSON.stringify(d, (k, v) => SIN_LIMPIAR.has(k) ? undefined : v).match(TECNICO); if (rest) console.log('AVISO resto técnico en', d.slug, rest[0]);
  if (d.dudas) d.dudas.reglas = REGLAS_DUDA;
  fs.writeFileSync(path.join(D, 'html', d.slug + '.html'), pagina(d));
  console.log('ok', d.slug);
}
