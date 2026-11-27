# Cuestionarios del laboratorio

Generador de los cuestionarios web a partir de `docs/PREGUNTAS-LABORATORIO.md`.

1. Desde la raíz del repo: `node tools/cuestionarios/parse.js` (registro -> `json/`).
2. `node tools/cuestionarios/build.js` (json -> `html/`, versionado desde el 2026-11-26).
   `parse.js` comprueba cuántas abiertas tiene cada área contra la tabla «Conteo final» del registro; si no cuadran, falla.
   La página muestra solo lo que falta contestar (David, 2026-11-27): sin «Ya resuelto», sin ids de otras preguntas,
   archivos, letras de opción ni estados internos; `build.js` avisa («AVISO resto técnico») si queda alguno. Los ids y las
   claves de guardado no cambian.
3. Publicar cada HTML con la herramienta Artifact en la MISMA url del área (nunca crear una nueva).
4. Respuestas: colección `respuestas`, documentos `ID--laboratorio` y entregas `ENT-<id>--laboratorio`.

Urls (https://claude.ai/artifact/...): Producción PpfJ2138kTs9q7azifWX66 · Inventario AGjb3vfE7YjJHJCgmLccWM
Logística Cojf1sAbJHAx3wKfikdP1U · Operación SJN314JyJvt99iisQzCwAA (Arranque se borró el 2026-11-10: sin preguntas abiertas; sus entregas están en Entregas del laboratorio RAJdLA2uRqwVMrUL8n5MYT)
