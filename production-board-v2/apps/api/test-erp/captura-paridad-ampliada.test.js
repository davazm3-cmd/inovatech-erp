import {test,after} from 'node:test';import assert from 'node:assert/strict';
import {owner} from './helpers.js';import {cotizarCaptura} from '../src/dominio/captura-cotizacion.js';
import {casosAmpliados,entradaCasoAmpliado} from '../../../tests/captura-paridad-ampliado.mjs';import {esperadoCaso} from '../../../tests/captura-paridad-binding.mjs';
after(()=>owner.end());
for(const c of casosAmpliados)test(`CA000 parcial ampliado motor NUEVO ${c.id}`,async()=>{const r=await cotizarCaptura(owner,entradaCasoAmpliado(c));assert.equal(r.estado,'cotizada');assert.deepEqual({subtotal:r.subtotal,recargo:r.recargo,total:r.total},esperadoCaso(c));});
