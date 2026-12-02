---
status: migrated
fecha: 2026-11-27
fuente: commit b52b470 (rama dev), ingeniería inversa de production-board-v2
modulo: 17-avisos-archivos (tareas: hecho y huecos)
estado_lectura: "Completada 2026-11-27: lectura completa y contraste con 11-27"
---

# Tareas migradas: Avisos y Archivos

Completada 2026-11-27: lectura completa y contraste con 11-27. `[x]` = construido y citado en `spec.md`. `[ ]` = hueco: falta construir o decidir. Nada aquí es una orden de implementar; lo marcado `[ ]` espera la respuesta indicada. Las fuentes de 11-27 aún sin fusionar se citan en `spec.md` §9.

## Hecho

- [x] Catálogo único de 76 tipos con regla de fábrica y prueba que lo exige (AVI-FR-001 a 004).
- [x] Reglas por tipo editables con revisión y auditoría (AVI-FR-005, 006).
- [x] Bandeja con cursor, lectura por usuario, aviso dirigido, exclusión de hasta dos personas, resolución para todos y contexto de clínica (AVI-FR-010 a 024).
- [x] Planificador apagado de fábrica, versionado, con bitácora, cuenta del sistema y 5 tareas (AVI-FR-040 a 047).
- [x] Subida con firma de contenido, tope de 70 MiB, política por extensión, sha256, fotos procesadas, solicitud de cambio, trabajo y archivos preparados del alta directa (ARC-FR-010 a 019).
- [x] Tres clases de visibilidad; «operacional» retirada en la 229; restauración y reclasificación en la orden (ARC-FR-020 a 024).
- [x] 18 entidades de archivo registradas por sus módulos (ARC-FR-001 a 006).
- [x] Almacenamiento bytea, S3 y disco; declararlo es obligatorio en producción (ARC-FR-030 a 033).
- [x] Descarga re-autorizada con integridad, 404/410/503, cabeceras, vista en línea limitada y retiro lógico (ARC-FR-040 a 045).

## Huecos frente a decisiones

- [ ] PLA-04 (figura «Hecha»): la casilla de correo y de push sigue activable sin emisor; ocultarla es la duda D-1.
- [ ] PLA-08: `retencion_anios` y `anonimizar_pacientes` no tienen función que los aplique (D-3); el aviso de privacidad sigue «por construir» y faltan domicilio y contacto (ARR-09).
- [ ] ACC-01 / C-7: espera la decisión de David sobre a quién llegan los avisos de producción (D-7).
- [ ] INV-12(d): aviso tras 1 día hábil, por construir; sin aviso de caducidad.
- [ ] PRO-40: sin plazo de aviso para trabajos detenidos.
- [ ] BAR-11: botón de dudas libre del dentista, por construir; la decisión no dice si es aviso y el catálogo no tiene tipo para ello.
- [ ] `docs/ERP-DECISIONES-PENDIENTES.md:406,607` sigue nombrando la clase «operacional».
- [ ] `docs/ERP-AMENAZAS-STRIDE.md:44-45` cita líneas de `archivos.js` desfasadas.
- [ ] `../docs/specs/PLAN-CONSTRUCCION-CAPTURA-ORDEN.md:145` conserva «60 MiB» como historia.
- [ ] Textos de Logística («Alertas») y de órdenes sin avance dicen «no hay planificador automático» (D-8).

## Huecos de pruebas y documentación

- [ ] Antivirus: no existe y no hay decisión que lo pida (D-2).
- [ ] No hay documento de módulo que liste los 76 tipos con su audiencia; solo el catálogo en código.
- [ ] La lista de las 18 entidades de archivo y sus permisos no está en un documento.
- [ ] La numeración de migraciones no tiene 230 en `origin/dev` (D-6).

## Límites de lectura

- No existe en dev: documento uml propio de avisos o archivos, emisor de correo o push, función de retención. Nada se ejecutó.

## Dudas abiertas

- D-1 a D-8 de `spec.md` §10 y las seis preguntas propuestas de §11. Ninguna se escribió en `docs/PREGUNTAS-LABORATORIO.md`.
