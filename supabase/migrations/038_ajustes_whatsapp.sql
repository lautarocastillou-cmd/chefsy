-- Requiere 033 y 036. Ejecutar completa antes de desplegar el formulario.
BEGIN;
ALTER TABLE chefsy_club.avisos_whatsapp ADD COLUMN IF NOT EXISTS manual boolean NOT NULL DEFAULT false;
-- NULL conserva el circuito automático. True y false reflejan la elección del administrador.
ALTER TABLE public.puntos_movimientos ADD COLUMN IF NOT EXISTS aviso_manual boolean;

DROP TRIGGER IF EXISTS aviso_ajuste_manual ON public.puntos_movimientos;
DROP FUNCTION IF EXISTS chefsy_club.encolar_ajuste_manual();
DROP TRIGGER IF EXISTS aviso_chefsitos ON public.puntos_movimientos;
CREATE TRIGGER aviso_chefsitos AFTER INSERT ON public.puntos_movimientos FOR EACH ROW
 WHEN (NEW.puntos>0 AND NEW.aviso_manual IS NULL)
 EXECUTE FUNCTION chefsy_club.encolar_aviso();

-- Mismas validaciones y bloqueo de cuenta que en 013. El aviso usa el ID
-- devuelto por el INSERT y se confirma en la misma transacción que el saldo.
CREATE OR REPLACE FUNCTION public.ajustar_puntos_con_aviso(
  p_telefono text, p_puntos integer, p_motivo text, p_actor text, p_avisar boolean
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
  movimiento uuid;
  ref uuid;
  conectado boolean;
  v_cuenta public.puntos_cuentas;
  v_saldo  integer := 0;
  v_motivo text := NULLIF(BTRIM(left(COALESCE(p_motivo, ''), 200)), '');
  v_actor  text := NULLIF(BTRIM(left(COALESCE(p_actor, ''), 80)), '');
BEGIN
  IF p_puntos IS NULL OR p_puntos = 0 THEN
    RAISE EXCEPTION 'AJUSTE_INVALIDO' USING ERRCODE = '22023';
  END IF;

  IF v_motivo IS NULL OR char_length(v_motivo) < 3 THEN
    RAISE EXCEPTION 'MOTIVO_REQUERIDO' USING ERRCODE = '22023';
  END IF;

  -- Crea la cuenta si el teléfono es válido y todavía no existe.
  v_cuenta := (SELECT cuenta FROM public.obtener_puntos_cuenta(p_telefono) AS cuenta);

  v_saldo := COALESCE((
    SELECT SUM(m.puntos)
    FROM public.puntos_movimientos m
    WHERE m.telefono = v_cuenta.telefono
  ), 0)::integer;

  IF v_saldo + p_puntos < 0 THEN
    RAISE EXCEPTION 'SALDO_INSUFICIENTE' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.puntos_movimientos
    (telefono, cliente_id, tipo, concepto, puntos, saldo_resultante, creado_por, nota, aviso_manual)
  VALUES
    (v_cuenta.telefono, v_cuenta.cliente_id, 'ajuste', 'ajuste_admin',
     p_puntos, v_saldo + p_puntos, v_actor, v_motivo, p_avisar)
  RETURNING id INTO movimiento;

  UPDATE public.puntos_cuentas
     SET actualizado_en = now()
   WHERE telefono = v_cuenta.telefono;

  IF p_avisar AND p_puntos>0 THEN
    INSERT INTO chefsy_club.avisos_whatsapp AS a(telefono,motivos,manual)
    VALUES(v_cuenta.telefono,jsonb_build_object(movimiento::text,regexp_replace(v_motivo,'[[:cntrl:]]+',' ','g')),true)
    ON CONFLICT (telefono,operacion) DO UPDATE SET motivos=a.motivos||excluded.motivos
    WHERE a.manual RETURNING id INTO STRICT ref;

    conectado := EXISTS(SELECT FROM public.bot_estado WHERE id=1 AND estado='conectado'
      AND actualizado_en>now()-interval '2 minutes');
  END IF;
  RETURN jsonb_build_object('saldo',v_saldo+p_puntos,'aviso',CASE WHEN ref IS NOT NULL THEN 'aviso-'||ref END,'conectado',conectado);
END $$;
REVOKE ALL ON FUNCTION public.ajustar_puntos_con_aviso(text,integer,text,text,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.ajustar_puntos_con_aviso(text,integer,text,text,boolean) TO service_role;

-- Mantener la firma y el saldo entero para los demás paneles.
CREATE OR REPLACE FUNCTION public.ajustar_puntos_admin(
 p_telefono text, p_puntos integer, p_motivo text, p_actor text DEFAULT NULL
) RETURNS integer LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT (public.ajustar_puntos_con_aviso(p_telefono,p_puntos,p_motivo,p_actor,NULL)->>'saldo')::integer
$$;

CREATE OR REPLACE FUNCTION public.club_reservar_mensaje(resumen text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE enlace jsonb; a chefsy_club.avisos_whatsapp; mensaje text;
BEGIN
 IF resumen IS NULL OR resumen !~ '^[a-f0-9]{64}$' THEN RETURN NULL; END IF;
 enlace:=public.club_reservar_enlace(resumen);
 IF enlace IS NOT NULL THEN RETURN enlace; END IF;
 a := (SELECT pendiente FROM chefsy_club.avisos_whatsapp AS pendiente
       WHERE disponible<=now() ORDER BY disponible LIMIT 1 FOR UPDATE SKIP LOCKED);
 IF a.id IS NULL THEN RETURN NULL; END IF;
 IF a.intentos>=3 OR a.creado<now()-interval '24 hours' OR (NOT a.manual AND (NOT EXISTS (
   SELECT FROM chefsy_club.reglas WHERE config->>'activo'='true' AND config#>>'{opciones,whatsapp}'='true'
 ) OR NOT EXISTS (
   SELECT FROM public.puntos_cuentas WHERE telefono=a.telefono AND pin_hash IS NOT NULL
     AND pin_fijado_por='Titular por WhatsApp'
 ))) THEN
   DELETE FROM chefsy_club.avisos_whatsapp WHERE id=a.id;
   RETURN NULL;
 END IF;
 -- Omitir créditos que se hayan revertido mientras el bot estaba desconectado.
 mensaje := (
 SELECT '¡Sumaste *'||sum(m.puntos)||CASE WHEN sum(m.puntos)=1 THEN ' Chefsito' ELSE ' Chefsitos' END
   ||E'* en Chefsy!\n\n'||string_agg('• '||j.value||' (+'||m.puntos||')',E'\n' ORDER BY m.creado_en,m.id)
 FROM jsonb_each_text(a.motivos) j
 JOIN public.puntos_movimientos m ON m.id=j.key::uuid AND m.telefono=a.telefono
 WHERE NOT EXISTS (
   SELECT FROM public.puntos_movimientos r WHERE r.telefono=m.telefono AND r.creado_en>=m.creado_en
   AND ((m.concepto='pedido' AND r.concepto='cancelacion' AND r.pedido_id=m.pedido_id)
     OR (starts_with(m.concepto,'club_') AND r.concepto='reversa_'||m.concepto AND r.nota=m.nota))
 ));
 IF mensaje IS NULL THEN
   DELETE FROM chefsy_club.avisos_whatsapp WHERE id=a.id;
   RETURN NULL;
 END IF;
 UPDATE chefsy_club.avisos_whatsapp SET prueba=resumen,texto=mensaje,
   intentos=intentos+1,disponible=clock_timestamp()+interval '90 seconds' WHERE id=a.id;
 RETURN jsonb_build_object('telefono',a.telefono,'referencia','aviso-'||a.id,'mensaje',mensaje);
END $$;

NOTIFY pgrst,'reload schema';
COMMIT;
