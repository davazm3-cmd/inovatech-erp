import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
// CA-159 (S36): sin biblioteca de DOM en el proyecto, se comprueba la estructura de AltaLocalPage.jsx que garantiza el envío único.
const source=readFileSync(new URL('../apps/web/src/pages/AltaLocalPage.jsx',import.meta.url),'utf8');
const fn=name=>{const start=source.indexOf(`function ${name}(`);assert.ok(start>=0,name);const next=source.indexOf('\n  async function ',start+10);const next2=source.indexOf('\n  function ',start+10);const end=Math.min(...[next,next2].filter(x=>x>0),source.length);return source.slice(start,end);};
test('CA-159: el botón de envío queda deshabilitado mientras envía o hay una operación pendiente',()=>{
  const open=source.indexOf('<fieldset disabled={busy'),button=source.indexOf('Enviar orden al laboratorio</Button>');assert.ok(open>=0&&button>open,'el botón sigue al fieldset deshabilitable');
  const form=source.slice(open,button+60);
  assert.match(form,/<fieldset disabled=\{busy \|\| Boolean\(pending\)/,'el fieldset que contiene el envío se deshabilita con busy o pending');
  assert.match(form,/<Button type="submit">Enviar orden al laboratorio<\/Button>/,'el botón de envío vive dentro del fieldset');
  const transmit=fn('transmit');
  assert.match(transmit,/if \(sending\.current \|\| !attempt\.current\) return;/,'un segundo clic mientras envía no retransmite');
  assert.match(transmit,/setBusy\(true\)/);assert.match(transmit,/finally \{ sending\.current = false; setBusy\(false\); \}/);
  assert.match(fn('submit'),/if \(sending\.current \|\| pending \|\| !session/,'submit ignora envíos con otro en curso o pendiente');
});
test('CA-159: tras el éxito no se puede reenviar la misma orden (clave olvidada, intento y formulario limpios)',()=>{
  const confirmed=fn('confirmed');
  for(const rule of [/forgetOperation\(session\.user_id\)/,/setPending\(null\)/,/attempt\.current = null/,/setPatient\(''\)/,/setWorks\(\[newWork\(\)\]\)/])assert.match(confirmed,rule);
  assert.match(confirmed,/navigate\(/,'con orders.read se navega al detalle de la orden creada');
  // Un fallo con respuesta desconocida conserva la clave y obliga a consultar antes de reintentar (no crea otra alta a ciegas).
  assert.match(fn('transmit'),/Conserve esta operación y consulte su resultado antes de reintentar/);
});
test('CA-159: la misma clave de idempotencia viaja en cada reintento del mismo intento',()=>{
  const transmit=fn('transmit');assert.match(transmit,/'Idempotency-Key': attempt\.current\.operationId/);
  assert.equal((fn('submit').match(/crypto\.randomUUID\(\)/g)||[]).length,1,'la clave se genera una sola vez por envío, no por reintento');
});
