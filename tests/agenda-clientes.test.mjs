import test from 'node:test'
import assert from 'node:assert/strict'
import {
  actualizarAgenda, principalRecomendada, aplicarCorreccion, claveAgenda, problemaNombre, problemaTelefono,
  detectarGruposDuplicados, consolidarSugerenciasClientes, obtenerFirmaGrupo,
} from '../lib/motor-clientes.ts'

const ficha = (nombre, telefono, direccionMasReciente = 'Retiro / Consumo Local') => ({
  nombre, telefono, direccionMasReciente, totalGastado: 400, totalPedidos: 1,
  pedidosHistoricos: [{id: nombre + telefono}],
})
const a = ficha('María Gómez', '3834567890')

test('no suma homónimos sin datos de contacto ni mezcla nombres con un teléfono compartido', () => {
  const p = {id:'1', cliente:'Ana', telefono:''}
  assert.notEqual(claveAgenda(p), claveAgenda({...p,id:'2'}))
  const c = {...p, telefono:'3834567890'}
  assert.notEqual(claveAgenda(c), claveAgenda({...c, cliente:'Daniel'}))
  assert.equal(claveAgenda(c), claveAgenda({...c, cliente:' ANA ', telefono:'+54 9 383 4567890'}))
})

test('separa nombres de prueba y datos incompletos', () => {
  for (const n of ['asdf', 'a', 'Nnnnn', 'cliente', 'Mesa 3', 'Juan12', 'Sin especificar', '123']) assert.ok(problemaNombre(n), n)
  for (const n of ['Li', 'José María', "O'Connor"]) assert.equal(problemaNombre(n), '')
  for (const t of ['3831111111', 'sesp', '1234567890','3815', '3834567890x']) assert.ok(problemaTelefono(t), t)
  assert.equal(problemaTelefono('0383 15 4567890'), '')
})

test('un teléfono compartido con nombres distintos exige verificación y mantiene ambos IDs', () => {
  const b = ficha('Pablo', '+54 9 3834567890')
  const [g] = detectarGruposDuplicados([a,b])
  assert.match(g.evidencia,/compartido/)
  assert.ok(g.confianza < 80)
  assert.equal(g.clientes.flatMap(c=>c.pedidoIds).length,2)
  assert.equal(obtenerFirmaGrupo(g), obtenerFirmaGrupo(detectarGruposDuplicados([b,a])[0]))
})

test('tolera inversión, tildes y abreviaturas pero nunca usa retiro como dirección', () => {
  const b = ficha('Maria Gmoez', '3834567820')
  const [g] = detectarGruposDuplicados([a,b])
  assert.equal(g.motivo, 'nombre_similar')
  assert.match(g.evidencia,/dígito/)
  const [d] = detectarGruposDuplicados([{...a,direccionMasReciente:'Av. Belgrano 123'}, {...b, direccionMasReciente:'Avenida Belgrano 123'}])
  assert.equal(d.motivo,'nombre_y_direccion')
  assert.equal(detectarGruposDuplicados([ficha('Juan','3834567890'),ficha('Juan','3815586912')]).length,0)
})

test('la agenda corregida no modifica el pedido ni su domicilio original', () => {
  const pedido = {id:'4',cliente:'asdf',telefono:'',direccion:'Caseros 121',agenda_correcciones:{nombre:a.nombre,telefono:a.telefono}}
  assert.deepEqual(aplicarCorreccion(pedido), {id:'4',cliente:a.nombre,telefono:a.telefono,direccion:'Caseros 121'})
  assert.equal(pedido.cliente,'asdf')
})

test('el autocompletado no cruza domicilios de personas con el mismo teléfono', () => {
  const datos = consolidarSugerenciasClientes([], ['Ana','Lucas'].map(cliente=>({cliente,telefono:a.telefono,direccion:cliente+' 100'})))
  assert.equal(datos.length,2)
  for (const c of datos) assert.equal(c.direccion,c.nombre+' 100')
})

test('prefiere un nombre real aunque el número como nombre acumule más pedidos', () => {
  const [grupo] = detectarGruposDuplicados([
    {...ficha('+54 9 3834567890', a.telefono), totalPedidos: 5}, a,
  ])
  assert.equal(grupo.clientes[principalRecomendada(grupo)].nombre, a.nombre)
})

test('actualiza solo la selección y mantiene el identificador del siguiente caso al reagrupar', () => {
  const filas = [a, ficha('María G', a.telefono), ficha('Pedro', '3834567881'), ficha('Lucas', '3834567881')]
  const pedidos = filas.map((f,i) => ({id:String(i), cliente:f.nombre, telefono:f.telefono}))
  const [primero, segundo] = detectarGruposDuplicados(filas)
  const corregidos = actualizarAgenda(pedidos, {nombrePrincipal:' María   Gómez ', telefonoPrincipal:'+54 9 3834567890', pedidoIds:['0','1']})
  assert.equal(claveAgenda(corregidos[0]), claveAgenda(corregidos[1]))
  assert.notEqual(claveAgenda(pedidos[0]), claveAgenda(pedidos[1]))
  assert.equal(corregidos[2], pedidos[2])
  const [restante] = detectarGruposDuplicados(filas.slice(2))
  assert.equal(restante.idGrupo, segundo.idGrupo)
  assert.notEqual(primero.idGrupo, restante.idGrupo)
})
