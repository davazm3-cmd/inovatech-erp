# Revisión de cambios en Inovatech ERP

Guía para quien revisa un diff (persona, `revisor-spec`, `revisor-seguridad` u otra herramienta). Manda sobre ella `AGENTS.md`; las reglas
de fondo están en `production-board-v2/docs/ERP-GUIA-MODULOS.md` §1 y §6.

## Qué cuenta como fallo
Solo lo que afecta la corrección: un requisito o decisión del laboratorio (`docs/DECISIONES-RESPUESTAS-LABORATORIO-*.md`)
o de David sobre una discrepancia (`docs/DECISIONES-DISCREPANCIAS-SPEC.md`) sin cumplir o cumplido distinto; una regla de §1 rota (autorización solo en la interfaz, escritura fuera de
`commandRoute`, dinero en flotante, filtro por `laboratory_id` quitado, regla de negocio con valor de fábrica); una
migración ya integrada en `dev` o `main` editada; pruebas debilitadas o desactivadas; datos reales o credenciales.
Estilo, nombres y refactorizaciones no son fallos.

## Discrepancias SPEC–código
Precedencia: levantamiento y decisiones del laboratorio, después la SPEC (`docs/specs/`), después el código. El
levantamiento vive en Notion; dentro del repositorio son las decisiones anotadas de David y del laboratorio:
`docs/DECISIONES-RESPUESTAS-LABORATORIO-*.md` y `docs/DECISIONES-DISCREPANCIAS-SPEC.md`, con la misma autoridad.

Cuando el código y la SPEC se contradicen y ninguna decisión anotada lo resuelve, no es un fallo: es una **discrepancia
SPEC–código**. Se reporta aparte de los hallazgos, sin gravedad, y no cuenta como importante. Cada una lleva: lo que dice
la SPEC (archivo y sección o identificador), lo que hace el código (`ruta:línea`) y las decisiones buscadas sin
resultado. Antes de reportarla, buscar en `docs/DECISIONES-DISCREPANCIAS-SPEC.md` si David ya la decidió; si es así,
aplica esa decisión: lo que la contradiga es un hallazgo, no una discrepancia.

Nadie corrige el código ni la SPEC por su cuenta. Quien abre el PR presenta a David una sola tabla con todas las
discrepancias del PR y tres salidas para cada una:
1. Prevalece la SPEC: el código se ajusta a ella.
2. Prevalece el código: se actualiza la SPEC.
3. Manda el levantamiento, en uno de dos casos:
   - El levantamiento ya tiene la respuesta: David la dicta, se anota como decisión, y la SPEC y el código se ajustan.
   - No se sabe: fila en `docs/PREGUNTAS-LABORATORIO.md`; el punto queda pendiente y no se cambia la SPEC ni el código
     mientras tanto.

Cada respuesta de David se anota en `docs/DECISIONES-DISCREPANCIAS-SPEC.md`, una fila por decisión (fecha, PR, qué
chocaba, salida elegida, regla dictada), y, si cambia la SPEC, se actualiza en el mismo PR.

Cuando el laboratorio contesta un punto pendiente, el cierre tiene cuatro partes (detalle en ese archivo, §Cierre):
la respuesta en `docs/DECISIONES-RESPUESTAS-LABORATORIO-<fecha>.md`; la fila de `docs/PREGUNTAS-LABORATORIO.md`
borrada (la respuesta queda en ese archivo de decisiones); la fila nueva en `docs/DECISIONES-DISCREPANCIAS-SPEC.md`; y la SPEC y el código
ajustados en un PR.

## Qué ignorar
`node_modules/`, `dist/`, `test-results/` (salvo el diff a revisar en `test-results/revision/`),
`playwright-report/`, `coverage/`, `package-lock.json` (salvo que cambie una dependencia), `_privado/`, `_respaldos/`,
`_analisis/`, `docs/evidence/` y `tools/cuestionarios/html/` (generado).
Nunca abrir `ops/incidents/dumps`.

## Formato de cada hallazgo
Archivo y línea (`ruta:línea`), la regla o decisión afectada con su cita, el impacto, la corrección propuesta y si es
evidencia estática cierta o sospecha por confirmar con una prueba. Sin archivo y línea, no es un hallazgo.

