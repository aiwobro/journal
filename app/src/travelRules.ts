export type JourneyKind = 'places' | 'trips'
export type WorkKind = 'posts' | 'albums' | 'videos'
export type Work = { kind:WorkKind; id:number }
export type Stop = { place:number; arrival:string; departure:string }
export type Precision = 'hidden' | 'text' | 'region' | 'city' | 'exact'
export type Position = { mode:Precision; city?:number; lat?:string; lon?:string; confirmation?:string; confirmedRevision?:string }
export type City = { id:number; code:string; name:string; zh:string; lat:number; lon:number; capital:boolean }
export type Point = { lat:number; lon:number }
export type Pin = { id:number; title:string; country:string; city:string; point?:Point; precision:Precision; image?:string }
export type Route = { id:number; title:string; stops:Stop[] }
export type Atlas = { places:Pin[]; trips:Route[] }
export const workNames = {posts:'手记',albums:'相册',videos:'视频'}
export const modes = {hidden:'隐藏位置',text:'仅地点文字',region:'国家或地区代表点',city:'城市代表点',exact:'精确坐标'}
export function travelKind(kind:string):kind is JourneyKind {return kind==='places'||kind==='trips'}
export function validID(x:unknown):x is number {return typeof x==='number' && Number.isSafeInteger(x) && x>0}

function date(s:unknown):s is string {
  return typeof s==='string' && (!s || (/^[1-9]\d{3}-\d\d-\d\d$/.test(s) &&
    Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0,10)===s))
}
export function stops(value:unknown):Stop[]|null {
  if(!Array.isArray(value)||value.length>40)return null
  const clean:Stop[]=[]
  for(const row of value){
    const arrival=row?.arrival??'',departure=row?.departure??''
    if(!validID(row?.place)||!date(arrival)||!date(departure)||departure&&(!arrival||departure<arrival))return null
    clean.push({place:row.place,arrival,departure})
  }
  return clean
}
export function works(value:unknown):Work[]|null {
  if(!Array.isArray(value)||value.length>24)return null
  const clean:Work[]=[]
  for(const row of value){
    if(!validID(row?.id)||!Object.hasOwn(workNames,row.kind)||typeof row.kind!=='string'||
       clean.some(w=>w.kind===row.kind&&w.id===row.id))return null
    clean.push({kind:row.kind,id:row.id})
  }
  return clean
}
export function coordinates(p:Position):Point|undefined {
  const decimal=/^-?\d{1,3}(?:\.\d{1,7})?$/
  if(typeof p.lat!=='string'||typeof p.lon!=='string'||!decimal.test(p.lat)||!decimal.test(p.lon))return
  const lat=Number(p.lat),lon=Number(p.lon)
  if(Math.abs(lat)<=90&&Math.abs(lon)<=180)return {lat,lon}
}
// Bound to a saved place, audience and the literal WGS84 pair. This is explicit
// editorial consent, NOT an access token. Only authenticated owners can edit.
export function consent(id:number,visibility:string,p:Position){
  return validID(id)&&coordinates(p)?[id,visibility,p.lat,p.lon].join(':'):''
}
export function position(raw:unknown,id:number,visibility:string,publishing:boolean):Position|null {
  if(!raw||typeof raw!=='object')return null
  const {mode,city,lat='',lon='',confirmation}=raw as Position
  if(typeof mode!=='string'||!Object.hasOwn(modes,mode)||city!=null&&!validID(city))return null
  for(const v of [lat,lon])if(typeof v!=='string'||! /^-?\d{0,3}(?:\.\d{0,7})?$/.test(v))return null
  const clean:Position={mode,lat,lon,...(city?{city}:{})}
  if(publishing && (lat||lon) && !coordinates(clean))return null
  if(mode==='exact'){
    const expected=consent(id,visibility,clean)
    if(expected&&expected===confirmation)clean.confirmation=expected
    else if(publishing)return null
  }
  if(publishing&&(mode==='city'||mode==='region')&&!city)return null
  return clean
}

export function projection(p:Position,city?:City,capital?:City):Omit<Pin,'id'|'title'>|null {
  const precision=p.mode
  if(precision==='hidden')return null
  const country=city?new Intl.DisplayNames('zh',{type:'region'}).of(city.code)??city.code:''
  const label=city?.zh||city?.name||''
  const point=precision==='exact'?coordinates(p):precision==='city'?city:precision==='region'?capital:undefined
  if(precision!=='text'&&!point)return null
  return {precision,country,city:precision==='region'?'':label,...(point?{point:{lat:point.lat,lon:point.lon}}:{})}
}
