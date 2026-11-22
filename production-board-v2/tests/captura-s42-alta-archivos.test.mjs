// S42-T4 (CA-144): textos V-208, V-210 y V-212 compartidos por el servidor y la pantalla del alta directa. SINTÉTICO.
import test,{before,after} from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {textoContenidoNoCoincide,textoLimiteArchivos,textoSubidasPendientes} from '../shared/captura-textos-archivos.mjs';
import {createServer} from 'vite';
let vite,files;
before(async()=>{vite=await createServer({root:'apps/web',optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false,ws:false},appType:'custom'});files=await vite.ssrLoadModule('/src/components/captura/CapturaArchivosPanel.jsx');});
after(async()=>{await vite?.close();});
const leer=ruta=>readFileSync(new URL(`../${ruta}`,import.meta.url),'utf8');
test('V-208, V-210 y V-212: textos literales de la SPEC',()=>{
 assert.equal(textoContenidoNoCoincide({archivo:'Falso.jpg',tipo:'jpg'}),'El contenido de Falso.jpg no corresponde a un archivo JPG. Revisa que sea el archivo correcto.');
 assert.equal(textoLimiteArchivos({maximo:20}),'La orden ya tiene 20 archivos. Retira uno para subir otro.');
 assert.equal(textoSubidasPendientes({n:2,lista:['a.stl','b.pdf']}),'2 archivo(s) no se subieron: a.stl, b.pdf. Vuelve a intentarlo o quítalos antes de enviar.');
});
test('V-212: el panel y el alta directa dan el mismo texto desde la cola (los listos no cuentan)',()=>{
 const {mensajeSubidasPendientesCaptura,nombresAbiertosCaptura}=files,cola=[{state:'listo',file:{name:'ok.pdf'}},{state:'error',file:{name:'mal.stl'}},{state:'subiendo',file:{name:'va.pdf'}}];
 assert.deepEqual(nombresAbiertosCaptura(cola),['mal.stl','va.pdf']);
 assert.equal(mensajeSubidasPendientesCaptura(cola),textoSubidasPendientes({n:2,lista:['mal.stl','va.pdf']}));
});
test('V-212: CapturaOrdenPage bloquea el alta y el envío con el texto V-212 y la preparación informa los nombres',()=>{
 const pagina=leer('apps/web/src/pages/CapturaOrdenPage.jsx'),prep=leer('apps/web/src/components/captura/PreparacionArchivosCaptura.jsx');
 assert.match(pagina,/textoSubidasPendientes\(\{n:filePending\.nombres\.length,lista:filePending\.nombres\}\)/);
 assert.equal((pagina.match(/filesIncomplete\?mensajeArchivosPendientes\(\)/g)??[]).length,2);
 assert.match(prep,/nombres:nombresAbiertosCaptura\(queue\)/);
});
test('V-208 y V-210: la subida y el envío del alta directa usan las funciones de texto compartidas',()=>{
 const alta=leer('apps/api/src/modulos/captura-alta-directa.js'),archivos=leer('apps/api/src/modulos/archivos.js');
 assert.equal((alta.match(/textoLimiteArchivos\(/g)??[]).length,2);assert.match(alta,/textoContenidoNoCoincide\(\{archivo:meta\.nombre/);
 assert.match(archivos,/textoContenidoNoCoincide\(/);assert.match(archivos,/textoLimiteArchivos\(/);
});
