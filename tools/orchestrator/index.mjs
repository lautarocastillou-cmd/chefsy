import { createServer } from 'node:http'
import { randomBytes } from 'node:crypto'
import path from 'node:path'
import fs from 'node:fs'
import os from 'node:os'
import {fileURLToPath} from 'node:url'
import {oc,openCodeEnv,execute,blockers} from './engine.mjs'
import {create,read,list,state,save,doctor,control,model,directory,git,root} from './engine.mjs'
import {run} from './workflow.mjs'

const [command='panel',...args]=process.argv.slice(2)
function panel(){
  const token=randomBytes(24).toString('hex')
  let active=false,origin
  const server=createServer(async(req,res)=>{
    const respond=(code,data,type='application/json')=>{
      res.writeHead(code,{'Content-Type':type+'; charset=utf-8','Cache-Control':'no-store','X-Frame-Options':'DENY','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'"})
      res.end(type==='application/json'?JSON.stringify(data):data)
    }
    try{
      if('http://'+req.headers.host!==origin)return respond(403,'Host inválido')
      if(req.method==='GET'&&req.url==='/')return respond(200,read(new URL('./panel.html',import.meta.url)),'text/html')
      if(req.headers.authorization!=='Bearer '+token)return respond(403,'Abrí el enlace completo que aparece en la terminal')
      if(req.method==='GET'&&req.url==='/state')return respond(200,{model,active,tasks:list().slice(0,30)})
      if(req.method==='GET'&&req.url.startsWith('/diff/')){
        const f=path.join(directory(req.url.slice(6)),'cambios.diff')
        return respond(200,fs.existsSync(f)?read(f):'Sin cambios registrados')
      }
      if(req.method!=='POST'||req.url!=='/action'||req.headers.origin!==origin)return respond(403,'Origen inválido')
      let body=''
      for await(const chunk of req){body+=chunk;if(body.length>24000)return respond(413,'Tarea demasiado extensa')}
      const data=JSON.parse(body)
      let id=data.id
      if(data.action==='start'){
        if(active)return respond(409,'Hay una tarea activa')
        id=create(data.task,data.mode,data.model)
        active=true
        run(id).catch(e=>console.error(e.message)).finally(()=>{active=false})
      }else control(id,data.action)
      respond(200,id)
    }catch(e){respond(400,e.message)}
  })
  server.listen(0,'127.0.0.1',()=>{
    origin='http://127.0.0.1:'+server.address().port
    console.log('Abrí el panel local en '+origin+'/#'+token)
    console.log('Dejá abierta esta terminal durante la tarea.')
  })
}
async function main(){
  if(command==='panel')return panel()
  if(command==='probe'){
    const cwd=fs.mkdtempSync(path.join(os.tmpdir(),'chefsy-probe-'))
    console.log('Probando '+model+' en un directorio temporal sin Chefsy…')
    const result=await execute(oc,['run','--pure','--format','json','--model',model,'Reply with exactly OK. Do not call tools.'],{cwd,env:openCodeEnv(),timeout:45000})
    const ok=result.output.split('\n').some(line=>{
      try{const e=JSON.parse(line);return e.type==='text'&&e.part?.text?.trim()==='OK'}catch{return false}
    })
    if(result.code||!ok)throw Error('DeepSeek no confirmó la conexión. Verificá el acceso a OpenCode y el modelo.')
    console.log('DeepSeek respondió. Probando Codex en solo lectura…')
    const response=path.join(cwd,'check.json')
    const review=await execute('codex',['exec','--skip-git-repo-check','--ephemeral','--sandbox','read-only','--output-schema',fileURLToPath(new URL('./audit.json',import.meta.url)),'--output-last-message',response,'-'],{cwd,input:'Connectivity test. Do not call tools. Return summary OK and empty findings.',timeout:60000})
    if(review.code||!fs.existsSync(response)||blockers(JSON.parse(read(response))).length)throw Error('Codex no confirmó conexión y salida estructurada.')
    console.log('Ambos modelos respondieron. No se usó código del proyecto.')
    return
  }
  if(command==='doctor'){
    const result=doctor()
    console.table(result)
    if(result.some(r=>!r.ok))process.exitCode=1
    return
  }
  if(command==='start'){
    const mode=args[0]?.startsWith('--mode=')?args.shift().slice(7):'economico'
    const id=create(args.join(' '),mode)
    console.log('Tarea '+id)
    return run(id)
  }
  if(command==='status'){
    if(args[0])console.log(JSON.stringify(state(args[0]),null,2))
    else console.table(list().map(({id,status,stage,round,audits,branch})=>({id,status,stage,round,audits,branch})))
    return
  }
  if(['pause','resume','cancel'].includes(command))return control(args[0],command)
  if(command==='approve'){
    const s=state(args[0])
    if(s.status!=='revisión manual'||!s.commit||s.commit!==args[1]||git(root,'rev-parse',s.branch)!==s.commit)throw Error('Revisá el commit y pasá su hash completo')
    s.status='aprobado'
    s.events.push({at:new Date().toISOString(),stage:'Aprobación manual',detail:s.commit})
    save(s)
    return
  }
  if(command==='publish'){
    const s=state(args[0])
    if(s.status!=='aprobado'||s.branch!=='agents/'+s.id||git(root,'rev-parse',s.branch)!==s.commit||args[1]!==s.commit)
      throw Error('Se requiere una tarea aprobada y el hash completo auditado')
    return console.log(git(root,'push','origin',s.commit+':refs/heads/'+s.branch))
  }
  throw Error('Usá panel, doctor, probe, start, status, pause, resume, cancel, approve o publish.')
}
main().catch(e=>{console.error(e.message);process.exitCode=1})
