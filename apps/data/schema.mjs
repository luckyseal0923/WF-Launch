import {check,fields,label} from '../../packages/policy.mjs'
const reserved=new Set(['id','created_at','owner_id','tableoid','xmin','xmax','cmin','cmax','ctid','oid','constructor','prototype'])
const valid=s=>typeof s==='string' && /^[a-z][a-z0-9_]{0,39}$/.test(s)
export function definition(b) {
  fields(b,'name columns')
  check(valid(b.name),'表名限小寫英文、數字與底線，須以英文開頭，長度上限 40 字元')
  check(Array.isArray(b.columns)&&b.columns.length>=1&&b.columns.length<=12,'請設定 1 至 12 個欄位')
  const seen=new Set()
  for(const col of b.columns){
    fields(col,'name type')
    check(valid(col.name)&&!reserved.has(col.name)&&!seen.has(col.name),'欄位名稱無效、重複或為系統保留字')
    check(['text','integer','number','boolean','date'].includes(col.type),'不支援此欄位類型')
    seen.add(col.name)
  }
}
export function validateRow(table,b) {
  fields(b,table.columns.map(col=>col.name).join(' '))
  check(Object.keys(b).length>0,'請至少填寫一個欄位')
  for(const {name,type} of table.columns) {
    const value=b[name]
    if(value===null||value===undefined) continue
    const iso=type==='date' && typeof value==='string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
    const date=iso?new Date(value):null
    check((type==='text' && typeof value==='string' && value.length<=2000 && !value.includes('\0')) ||
      (type==='integer' && Number.isInteger(value) && value>=-2147483648 && value<=2147483647) ||
      (type==='number' && Number.isFinite(value)) || (type==='boolean'&&typeof value==='boolean') ||
      (iso && value.slice(0,4)!=='0000' && Number.isFinite(date.getTime()) && date.toISOString().slice(0,10)===value),
      '欄位格式不符：'+name)
  }
  if(table.id==='starter') {
    if('title' in b) label(b.title,100)
    if('notes' in b) check(typeof b.notes==='string'&&b.notes.length<=1000,'說明上限 1,000 字')
    if('status' in b) check(['todo','doing','done'].includes(b.status),'狀態格式不符')
  }
}
