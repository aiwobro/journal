'use client'

import { useEffect, useState } from 'react'
import { useDocumentInfo } from '@payloadcms/ui'
import { generateObjectIdHex } from 'payload/shared'
import { $createParagraphNode, $getRoot, $getSelection, $isRangeSelection, $parseSerializedNode } from '@payloadcms/richtext-lexical/lexical'
import { useLexicalComposerContext } from '@payloadcms/richtext-lexical/lexical/react/LexicalComposerContext'
import {
  $createTableNodeWithDimensions, $getTableCellNodeFromLexicalNode,
  $insertTableColumnAtSelection, $insertTableRowAtSelection, $deleteTableColumnAtSelection, $deleteTableRowAtSelection,
} from '@lexical/table'
import { importMarkdown } from './markdown'

function selectedCell() {
  const selection = $getSelection()
  return $isRangeSelection(selection) && $getTableCellNodeFromLexicalNode(selection.anchor.getNode())
}

const actions = [
  ['下方加行', ()=>$insertTableRowAtSelection(true)],
  ['右侧加列', ()=>$insertTableColumnAtSelection(true)],
  ['删除当前行', $deleteTableRowAtSelection],
  ['删除当前列', $deleteTableColumnAtSelection],
] as const

export function FormatBar() {
  const [editor] = useLexicalComposerContext()
  const { hasSavePermission } = useDocumentInfo()
  const [open, setOpen] = useState(false)
  const [source, setSource] = useState('')
  const [status, setStatus] = useState('')
  const [cell,setCell] = useState(false)
  useEffect(()=>editor.registerUpdateListener(({editorState})=>{
    editorState.read(()=>setCell(Boolean(selectedCell())))
  }),[editor])
  if (!hasSavePermission) return null

  function append(table: boolean) {
    if (!editor.isEditable()) return
    try {
      const parsed = table ? null : importMarkdown(source, generateObjectIdHex)
      editor.update(() => {
        const nodes = parsed ? parsed.nodes.map(n => $parseSerializedNode(n)) :
          [$createTableNodeWithDimensions(3,3,{rows:true,columns:false})]
        const tail = $createParagraphNode()
        $getRoot().append(...nodes,tail)
        if (table) nodes[0].selectStart()
        else tail.selectEnd()
      }, {discrete:true, tag:'history-push'})
      if (parsed) {
        setSource('')
        setOpen(false)
        setStatus('已追加到文末。' + (parsed.simplified ? '部分内容已转为文字，图片请另行上传。' : ''))
      } else setStatus('已添加 3 × 3 表格，选中单元格可增删行列。')
    } catch (err) {
      setStatus(err instanceof Error ? err.message : '无法导入，请检查格式。')
    }
  }

  return <div className="format-bar">
    <button type="button" onClick={()=>append(true)}>＋ 表格</button>
    <button type="button" aria-expanded={open} onClick={()=>setOpen(!open)}>导入 Markdown</button>
    {cell && <div className="cell-actions" role="group" aria-label="编辑表格">
      {actions.map(([label,action])=><button type="button" key={label}
        onMouseDown={e=>e.preventDefault()}
        onClick={()=>editor.update(()=>{
          if(editor.isEditable() && selectedCell()) action()
        },{discrete:true,tag:'history-push'})}>{label}</button>)}
    </div>}
    {open && <div className="markdown-import">
      <label>粘贴 Markdown（仅追加，不覆盖已有正文）
        <textarea value={source} onChange={event=>setSource(event.target.value)} rows={6}
          onKeyDown={e=>e.stopPropagation()} placeholder="## 小标题" maxLength={65537}/>
      </label>
      <small>支持标题、表格、清单、代码块和网页链接。HTML 作为文字，图片请另外上传。未导入的文字不保存。</small>
      <button type="button" onClick={()=>append(false)}>追加到正文</button>
    </div>}
    <span role="status">{status}</span>
  </div>
}
