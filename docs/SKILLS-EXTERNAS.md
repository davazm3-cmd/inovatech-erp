# Skills externas del ERP

Inventario local de 2026-10-10. El mecanismo existente es `skills-lock.json` (formato 1): registra origen, tipo GitHub, ruta de skill y `computedHash`. Se permite versionar ese archivo; los árboles de terceros en `.agents/skills` y `.claude/skills` permanecen ignorados. No se instaló ni actualizó ninguna skill.

| Skill | Fuente y ruta registradas en el lock | Versión declarada | SHA-256 del SKILL.md observado |
|---|---|---|---|
| supabase | `supabase/agent-skills`, `skills/supabase/SKILL.md` | 0.1.2 | `697e0e949f97621c6fc1784169eb3ccbf673747d6bb8299a52962d3d84d93dc6` |
| supabase-postgres-best-practices | `supabase/agent-skills`, `skills/supabase-postgres-best-practices/SKILL.md` | 1.1.1 | `ad65e776f45e761bafc609d3f506c77c1032225aa65e0c4c02f241b8071e5855` |
| use-railway | `railwayapp/railway-skills`, `plugins/railway/skills/use-railway/SKILL.md` | No declarada en el SKILL.md | `465ac31336690e9a8a5c47641b6a11e7ebd6a9af9883b645b4b11495c58304e4` |

Los hashes de esta tabla corresponden a los bytes del SKILL.md local, no al árbol completo ni al `computedHash` del instalador. Los SKILL.md de las copias Codex/Claude coincidían al comprobarlos. El lock no contiene un commit o tag de origen; conserva procedencia e identificación, pero no permite afirmar que una reinstalación desde HEAD reproduciría todos los recursos. No se inventó un pin remoto ni se reescribieron sus hashes.

Para recuperar o actualizar una skill cuando se solicite: usar el mecanismo de instalación elegido por el proyecto, verificar origen/revisión y comparar el lock y los recursos relevantes antes de aceptar el cambio. No copiar árboles completos al repositorio por defecto. Supabase se usa solo para tareas de ese producto; las prácticas Postgres también sirven al PostgreSQL local; Railway solo cuando haya trabajo de infraestructura autorizado. Ninguna skill externa concede autorización para usar LABDEN, modificar datos reales o crear servicios.

Las herramientas, plugins y skills personales de Codex/Claude no forman parte de esta lista reproducible ni son requisitos del ERP.
