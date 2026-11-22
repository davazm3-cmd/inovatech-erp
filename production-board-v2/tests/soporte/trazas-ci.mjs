// Trazas y capturas de los recorridos de navegador en el CI (se carga con NODE_OPTIONS="--import …" solo en el job de
// navegador). Cada contexto de Playwright graba su traza (con capturas y DOM); al cerrarse guarda la traza y una captura
// de cada página en ERP_TRAZAS_DIR (los contextos que una prueba fallida deja abiertos se guardan en browser.close, que
// cada suite llama en su after). Las pruebas no cambian: si la variable no está, este módulo no hace nada.
import {createRequire} from 'node:module';
import {mkdirSync} from 'node:fs';
import {join, basename} from 'node:path';

const DIR = process.env.ERP_TRAZAS_DIR;
if (DIR) {
  const {chromium} = createRequire(join(process.cwd(), 'package.json'))('playwright');
  const suite = basename(process.argv.find(a => a.endsWith('.e2e.mjs')) ?? `proceso-${process.pid}`, '.e2e.mjs');
  const destino = join(DIR, suite);
  let n = 0;
  const grabar = async context => {
    if (context.__traza) return;
    context.__traza = ++n;
    await context.tracing.start({screenshots: true, snapshots: true}).catch(() => {});
    const cerrar = context.close.bind(context);
    context.close = async (...args) => {
      mkdirSync(destino, {recursive: true});
      for (const [i, page] of context.pages().entries())
        await page.screenshot({path: join(destino, `contexto-${context.__traza}-pagina-${i + 1}.png`), timeout: 5000}).catch(() => {});
      await context.tracing.stop({path: join(destino, `contexto-${context.__traza}.zip`)}).catch(() => {});
      return cerrar(...args);
    };
  };
  const lanzar = chromium.launch.bind(chromium);
  chromium.launch = async (...args) => {
    const browser = await lanzar(...args);
    const nuevoContexto = browser.newContext.bind(browser), cerrar = browser.close.bind(browser);
    browser.newContext = async (...a) => {const c = await nuevoContexto(...a); await grabar(c); return c;};
    browser.newPage = async (...a) => {const c = await browser.newContext(...a); return c.newPage();};
    browser.close = async (...a) => {for (const c of browser.contexts()) if (c.__traza) await c.close().catch(() => {}); return cerrar(...a);};
    return browser;
  };
}
