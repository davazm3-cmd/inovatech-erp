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

## Dudas con Claude (David, 2026-12-08)

Cada pregunta o entrega con expediente en `expedientes.json` lleva el recuadro «¿Tiene dudas…? Pregúntele a Claude»
(capacidad `sample` del artefacto, con la cuenta de quien pregunta). Claude solo lee el expediente y el contexto general que
van en la página, no el repositorio (la capacidad `files` no sirve a invitados externos). Explica sin contestar por el
laboratorio; cada duda y su respuesta se guardan en la colección `dudas` (`<clave>--laboratorio--<marca>`, con `estado`
`resuelta` o `para-david`). Los expedientes se escriben en el lenguaje del laboratorio, sin ids, archivos, nombres ni
decisiones internas abiertas (lo que revisa David se dice así). Antes de publicar una página con el recuadro, el artefacto
debe declarar `sample` además de `db` y `user` (`declare_capabilities`, primero declarar y luego publicar).

## Dictado (David, 2026-12-17)

Cada campo de respuesta libre («Otra / comentario», los incisos y la nota de cada entrega) lleva un botón «Dictar» con micrófono: lo dictado se
agrega al texto y se guarda igual que lo escrito. Usa la capacidad `dictation` del artefacto (Chrome, Edge o la app de
escritorio de Claude, solo cuentas de la organización); si no está, el reconocimiento de voz del navegador; sin ninguno, el
botón no aparece. Antes de publicar, el artefacto debe declarar `dictation` además de `db`, `user` y `sample`.
