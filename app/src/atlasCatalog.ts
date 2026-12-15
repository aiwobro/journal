import { readFileSync } from 'node:fs'
import path from 'node:path'
import type { City } from './travelRules'

let loaded:ReturnType<typeof load>|undefined
function load(){
  const cities=new Map<number,City>(), capitals=new Map<string,City>()
  const data=readFileSync(path.join(process.cwd(),'src/cities.dat'),'utf8')
  for(const line of data.trimEnd().split('\n')){
    const city:City=JSON.parse(line)
    cities.set(city.id,city)
    if(city.capital)capitals.set(city.code,city)
  }
  return {cities,capitals}
}
export function catalog(){return loaded??=load()}
