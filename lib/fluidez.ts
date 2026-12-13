export function resumirCuadros(intervalos:number[]){
  const ordenados=intervalos.filter(ms=>Number.isFinite(ms)&&ms>0).sort((a,b)=>a-b)
  const n=ordenados.length
  if(!n)return null
  const media=ordenados.reduce((total,ms)=>total+ms,0)/n
  return {
    fps:Math.round(1000/media),
    media:Math.round(media*10)/10,
    p95:Math.round(ordenados[Math.ceil(n*0.95)-1]*10)/10,
    lentos:ordenados.filter(ms=>ms>50).length
  }
}

export type Calidad='normal'|'ligera'|'extrema'
export function perfilGrafico(modo:string|null,modesto:boolean,reducido:boolean):Calidad{
  if(modo==='extremo')return 'extrema'
  if(reducido||modo==='ligero'||(modesto&&modo!=='normal'))return 'ligera'
  return 'normal'
}
