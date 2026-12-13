-- Datos sintéticos. La base descartable ya tiene las migraciones 012, 013, 017 y 018.
BEGIN;
DO $$
DECLARE
 tel constant text:='1100000002';
 amigo constant text:='1100000003';
 perfil jsonb;
 codigo text;
 invitacion text;
 v_version integer;
 reglas jsonb:='{
   "activo":true,
   "opciones":{"tarjeta":true,"qr":true,"niveles":true,"misiones":true,"cumple":true,"referido":true,
     "objetivos":true,"exclusivos":true,"limitados":true,"avisos":true,"analitica":true},
   "niveles":[{"desde":0,"extra":0},{"desde":1,"extra":10},{"desde":5,"extra":20}],
   "premios":{"prueba-a":{"minimo":2,"hasta":"","costo":900}},
   "misiones":{
     "primera":{"activa":true,"puntos":100,"tope":100},
     "retiro":{"activa":true,"puntos":50,"tope":50},
     "mes":{"activa":true,"puntos":150,"meta":2,"tope":1000},
     "cumple":{"activa":true,"puntos":200,"tope":1000},
     "referido":{"activa":true,"puntos":250,"tope":1000},
     "producto":{"activa":true,"puntos":60,"producto":"hamburguesa","tope":1000}
   }}';
BEGIN
 INSERT INTO public.puntos_cuentas(telefono,pin_hash) VALUES(tel,public.hash_pin_puntos('1234')),(amigo,NULL);
 INSERT INTO public.premios(id,producto_id,producto_nombre,precio_puntos,stock) VALUES('prueba-a','a','Doble',100,3);
 IF public.club_perfil(tel,false,NULL) IS NOT NULL THEN RAISE EXCEPTION 'Club activo por defecto'; END IF;
 SELECT version INTO v_version FROM chefsy_club.reglas;
 PERFORM public.club_guardar(reglas,v_version,'prueba');
 BEGIN
   PERFORM public.club_guardar(reglas,v_version,'segunda caja');
   RAISE EXCEPTION 'Sobrescritura de versión';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'REVISION' THEN RAISE; END IF; END;
 SELECT numero INTO codigo FROM chefsy_club.socios WHERE telefono=tel;
 SELECT numero INTO invitacion FROM chefsy_club.socios WHERE telefono=amigo;
 PERFORM public.club_ficha(invitacion,NULL,NULL,true,'test','Alta socio');
 PERFORM public.club_ficha(codigo,'12-12',invitacion,true,'test','Alta invitado');
 INSERT INTO public.pedidos(id,cliente,telefono,direccion,total,estado,"tipoEntrega","metodoPago",observaciones,hora,fecha,productos,created_at)
  SELECT 'club-'||i,'Prueba Club',tel,'Retiro / Consumo Local',2000,'nuevo','retiro','efectivo','','21:00','2026-12-12','[{"idCatalogo":"hamburguesa"}]'::jsonb,
   '2026-12-12 21:00:00-03'::timestamptz FROM generate_series(1,3) i;
 UPDATE public.pedidos SET es_prueba=true WHERE id='club-3';
 PERFORM public.acreditar_puntos_pedido(tel,'club-1',100);
 IF public.saldo_puntos(tel)<>100 THEN RAISE EXCEPTION 'Bono antes de entregar'; END IF;
 UPDATE public.pedidos SET estado='entregado' WHERE id='club-1';
 UPDATE public.pedidos SET estado='entregado' WHERE id='club-1';
 IF public.saldo_puntos(tel)<>510 OR public.saldo_puntos(amigo)<>250 THEN RAISE EXCEPTION 'Error en bonos iniciales'; END IF;
 perfil:=public.club_perfil(tel,false,NULL);
 IF (perfil->>'nivel')::int<>1 OR perfil->>'codigo' IS NULL OR perfil->'premios'->'prueba-a' ? 'costo' THEN
   RAISE EXCEPTION 'Perfil incorrecto'; END IF;
 BEGIN
   PERFORM public.club_perfil(tel,true,'prueba-a');
   RAISE EXCEPTION 'Objetivo por debajo del nivel';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'OBJETIVO' THEN RAISE; END IF; END;
 BEGIN
   PERFORM public.canjear_con_pedido(tel,'1234','prueba-a','canje-club','retiro','2026-12-12','21:00');
   RAISE EXCEPTION 'Canje por debajo del nivel';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'NIVEL_INSUFICIENTE' THEN RAISE; END IF; END;
 IF public.saldo_puntos(tel)<>510 THEN RAISE EXCEPTION 'Débito sin premio'; END IF;
 UPDATE public.pedidos SET estado='entregado' WHERE id IN ('club-2','club-3');
 PERFORM public.acreditar_puntos_pedido(tel,'club-2',100);
 IF public.saldo_puntos(tel)<>770 THEN RAISE EXCEPTION 'Error en nivel o presupuesto'; END IF;
 IF (public.club_panel('chefsy:'||(perfil->>'codigo'),0)->>'total')::int<>1 THEN RAISE EXCEPTION 'Consulta QR'; END IF;
 SELECT version INTO v_version FROM chefsy_club.reglas;
 PERFORM public.club_guardar(jsonb_set(reglas,'{activo}','false'),v_version,'test');
 UPDATE public.pedidos SET estado='cancelado' WHERE id='club-1';
 PERFORM public.revertir_puntos_pedido(tel,'club-1',100);
 IF public.saldo_puntos(tel)<>110 THEN RAISE EXCEPTION 'Reversión de la meta mensual'; END IF;
 UPDATE public.pedidos SET estado='cancelado' WHERE id='club-2';
 PERFORM public.revertir_puntos_pedido(tel,'club-2',100);
 IF public.saldo_puntos(tel)<>0 OR public.saldo_puntos(amigo)<>0 THEN RAISE EXCEPTION 'Bonos sin revertir'; END IF;
END $$;
ROLLBACK;
