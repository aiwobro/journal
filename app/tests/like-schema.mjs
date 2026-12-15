// Pass two isolated journey fixture names, old then fresh, and optionally a migration version. Only copy schema, never content.
import { DatabaseSync } from 'node:sqlite'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

function fixture(name){
  assert.match(name,/^session-[a-zA-Z0-9]+$/)
  return new DatabaseSync('.runs/'+name+'/site.sqlite',{readOnly:true})
}
const old=fixture(process.argv[2]), fresh=fixture(process.argv[3])
const db=new DatabaseSync(':memory:')
function schema(database){
  const tables=database.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all()
  return tables.map(({name})=>{
    assert.match(name,/^\w+$/)
    const rows=(sql,arg=name)=>database.prepare('SELECT * FROM pragma_'+sql+'(?)').all(arg)
    const columns=rows('table_info').map(({cid,...column})=>column).sort((a,b)=>a.name.localeCompare(b.name))
    const indexes=rows('index_list').map(({seq,...index})=>({...index,columns:rows('index_info',index.name).map(x=>x.name)}))
      .sort((a,b)=>a.name.localeCompare(b.name))
    // ALTER ADD COLUMN emits the inline FK before table-level constraints.
    // Normalize SQLite's ordinal only; preserve full definitions and compound key grouping.
    const groups=Object.groupBy(rows('foreign_key_list'), row=>row.id)
    const fks=Object.values(groups).map(group=>group.map(({id,...key})=>key))
      .sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)))
    return {name,columns,indexes,fks}
  })
}
try{
  for(const {sql} of old.prepare("SELECT sql FROM sqlite_schema WHERE type IN ('table','index') AND name NOT LIKE 'sqlite_%' AND sql IS NOT NULL ORDER BY type DESC").all())db.exec(sql)
  const target=process.argv[4] ?? 'v5.3'
  assert.match(target,/^(v5\.[34]|v6\.[1234])$/)
  db.exec(readFileSync('migrations/'+target+'.sql','utf8'))
  const expected=schema(fresh)
  assert(expected.some(t=>t.name==='post_likes'))
  assert.deepEqual(schema(db),expected)
  console.log('PASS',target,'schema parity:',expected.length,'tables, columns, defaults, keys, indexes')
}finally{old.close();fresh.close();db.close()}
