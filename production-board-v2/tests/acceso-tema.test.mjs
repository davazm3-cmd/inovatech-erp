// Tema de acceso de Keycloak (deploy/keycloak-tema/inovatech; David, 2026-12-10): que llegue a los dos Keycloak (perfil
// erp local y Railway), que lo elija el realm y no el servidor (un tema por defecto global sin admin/account deja esas
// consolas en 500), y que conserve los ids de los que dependen las pruebas de navegador.
import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';

const leer = ruta => readFileSync(new URL(`../${ruta}`, import.meta.url), 'utf8');
const TEMA = 'deploy/keycloak-tema/inovatech/login';

test('el tema hereda keycloak.v2 y trae sus recursos sin llamadas a terceros', () => {
  const props = leer(`${TEMA}/theme.properties`);
  assert.match(props, /^parent=keycloak\.v2$/m);
  assert.match(props, /^styles=css\/styles\.css css\/inovatech\.css$/m);
  for (const archivo of ['template.ftl', 'messages/messages_es.properties', 'resources/css/inovatech.css', 'resources/img/escaner.jpg',
    'resources/img/logo.png', 'resources/img/flecha.svg', 'resources/fonts/inter.woff2', 'resources/fonts/plus-jakarta-sans.woff2',
    'resources/fonts/ibm-plex-mono-400.woff2', 'resources/fonts/ibm-plex-mono-500.woff2']) {
    assert.ok(existsSync(new URL(`../${TEMA}/${archivo}`, import.meta.url)), archivo);
  }
  assert.doesNotMatch(leer(`${TEMA}/resources/css/inovatech.css`) + leer(`${TEMA}/template.ftl`), /(?:url\(|src=|href=)["']?https?:/);
  // Los textos de la vitrina existen también en el respaldo inglés: un realm sin español no muestra las claves.
  const claves = t => [...t.matchAll(/^(inv\w+)=/gm)].map(m => m[1]).sort();
  const es = claves(leer(`${TEMA}/messages/messages_es.properties`));
  assert.ok(es.length >= 6);
  assert.deepEqual(claves(leer(`${TEMA}/messages/messages_en.properties`)), es);
  // Sin login.ftl propio: el formulario (y #username, #password, #kc-login) es el del tema base.
  assert.equal(existsSync(new URL(`../${TEMA}/login.ftl`, import.meta.url)), false);
});

test('el realm elige el tema y ambos Keycloak lo tienen; ninguno lo fija como predeterminado del servidor', () => {
  assert.equal(JSON.parse(leer('deploy/railway/keycloak/realm.json')).loginTheme, 'inovatech');
  assert.match(leer('dev/erp/preparar.mjs'), /loginTheme: 'inovatech'/);
  assert.match(leer('dev/compose.erp.yml'), /- \.\.\/deploy\/keycloak-tema\/inovatech:\/opt\/keycloak\/themes\/inovatech:ro/);
  const dockerfile = leer('deploy/railway/keycloak/Dockerfile');
  assert.match(dockerfile, /COPY --chown=keycloak:keycloak deploy\/keycloak-tema\/inovatech \/opt\/keycloak\/themes\/inovatech/);
  for (const texto of [dockerfile, leer('dev/compose.erp.yml')]) assert.doesNotMatch(texto, /spi-theme--default|SPI_THEME__DEFAULT/);
});

test('la plantilla conserva el título, el formulario y el escape del tema base', () => {
  const plantilla = leer(`${TEMA}/template.ftl`);
  assert.match(plantilla, /id="kc-page-title"><#nested "header"><\/h1>/);
  assert.match(plantilla, /<#nested "form">/);
  // Sin enlace de registro en la página de acceso (David, 2026-12-10).
  assert.match(plantilla, /<#if displayInfo && pageId != "login">/);
  // ?no_esc solo donde el tema base lo usa (el nombre del realm, saneado con kcSanitize).
  assert.deepEqual(plantilla.match(/\?no_esc/g), ['?no_esc']);
  assert.match(plantilla, /kcSanitize\(msg\("loginTitleHtml",\(realm\.displayNameHtml!''\)\)\)\?no_esc/);
});

test('al cambiar la versión de Keycloak se revisa template.ftl (copia del de keycloak.v2 26.7.4)', () => {
  const aviso = 'Keycloak cambió de versión: comparar template.ftl con el keycloak.v2 nuevo y actualizar esta prueba';
  assert.match(leer(`${TEMA}/template.ftl`), /Keycloak 26\.7\.4/);
  for (const archivo of ['deploy/railway/keycloak/Dockerfile', 'dev/compose.erp.yml']) {
    const versiones = [...leer(archivo).matchAll(/quay\.io\/keycloak\/keycloak:([0-9.]+)/g)].map(m => m[1]);
    assert.ok(versiones.length > 0, archivo);
    for (const v of versiones) assert.equal(v, '26.7.4', `${archivo}: ${aviso}`);
  }
});
