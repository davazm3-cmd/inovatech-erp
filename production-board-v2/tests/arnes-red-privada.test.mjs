import {test} from 'node:test';
import assert from 'node:assert/strict';
import {esPrivada,exigirSinDominioPublico,claveRelevo,claveValida} from '../dev/erp/volumen/red-privada.mjs';

test('modo remoto del arnés: solo bucle local y direcciones privadas',()=>{
  for(const d of ['::1','127.0.0.1','::ffff:127.0.0.1','fd12:3456::7','fc00::1','10.1.2.3','172.16.0.1','172.31.255.1','192.168.1.1','::ffff:10.0.0.5','fd12::1%eth0'])
    assert.equal(esPrivada(d),true,d);
  for(const d of ['8.8.8.8','172.32.0.1','172.15.0.1','2001:db8::1','fe80::1','::ffff:1.2.3.4','',null,undefined,'::'])
    assert.equal(esPrivada(d),false,String(d));
});

test('modo remoto del arnés: no arranca con dominio público ni proxy TCP',()=>{
  assert.throws(()=>exigirSinDominioPublico({RAILWAY_PUBLIC_DOMAIN:'x.up.railway.app'}),/red privada/);
  assert.throws(()=>exigirSinDominioPublico({RAILWAY_TCP_PROXY_DOMAIN:'x.proxy.rlwy.net'}),/red privada/);
  exigirSinDominioPublico({RAILWAY_PRIVATE_DOMAIN:'carga.railway.internal'});
});

test('modo remoto del arnés: clave compartida de al menos 32 caracteres',()=>{
  assert.throws(()=>claveRelevo({}),/RELEVO_CLAVE/);
  assert.throws(()=>claveRelevo({RELEVO_CLAVE:'corta'}),/RELEVO_CLAVE/);
  const k='k'.repeat(40);
  assert.equal(claveRelevo({RELEVO_CLAVE:k}),k);
  assert.equal(claveValida(k,k),true);
  assert.equal(claveValida('k'.repeat(39),k),false);
  assert.equal(claveValida(undefined,k),false);
});
