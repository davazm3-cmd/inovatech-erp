-- 064 · SEG-12 (H-75), seguimiento de la revisión de la etapa 3 del 2026-10-06 (R10 y R29): el nombre visible propio (Mi
-- cuenta) no puede ser el de otro usuario activo, tampoco escrito de otra forma que se ve igual. La 061 comparaba
-- lower(btrim(nombre)) con los espacios repetidos colapsados, así que el nombre de otra persona se copiaba con un espacio duro
-- (U+00A0), con la forma descompuesta de una letra acentuada (NFD), con un carácter invisible (U+200B, U+2060…) o con una
-- letra de otro alfabeto que se dibuja igual (la A cirílica, U+0410); y se aceptaba un nombre hecho solo de caracteres
-- invisibles. La 061 no se edita: aquí se redefine self_set_display_name con una clave de comparación normalizada,
-- display_name_key:
--  1. descomposición de compatibilidad (NFKD): el espacio duro y los demás espacios Unicode pasan a espacio, y las letras de
--     ancho completo, las ligaduras y los alfanuméricos matemáticos, a su letra básica; los acentos quedan como marcas aparte;
--  2. sin caracteres de control (salvo los espacios en blanco), sin caracteres de formato (Cf) y sin los demás invisibles por
--     omisión de Unicode (Default_Ignorable_Code_Point): espacios de ancho cero, unión de palabras, marcas de dirección,
--     selectores de variación, etiquetas, guion suave…;
--  3. todo espacio en blanco Unicode (tabulador, saltos de línea, espacio de ogam, separadores de línea y de párrafo) y los
--     rellenos que se dibujan como un espacio (rellenos hangul, braille en blanco) cuentan como un espacio;
--  4. minúsculas con la tabla de Unicode (colación pg_c_utf8: el mismo resultado sin importar la configuración regional de
--     la base), ANTES de igualar parecidos: así un nombre y su versión en mayúsculas siempre dan la misma clave, también en
--     cirílico y griego («Тимур» y «ТИМУР»);
--  5. las minúsculas cirílicas y griegas que se dibujan como una latina, o cuya mayúscula se dibuja como la mayúscula latina,
--     cuentan como esa letra latina en minúscula (subconjunto de confusables.txt de Unicode, UTS #39), en una tabla en
--     minúsculas: la H cirílica (U+041D) y su minúscula (U+043D) cuentan como h. Tres letras se parecen a una latina en
--     mayúscula y a otra en minúscula (griegas Ν/ν: N y v; Υ/υ: Y y u; cirílica Ӏ/ӏ: I y l). Por eso cada nombre tiene DOS
--     claves, que solo difieren en esas tres letras (display_name_keys): una con la lectura de la minúscula y otra con la de
--     la mayúscula. Dos nombres chocan si comparten cualquiera de las dos, así que no se pierde ni «Νúñez» (N griega) ni
--     «Iνan» (ν griega) y la comparación sigue sin distinguir mayúsculas;
--  6. composición (NFKC), minúsculas otra vez y espacios colapsados y recortados.
-- Además rechaza con DATOS_INVALIDOS (422) un nombre que queda vacío tras normalizar y uno con caracteres que cambian la
-- dirección del texto (U+202A–U+202E, U+2066–U+2069): con ellos el nombre se ve en un orden distinto del que se guarda y la
-- comparación ya no sirve. Se guarda, como en la 020 y la 061, el nombre recortado tal como se escribió.
-- Fuera de esta clave quedan los parecidos dentro del alfabeto latino (I mayúscula y l minúscula, «rn» y «m») y las letras
-- de otros alfabetos que no están en la lista: SEG-12 dejó como alternativa mostrar el usuario del proveedor de identidad
-- junto al nombre.
-- Los caracteres se escriben con su código (cadenas U&'…'): ninguno aparece tal cual en este archivo.
-- No concede privilegios nuevos al runtime: la clave solo la usa la función controlada, que corre como dueño;
-- CREATE OR REPLACE conserva los privilegios de self_set_display_name (ejecutable solo por el runtime, como en la 020).

CREATE FUNCTION public.display_name_key_v(nombre text, mayuscula boolean) RETURNS text LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE SET search_path=pg_catalog,pg_temp AS $$
 SELECT btrim(regexp_replace(lower(normalize(translate(
   lower(regexp_replace(regexp_replace(normalize(nombre, NFKD),
     -- 2. Control (salvo espacios en blanco), formato (Cf) e invisibles por omisión (Default_Ignorable_Code_Point): fuera.
     U&'[\0001-\0008\000E-\001F\007F-\0084\0086-\009F\00AD\034F\0600-\0605\061C\06DD\070F\0890\0891\08E2\17B4\17B5\180B-\180F\200B-\200F\202A-\202E\2060-\206F\FE00-\FE0F\FEFF\FFF0-\FFFB\+0110BD\+0110CD\+013430-\+01343F\+01BCA0-\+01BCA3\+01D173-\+01D17A\+0E0000-\+0E0FFF]', '', 'g'),
     -- 3. Espacio en blanco Unicode y rellenos que se dibujan como espacio: un espacio.
     U&'[\0009-\000D\0085\00A0\1680\2000-\200A\2028\2029\202F\205F\3000\2800\115F\1160\3164\FFA0]', ' ', 'g') COLLATE pg_catalog.pg_c_utf8),
   -- 5. Minúsculas cirílicas y griegas que cuentan como una latina (la tabla va en minúsculas porque el paso 4 ya las bajó):
   --    cirílicas 0455 s, 0456 i, 0458 j, 0430 a, 0432 b, 0435 e, 043A k, 043C m, 043D h, 043E o, 0440 p, 0441 c, 0442 t,
   --      0443 y, 0445 x, 04AF y, 04BB h, 04CF l, 051B q, 051D w, 0501 d;
   --    griegas 03B1 a, 03B2 b, 03B5 e, 03B6 z, 03B7 h, 03B9 i, 03BA k, 03BC m, 03BD v, 03BF o, 03C1 p, 03C4 t, 03C5 u,
   --      03C7 x, 03F3 j, 03F2 c, 03DD f, 03B3 y.
   --    Donde la mayúscula y la minúscula se parecen a letras latinas distintas (griega ν: N o v; υ: Y o u; cirílica ӏ: I o l),
   --    `mayuscula` elige la lectura de la mayúscula (n, y, i) y, si no, la de la minúscula (v, u, l).
   U&'\0455\0456\0458\0430\0432\0435\043A\043C\043D\043E\0440\0441\0442\0443\0445\04AF\04BB\04CF\051B\051D\0501'
   || U&'\03B1\03B2\03B5\03B6\03B7\03B9\03BA\03BC\03BD\03BF\03C1\03C4\03C5\03C7\03F3\03F2\03DD\03B3',
   CASE WHEN mayuscula THEN 'sijabekmhopctyxyhiqwd' || 'abezhikmnoptyxjcfy' ELSE 'sijabekmhopctyxyhlqwd' || 'abezhikmvoptuxjcfy' END),
   NFKC) COLLATE pg_catalog.pg_c_utf8), ' +', ' ', 'g'))
$$;

-- Clave con la lectura de la minúscula (la que se muestra en las pruebas y en la documentación).
CREATE FUNCTION public.display_name_key(nombre text) RETURNS text LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE SET search_path=pg_catalog,pg_temp AS $$
 SELECT public.display_name_key_v(nombre, false)
$$;

-- Las dos claves de un nombre, sin repetir y en orden: dos nombres chocan si comparten una.
CREATE FUNCTION public.display_name_keys(nombre text) RETURNS text[] LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE SET search_path=pg_catalog,pg_temp AS $$
 SELECT array_agg(DISTINCT k ORDER BY k) FROM unnest(ARRAY[public.display_name_key_v(nombre, false), public.display_name_key_v(nombre, true)]) k
$$;
REVOKE ALL ON FUNCTION public.display_name_key_v(text,boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.display_name_key(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.display_name_keys(text) FROM PUBLIC;
COMMENT ON FUNCTION public.display_name_key(text) IS
 'Clave de comparación del nombre visible (064, SEG-12), con la lectura de la minúscula en las letras ambiguas. Vacía si el nombre solo trae espacios o caracteres invisibles.';
COMMENT ON FUNCTION public.display_name_keys(text) IS
 'Las dos claves de comparación del nombre visible (064, SEG-12): dos nombres que se ven iguales comparten al menos una.';

CREATE OR REPLACE FUNCTION public.self_set_display_name(actor uuid,operation uuid,new_name text)
RETURNS TABLE(changed boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE lab uuid:=public.single_laboratory(); old_name text; claves text[]; k text;
BEGIN
 IF actor IS NULL OR operation IS NULL OR new_name IS NULL OR length(btrim(new_name)) NOT BETWEEN 1 AND 160
 THEN RAISE EXCEPTION 'DATOS_INVALIDOS: nombre de 1 a 160 caracteres'; END IF;
 -- 064: sin caracteres que cambian la dirección del texto (el orden en que se ve no sería el orden en que se compara) y sin
 -- quedar vacío al quitar los espacios y los invisibles.
 IF new_name ~ U&'[\202A-\202E\2066-\2069]'
 THEN RAISE EXCEPTION 'DATOS_INVALIDOS: el nombre visible no admite caracteres que cambian la dirección del texto'; END IF;
 claves:=public.display_name_keys(new_name);
 IF public.display_name_key(new_name)='' THEN RAISE EXCEPTION 'DATOS_INVALIDOS: el nombre visible no puede ser solo espacios o caracteres invisibles'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.operations o WHERE o.laboratory_id=lab AND o.actor_id=actor AND o.operation_id=operation AND o.command='guardarPerfilPropio' AND o.status IS NULL)
 THEN RAISE EXCEPTION 'NO_AUTORIZADO: operación no reservada por el comando'; END IF;
 SELECT u.display_name INTO old_name FROM public.users u WHERE u.laboratory_id=lab AND u.id=actor AND u.active FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'NO_AUTORIZADO: actor inactivo o ajeno'; END IF;
 IF old_name IS DISTINCT FROM btrim(new_name) THEN
  -- SEG-12 (061, 064): ni el nombre de otro usuario activo ni otro que se ve igual (comparten una de las dos claves). Un
  -- candado consultivo por clave, tomados en orden: dos cambios simultáneos a nombres que se ven iguales se ordenan, y
  -- nunca se bloquean entre sí.
  FOR k IN SELECT x FROM unnest(claves) x ORDER BY x LOOP
   PERFORM pg_advisory_xact_lock(hashtextextended('nombre_visible:'||lab::text||':'||k,0));
  END LOOP;
  IF EXISTS(SELECT 1 FROM public.users u WHERE u.laboratory_id=lab AND u.id<>actor AND u.active
    AND public.display_name_keys(u.display_name) && claves)
  THEN RAISE EXCEPTION 'NOMBRE_EN_USO: otro usuario activo ya usa ese nombre visible o uno que se ve igual'; END IF;
  UPDATE public.users u SET display_name=btrim(new_name) WHERE u.laboratory_id=lab AND u.id=actor;
  INSERT INTO public.audit_entries(laboratory_id,id,actor_id,operation_id,module,entity,entity_id,action,data)
  VALUES(lab,gen_random_uuid(),actor,operation,'configuracion','usuario',actor,'nombre_propio_cambiado',jsonb_build_object('antes',old_name,'despues',btrim(new_name)));
 END IF;
 RETURN QUERY SELECT old_name IS DISTINCT FROM btrim(new_name);
END $$;
