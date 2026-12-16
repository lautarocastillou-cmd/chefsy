BEGIN;
DO $$
DECLARE
  tel constant text:='3830000028';
  nuevo constant text:='3830000029';
  v uuid;
  datos jsonb;
  res jsonb;
  ref text;
BEGIN
  IF current_database()<>'chefsy_test' THEN RAISE EXCEPTION 'Solo base aislada'; END IF;
  UPDATE chefsy_club.reglas SET config=config||'{"activo":true,"adjuntar":true}'::jsonb;
  INSERT INTO public.puntos_cuentas(telefono,pin_hash) VALUES(tel,public.hash_pin_puntos('0234')) RETURNING version_pin INTO v;
  INSERT INTO public.puntos_movimientos(telefono,tipo,concepto,puntos) VALUES(tel,'credito','prueba',500);
  INSERT INTO public.modificadores VALUES('papas','Papas',1000);
  INSERT INTO public.productos(id,activo,modificadores_ids) VALUES('burger',true,'["papas"]'),('bebida',true,'[]');
  INSERT INTO public.premios(id,producto_id,producto_nombre,precio_puntos,stock)
    VALUES('extra:papas','extra:papas','Papas',120,1);
  datos:=jsonb_build_object('id','carta-extra','cliente','Ana Luna','telefono',tel,'tipoEntrega','retiro',
    'metodoPago','efectivo','hora','20:30','fecha','2026-12-14','total',8500,'estado','nuevo','turno_tipo','noche',
    'es_prueba',false,'productos','[{"id":"plato-1","idCatalogo":"burger","precio":8500,"cantidad":1,"nombre":"Burger"}]'::jsonb);
  BEGIN
    PERFORM public.club_pedido_carta(datos,tel,v,'0000','extra:papas',120,0);
    RAISE EXCEPTION 'Aceptó PIN incorrecto';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'PIN_INCORRECTO' THEN RAISE; END IF; END;
  BEGIN
    PERFORM public.club_pedido_carta(jsonb_set(datos,'{productos,0,idCatalogo}','"bebida"'),tel,v,'0234','extra:papas',120,0);
    RAISE EXCEPTION 'Aceptó plato incompatible';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'EXTRA_INCOMPATIBLE' THEN RAISE; END IF; END;
  IF EXISTS(SELECT FROM public.pedidos WHERE id='carta-extra') OR public.saldo_puntos(tel)<>500
    THEN RAISE EXCEPTION 'Pedido parcial'; END IF;
  PERFORM public.club_pedido_carta(datos,tel,v,'0234','extra:papas',120,0);
  res:=public.club_pedido_carta(datos,tel,v,'0234','extra:papas',120,0);
  IF res->>'repetido' IS DISTINCT FROM 'true' OR public.saldo_puntos(tel)<>380
    OR (SELECT stock FROM public.premios WHERE id='extra:papas')<>0
    OR NOT EXISTS(SELECT FROM public.pedidos WHERE id='carta-extra' AND total=8500 AND puntos_gastados=120
      AND jsonb_array_length(productos)=2 AND productos#>>'{1,extraPara}'='plato-1' AND productos#>>'{1,canjeClub}'='true')
    THEN RAISE EXCEPTION 'Extra o débito incorrecto'; END IF;
  UPDATE public.pedidos SET estado='entregado' WHERE id='carta-extra';
  IF public.saldo_puntos(tel)<>805 OR (SELECT puntos_ganados FROM public.pedidos WHERE id='carta-extra') IS DISTINCT FROM 425
    THEN RAISE EXCEPTION 'No acreditó la parte paga del pedido'; END IF;
  UPDATE public.pedidos SET estado='cancelado' WHERE id='carta-extra';
  IF public.saldo_puntos(tel)<>500 OR (SELECT stock FROM public.premios WHERE id='extra:papas')<>1
    THEN RAISE EXCEPTION 'Cancelación sin devolución'; END IF;

  INSERT INTO public.pedidos(id,cliente,telefono,total,estado,"metodoPago",productos,created_at)
    VALUES('alta-carta','Ana Luna',nuevo,8500,'nuevo','efectivo','[]',now()),
          ('alta-anterior','Otra persona',tel,8500,'nuevo','efectivo','[]',now());
  IF public.club_alta_carta('alta-carta',tel,'TEST-01',repeat('a',64)) IS NOT NULL
    THEN RAISE EXCEPTION 'Número ajeno al pedido'; END IF;
  ref:=public.club_alta_carta('alta-carta',nuevo,'TEST-02',repeat('a',64));
  IF ref IS DISTINCT FROM 'TEST-02' OR public.club_alta_carta('alta-carta',nuevo,'TEST-03',repeat('d',64)) IS DISTINCT FROM ref
    THEN RAISE EXCEPTION 'Referencia duplicada'; END IF;
  IF NOT public.club_emitir_codigo(nuevo,ref,repeat('b',64),'bot') THEN RAISE EXCEPTION 'Falta emisión'; END IF;
  IF public.club_abrir_alta(ref,repeat('f',64),repeat('c',64)) IS NOT NULL THEN RAISE EXCEPTION 'Enlace inválido'; END IF;
  res:=public.club_abrir_alta(ref,repeat('b',64),repeat('c',64));
  IF res->>'estado' IS DISTINCT FROM 'verificada' OR res->>'nombre' IS DISTINCT FROM 'Ana Luna'
    OR res->>'telefono' IS DISTINCT FROM nuevo OR public.club_abrir_alta(ref,repeat('b',64),repeat('d',64)) IS NOT NULL
    THEN RAISE EXCEPTION 'Datos incorrectos o reutilización'; END IF;
  IF public.club_completar_pin(repeat('c',64),ref,'Ana Pérez','0345') IS DISTINCT FROM 'ok'
    THEN RAISE EXCEPTION 'No completó el alta'; END IF;
  ref:=public.club_alta_carta('alta-anterior',tel,'TEST-04',repeat('d',64));
  PERFORM public.club_emitir_codigo(tel,ref,repeat('e',64),'bot');
  res:=public.club_abrir_alta(ref,repeat('e',64),repeat('f',64));
  IF res->>'estado' IS DISTINCT FROM 'ingresar' OR public.club_ingresar(tel,'0234') IS DISTINCT FROM v
    THEN RAISE EXCEPTION 'Se modificó una cuenta existente'; END IF;
END $$;
ROLLBACK;
