import test from 'node:test';
import assert from 'node:assert/strict';
import {CAMPOS_FORMATO_IMPLANTE,CLAVES_FORMATO_IMPLANTE,valorFormatoImplanteValido as ok,textoFormatoImplante as txt,esCampoFormatoImplante} from '../shared/captura-formato-implante.mjs';
import {CAMPOS_CLINICOS} from '../shared/captura-catalogo.mjs';
import {ETIQUETAS_CAMPOS_CLINICOS} from '../shared/captura-etiquetas-clinicas.mjs';
import {RETENCIONES,datosClinicosValidos} from '../shared/captura-odontograma.mjs';

// Formato de prótesis sobre implante (respuesta 4 del cuestionario, David 2026-10-22).
test('S3: los 12 campos del formato están en el contrato clínico y tienen etiqueta',()=>{
 assert.equal(CLAVES_FORMATO_IMPLANTE.length,12);
 for(const k of CLAVES_FORMATO_IMPLANTE){assert.ok(CAMPOS_CLINICOS.includes(k),k);assert.ok(ETIQUETAS_CAMPOS_CLINICOS[k],k);assert.ok(esCampoFormatoImplante(k));}
 assert.ok(!esCampoFormatoImplante('grosor'));
 assert.ok(RETENCIONES.includes('cemento_atornillada'));
});

test('S3: guía de color, angulación y milímetros solo aceptan lo del formato',()=>{
 for(const g of ['Chromascop','Vita','Vita 3D'])assert.ok(ok('guia_color',g));
 assert.ok(!ok('guia_color','Otra'));assert.ok(!ok('guia_color',null));
 for(const a of [0,17,30])assert.ok(ok('angulacion_pilar',a));
 for(const a of [20,'17',-1,null])assert.ok(!ok('angulacion_pilar',a));
 for(const m of ['4','4.5','0.25','10.05'])assert.ok(ok('altura_pilar',m),m);
 for(const m of ['0','0.0','-1','1.234','','.5','1.',4.5,'01'])assert.ok(!ok('altura_gingival',m),String(m));
});

test('S3: texto corto de 1 a 100 y sí/no booleano',()=>{
 assert.ok(ok('dimension_cervical','Cuello SINTÉTICO'));
 assert.ok(!ok('dimension_cervical',''));assert.ok(!ok('diseno_digital_folio','x'.repeat(101)));assert.ok(ok('diseno_digital_folio','x'.repeat(100)));
 for(const k of ['manchas_blancas','caracterizacion_cervical','envia_fotos','requiere_diseno_digital','envio_en_ruta']){assert.ok(ok(k,true)&&ok(k,false),k);assert.ok(!ok(k,'si')&&!ok(k,1),k);}
});

test('S3: textos de lectura',()=>{
 assert.equal(txt('envia_fotos',true),'Sí');assert.equal(txt('envia_fotos',false),'No');
 assert.equal(txt('angulacion_pilar',17),'17°');assert.equal(txt('altura_pilar','4.5'),'4.5 mm');
 assert.equal(txt('grosor','2'),null);
});

test('S3: un concepto solo admite los campos del formato que pide',()=>{
 assert.ok(datosClinicosValidos({guia_color:'Vita'},{clinical_fields:['guia_color']}));
 assert.ok(!datosClinicosValidos({guia_color:'Vita',altura_pilar:'4'},{clinical_fields:['guia_color']}));
 assert.ok(!datosClinicosValidos({guia_color:'Otra'},{clinical_fields:['guia_color']}));
 assert.ok(!datosClinicosValidos({angulacion_pilar:20},{clinical_fields:['angulacion_pilar']}));
 assert.ok(Object.keys(CAMPOS_FORMATO_IMPLANTE).every(k=>CAMPOS_FORMATO_IMPLANTE[k].etiqueta));
});
