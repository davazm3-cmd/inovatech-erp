// Genera el realm de Keycloak del perfil erp con los puertos vigentes (variables ERP_* de .env o sus valores por
// defecto). Solo escribe dev/erp/generado/innovatech-erp-realm.json (o el archivo de ERP_REALM_ARCHIVO, p. ej. el del
// Keycloak de pruebas); no toca contenedores ni bases.
// Uso: node --env-file-if-exists=.env dev/erp/preparar.mjs   (lo invoca `npm run erp:up`).
import {mkdir, writeFile} from 'node:fs/promises';
import {IDENTIDADES, PASSWORD_SINTETICA} from '../../apps/api/src/semillas/identidades.js';

const port = (name, fallback) => {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  if (!/^[0-9]{4,5}$/.test(raw)) throw new Error(`${name} inválido`);
  return Number(raw);
};
const web = port('ERP_WEB_PORT', 3020);
// Puertos web admitidos como callback: el configurado y una franja local 3020-3029 para copias de trabajo aisladas.
const webPorts = [...new Set([web, ...Array.from({length: 10}, (_, i) => 3020 + i)])];
const origins = webPorts.map(p => `http://127.0.0.1:${p}`);

const realm = {
  realm: 'innovatech-local',
  displayName: 'Mancilla InovvaTech',
  displayNameHtml: 'Mancilla InovvaTech',
  // Pantalla de inicio de sesión en español y con el nombre del laboratorio (David, 2026-12-09).
  internationalizationEnabled: true,
  supportedLocales: ['es'],
  defaultLocale: 'es',
  // Tema de acceso del laboratorio (deploy/keycloak-tema, montado por compose.erp.yml; David, 2026-12-10).
  loginTheme: 'inovatech',
  enabled: true,
  sslRequired: 'external',
  // Registro encendido: «Crear mi cuenta» de la invitación (docs/ERP-PRODUCCION.md §4.1).
  registrationAllowed: true,
  resetPasswordAllowed: false,
  loginWithEmailAllowed: false,
  duplicateEmailsAllowed: false,
  rememberMe: false,
  // Bloqueo por intentos fallidos (AUD-18, SEG-07): temporal y creciente, nunca permanente. Solo cuentan los intentos
  // fallidos (ninguna prueba de navegador escribe una contraseña equivocada). Referencia para el proveedor de producción
  // (docs/ERP-PRODUCCION.md §4). Se aplica al crear el realm: un Keycloak ya levantado no lo vuelve a importar.
  bruteForceProtected: true,
  permanentLockout: false,
  failureFactor: 10,
  waitIncrementSeconds: 60,
  maxFailureWaitSeconds: 900,
  maxDeltaTimeSeconds: 43200,
  quickLoginCheckMilliSeconds: 1000,
  minimumQuickLoginWaitSeconds: 60,
  clients: [{
    clientId: 'innovatech-web',
    name: 'Innovatech BFF · ensayo local erp',
    enabled: true,
    protocol: 'openid-connect',
    publicClient: false,
    clientAuthenticatorType: 'client-secret',
    secret: 'synthetic-local-client-secret',
    standardFlowEnabled: true,
    implicitFlowEnabled: false,
    directAccessGrantsEnabled: false,
    serviceAccountsEnabled: false,
    redirectUris: origins.map(o => `${o}/auth/callback`),
    webOrigins: origins,
    attributes: {'pkce.code.challenge.method': 'S256', 'post.logout.redirect.uris': origins.map(o => `${o}/*`).join('##')},
    defaultClientScopes: ['web-origins', 'acr', 'profile', 'email'],
    optionalClientScopes: [],
  }],
  users: IDENTIDADES.map(u => ({
    id: u.subject,
    username: u.username,
    firstName: u.nombre,
    lastName: u.apellido,
    email: `${u.username}@example.invalid`,
    emailVerified: true,
    enabled: true,
    requiredActions: [],
    credentials: [{type: 'password', value: PASSWORD_SINTETICA, temporary: false}],
  })),
};

const dir = new URL('./generado/', import.meta.url);
await mkdir(dir, {recursive: true});
const archivo = process.env.ERP_REALM_ARCHIVO || 'innovatech-erp-realm.json';
if (!/^innovatech-erp-realm[a-z0-9-]*\.json$/.test(archivo)) throw new Error('ERP_REALM_ARCHIVO inválido');
await writeFile(new URL(archivo, dir), `${JSON.stringify(realm, null, 2)}\n`);
console.log(`Realm erp generado para ${origins[0]} (callbacks locales ${webPorts[0]}…${Math.max(...webPorts)}); usuarios sintéticos: ${IDENTIDADES.length}.`);
