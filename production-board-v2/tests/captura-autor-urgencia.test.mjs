import test from 'node:test';
import assert from 'node:assert/strict';
import {autorUrgenciaVersion} from '../shared/captura-autor-urgencia.mjs';

test('CA-129: el primer actor que marca urgencia queda en versiones posteriores', () => {
 const first='11111111-1111-4111-8111-111111111111';
 const editor='22222222-2222-4222-8222-222222222222';
 assert.equal(autorUrgenciaVersion({urgent:true,actorId:first}),first);
 assert.equal(autorUrgenciaVersion({urgent:true,previousUrgent:true,previousMarkedBy:first,actorId:editor}),first);
 assert.equal(autorUrgenciaVersion({urgent:false,previousUrgent:true,previousMarkedBy:first,actorId:editor}),null);
 assert.equal(autorUrgenciaVersion({urgent:true,previousUrgent:false,actorId:editor}),editor);
});

test('CA-129: una urgencia histórica sin autor no adquiere uno retrospectivamente', () => {
 assert.equal(autorUrgenciaVersion({urgent:true,previousUrgent:true,previousMarkedBy:null,actorId:'22222222-2222-4222-8222-222222222222'}),null);
});
