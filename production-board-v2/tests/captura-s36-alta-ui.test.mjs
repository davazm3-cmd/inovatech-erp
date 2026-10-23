import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
// CA-159 (S36): sin biblioteca de DOM en el proyecto, se comprueba la estructura de CapturaOrdenPage.jsx que garantiza el envío
// único. La antigua alta local (AltaLocalPage) se retiró el 2026-10-18: /ordenes es la Captura de orden.
const source=readFileSync(new URL('../apps/web/src/pages/CapturaOrdenPage.jsx',import.meta.url),'utf8');
const start=source.indexOf(' const sendAttempt=async()=>{'),end=source.indexOf('\n };',start);
const send=source.slice(start,end);
test('CA-159: un segundo clic mientras envía no retransmite y la pantalla queda ocupada hasta la respuesta',()=>{
  assert.ok(start>=0&&end>start,'sendAttempt existe');
  assert.match(send,/if\(inFlight\.current\|\|!attempt\.current\)return;inFlight\.current=true;setBusy\(true\)/);
  assert.match(send,/finally\{setBusy\(false\);inFlight\.current=false;\}/);
});
test('CA-159: tras el éxito el intento se olvida; con resultado incierto se conserva el mismo intento para comprobarlo',()=>{
  assert.match(send,/confirmed=true;setUncertain\(false\);attempt\.current=null;/,'confirmado: no se puede reenviar la misma intención');
  assert.match(send,/setUncertain\(Boolean\(e\.incierto\)\)/,'incierto: se marca y no se descarta el intento');
  assert.match(source,/onClick=\{sendAttempt\}>Comprobar el mismo envío<\/button>/,'el reintento reusa el intento en memoria, no crea otro');
});
