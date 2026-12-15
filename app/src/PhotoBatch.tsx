'use client'

import { PhotoQueue } from './PhotoQueue'
import { createClientFeature, $createUploadNode } from '@payloadcms/richtext-lexical/client'
import { $getRoot, $createParagraphNode } from '@payloadcms/richtext-lexical/lexical'
import { useLexicalComposerContext } from '@payloadcms/richtext-lexical/lexical/react/LexicalComposerContext'
import { generateObjectIdHex } from 'payload/shared'
import { FormatBar } from './FormatBar'

function PhotoBatch() {
  const [editor] = useLexicalComposerContext()
  return <PhotoQueue editable={() => editor.isEditable()} insert={id => {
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
