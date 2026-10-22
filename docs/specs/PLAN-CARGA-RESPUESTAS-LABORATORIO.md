# Plan: cargar las respuestas del laboratorio en Captura (2026-10-22)

David contestó el 2026-10-22 las 43 preguntas del cuestionario de Captura y autorizó cargar las respuestas. Respuestas literales y formato de Implantología: `_privado/` (fuera de Git). Ningún valor real del laboratorio entra a Git: el repositorio solo recibe el mecanismo; los valores viven en un JSON privado que se carga en la instalación.

Rama `feat/captura-respuestas-lab` desde dev 65b5089. Un sprint en curso a la vez; commit local por sprint terminado (autorización del 2026-10-14); sin push, PR ni fusión sin pedido de David.

| Sprint | Meta | Puerta de abandono |
|---|---|---|
| S1 Carga de valores (HECHO 2026-10-22: 14 ajustes, 43 elementos de catálogo, 7 conectores; Dirección con permisos de Administración y sus mismas exclusiones) | `npm run cargar-valores -- <json>` aplica ajustes y catálogos técnicos con los comandos de dominio existentes (validación e historial), idempotente; roles propuestos según la respuesta 42 | Si un ajuste no admite el valor respondido, se anota para S2 y no se fuerza |
| S2 Ajustes de regla pequeños | días hábiles por tipo con herencia (5), sucursal obligatoria si la clínica tiene sucursales (26), urgencia solo Premium (33), alta al vuelo de marca/conexión de implante por Recepción (9), comprobar 16, 18 y 22 | Cada uno con prueba API; lo que exija SPEC nueva se documenta antes |
| S3 Formato de Implantología | campos propios del formato (pilar, angulación, retención, guía de color, dimensión cervical, diseño digital, ruta, extras Zi y cerámica rosa, manchas, caracterización), migración 209 (la 202 es de Logística) | Si el modelo de detalles por tipo no cabe sin romper Fija, parar y presentar opciones |
| S4 Administrador de la clínica | casilla en el portal: el administrador decide si el dentista ve precios (por defecto no) | Enmienda de SPEC (:511) registrada |
| S5 Importación de clientes por Excel | plantilla e importación con filtro de seguridad (sin macros, solo .xlsx válido, tamaño y estructura) | Biblioteca validada con Context7 |
| S6 Archivos de 100 MB | depende de sacar los archivos de la base (tanda de rendimiento); se planea, no se construye sin acuerdo | — |

Material que deja (HR-1 ampliada): usa `order_sent_items` existente; la sesión de Logística registra el regreso (migración 202).