Gravedad, en tres niveles:
- **Importante**: fallo que introduce o empeora el cambio. Bloquea la fusión en `dev`.
- **Detalle menor**: no rompe nada hoy. Máximo 5 por revisión; el resto se omite.
- **Fallo que ya estaba**: existía antes del cambio. Se reporta aparte y no bloquea.

Cuando el mismo fallo aparece en varios lugares, se reporta una vez como tipo de fallo, con todas las ubicaciones que se
encuentren con Grep dentro del alcance del cambio; no una ubicación por ronda.

## Rondas de revisión
- **Ronda 1**: el diff completo de la rama contra `dev`, más lo no confirmado.
- **Desde la ronda 2**, quien invoca entrega además el número de ronda, la ruta del informe de la ronda anterior y el
  diff solo de lo que cambió desde esa ronda. La sesión autora guarda cada informe en
  `production-board-v2/test-results/revision/` (el revisor no puede escribir).
- **Desde la ronda 2**, el revisor:
  1. dice de cada hallazgo importante anterior si quedó corregido, explicado o sigue abierto;
  2. revisa solo lo que cambió desde la ronda anterior;
  3. no repite hallazgos ya reportados;
  4. si ve un fallo importante en código que no cambió desde la ronda 1, lo reporta aparte como «no visto en la
     ronda 1»; los detalles menores sobre código sin cambios se omiten.
- **Tope de 3 rondas**: si al terminar la ronda 3 queda algún hallazgo importante abierto, el informe no pide otra
  corrección puntual: dice «replantear el enfoque» y por qué. La sesión autora se detiene y se lo presenta a David con
  opciones. No hay ronda 4 sin su OK.
- La descripción del PR indica cuántas rondas hubo.

El máximo de 5 detalles menores vale por informe, en cada ronda. Las discrepancias SPEC–código siguen su propia regla
(arriba): no cuentan como hallazgos importantes, así que no abren ni sostienen rondas.

## Errores que ya se repitieron aquí (revisar siempre)
Cuándo entra un error a esta lista (David, 2026-11-26):
- Llegó a `dev` o `main`, se encontró después (CI, una prueba o David) y se veía leyendo el diff. Si solo se detecta
  ejecutando algo, la respuesta es una prueba, no una entrada.
- Cada entrada lleva los commits donde apareció, como las de abajo.
- Tope de 10 entradas: al pasarlo, sale la que lleve más tiempo sin repetirse.
- Quien corrige un error que cumple la regla agrega su entrada en el mismo PR del arreglo.

1. **Tabla nueva sin los disparadores de Salud** (28dd4c9, 5d710b4, 2715e7b). Toda tabla nueva lleva
   `health_record_change` (fila) y `health_record_truncate` (sentencia), ambos sobre
   `public.health_record_change()` y en `ENABLE ALWAYS`; modelo en `apps/api/migrations/197_*.sql`. Si falta,
   `salud-cache.js` apaga la caché y caen decenas de pruebas de API; solo lo detecta
   `test-erp/salud-captura-cobertura.test.js`, que no corre en `npm test`.
2. **Error que debía ser controlado y sale como 503** (43fff3c, 645006c, 3017d82). `app.js` responde 503 a toda
   excepción que no sea `ApiError` (ni un 400 o 413 del servidor). Cada rechazo previsible (restricción, `P0001`,
   estado no permitido) se traduce a 404/409/422 con su código. Causas vistas: falta la restricción en la tabla del
   módulo (p. ej. `RESTRICCIONES` en `dominio/crm.js`), falta una guarda previa o el mapeo está mal escrito (un `for`
   sin llaves). Pedir la prueba de API del caso rechazado.
3. **Pruebas desactualizadas al cambiar una decisión** (43fff3c, 1af7bf6). Si el cambio aplica una decisión nueva
   (permisos de un rol, evento que ya no se emite, dato que deja de elegirse), buscar con Grep las pruebas de API y
   navegador que afirman lo anterior y exigir que se actualicen en el mismo cambio, sin quitar comprobaciones.
4. **Pantallas que cuentan sobre el tablero paginado** (origen 067d408; hallado en 43fff3c y 1af7bf6). El tablero
   llega en páginas de 50: `model.units.length`, `sla.atRisk.length` o el total filtrado de la página no son el total.
   Contar con los conteos globales del servidor (`counts.*`) o recorrer todas las páginas del corte.
