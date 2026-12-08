import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {faltasAvisoCaptura,ENLACES_AVISO_CAPTURA} from '../shared/captura-textos-configuracion.mjs';
import {AMBITOS} from '../apps/api/src/ajustes/captura.js';
import {ROLES} from '../apps/api/src/roles-propuestos.js';
import {textoElementosSinLista} from '../shared/captura-textos-elementos.mjs';

test('CA-005: el aviso nombra ámbitos y tipos sin lista, y dice qué bloquea cada uno',()=>{
 const f=faltasAvisoCaptura({ambitos:['ordenes.duplicados'],tiposSinElementos:['Fija','Removible']});
 assert.deepEqual(f.map(x=>[x.que,x.sin]),[
  ['la ventana de duplicados','registrar ni enviar órdenes'],
  ['la lista de lo que envía el dentista/clínica para Fija, Removible','aceptar elementos enviados de esos tipos (solo cuenta un enlace o archivo de escaneo)']]);
 assert.deepEqual(faltasAvisoCaptura({ambitos:['laboratorio.calendario']}).map(x=>[x.que,x.sin]),[['el calendario laboral','proponer fechas']]);
});

test('Aviso de la captura: enlace a la sección de Configuración solo para quien puede guardarla; los permisos coinciden con el servidor',()=>{
 const todos=['laboratorio.calendario','ordenes.duplicados','ordenes.repeticion'];
 for(const s of todos)assert.deepEqual([...ENLACES_AVISO_CAPTURA[s].escribir].sort(),[...AMBITOS[s].escribir].sort(),s);
 const admin=faltasAvisoCaptura({ambitos:todos,tiposSinElementos:['Fija'],puede:c=>['configuracion.gestionar','catalogo.gestionar'].includes(c)});
 assert.deepEqual(admin.map(x=>x.enlace),[
  '/?modulo=configuracion&pestana=captura-ordenes#config-laboratorio-calendario',
  '/?modulo=configuracion&pestana=captura-ordenes#config-ordenes-duplicados',
  '/?modulo=configuracion&pestana=captura-ordenes#config-ordenes-repeticion',
  '/?modulo=configuracion&pestana=catalogos#config-captura-elementos-enviados']);
 const prod=faltasAvisoCaptura({ambitos:todos,puede:c=>c==='produccion.configurar'});
 assert.deepEqual(prod.map(x=>Boolean(x.enlace)),[true,false,false],'Producción solo configura el calendario');
 const recepcion=faltasAvisoCaptura({ambitos:todos,tiposSinElementos:['Fija'],puede:c=>ROLES.recepcion.permisos.includes(c)});
 assert.ok(recepcion.every(x=>x.enlace===null),'Recepción no configura: sin enlaces');
});

test('Las secciones enlazadas existen en Configuración',async()=>{
 const {CAPTURA_CATEGORIAS}=await import('../apps/web/src/components/configuracion/capturaSecciones.js');
 const ids=new Set(CAPTURA_CATEGORIAS.flatMap(c=>c.sections.map(x=>`${c.id}#${x.id}`)));
 for(const s of ['laboratorio.calendario','ordenes.duplicados','ordenes.repeticion']){const e=ENLACES_AVISO_CAPTURA[s];assert.ok(ids.has(`${e.pestana}#${e.seccion}`),s);}
 const estructura=await readFile(new URL('../apps/web/src/components/configuracion/estructura.js',import.meta.url),'utf8');
 assert.match(estructura,/id: 'catalogos'[\s\S]*id:'captura-elementos-enviados'/);
});

test('R-132: el aviso de lista faltante orienta al laboratorio y a la clínica',()=>{
 assert.match(textoElementosSinLista({tipo:['Fija'],laboratorio:true}),/para Fija \(Configuración › Catálogos técnicos › Lo que envía el dentista\/clínica\)\. Mientras tanto, «Otro» no se acepta/);
 assert.match(textoElementosSinLista({tipo:['Fija']}),/^El laboratorio aún no termina de configurar esta lista\./);
});

// David (2026-12-08): el aviso no lo ven la clínica ni el dentista; con permiso lleva «Configurar», sin él «Pide a Administración».
test('Aviso de la captura: solo en contextos del laboratorio; render con y sin enlaces, y «Entendido»',async()=>{
 const pagina=await readFile(new URL('../apps/web/src/pages/CapturaOrdenPage.jsx',import.meta.url),'utf8');
 assert.match(pagina,/labContext=\['lab_staff','lab_admin','technician'\]\.includes\(selected\?\.kind\)/);
 assert.match(pagina,/<AvisoConfiguracionCaptura habilitado=\{labContext\} /);
 const {createServer}=await import('vite');const React=(await import('react')).default;const {renderToStaticMarkup}=await import('react-dom/server');
 const vite=await createServer({root:'apps/web',server:{middlewareMode:true,hmr:false,ws:false},appType:'custom',logLevel:'silent'});
 try{
  const {default:Aviso}=await vite.ssrLoadModule('/src/components/captura/AvisoConfiguracionCaptura.jsx');
  const pendiente={ambitos:['ordenes.duplicados'],tipos_sin_elementos:[{label:'Fija'}]};
  const r=props=>renderToStaticMarkup(React.createElement(Aviso,{pendiente,...props}));
  assert.equal(r({habilitado:false,capacidades:['configuracion.gestionar']}),'','fuera del laboratorio (clínica, dentista) no hay aviso');
  const admin=r({habilitado:true,capacidades:['configuracion.gestionar','catalogo.gestionar']});
  assert.equal((admin.match(/captura\.aviso-configuracion\.enlace-01/g)??[]).length,2);
  assert.match(admin,/href="\/\?modulo=configuracion&amp;pestana=captura-ordenes#config-ordenes-duplicados"/);
  assert.doesNotMatch(admin,/Pide a Administración/);
  assert.match(admin,/>Entendido</);
  const recep=r({habilitado:true,capacidades:ROLES.recepcion.permisos});
  assert.doesNotMatch(recep,/enlace-01/);assert.match(recep,/Pide a Administración que lo configure\./);
  const mixto=r({habilitado:true,capacidades:['catalogo.gestionar']});
  assert.equal((mixto.match(/enlace-01/g)??[]).length,1);assert.match(mixto,/Lo demás lo configura Administración\./);
  assert.equal(r({habilitado:true,pendiente:{ambitos:[],tipos_sin_elementos:[]}}),'','sin faltas, sin aviso');
 }finally{await vite.close();}
});
