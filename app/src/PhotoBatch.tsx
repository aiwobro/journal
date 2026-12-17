'use client'

import { useMemo } from 'react'
import { useForm, useFormFields } from '@payloadcms/ui'
import { postImageIDs, postPhotoLimit } from './access'
import { PhotoQueue } from './PhotoQueue'
import { createClientFeature, $createUploadNode } from '@payloadcms/richtext-lexical/client'
import { $getRoot, $createParagraphNode } from '@payloadcms/richtext-lexical/lexical'
import { useLexicalComposerContext } from '@payloadcms/richtext-lexical/lexical/react/LexicalComposerContext'
import { generateObjectIdHex } from 'payload/shared'
import { FormatBar } from './FormatBar'

function available(body: unknown, cover: unknown) {
  const images = postImageIDs(body, cover)
  return images ? Math.max(0, postPhotoLimit - images.size) : null
}

function PhotoBatch() {
  const [editor] = useLexicalComposerContext()
  const { getDataByPath } = useForm()
  const body = useFormFields(([fields]) => fields.body?.value)
  const cover = useFormFields(([fields]) => fields.cover?.value)
  const left = useMemo(() => available(body, cover), [body, cover])
  // Lexical may be ahead of the form when the picker returns or an upload finishes.
  return <PhotoQueue scope="每篇" limit={postPhotoLimit} left={left}
    available={() => available(editor.getEditorState().toJSON(), getDataByPath('cover'))}
    editable={() => editor.isEditable()} insert={id => {
      editor.update(() => {
        $getRoot().append($createUploadNode({ data: {
          id: generateObjectIdHex(), relationTo: 'media', value: id, fields: {},
        } }), $createParagraphNode())
      }, { discrete: true })
    }}/>
}

export const PhotoBatchClient = createClientFeature({
  plugins: [{ Component: PhotoBatch, position: 'aboveContainer' }, { Component: FormatBar, position: 'aboveContainer' }],
})
