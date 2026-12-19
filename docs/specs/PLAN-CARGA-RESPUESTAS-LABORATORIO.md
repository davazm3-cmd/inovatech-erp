# Plan: cargar las respuestas del laboratorio en Captura (2026-10-22)

David contestó el 2026-10-22 las 43 preguntas del cuestionario de Captura y autorizó cargar las respuestas. Respuestas literales y formato de Implantología: `_privado/` (fuera de Git). Ningún valor real del laboratorio entra a Git: el repositorio solo recibe el mecanismo; los valores viven en un JSON privado que se carga en la instalación.

Rama `feat/captura-respuestas-lab` desde dev 65b5089. Un sprint en curso a la vez; commit local por sprint terminado (autorización del 2026-10-14); sin push, PR ni fusión sin pedido de David.

| Sprint | Meta | Puerta de abandono |
|---|---|---|
| S1 Carga de valores (HECHO 2026-10-22: 14 ajustes, 43 elementos de catálogo, 7 conectores; Dirección con permisos de Administración y sus mismas exclusiones) | `npm run cargar-valores -- <json>` aplica ajustes y catálogos técnicos con los comandos de dominio existentes (validación e historial), idempotente; roles propuestos según la respuesta 42 | Si un ajuste no admite el valor respondido, se anota para S2 y no se fuerza |
| S2 Ajustes de regla pequeños | días hábiles por tipo con herencia (5), sucursal obligatoria si la clínica tiene sucursales (26), urgencia solo Premium (33), alta al vuelo de marca/conexión de implante por Recepción (9), comprobar 16, 18 y 22 | Cada uno con prueba API; lo que exija SPEC nueva se documenta antes |
| S3 Formato de Implantología | campos propios del formato (pilar, angulación, retención, guía de color, dimensión cervical, diseño digital, ruta, extras Zi y cerámica rosa, manchas, caracterización), migración 209 (la 202 es de Logística) | Si el modelo de detalles por tipo no cabe sin romper Fija, parar y presentar opciones |
| S4 Administrador de la clínica | casilla en el portal: el administrador decide si el dentista ve precios (por defecto no) | Enmienda de SPEC registrada |
| S5 Importación de clientes por Excel | plantilla e importación con filtro de seguridad (sin macros, solo .xlsx válido, tamaño y estructura) | Biblioteca validada con Context7 |
| S6 Archivos fuera de la base (David, 2026-10-22: máximo 70 MiB, en disco del servidor) | proveedor `disco` (carpeta del servidor / volumen) con la misma interfaz que S3; tope de 70 MiB en API, base (214), proxy, política y UI; lo ya guardado en `bytea` se sigue leyendo | La subida sigue en memoria con el límite; la transferencia en streaming queda como paso propio |

Material que deja (HR-1 ampliada): usa `order_sent_items` existente; la sesión de Logística registra el regreso (migración 202).

## Pendientes resueltos por David (2026-10-22)

Texto literal: «Si hazlo tú. 1. Si 2. SI 3. si 4. Unifica 5. si 6 que se guarden fuera de la base y que sean máximo de 70»; en el 6 eligió «Disco del servidor». Rama `feat/captura-pendientes-20261022`.

1. La casilla «Mis dentistas ven los precios» (27c) abre también el estado de cuenta de la clínica (`/captura/cuenta`) a su personal y dentistas, con la misma política de portal (`estado_cuenta`) que ya aplicaba a la administración.
2. Dirección («todo») incluye los permisos de «Pagos y costos» (excepción a DEC-5); desde el 2026-12-18 Administración trae los de ver (costos, destajo y nómina con montos), sin aprobar ni pagar la nómina (David; fila en DECISIONES-DISCREPANCIAS-SPEC). Como así aprueba y paga nómina, no trae «Política de nómina» (AUD-23: quien aprueba o paga no apaga los cuatro ojos); de fábrica ese permiso queda solo en Administración (David, 2026-10-22). Sustituida por D6 (David, 2026-11-10, reafirmada 2026-11-27): Dirección cambia la política de nómina; de fábrica la traen Administración y Dirección (CAP-07).
3. La importación de clientes se queda como está: solo clínicas, nombre repetido = error, sin condiciones comerciales, máximo 2000 filas.
4. Alta individual de clínica, su edición y la importación usan una sola regla de repetidos (`clientesExistentes`): código y nombre (sin acentos ni mayúsculas) no se repiten; 409 `CODIGO_DUPLICADO` / `NOMBRE_DUPLICADO`.
5. Los 57 conceptos del catálogo (Notion y el sistema anterior, sin precios) se cargan con `cargar-valores` (sección `conceptos`) como borradores apagados; no aparecen en captura hasta que el laboratorio complete unidad, arcadas y material y los encienda.
6. Archivos: ver S6.
