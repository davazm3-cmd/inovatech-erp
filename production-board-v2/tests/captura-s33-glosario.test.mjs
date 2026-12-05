import test from'node:test';import assert from'node:assert/strict';import{readFileSync,readdirSync}from'node:fs';import{join,dirname}from'node:path';import{fileURLToPath}from'node:url';
// S33-T4 · CA-009 (prueba pura): barrido de los textos de captura contra el glosario de la SPEC (§2 y §10.3, R-09).
// Alcance automatizable: literales de cadena de shared/captura-textos-*.mjs y, en apps/web/src/components/captura/*.jsx, los literales de
// cadena y el texto JSX (se excluyen comentarios). Fuera de alcance, a mano: texto armado con datos del servidor, textos de componentes fuera
// de components/captura, impresión (PDF) y ayuda de otras carpetas; que «Pilar» se use «a secas» como papel solo se detecta cuando una
// cadena es exactamente «Pilar». Que una etiqueta venga del catálogo (tech_catalog_items) no se puede revisar sin base: lo cubren las pruebas de API.
const raiz=join(dirname(fileURLToPath(import.meta.url)),'..');
const archivos=[...readdirSync(join(raiz,'shared')).filter(n=>/^captura-.*\.mjs$/.test(n)).map(n=>join('shared',n)),
 ...readdirSync(join(raiz,'apps/web/src/components/captura')).filter(n=>/\.(jsx|mjs)$/.test(n)).map(n=>join('apps/web/src/components/captura',n)),
 // CA-009: textos que devuelve el servidor (mensajes y errores de Captura). La impresión (hojaProduccion.mjs, odontogramaImpresion.mjs, descripcionDocumento.mjs)
 // ya entra por el barrido de components/captura/*.mjs; se exige por nombre más abajo.
 ...readdirSync(join(raiz,'apps/api/src/dominio')).filter(n=>/^captura-.*\.(js|mjs)$/.test(n)).map(n=>join('apps/api/src/dominio',n)),
 ...['captura-errors.js','ajustes/captura.js'].map(n=>join('apps/api/src',n))];
function sinComentarios(src){let o='',i=0,q=null;while(i<src.length){const c=src[i],d=src[i+1];
 if(q){o+=c;if(c==='\\'){o+=d??'';i+=2;continue;}if(c===q)q=null;i++;continue;}
 if(c==='/'&&d==='/'){while(i<src.length&&src[i]!=='\n')i++;continue;}
 if(c==='/'&&d==='*'){i+=2;while(i<src.length&&!(src[i]==='*'&&src[i+1]==='/'))i++;i+=2;continue;}
 if(c==="'"||c==='"'||c==='`'){q=c;}o+=c;i++;}return o;}
