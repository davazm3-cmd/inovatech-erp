// Configura en la base de TRABAJO lo que la autorización del 2026-10-04 pide para evaluar material (docs/ERP-PENDIENTES.md
// §10), con los comandos reales de la API y la sesión de un administrador autorizado; nada por SQL directo:
//  1. Un almacén de cuarentena (tipo «cuarentena»), solo si no existe ya uno activo de ese tipo o con el código CUARENTENA:
//     no se duplica un almacén equivalente.
//  2. calidad.liberar_material en el rol Calidad, si aún no lo tiene. Después, un administrador de accesos puede asignarlo a
//     otro responsable desde Configuración → Roles y permisos.
// Idempotente: sin cambios pendientes no modifica nada. Requiere la web y la API de trabajo levantadas (perfil erp). Uso:
//   node --env-file-if-exists=.env dev/erp/configurar-evaluacion.mjs [usuario=admin-lab]
// La contraseña es la SINTÉTICA del reino local generado (dev/erp/generado); ERP_CLAVE_SINTETICA la sustituye.
import {chromium} from 'playwright';

const env = process.env;
const BASE = `http://127.0.0.1:${env.ERP_WEB_PORT || 3020}`;
const OIDC_PORT = String(env.ERP_OIDC_PORT || 58091);
const usuario = process.argv[2] || 'admin-lab';
const ALMACEN = {code: 'CUARENTENA', name: 'Cuarentena · material en evaluación de Calidad · SINTÉTICO', kind: 'cuarentena',
  address: 'Área separada y rotulada (ensayo)', description: 'Material devuelto, recibido o trasladado que espera la evaluación de Calidad; fuera del disponible.'};
const PERMISO = 'calidad.liberar_material';

const browser = await chromium.launch();
try {
  const page = await (await browser.newContext({locale: 'es-MX'})).newPage();
  await page.goto(`${BASE}/`);
  await page.getByRole('button', {name: 'Iniciar sesión'}).click();
  await page.waitForURL(u => new URL(u).port === OIDC_PORT);
  await page.fill('#username', usuario);
  await page.fill('#password', env.ERP_CLAVE_SINTETICA || 'Sintetico-local-123!');
  await page.click('#kc-login');
  await page.waitForURL(u => u.toString().startsWith(BASE));
  await page.waitForSelector('text=Entorno local sintético', {timeout: 30000});
  const api = (path, body) => page.evaluate(async ({path, body}) => {
    const init = {headers: {Accept: 'application/json'}};
    if (body) {
      const s = await (await fetch('/api/v1/session')).json();
      Object.assign(init, {method: 'POST', body: JSON.stringify(body),
        headers: {'Content-Type': 'application/json', 'X-CSRF-Token': s.csrf_token, 'Idempotency-Key': crypto.randomUUID()}});
    }
    const r = await fetch(`/api/v1${path}`, init);
    return {status: r.status, body: await r.json().catch(() => null)};
  }, {path, body});
  const exigir = (r, esperado, que) => {
    if (r.status !== esperado) throw new Error(`${que}: HTTP ${r.status} ${JSON.stringify(r.body)}`);
    return r.body;
  };

  // 1. Almacén de cuarentena.
  const almacenes = exigir(await api('/inventario/almacenes?estado=todos'), 200, 'almacenes').items;
  const equivalente = almacenes.find(w => w.kind === 'cuarentena' || w.code === ALMACEN.code || /cuarentena/i.test(w.name));
  if (equivalente) {
    console.log(`Almacén de cuarentena: ya existe ${equivalente.code} (${equivalente.kind ?? 'sin tipo'}, ${equivalente.active ? 'activo' : 'INACTIVO'}); no se crea otro.`
      + (equivalente.kind === 'cuarentena' && equivalente.active ? '' : ' Revíselo en Configuración → Almacenes.'));
  } else {
    const sede = almacenes.find(w => w.is_default)?.site_id ?? null;
    const r = exigir(await api('/inventario/almacenes', {...ALMACEN, active: true, site_id: sede}), 201, 'alta del almacén de cuarentena');
    console.log(`Almacén de cuarentena creado: ${r.warehouse_code} (${r.warehouse_id}).`);
  }

  // 2. Permiso de liberación técnica en el rol Calidad.
  const roles = exigir(await api('/configuracion/roles'), 200, 'roles');
  const calidad = roles.items.filter(r => r.label === 'Calidad');
  if (calidad.length !== 1) throw new Error(`se esperaba un rol «Calidad» y hay ${calidad.length}: asígnelo desde Configuración → Roles y permisos`);
  const [rol] = calidad;
  if (rol.permisos.includes(PERMISO)) {
    console.log(`Rol Calidad: ya tiene ${PERMISO}.`);
  } else {
    exigir(await api(`/configuracion/roles/${rol.id}`, {expected_firma: rol.firma, label: rol.label, permisos: [...rol.permisos, PERMISO]}), 200, 'permiso del rol Calidad');
    console.log(`Rol Calidad: se agregó ${PERMISO} (${rol.miembros.length} miembro(s)).`);
  }
} finally {
  await browser.close();
}
