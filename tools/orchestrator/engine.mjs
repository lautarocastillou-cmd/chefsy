import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { spawn, spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
export const root = process.cwd()
export const home = path.join(root,'.orchestrator')
const win = process.platform==='win32'
export const model = process.env.CHEFSY_MODEL || 'opencode/deepseek-v4.1-flash-free'
export const modes = { economico:2, equilibrado:3, critico:3 }
export const read = f=>fs.readFileSync(f,'utf8')
const project = name=>read(path.join(here,name))
const secret = /(?:\.env(?:\.|$)|\.pem$|\.pfx$|\.key$|auth\.json|credentials\.json|id_rsa|\.npmrc)/i
const forbidden = /^(?:\.|tools\/orchestrator\/|node_modules\/|opencode\.|package(-lock)?\.json$|AGENTS\.md$|next\.config\.|eslint\.config\.|tsconfig\.json$)/i
const scrub = text=> text.replace(/(?:Bearer\s+|(?:token|secret|password|api[_-]?key)\s*[:=]\s*["']?)[^\s"',]+|(?:sk-|ghp_|sb_secret_|eyJ)[\w.-]{15,}/gi,'[oculto]')
export function directory(id){
  if(!/^[a-f0-9]{12}$/.test(id)) throw Error('ID inválido')
  return path.join(home,id)
}
export function state(id){return JSON.parse(read(path.join(directory(id),'state.json')))}
export function save(s){
  const f=path.join(directory(s.id),'state.json')
  fs.writeFileSync(f+'.tmp',JSON.stringify(s,null,2))
  fs.renameSync(f+'.tmp',f)
}
export function list(){
  return fs.existsSync(home)?fs.readdirSync(home).filter(x=>/^[0-9a-f]{12}$/.test(x)).flatMap(id=>{
    try{return [state(id)]}catch{return []}
  }).sort((a,b)=>b.created-a.created):[]
}
export function git(cwd,...args){
  const p=spawnSync('git',args,{cwd,encoding:'utf8',windowsHide:true,maxBuffer:8e6})
  if(p.status!==0) throw Error(scrub(p.stderr||'Falló Git'))
  return p.stdout.trimEnd()
}
export function create(task,mode='economico',developer=model){
  if(!Object.hasOwn(modes,mode)||!/^[-\w.]+\/[-\w./:]+$/.test(developer))throw Error('Modo o modelo inválido')
  if(!task?.trim()||task.length>6000)throw Error('Escribí una tarea de hasta 6000 caracteres')
  if(task==='tracking-5.1')task=project('tracking-5.1.md')
  if(fs.realpathSync(git(root,'rev-parse','--show-toplevel'))!==fs.realpathSync(root))throw Error('Ejecutá desde la raíz de Git')
  const id=randomUUID().replaceAll('-','').slice(0,12)
  const s={id,task,mode,developer,base:git(root,'rev-parse','HEAD'),branch:'agents/'+id,created:Date.now(),
    cwd:path.join(os.tmpdir(),'chefsy-'+id),status:'pendiente',stage:'preparar',round:0,audits:0,events:[],elapsed:0}
  fs.mkdirSync(directory(id),{recursive:true})
  save(s)
  return id
}
export function environment(){
  const env={...process.env}
  if(win && !env.CODEX_HOME)env.CODEX_HOME=path.join(os.homedir(),'.codex')
  for(const k of Object.keys(env))if(/^(?:SUPABASE|NEXT_PUBLIC_|DATABASE_|POSTGRES_|CANAL_VIVO_|VERCEL_|GITHUB_TOKEN|GH_TOKEN|OPENAI_API_KEY|CODEX_API_KEY|OPENCODE_CONFIG|OPENCODE_PERMISSION)/i.test(k))delete env[k]
  return env
}
export function openCodeEnv(){
  const env=environment()
  for(const k of ['CONFIG','DATA','STATE','CACHE']) env['XDG_'+k+'_HOME']=path.join(os.tmpdir(),'chefsy-oc-local',k.toLowerCase())
  env.OPENCODE_CONFIG_CONTENT=JSON.stringify({permission:{'*':'deny',read:{'*':'allow','*.env*':'deny','*.key':'deny','*.pem':'deny','.git/*':'deny'},glob:'allow',grep:'allow',list:'allow',edit:{'*':'allow','*.env*':'deny','.git/*':'deny','tools/orchestrator/*':'deny','node_modules/*':'deny'},external_directory:'deny',bash:'deny'}})
  return env
}
export const oc=win?path.join(process.env.APPDATA,'npm/node_modules/opencode-ai/bin/opencode.exe'):'opencode'
export function doctor(){
  return [['codex',['login','status'],environment()], [oc,['--version'],openCodeEnv()], [oc,['models'],openCodeEnv()]].map(([bin,args,env],i)=>{
    const r=spawnSync(bin,args,{env,encoding:'utf8',windowsHide:true,timeout:20000})
    const out=((r.stdout||'')+'\n'+(r.stderr||'')).trim()
    const ok=r.status===0 && (i!==2||out.split(/\r?\n/).includes(model))
    return {check:['Codex','OpenCode',model][i],ok,detail:i===2?'Modelo en catálogo local':scrub(out.split('\n').at(-1)||r.error?.message||'').slice(-180)}
  })
}
export function control(id,action){
  if(!['pause','resume','cancel'].includes(action))throw Error('Acción inválida')
  if(!['ejecutando','pausado','pendiente'].includes(state(id).status))throw Error('Tarea finalizada')
  fs.writeFileSync(path.join(directory(id),'control'),action)
}
function stop(child){
  if(!child.pid||child.exitCode!==null)return
  if(win){
    const r=spawnSync('taskkill',['/PID',String(child.pid),'/T','/F'],{windowsHide:true,timeout:2500})
    if(r.status!==0)child.kill()
  }
  else {try{process.kill(-child.pid,'SIGKILL')}catch{child.kill()}}
}
export async function execute(bin,args,{cwd=root,input='',env=environment(),check=()=>{},timeout=900000}={}){
  return new Promise((resolve,reject)=>{
    const child=spawn(bin,args,{env,cwd,windowsHide:true,detached:!win,stdio:'pipe'})
    let output='',failure
    const collect=b=>{output=(output+b.toString()).slice(-120000)}
    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data',collect)
    child.stderr.on('data',collect)
    child.stdin.on('error',()=>{})
    child.stdin.end(input)
    const start=Date.now()
    const timer=setInterval(()=>{
      try{check();if(Date.now()-start>timeout)throw Error('Tiempo excedido')}
      catch(e){failure=e;clearInterval(timer);stop(child)}
    },400)
    child.on('error',e=>{clearInterval(timer);reject(e)})
    child.on('close',code=>{
      clearInterval(timer)
      if(failure)return reject(failure)
      resolve({code,output:scrub(output)})
    })
  })
}
export function blockers(report){
  if(typeof report?.summary!=='string'||!Array.isArray(report.findings)||report.findings.some(f=>!/^P[0-3]$/.test(f?.priority)||!['file','issue','fix'].every(k=>typeof f[k]==='string')))throw Error('Auditoría incompleta')
  return report.findings.filter(f=>['P0','P1'].includes(f.priority))
}
export function snapshot(s){
  if(git(s.cwd,'rev-parse','HEAD')!==s.base || git(s.cwd,'branch','--show-current')!==s.branch)throw Error('La rama de trabajo cambió')
  const names=[...new Set([...git(s.cwd,'diff','--name-only','-z',s.base).split('\0'),...git(s.cwd,'ls-files','-o','--exclude-standard','-z').split('\0')].filter(Boolean))]
  for(const file of names){
    const f=path.join(s.cwd,file)
    if(secret.test(file)||forbidden.test(file)||/[\r\n]/.test(file)||fs.lstatSync(f,{throwIfNoEntry:false})?.isSymbolicLink())throw Error('Cambio protegido, requiere revisión manual '+file)
  }
  if(!names.length)return ''
  git(s.cwd,'--literal-pathspecs','add','-A','--',...names)
  git(s.cwd,'diff','--cached','--check')
  const patch=git(s.cwd,'diff','--cached','--no-ext-diff','--no-textconv','--unified=2')
  if(patch.length>65000||patch.includes('Binary files')||scrub(patch)!==patch)throw Error('Diff extenso, binario o con posibles credenciales. Revisar manualmente.')
  return patch
}