function textos(archivo){const src=sinComentarios(readFileSync(join(raiz,archivo),'utf8')),out=[];
 for(const m of src.matchAll(/'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\]|\\.)*)`/g))out.push({texto:m[1]??m[2]??m[3],tipo:'literal'});
 if(archivo.endsWith('.jsx'))for(const m of src.matchAll(/>([^<>{}]*[A-Za-zÁ-ú][^<>{}]*)</g)){const t=m[1].trim();if(!/[=;()]/.test(t))out.push({texto:t,tipo:'jsx'});}
 return out.filter(x=>x.texto.trim());}
// Términos prohibidos de §10.3 («No usar»). Cada regla: [patrón, cosa].
const PROHIBIDOS=[
 [/oclusal\s*\/\s*f[ée]rulas?/i,'Tipos de trabajo: «Oclusal / Férulas»'],[/guarda\s*\/\s*f[ée]rula oclusal/i,'Tipos de trabajo: «Guarda / Férula oclusal»'],
 [/implantolog/i,'Tipos de trabajo: «Implantología»'],[/\bimplanto\b/i,'Tipos de trabajo: «implanto»'],
 [/\bmaxilar(?!\s+de)\b/i,'Arcadas: «Maxilar»'],[/mandibular/i,'Arcadas: «Mandibular»'],
 [/entrega deseada/i,'Fechas: «Entrega deseada»'],[/^\s*entrega\s*:/i,'Fechas: «Entrega:»'],[/fecha de entrega/i,'Fechas: «Fecha de entrega»'],
 [/lista de servicios/i,'Elementos enviados: «Lista de servicios»'],
 [/desarchivar/i,'Archivo de la vista: «Desarchivar»'],[/^\s*historial\s*$/i,'Archivo de la vista: «Historial» como nombre del archivo'],[/(^|[^A-Za-z_])ARCHIVO([^A-Za-z_]|$)/,'Archivo de la vista: «ARCHIVO»'],
 [/^\s*pilar\s*$/i,'Pilar a secas'],[/^\s*extras\s*$/i,'Servicios: «Extras» como nombre general'],
];
// Excepciones justificadas (archivo + fragmento exacto): se llenan solo si el hallazgo no contradice la SPEC.
const EXCEPCIONES=[];
const excepcion=(archivo,texto)=>EXCEPCIONES.some(e=>archivo.endsWith(e.archivo)&&texto.includes(e.fragmento));
test('CA-009: el barrido encuentra archivos y textos (la prueba no pasa en vacío)',()=>{
 assert.ok(archivos.filter(a=>a.startsWith('shared/')).length>=5);assert.ok(archivos.filter(a=>a.endsWith('.jsx')).length>=20);
 const total=archivos.reduce((n,a)=>n+textos(a).length,0);assert.ok(total>300,'cadenas barridas: '+total);
});
test('CA-009: ningún texto de captura usa un término de la columna «No usar» del glosario §10.3',()=>{
 const hallazgos=[];for(const a of archivos)for(const{texto,tipo}of textos(a))for(const[re,cosa]of PROHIBIDOS)if(re.test(texto)&&!excepcion(a,texto))hallazgos.push(`${a} [${tipo}] ${cosa}: «${texto.slice(0,100)}»`);
 assert.deepEqual(hallazgos,[],hallazgos.join('\n'));
});
// Términos obligatorios: el nombre de pantalla existe, tal cual, en los textos de captura (un nombre por cosa).
const OBLIGATORIOS=['Elementos enviados','Fecha deseada','Fecha compromiso','Archivar','Restaurar','Sin precio','Sin cotizar','No se cobra','Repetición'];
// «Ambas arcadas» solo aparecía en el panel «¿Cómo se calcula?», retirado por B5 (David, 2026-12-05); el aviso V-175 de la SPEC no aparece hoy en la pantalla: pendiente de decisión de David.
// Notas de alcance (no automatizable / no presente en captura): «Archivadas» solo vive en pages/AltaLocalPage.jsx (fuera de components/captura);
// «Retrabajo» y «Reparación» viven en Calidad/Equipos; «Ajuste de prueba» no existe como etiqueta en ningún lado (la prueba usa «Pedir ajuste»/«Requiere ajuste»).
// La regla de «Extras» solo prohíbe usarlo como nombre de una etiqueta.
test('CA-009: los nombres de pantalla del glosario aparecen en los textos de captura',()=>{
 const todo=archivos.flatMap(a=>textos(a).map(x=>x.texto)).join('\n');
 const faltan=OBLIGATORIOS.filter(t=>!todo.includes(t));assert.deepEqual(faltan,[],'sin aparecer: '+faltan.join(', '));
});
test('CA-009: las marcas de precio no muestran «$0.00» solo para lo que no tiene precio',()=>{
 const malos=[];for(const a of archivos)for(const{texto}of textos(a))if(/\$\s*0\.00/.test(texto)&&!/sin cargo/i.test(texto))malos.push(`${a}: «${texto.slice(0,100)}»`);
 assert.deepEqual(malos,[],malos.join('\n'));
});
test('CA-009: el texto visible no muestra códigos crudos (snake_case como «registro_oclusal»)',()=>{
 const malos=[];for(const a of archivos.filter(x=>x.endsWith('.jsx')))for(const{texto,tipo}of textos(a)){
  if(tipo!=='jsx')continue;if(/\b[a-z]{2,}(?:_[a-z0-9]+)+\b/.test(texto))malos.push(`${a}: «${texto.slice(0,100)}»`);}
 for(const a of archivos.filter(x=>x.startsWith('shared/')))for(const{texto}of textos(a)){
  if(/^[a-z]{2,}(?:_[a-z0-9]+)+$/.test(texto))continue; // claves de objeto/código internas, no se muestran
  if(/\b[a-z]{2,}(?:_[a-z0-9]+)+\b/.test(texto)&&/\s/.test(texto)&&!/\$\{/.test(texto))malos.push(`${a}: «${texto.slice(0,100)}»`);}
 assert.deepEqual(malos,[],malos.join('\n'));
});

// «Volver a hacer» (§10.3): «Ajuste de prueba» es el nombre de la cosa y encabeza el formulario de la acción de pedirlo; «Pedir ajuste» es el botón
// literal del bloque de pruebas (§10.19, V-233) y se conserva. Estado «Requiere ajuste»: la SPEC no lo fija literal (solo «su estado con palabras»).
test('CA-009: «Ajuste de prueba» (§10.3) es el título del formulario de ajuste y «Pedir ajuste» sigue siendo el botón literal de §10.19',()=>{
 const todo=archivos.flatMap(a=>textos(a).map(x=>x.texto)).join('\n');assert.ok(todo.includes('Ajuste de prueba'));assert.ok(todo.includes('Pedir ajuste'));
 const jsx=readFileSync(join(raiz,'apps/web/src/components/captura/PruebasOperativasCaptura.jsx'),'utf8');assert.match(jsx,/<legend>\{tituloAccionPrueba\(selected\.action\)\}<\/legend>/);
});
// Alcance ampliado: la impresión y los textos del servidor están en el barrido (la prueba no pasa si alguien los saca de él).
test('CA-009: el barrido incluye la impresión y los textos que devuelve el servidor',()=>{
 for(const f of ['apps/web/src/components/captura/hojaProduccion.mjs','apps/web/src/components/captura/odontogramaImpresion.mjs','apps/web/src/components/captura/descripcionDocumento.mjs','apps/api/src/dominio/captura-impresion.js','apps/api/src/dominio/captura-mensajes.js','apps/api/src/captura-errors.js','shared/captura-duplicados-mensajes.mjs','shared/captura-cobro.mjs'])assert.ok(archivos.includes(f),f);
 assert.ok(archivos.filter(a=>a.startsWith('apps/api/src/')).length>=40);
});
// Excepciones documentadas: ninguna. «pilar de puente» (V-092, V-121) no coincide con la regla de «Pilar» a secas, que exige la cadena completa. Los códigos
// internos en MAYÚSCULAS con guion bajo (p. ej. CLASE_ARCHIVO_CAMBIO) no son texto visible y no activan la regla de «ARCHIVO».
test('CA-009: «Pilar» calificado pasa y «Pilar» a secas no',()=>{
 const regla=PROHIBIDOS.find(([,c])=>c==='Pilar a secas')[0];assert.ok(regla.test('Pilar'));assert.ok(!regla.test('pilar de puente'));assert.ok(!regla.test('Pilar del implante'));
});
