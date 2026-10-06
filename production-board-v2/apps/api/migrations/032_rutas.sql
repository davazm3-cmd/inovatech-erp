-- 032: Rutas de producción, estaciones y líneas — edición (módulo rutas). Completa 022 sin reabrirla.
-- Reglas que la base repite (el módulo src/modulos/rutas.js las declara y responde con errores de negocio claros):
--  1. Una ruta tiene a lo sumo UN borrador vivo. Editar una versión publicada = crear un borrador nuevo (022 ya
--     impide cambiar nodos fuera de borrador y las transiciones borrador → publicada → archivada).
--  2. Publicar exige el cierre decidido: el último nodo está en la estación de Entrega (única en la versión), antes hay
--     al menos un nodo de Calidad y los nodos de Calidad y Entrega son obligatorios. Así ninguna UP sale a Entrega sin
--     pasar por Calidad (la inspección aprobada la exige dominio/flujo.js). Estaciones activas y tiempos estimados los
--     valida el módulo al publicar; aquí solo la invariante estructural.
--  3. Las UP en curso conservan su route_version: publicar o archivar no toca production_units.
--  4. Descripción breve de la estación (Configuración → Estaciones del flujo productivo la muestra y edita).

-- 1. Descripción opcional de la estación.
ALTER TABLE public.stations ADD COLUMN description text CHECK(description IS NULL OR length(btrim(description)) BETWEEN 1 AND 200);

-- 2. Un solo borrador por ruta.
CREATE UNIQUE INDEX route_versions_one_draft ON public.route_versions(laboratory_id,route_id) WHERE status='borrador';

-- 3. Cierre obligatorio al publicar (borrador → publicada).
CREATE FUNCTION public.guard_route_publication() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
DECLARE last_ordinal integer; last_kind text; last_type text; deliveries integer; qualities integer; optional_closing integer;
BEGIN
 SELECT n.ordinal,s.kind,n.node_type INTO last_ordinal,last_kind,last_type
  FROM public.route_nodes n JOIN public.stations s ON (s.laboratory_id,s.id)=(n.laboratory_id,n.station_id)
  WHERE (n.laboratory_id,n.route_id,n.version)=(NEW.laboratory_id,NEW.route_id,NEW.version) ORDER BY n.ordinal DESC LIMIT 1;
 SELECT count(*) FILTER (WHERE s.kind='entrega'),count(*) FILTER (WHERE s.kind='calidad' AND n.ordinal<last_ordinal),
   count(*) FILTER (WHERE s.kind IN ('calidad','entrega') AND n.node_type<>'obligatorio')
  INTO deliveries,qualities,optional_closing
  FROM public.route_nodes n JOIN public.stations s ON (s.laboratory_id,s.id)=(n.laboratory_id,n.station_id)
  WHERE (n.laboratory_id,n.route_id,n.version)=(NEW.laboratory_id,NEW.route_id,NEW.version);
 IF last_ordinal IS NULL OR last_kind IS DISTINCT FROM 'entrega' OR deliveries<>1 OR qualities<1 OR optional_closing>0 THEN
  RAISE EXCEPTION 'a published route must end at Delivery with a mandatory Quality node before it'
   USING ERRCODE='23514', CONSTRAINT='route_version_closing';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_route_publication() FROM PUBLIC;
CREATE TRIGGER guard_route_publication BEFORE UPDATE OF status ON public.route_versions FOR EACH ROW
 WHEN (OLD.status='borrador' AND NEW.status='publicada') EXECUTE FUNCTION public.guard_route_publication();

-- 4. Comandos del módulo (022 ya registró guardarEstacion, guardarRuta, guardarVersionRuta, publicarVersionRuta y
--    guardarAsignacionRuta).
INSERT INTO public.commands(name) VALUES ('crearEstacion'),('ordenarEstaciones'),('crearLinea'),('guardarLinea'),
 ('crearRuta'),('crearBorradorRuta'),('archivarVersionRuta'),('descartarBorradorRuta');

-- 5. Privilegios del runtime (src/privilegios/032_rutas.js). Todo lo demás que usa el módulo ya está concedido en 022.
GRANT UPDATE(description) ON public.stations TO innovatech_api;
