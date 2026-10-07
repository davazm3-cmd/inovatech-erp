import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash, createHmac} from 'node:crypto';
import {verificadorScram} from '../apps/api/src/migrate.js';

// H-30 (OPE-06): `migrar` envía a PostgreSQL el verificador SCRAM-SHA-256, nunca la contraseña. Se comprueba contra el
// intercambio de ejemplo de RFC 7677 §3 (usuario «user», contraseña «pencil»): con la sal y las iteraciones del ejemplo, la
// ServerKey del verificador produce la firma del servidor (v=) y la StoredKey valida la prueba del cliente (p=).
test('verificadorScram reproduce el ejemplo de RFC 7677', () => {
  const sal = Buffer.from('W22ZaJ0SNY7soEsUEjb6gQ==', 'base64');
  const v = verificadorScram('pencil', {iteraciones: 4096, sal});
  const m = /^SCRAM-SHA-256\$4096:([^$]+)\$([^:]+):(.+)$/.exec(v);
  assert.ok(m, v);
  assert.equal(m[1], 'W22ZaJ0SNY7soEsUEjb6gQ==');
  const storedKey = Buffer.from(m[2], 'base64'), serverKey = Buffer.from(m[3], 'base64');
  const authMessage = 'n=user,r=rOprNGfwEbeRWgbNEkqO,r=rOprNGfwEbeRWgbNEkqO%hvYDpWUa2RaTCAfuxFIlj)hNlF$k0,s=W22ZaJ0SNY7soEsUEjb6gQ==,i=4096,'
    + 'c=biws,r=rOprNGfwEbeRWgbNEkqO%hvYDpWUa2RaTCAfuxFIlj)hNlF$k0';
  assert.equal(createHmac('sha256', serverKey).update(authMessage).digest('base64'), '6rriTRBi23WpRR/wtup+mMhUZUn/dB5nLTJRsjl95G4=');
  const proof = Buffer.from('dHzbZapWIk4jUhN+Ute9ytag9zjfMHgsqmmiz7AndVQ=', 'base64');
  const firma = createHmac('sha256', storedKey).update(authMessage).digest();
  const clientKey = Buffer.from(proof.map((b, i) => b ^ firma[i]));
  assert.deepEqual(createHash('sha256').update(clientKey).digest(), storedKey);
});

test('verificadorScram: sal aleatoria y rechazo de contraseñas que SASLprep alteraría', () => {
  assert.notEqual(verificadorScram('misma-contraseña'.replace('ñ', 'n')), verificadorScram('misma-contraseña'.replace('ñ', 'n')));
  for (const mala of ['', 'contraseña', 'tab\there', undefined]) assert.throws(() => verificadorScram(mala), /ASCII imprimibles/);
  assert.ok(!verificadorScram('innovatech_local_api').includes('innovatech_local_api'));
});
