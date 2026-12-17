-- 036. Requiere 034. Solo movimientos nuevos, sin consultas adicionales del bot.
BEGIN;
CREATE TABLE chefsy_club.avisos_whatsapp (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  telefono text NOT NULL REFERENCES public.puntos_cuentas(telefono) ON DELETE CASCADE,
  operacion xid8 NOT NULL DEFAULT pg_current_xact_id(),
  motivos jsonb NOT NULL,
  creado timestamptz NOT NULL DEFAULT clock_timestamp(),
  disponible timestamptz NOT NULL DEFAULT clock_timestamp(),
  intentos integer NOT NULL DEFAULT 0,
  prueba text,
  texto text,
  UNIQUE (telefono,operacion)
);
REVOKE ALL ON chefsy_club.avisos_whatsapp FROM PUBLIC,anon,authenticated;
CREATE INDEX avisos_disponibles ON chefsy_club.avisos_whatsapp(disponible);

CREATE FUNCTION chefsy_club.encolar_aviso() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE c jsonb; motivo text;
BEGIN
 SELECT config INTO c FROM chefsy_club.reglas
 WHERE config->>'activo'='true' AND config#>>'{opciones,whatsapp}'='true';
 IF NOT FOUND OR NEW.telefono !~ '^[0-9]{10}$' OR NOT EXISTS (
   SELECT FROM public.puntos_cuentas WHERE telefono=NEW.telefono AND pin_hash IS NOT NULL
     AND pin_fijado_por='Titular por WhatsApp'
 ) THEN RETURN NULL; END IF;

 motivo:=CASE NEW.concepto
   WHEN 'pedido' THEN 'Tu pedido entregado'
   WHEN 'ajuste_admin' THEN coalesce(nullif(trim(NEW.nota),''),'Acreditación del local')
   WHEN 'canje_revertido' THEN 'Devolución de un canje cancelado'
   WHEN 'club_primera' THEN 'Tu primera compra'
   WHEN 'club_nivel' THEN 'Bonificación por tu nivel'
   WHEN 'club_mes' THEN 'Meta de compras del mes'
   WHEN 'club_producto' THEN 'Compra de un producto en promoción'
   WHEN 'club_martes' THEN 'Martes doble'
   WHEN 'club_retiro' THEN 'Retiro en el local'
   WHEN 'club_cumple' THEN 'Tu cumpleaños'
   WHEN 'club_referido' THEN 'Primera compra de alguien que invitaste'
   ELSE 'Bonificación del club' END;
 IF starts_with(NEW.concepto,'club_reto_') AND jsonb_typeof(c->'retos')='array' THEN
   SELECT r->>'nombre' INTO motivo FROM jsonb_array_elements(c->'retos') r
   WHERE 'club_reto_'||(r->>'id')=NEW.concepto LIMIT 1;
   motivo:=coalesce(nullif(trim(motivo),''),'Misión completada');
 END IF;
 -- La compra y sus bonos se asientan juntos. Separar al socio que invitó.
 INSERT INTO chefsy_club.avisos_whatsapp AS a(telefono,motivos)
 VALUES(NEW.telefono,jsonb_build_object(NEW.id::text,regexp_replace(motivo,'[[:cntrl:]]+',' ','g')))
 ON CONFLICT (telefono,operacion) DO UPDATE SET motivos=a.motivos||excluded.motivos;
 RETURN NULL;
END $$;
CREATE TRIGGER aviso_chefsitos AFTER INSERT ON public.puntos_movimientos
 FOR EACH ROW WHEN (NEW.puntos>0) EXECUTE FUNCTION chefsy_club.encolar_aviso();

CREATE FUNCTION public.club_reservar_mensaje(resumen text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE enlace jsonb; a chefsy_club.avisos_whatsapp; total bigint; detalle text; mensaje text;
BEGIN
 IF resumen IS NULL OR resumen !~ '^[a-f0-9]{64}$' THEN RETURN NULL; END IF;
 enlace:=public.club_reservar_enlace(resumen);
 IF enlace IS NOT NULL THEN RETURN enlace; END IF;
 SELECT * INTO a FROM chefsy_club.avisos_whatsapp
 WHERE disponible<=now() ORDER BY disponible LIMIT 1 FOR UPDATE SKIP LOCKED;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF a.intentos>=3 OR a.creado<now()-interval '24 hours' OR NOT EXISTS (
   SELECT FROM chefsy_club.reglas WHERE config->>'activo'='true' AND config#>>'{opciones,whatsapp}'='true'
 ) OR NOT EXISTS (
   SELECT FROM public.puntos_cuentas WHERE telefono=a.telefono AND pin_hash IS NOT NULL
     AND pin_fijado_por='Titular por WhatsApp'
 ) THEN
   DELETE FROM chefsy_club.avisos_whatsapp WHERE id=a.id;
   RETURN NULL;
 END IF;
 -- Omitir créditos que se hayan revertido mientras el bot estaba desconectado.
 SELECT sum(m.puntos), string_agg('• '||j.value||' (+'||m.puntos||')',E'\n' ORDER BY m.creado_en,m.id)
 INTO total,detalle FROM jsonb_each_text(a.motivos) j
 JOIN public.puntos_movimientos m ON m.id=j.key::uuid AND m.telefono=a.telefono
 WHERE NOT EXISTS (
   SELECT FROM public.puntos_movimientos r WHERE r.telefono=m.telefono AND r.creado_en>=m.creado_en
   AND ((m.concepto='pedido' AND r.concepto='cancelacion' AND r.pedido_id=m.pedido_id)
     OR (starts_with(m.concepto,'club_') AND r.concepto='reversa_'||m.concepto AND r.nota=m.nota))
 );
 IF total IS NULL THEN
   DELETE FROM chefsy_club.avisos_whatsapp WHERE id=a.id;
   RETURN NULL;
 END IF;
 mensaje:='¡Sumaste *'||total||CASE WHEN total=1 THEN ' Chefsito' ELSE ' Chefsitos' END
   ||E'* en Chefsy!\n\n'||detalle;
 UPDATE chefsy_club.avisos_whatsapp SET prueba=resumen,texto=mensaje,
   intentos=intentos+1,disponible=clock_timestamp()+interval '90 seconds' WHERE id=a.id;
 RETURN jsonb_build_object('telefono',a.telefono,'referencia','aviso-'||a.id,'mensaje',mensaje);
END $$;

CREATE FUNCTION public.club_confirmar_aviso(referencia text,resumen text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE a chefsy_club.avisos_whatsapp;
BEGIN
 DELETE FROM chefsy_club.avisos_whatsapp WHERE id=substr(referencia,7)::uuid AND prueba=resumen RETURNING * INTO a;
 IF FOUND THEN
   INSERT INTO public.mensajes_bot(telefono,referencia,texto,origen,actor)
   VALUES(a.telefono,referencia,a.texto,'bot','Bot del local');
 END IF;
END $$;
REVOKE ALL ON FUNCTION chefsy_club.encolar_aviso(),public.club_reservar_mensaje(text),
 public.club_confirmar_aviso(text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.club_reservar_mensaje(text),public.club_confirmar_aviso(text,text) TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
