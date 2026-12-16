'use client'

import {useDocumentInfo,useField,useFormFields} from '@payloadcms/ui'
import {useRef,useState} from 'react'
import {cleanDates,visibleDates,dateLine,precisions,linkConsent,references,isMap,type Dates} from './momentRules'

type Props={path:string;readOnly?:boolean}
function Calendar({label,value,change}:{label:string;value:string;change:(value:string)=>void}){
  const saved=useRef(value)
  const [size,set]=useState(()=>value&&value.length<=4?4:value.length===7?7:value.length===16?16:10)
  return <div>
    <label>{label}精度<select value={size} onChange={e=>{
      const n=Number(e.target.value)
      if(value&&value.length!==n&&!window.confirm('更换精度需要调整此日期，请重新核对。继续吗？'))return
      if(value.length>saved.current.length||!saved.current.startsWith(value))saved.current=value
      set(n)
      change(saved.current.length>=n?saved.current.slice(0,n):'')
    }}>{Object.entries(precisions).map(([key,s])=><option key={key} value={key}>{s}</option>)}</select></label>
    <label>{label}<input aria-label={label} type={size===4?'text':size===7?'month':size===10?'date':'datetime-local'}
      placeholder={size===4?'四位年份':undefined} inputMode={size===4?'numeric':undefined} maxLength={size}
      value={value} onChange={e=>change(e.target.value.slice(0,size))}/></label>
  </div>
}
export function DateField({path,readOnly}:Props){
  const {value,setValue}=useField<Dates>({path})
  const d=cleanDates(value)??{start:'',display:4}
  const patch=(changes:Partial<Dates>)=>setValue({...d,...changes})
  const priorEnd=useRef(d.end)
  function toggleEnd(clear:boolean){
    if(clear&&d.end)priorEnd.current=d.end
    return clear?'':priorEnd.current||''
  }
  const [range,toggle]=useState(!!(d.end||d.ongoing))
  const view=visibleDates(d)
  return <fieldset className="travelEdit" disabled={readOnly}>
    <legend>发生时间 · 不随编辑改变</legend>
    <Calendar label="开始日期" value={d.start} change={start=>patch({start})}/>
    <label><input type="checkbox" checked={range} onChange={e=>{if(d.end&&!e.target.checked&&!window.confirm('改为单个时间点将清空结束日期，继续吗？'))return
        toggle(e.target.checked);patch({end:toggleEnd(!e.target.checked),ongoing:false})}}/> 一段经历</label>
    {range&&<><label><input type="checkbox" checked={!!d.ongoing} onChange={e=>{
        if(d.end&&e.target.checked&&!window.confirm('持续至今将清空结束日期，继续吗？'))return
        patch({ongoing:e.target.checked,end:toggleEnd(e.target.checked)})
      }}/> 持续至今</label>
      {!d.ongoing&&<Calendar label="结束日期" value={d.end||''} change={end=>patch({end})}/>}</>}
    <label><input type="checkbox" checked={!!d.approx} onChange={e=>patch({approx:e.target.checked})}/> 大致时间</label>
    <label>读者最多看到<select value={d.display} onChange={e=>patch({display:Number(e.target.value)})}>
      {Object.entries(precisions).map(([key,s])=><option key={key} value={key}>{s}</option>)}</select></label>
    <p role="status">{view?'读者看到：'+dateLine(view):'未填完整、日期有误或尚未发生，仅可保存草稿。'}</p>
    <small>按当地钟表时间记录，不转换时区。未来判断以北京时间为准，不自动公开。更改精度后请核对两端日期。</small>
  </fieldset>
}

export function ReviewField({path,readOnly}:Props){
  const {value,setValue}=useField<{stamp?:string;approved?:string}>({path})
  const {id,data}=useDocumentInfo()
  const dates=cleanDates(useFormFields(([f])=>f.dates?.value))
  const visibility=String(useFormFields(([f])=>f.visibility?.value))
  const listed=useFormFields(([f])=>f.listed?.value)===true&&visibility==='public'
  const reverse=useFormFields(([f])=>f.backlink?.value)===true&&listed
  const refs=references(useFormFields(([f])=>f.links?.value))??[]
  const revision=useFormFields(([f])=>f.updatedAt?.value)??data?.updatedAt
  const [err,fail]=useState('')
  if(!refs.some(isMap))return null
  const expected=(stamp:string)=>dates?linkConsent(Number(id),visibility,listed,reverse,dates,refs,stamp):''
  const checked=!!value?.approved&&value.approved===expected(value.stamp??'')
  async function confirm(){
    fail('')
    if(checked){setValue({});return}
    try{
      const res=await fetch('/api/moments/'+id+'?draft=true&depth=0',{cache:'no-store'})
      if(!res.ok)throw Error()
      const draft=await res.json()
      const stamp=draft.mapReview?.stamp
      if(!stamp||!expected(stamp)||draft.updatedAt!==revision)throw Error()
      setValue({stamp,approved:expected(stamp),revision})
    }catch{fail('请先保存草稿并核对日期、公开地点与完整旅程，刷新后重试。')}
  }
  return <fieldset className="travelEdit" disabled={readOnly}>
    <legend>足迹关联确认</legend>
    <p>日期与足迹组合可能透露行程或精确位置。请先保存草稿，核对相关地点与旅程后再确认。足迹更新后须重新确认。</p>
    <label><input type="checkbox" checked={checked} disabled={!id} onChange={confirm}/> 我确认向当前读者同时展示日期和这些足迹链接</label>
    <span role="status">{err}</span>
  </fieldset>
}
