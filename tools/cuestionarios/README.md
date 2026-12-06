# Cuestionarios del laboratorio

Generador de los cuestionarios web a partir de `docs/PREGUNTAS-LABORATORIO.md`.

1. Desde la raíz del repo: `node tools/cuestionarios/parse.js` (registro -> `json/`).
2. `node tools/cuestionarios/build.js` (json -> `html/`, versionado desde el 2026-11-26).
   `parse.js` comprueba cuántas abiertas tiene cada área contra la tabla «Conteo final» del registro; si no cuadran, falla.
   La página muestra solo lo que falta contestar (David, 2026-11-27): sin lo ya contestado, sin ids de otras preguntas,
   archivos, letras de opción ni estados internos; `build.js` avisa («AVISO resto técnico») si queda alguno. Los ids y las
   claves de guardado no cambian.
3. Publicar cada HTML con la herramienta Artifact en la MISMA url del área (nunca crear una nueva).
4. Respuestas: colección `respuestas`, documentos `ID--laboratorio` y entregas `ENT-<id>--laboratorio`.

Urls (https://claude.ai/artifact/...): Captura My4CZWmcRRLTAbgttbQsqi · Decide David GR9fc71LZVpzkhpJ8FACFj (sección «Decide David»,
con ids y fichas a la vista, documentos `ID--david`; David, 2026-12-06) · Producción PpfJ2138kTs9q7azifWX66 · Inventario AGjb3vfE7YjJHJCgmLccWM ·
Barras WkLgVoQM5HwrYcyBzFPu4P. Logística, Operación y Arranque no tienen cuestionario vigente (sin preguntas abiertas
o borrado); sus HTML se generan igual y dicen que no hay nada pendiente. Las entregas de Arranque están en Entregas del
laboratorio RAJdLA2uRqwVMrUL8n5MYT. El registro ya no tiene tablas «Ya resuelto» (2026-12-06): `parse.js` solo lee las
abiertas y las entregas.
