import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {spawn} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {once} from 'node:events'
import vm from 'node:vm'

const fixture=fs.mkdtempSync(path.join(os.tmpdir(),'chefsy-lab-'))
process.chdir(fixture)
const {create,git,state,blockers,snapshot,control,execute}=await import('./engine.mjs')
const {run}=await import('./workflow.mjs')
git(fixture,'init','-b','main')
git(fixture,'config','user.name','Test')
git(fixture,'config','user.email','test@example.invalid')
fs.writeFileSync('demo.js','original\n')
git(fixture,'add','demo.js')
git(fixture,'commit','-m','base')
fs.writeFileSync('demo.js','trabajo pendiente')
const verify=()=>[['tests',['--test']]]
const result={code:0,output:'{"type":"text","part":{"text":"hecho"}}'}
const audit=(args,findings=[])=>fs.writeFileSync(args[args.indexOf('--output-last-message')+1],JSON.stringify({summary:'test',findings}))
const issue={priority:'P1',file:'demo.js',issue:'error',fix:'reparar'}
test('repara un test y luego un P1 sin tocar main',async()=>{
  const id=create('demo')
  let dev=0,reviews=0
  const driver=async(bin,args,{cwd})=>{
    if(bin==='codex'){reviews++;audit(args,reviews===1?[issue]:[])}
    else if(bin===process.execPath){if(dev===1)return {code:1,output:'fallo local'}}
    else fs.writeFileSync(path.join(cwd,'demo.js'),'cambio '+(++dev)+'\n')
    return result
  }
  await run(id,driver,verify)
  assert.equal(dev,3);assert.equal(reviews,2)
  assert.equal(state(id).status,'aprobado')
  assert.equal(git(fixture,'show',state(id).branch+':demo.js'),'cambio 3')
  assert.equal(fs.readFileSync('demo.js','utf8'),'trabajo pendiente')
})
test('no acepta respuestas inválidas ni bloquea por P2',()=>{
  assert.throws(()=>blockers({}))
  assert.deepEqual(blockers({summary:'ok',findings:[{...issue,priority:'P2'}]}),[])
})
test('se detiene si persiste el error sin gastar auditorías',async()=>{
  const id=create('repetido')
  await assert.rejects(run(id,async(bin,args,{cwd})=>{
    if(bin===process.execPath)return {code:1,output:'fallo'}
    fs.writeFileSync(path.join(cwd,'demo.js'),'roto\n')
    return result
  },verify),/repitió/)
  assert.equal(state(id).audits,0)
  fs.writeFileSync(path.join(state(id).cwd,'.env'),'fake')
  assert.throws(()=>snapshot(state(id)),/protegido/)
})
test('cancelación antes de ejecutar',async()=>{
  const id=create('cancelar')
  control(id,'cancel')
  await assert.rejects(run(id,async()=>assert.fail(),verify),/Cancelada/)
  assert.equal(state(id).status,'cancelado')
})
test('panel de control pausa y reanuda entre etapas',async()=>{
  const id=create('pausa')
  control(id,'pause')
  const flow=run(id,async()=>result,verify)
  assert.equal(state(id).status,'pausado')
  control(id,'resume')
  await flow
  assert.equal(state(id).status,'sin cambios')
})
test('detiene un proceso colgado',{timeout:10000},async()=>{
  await assert.rejects(execute(process.execPath,['-e','setInterval(()=>{},1000)'],{timeout:100}),/Tiempo excedido/)
})
test('panel limitado a loopback con acceso autenticado',{timeout:10000},async()=>{
  const panel=spawn(process.execPath,[fileURLToPath(new URL('./index.mjs',import.meta.url)),'panel'],{windowsHide:true})
  try{
    const [line]=await once(panel.stdout,'data')
    const url=new URL(line.toString().trim().split(' ').at(-1))
    assert.equal(url.hostname,'127.0.0.1')
    const html=await (await fetch(url)).text()
    new vm.Script(html.split('<script>')[1].split('</script>')[0])
    const headers={Authorization:'Bearer '+url.hash.slice(1)}
    assert.equal((await fetch(url.origin+'/state')).status,403)
    assert.equal((await fetch(url.origin+'/action',{method:'POST',headers})).status,403)
    const result=await (await fetch(url.origin+'/state',{headers})).json()
    assert.ok(result.tasks.length>0)
  } finally { panel.kill() }
})
