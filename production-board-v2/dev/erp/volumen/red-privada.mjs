// Modo remoto del arnés (David, 2026-11-19, punto 2): los contadores y la memoria que el generador pide por HTTP viven solo
// en este envoltorio, nunca en el código del ERP, y solo en la red privada. Reglas comunes al relevo y a la API remota:
// · No arranca si el servicio tiene dominio público o proxy TCP de Railway.
// · Acepta solo direcciones de origen de bucle local o privadas (IPv6 fc00::/7, IPv4 10/8, 172.16/12, 192.168/16, también
//   en forma ::ffff:a.b.c.d). La red privada de Railway entrega IPv6 fd…; IPv4 privada se admite por los entornos nuevos.
// · El canal de control exige además una clave compartida (RELEVO_CLAVE, ≥ 32 caracteres) comparada en tiempo constante.
import {timingSafeEqual,createHash} from 'node:crypto';

export function exigirSinDominioPublico(env=process.env){
  const publicos=['RAILWAY_PUBLIC_DOMAIN','RAILWAY_TCP_PROXY_DOMAIN','RAILWAY_TCP_PROXY_PORT'].filter(k=>env[k]);
  if(publicos.length)throw Error(`modo remoto solo en red privada: el servicio tiene ${publicos.join(', ')}`);
}
export function esPrivada(direccion){
  if(typeof direccion!=='string'||!direccion)return false;
  let d=direccion.toLowerCase().replace(/%.*$/,'');
  if(d==='::1')return true;
  const v4=d.match(/^(?:::ffff:)?(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if(v4){const [a,b]=[Number(v4[1]),Number(v4[2])];
    return a===127||a===10||(a===172&&b>=16&&b<=31)||(a===192&&b===168);}
  return /^f[cd][0-9a-f]{0,2}:/.test(d);
}
export function claveRelevo(env=process.env){
  const k=env.RELEVO_CLAVE;
  if(typeof k!=='string'||k.length<32)throw Error('RELEVO_CLAVE requerida (≥ 32 caracteres)');
  return k;
}
export function claveValida(recibida,esperada){
  if(typeof recibida!=='string')return false;
  const h=x=>createHash('sha256').update(x).digest();
  return timingSafeEqual(h(recibida),h(esperada));
}
