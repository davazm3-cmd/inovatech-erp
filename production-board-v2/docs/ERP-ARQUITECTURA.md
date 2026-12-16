# Arquitectura (C4 niveles 1 y 2) e índice de decisiones

Hoja de ruta previa a producción, fila 44, 2026-11-18. Es una entrada de una página: el detalle técnico está en
`ERP-DISENO.md` y `ERP-GUIA-MODULOS.md`, y la operación en `ERP-PRODUCCION.md` y `ERP-OPERACION-PILOTO.md`.

## 1. Contexto (C4 nivel 1)

```mermaid
flowchart LR
  personal[Personal del laboratorio<br/>recepción, producción, logística, administración, dirección]
  clinica[Dentistas y clínicas<br/>portal de órdenes]
  erp[[Inovatech ERP<br/>un laboratorio por instalación]]
  idp[(Keycloak<br/>identidad OIDC)]
  s3[(Almacenamiento de archivos<br/>S3 · base · disco)]
  exocad[exocad<br/>archivos de diseño]
  personal --> erp
  clinica --> erp
  erp --> idp
  erp --> s3
  erp -. importa y exporta archivos .-> exocad
```

Fuera del alcance del piloto: CFDI por API de un PAC, nómina (esquema de pago por colaborador: sueldo base más destajo, solo destajo, o destajo más bonos; C-3, David 2026-12-10) y el agente de dictado. Están decididos o
pendientes en los documentos del §3; no hay código que los conecte.

## 2. Contenedores (C4 nivel 2)

```mermaid
flowchart LR
  nav[Navegador<br/>React 18 + Vite]
  subgraph Railway
    web[portal · nginx 1.30<br/>web estática, límites por IP,<br/>proxy de /api y /auth]
    api[api · Node 22 + Fastify 5<br/>BFF de sesión, comandos idempotentes,<br/>lecturas con corte, outbox, planificador]
    pg[(PostgreSQL 18<br/>innovatech_owner migra,<br/>innovatech_api ejecuta)]
    kc[keycloak<br/>realm inovatech]
  end
  s3[(Bucket S3<br/>fila 31)]
  nav -- HTTPS --> web
  web -- red privada --> api
  api -- TLS --> pg
  api -- OIDC --> kc
  nav -- inicio de sesión --> kc
  api -. si ERP_ARCHIVOS_PROVEEDOR=s3 .-> s3
```

- **Una réplica de la API**, porque sus cachés de lectura viven en el proceso (`ERP-OPERACION-PILOTO.md` §2).
- **Escrituras:** cada comando lleva clave de operación y revisión esperada. Se reproduce el resultado guardado y nunca
  se ejecuta dos veces (`commands.js`).
- **Lecturas paginadas:** se guarda un corte de 5 minutos por actor (`consultas-lectura.js`). Producción y Órdenes
  comparten versiones de lectura (P7).
- **Migraciones:** se numeran en orden y nunca se editan una vez en `dev`. La API no arranca si la base no tiene
  exactamente las de su código.

## 3. Índice de decisiones

Las respuestas del laboratorio y de David prevalecen sobre la SPEC, el código y las pruebas (AGENTS.md).

| Documento | Qué decide |
|---|---|
| `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md` | Respuestas del 2026-11-09. Las más recientes: única promoción de 10 % por pago anticipado, efectivo sin IVA (C1–C5); C6–C9 abiertas. |
| `docs/DECISIONES-RESPUESTAS-LABORATORIO-20261030.md` | Respuestas del 2026-10-30 y 31: pasos del trabajo, rutas y terminaciones. |
| `docs/DECISIONES-HOJA-RUTA-20261021.md` | HR-1 a HR-5: material del dentista, entregas por Logística y alertas. |
| `docs/tareas/CAPTURA-DECISIONES-CIERRE.md` | 48 decisiones de cierre de Captura; entre ellas, que la sesión dure mientras el navegador siga abierto. |
| `docs/tareas/CAPTURA-DECISIONES-S24-S46.md` | 13 decisiones de Captura S24–S46, aplicadas. |
| `docs/specs/` | SPEC v1.0 de Captura (aprobada el 2026-10-05) y sus planes. |
| `production-board-v2/docs/ERP-DECISIONES-PENDIENTES.md` | Decisiones de negocio que siguen abiertas en todo el ERP. |
| `production-board-v2/docs/ERP-INVENTARIOS-DECISIONES-ABIERTAS.md` | Decisiones abiertas de Inventarios. |
| `docs/PREGUNTAS-LABORATORIO.md` | Registro único de preguntas al laboratorio. |
| `production-board-v2/docs/ERP-PRODUCCION.md` §4.8 | Objetivos de respaldo (AUD-17): 15 minutos de pérdida como máximo y restauración en 4 h. |
| Hoja «Correcciones» (artefacto de la hoja de ruta) | Cambios previos a producción y quién decide cada uno. |

Decisiones técnicas vigentes que no tienen documento propio:
- **2026-11-18:** sin tope de memoria ni de CPU; solo cuentan los tiempos de respuesta. El piloto va completo en Railway
  y Amazon solo al pasar a producción.
- **2026-10-22:** archivos fuera de la base, de 70 MiB como máximo.
- **2026-10-20:** el CI solo corre a mano; cada PR lleva la tabla de `npm run verificar`.
- **2026-11-21:** cada PR a dev o main corre el job barato `migraciones` (migraciones, lint, build, pruebas sin base,
  oráculo y secretos en un solo trabajo); API, clúster aislado, navegador y volumen siguen a mano.
- **2026-12-15:** sin GitHub Actions, ni el job barato: se cobran y no hay créditos. Todo se verifica en local y el último
  commit de cada rama lleva `[skip ci]` (AGENTS.md, Infraestructura).
