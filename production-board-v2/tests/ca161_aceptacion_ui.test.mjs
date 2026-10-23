import test from 'node:test';
import assert from 'node:assert/strict';
import {validarAltaDirectaAceptacion} from '../apps/web/src/components/captura/altaDirectaAceptacion.mjs';

const form={header:{requested_due_date:'2026-10-20'},works:[{id:'work-a',requested_due_date:''},{id:'work-b',requested_due_date:'2026-10-22'}]};
const preview={laboratory_today:'2026-10-13',sites:[],date_reasons:[{code:'otra',label:'Otra razón'}]};
const valid={form,preview,priority:'normal',siteId:'',observations:'',commitments:{
 'work-a':{committed_due_date:'2026-10-20',requested_due_date_response:'aceptada',reason_code:'otra',reason:'Sin propuesta automática.'},
 'work-b':{committed_due_date:'2026-10-23',requested_due_date_response:'contrapropuesta',reason_code:'otra',reason:'Fecha acordada por laboratorio.'}}};

test('alta y aceptación directa exige respuesta y compromiso por cada trabajo sin fecha propuesta inventada',()=>{
 assert.deepEqual(validarAltaDirectaAceptacion(valid),[]);
 const missing={...valid,commitments:{'work-a':valid.commitments['work-a']}};
 assert.ok(validarAltaDirectaAceptacion(missing).some(e=>e.includes('Trabajo 2')));
 const withoutReason={...valid,commitments:{...valid.commitments,'work-a':{...valid.commitments['work-a'],reason_code:'',reason:''}}};
 assert.deepEqual(validarAltaDirectaAceptacion(withoutReason),[]);
 const emptyReasons={...withoutReason,preview:{...preview,date_reasons:[]},commitments:{...withoutReason.commitments,'work-b':{...withoutReason.commitments['work-b'],reason_code:'',reason:''}}};
 assert.deepEqual(validarAltaDirectaAceptacion(emptyReasons),[]);
 const knownProposal={...withoutReason,preview:{...preview,date_proposals:[{client_work_key:'work-a',proposed_due_date:'2026-10-21'}]}};
 assert.ok(validarAltaDirectaAceptacion(knownProposal).some(e=>e.includes('Trabajo 1')&&e.includes('motivo')));
});

test('fecha pasada y respuesta incoherente no habilitan aceptar',()=>{
 const invalid={...valid,commitments:{...valid.commitments,'work-b':{...valid.commitments['work-b'],committed_due_date:'2026-10-01',requested_due_date_response:'aceptada'}}};
 const errors=validarAltaDirectaAceptacion(invalid);
 assert.ok(errors.some(e=>e.includes('pasado')));
 assert.ok(errors.some(e=>e.includes('respuesta')));
});
