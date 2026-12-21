import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { mediaError, prepareDirectory } from './mediaFiles'
import { photoFile } from './photoFile'
import type { Media } from './payload-types'
import { fileURLToPath } from 'node:url'
import { mkdirSync } from 'node:fs'
import { sqliteAdapter } from '@payloadcms/db-sqlite'
import { zh } from '@payloadcms/translations/languages/zh'
import {
  createServerFeature, lexicalEditor, ParagraphFeature, HeadingFeature, BoldFeature, ItalicFeature, InlineCodeFeature,
  BlocksFeature, ChecklistFeature, EXPERIMENTAL_TableFeature, HorizontalRuleFeature, IndentFeature, LinkFeature,
  OrderedListFeature, UnorderedListFeature, BlockquoteFeature, FixedToolbarFeature, UploadFeature,
} from '@payloadcms/richtext-lexical'
import { APIError, buildConfig, type CollectionBeforeChangeHook, type CollectionConfig, type Field, type PayloadRequest } from 'payload'
import sharp from 'sharp'
import { clip } from './videoLibrary'
import { sound } from './soundLibrary'
import { albumPhotos } from './albumRules'
import { momentCollection } from './momentCollection'
import { travelCollection } from './travelCollections'
import { comments } from './comments'
import { letters } from './letters'
import { newDigest, validDigest, validPassword } from './readingAccess'
import { filmIDs, formatError, languages } from './structure'
import { guardMutation } from './mutationHooks'
import { checkRevision, conflictMessage } from './writing'
import { uploadSpace } from './storageSpace'
import { siteSecret } from './siteSecret'
import { adminCookies, origin, safeError, validMemberPassword } from './adminAuth'
import { adminOnly, postImageIDs, postPhotoLimit, own, relationshipID, setOwner, signedIn } from './access'

const src = path.dirname(fileURLToPath(import.meta.url))
const secret = process.env.PAYLOAD_SECRET
if (!secret || secret.length < 32) throw new Error('需要独立的 PAYLOAD_SECRET（至少 32 字符）')
export const dataDir = path.resolve(process.env.SITE_DATA_DIR || 'data')
mkdirSync(dataDir, { recursive: true, mode: 0o700 })
sharp.concurrency(1)
sharp.cache({ memory: 12, files: 0, items: 16 })

const users: CollectionConfig = {
  slug: 'users',
  labels: { singular: '成员', plural: '成员' },
  admin: { useAsTitle: 'name', hideAPIURL: true, defaultColumns: ['name', 'role', 'email'] },
  auth: {
    maxLoginAttempts: 5, lockTime: 600000, tokenExpiration: 28800,
    useSessions: true, cookies: adminCookies, removeTokenFromResponses: true,
  },
  access: {
    admin: ({ req }) => req.user?.role === 'admin' || req.user?.role === 'author',
    unlock: adminOnly,
    read: own('id'), create: adminOnly, update: adminOnly, delete: () => false,
  },
  hooks: {
    beforeOperation: [({ operation }) => {
      if (operation === 'forgotPassword' || operation === 'resetPassword') {
        throw new APIError('未开放邮件找回，请联系管理员。', 403)
      }
    }],
    beforeChange: [({ operation, req, context, data, originalDoc }) => {
      // Also guard first-user registration and Local API calls bypassing collection access.
      const provision = operation === 'create' && req.payloadAPI === 'local' && context.provision === true
      if (!provision && req.user?.role !== 'admin') throw new APIError('仅管理员可以管理成员', 403)
      if ((operation === 'create' || data.password) && !validMemberPassword(data.password)) {
        throw new APIError('成员密码需 16～128 位，首尾空白不计入最低长度。', 400)
      }
      if (operation === 'create') {
        data.sessions = []
      } else {
        const self = req.user?.id === originalDoc.id
        const roleChanged = data.role !== undefined && data.role !== originalDoc.role
        if (self && roleChanged) throw new APIError('不能修改自己的角色。', 403)
        if (roleChanged || (data.email !== undefined && data.email !== originalDoc.email) || data.password) {
          data.sessions = []
          // Payload otherwise preserves the current session when changing one's own password.
          if (self && req.user && '_sid' in req.user) delete req.user._sid
        }
      }
      return data
    }],
    afterRead: [({ doc, overrideAccess }) => {
      // Internal JWT validation needs the session list; client projections never do.
      if (!overrideAccess) delete doc.sessions
      return doc
    }],
  },
  fields: [
    { name: 'name', label: '显示名称', type: 'text', required: true, maxLength: 40 },
    { name: 'role', label: '角色', type: 'select', defaultValue: 'author', required: true,
      options: [{ label: '作者', value: 'author' }, { label: '管理员', value: 'admin' }] },
  ],
}

const owner: Field = {
  name: 'owner', label: '作者', type: 'relationship', relationTo: 'users',
  index: true, admin: { readOnly: true, position: 'sidebar' },
}

const checkWriter: CollectionBeforeChangeHook = ({ req, data }) => {
  const writer = req.headers.get('X-Writer')
  if (writer && writer !== String(req.user?.id)) throw new APIError('账号已切换，请重新登录。', 403)
  return data
}

const ownMedia = own()
const media: CollectionConfig = {
  slug: 'media',
  labels: { singular: '图片', plural: '图片库' },
  admin: { hideAPIURL: true, listSearchableFields: ['alt'] },
  access: {
    // A bare true skips Payload's filename lookup. Require a registered
    // document even for admins; never serve orphaned or partial writes.
    read: args => args.isReadingStaticFile && args.req.user?.role === 'admin'
      ? { owner: { exists: true } } : ownMedia(args),
    create: signedIn, update: () => false, delete: () => false,
  },
  disableDuplicate: true,
  hooks: {
    beforeOperation: [guardMutation, async ({ operation, req, args }) => {
      if (operation !== 'create' || !req.user) return
      args.overwriteExistingFiles = false
      const file = req.file
      if (req.query?.uploadEdits) delete req.query.uploadEdits // no client crop/resize after validation
      if (!file?.data?.length || file.tempFilePath || file.data.length > 12 * 1024 ** 2) throw new APIError('请选择不超过 12 MiB 的照片。', 400)
      if (!await uploadSpace(dataDir, 'photo')) throw new APIError('暂时无法确认有足够的存储空间，请联系管理员。', 507)
      const invalid = () => new APIError('仅支持 5000 万像素以内的静态 JPEG、PNG 或 WebP 照片。', 400)
      const bytes = file.data
      // Don't invoke loaders for other formats (e.g. XML/SVG) just to reject them later.
      const kind = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255 ? 'jpeg'
        : bytes.toString('hex', 0, 8) === '89504e470d0a1a0a' ? 'png'
        : bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP' ? 'webp' : null
      if (!kind) throw invalid()
      if (kind === 'png') {
        // libpng may decode just frame one without reporting APNG pages.
        for (let i = 8; i + 12 <= bytes.length; i += bytes.readUInt32BE(i) + 12) {
          const chunk = bytes.toString('latin1', i + 4, i + 8)
          if (chunk === 'acTL') throw invalid()
          if (chunk === 'IDAT') break
        }
      }
      const info = await sharp(bytes, { limitInputPixels: 50000000 }).timeout({ seconds: 8 }).metadata().catch(() => null)
      if (!info || info.format !== kind || (info.pages ?? 1) > 1 || info.width * info.height > 50000000) throw invalid()
      if (!await prepareDirectory(dataDir, 'media').catch(() => null)) throw new APIError('图片存储暂不可用。', 503)
      // Avoid retaining device filenames or exposing cross-author filename collisions.
      file.name = randomUUID() + '.' + kind
      file.mimetype = 'image/' + kind
    }],
    beforeChange: [checkWriter, setOwner, ({ data }) => {
      if (data.mimeType !== 'image/webp' || !data.filename?.endsWith('.webp') ||
          !(data.width > 0 && data.width <= 2048 && data.height > 0 && data.height <= 2048)) {
        throw new APIError('图片处理失败。', 400)
      }
      return data
    }],
  },
  upload: {
    adminThumbnail: ({ doc }) => typeof doc.filename === 'string'
      ? '/api/media/file/' + encodeURIComponent(doc.filename) + '?studio=thumb' : null,
    constructorOptions: { limitInputPixels: 50000000 }, withMetadata: false,
    staticDir: path.join(dataDir, 'media'),
    handlers: [async (req, { doc, params }) => {
      const photo = doc as Media | undefined
      if (!req.user || !photo || photo.filename !== params.filename ||
          (req.method !== 'GET' && req.method !== 'HEAD')) return mediaError()
      return photoFile(dataDir, photo, req.query?.studio === 'thumb')
    }],
    mimeTypes: ['image/jpeg', 'image/png', 'image/webp'],
    formatOptions: { format: 'webp', options: { quality: 84 } },
    resizeOptions: { width: 2048, height: 2048, fit: 'inside', withoutEnlargement: true },
    crop: false, focalPoint: false, pasteURL: false,
  },
  fields: [owner, { name: 'alt', label: '图片说明', type: 'text', maxLength: 160 }],
}

const PhotoBatch = createServerFeature({
  key: 'photoBatch',
  dependencies: ['upload'],
  feature: { ClientFeature: './PhotoBatch#PhotoBatchClient' },
})

const editionFields = (initial: 'private' | 'public', post = false): Field[] => [
    { name: 'syncStatus', type: 'ui', admin: { components: { Field: './WritingStatus#WritingStatus' } } },
    { name: 'title', label: '标题', type: 'text', required: true, maxLength: 160,
      admin: post ? { placeholder: '输入手记标题', className: 'sw-write-title' } : {} },
    ...post ? [{ name: 'publishSettings', type: 'ui' as const, admin: {
      position: 'sidebar' as const, components: { Field: './StudioEditor#PublishSettings' },
    } }] : [],
    { name: 'visibility', label: '可见范围', type: 'select', required: true, defaultValue: initial,
      admin: { position: 'sidebar', description: '发布后生效。重新发布会使旧分享链接和访客授权失效。' },
      options: [{ label: '公开', value: 'public' }, { label: '仅链接可见', value: 'link' },
        { label: '密码阅读', value: 'password' }, { label: '私密 · 仅作者和管理员', value: 'private' }] },
    { name: 'readingDigest', type: 'text', hidden: true,
      access: { read: () => false, create: () => false, update: () => false } },
    { name: 'readingControls', type: 'ui',
      admin: { position: 'sidebar', components: { Field: './ReadingControls#ReadingControls' } } },
]

async function checkImages(req: PayloadRequest, author: number, images: Set<number>) {
  if (images.size) {
    const found = await req.payload.count({
      collection: 'media', req, overrideAccess: false,
      where: { and: [{ id: { in: [...images] } }, { owner: { equals: author } }] },
    })
    if (found.totalDocs !== images.size) throw new APIError('只能使用该作者的图片', 403)
  }
}

const editionHooks: NonNullable<CollectionConfig['hooks']> = {
    beforeOperation: [guardMutation, ({ operation, args, req }) => {
      // Capture the submitted revision before defaults or partial updates are merged.
      if (operation === 'update' || operation === 'create') req.context.restoringPost = false
      if (operation === 'update') req.context.postBase = args.data?.updatedAt
      if (operation === 'restoreVersion') {
        if (!args.draft) throw new APIError('历史版本只能恢复为草稿，请确认权限后重新发布。', 400)
        req.context.restoringPost = true
        req.context.postBase = req.headers.get('X-Restore-Base')
      }
    }],
    beforeChange: [checkWriter, setOwner, async ({ req, data, originalDoc, operation, collection }) => {
      const post = collection.slug === 'posts'
      const copyFrom = post && req.headers.get('X-Copy-Post')
      if (operation === 'create' && copyFrom) {
        const source = relationshipID(copyFrom)
        const owned = source && await req.payload.find({
          collection: 'posts', draft: true, req, overrideAccess: false, depth: 0, limit: 1, select: { owner: true },
          where: { and: [{ id: { equals: source } }, { owner: { equals: data.owner } }] },
        })
        if (!owned || !owned.totalDocs || data._status !== 'draft') {
          throw new APIError('只能另存本人手记为草稿。', 403)
        }
      }
      if (operation === 'update') {
        const status = checkRevision(req.context.postBase, originalDoc?.updatedAt)
        if (status !== 200) {
          const message = status === 409 ? conflictMessage : '缺少编辑版本，请保留修改并重新打开编辑页。'
          throw new APIError(message, status, { errors: [{ path: 'updatedAt', message }] })
        }
      }
      // Payload applies draft=true after beforeChange. Mark it here as well:
      // a published itinerary restored without its old stops is not a publication.
      if (req.context.restoringPost) data._status = 'draft'
      // Ignore client-supplied verifiers, including on duplication and historical restore.
      const previous = operation === 'update' ? originalDoc : undefined
      const visibility = req.context.restoringPost ? previous?.visibility :
        copyFrom && operation === 'create' ? 'private' :
        data.visibility === undefined ? previous?.visibility : data.visibility
      if (!['public', 'link', 'password', 'private'].includes(visibility)) {
        throw new APIError('请明确选择可见范围。', 400)
      }
      data.visibility = visibility
      if (post && req.context.restoringPost) data.commentsEnabled = previous?.commentsEnabled === true
      if (post && req.context.restoringPost) data.likesEnabled = previous?.likesEnabled === true
      if (operation === 'create' && copyFrom) {
        data.commentsEnabled = false
        data.likesEnabled = false
      }
      const password = data.newReadingPassword
      delete data.newReadingPassword
      data.readingDigest = visibility === 'password' && previous?.visibility === 'password'
        ? previous.readingDigest : null
      if (password !== undefined) {
        if (visibility !== 'password' || req.context.restoringPost || !validPassword(password)) {
          throw new APIError('请为受保护内容设置 10–128 位阅读密码。', 400)
        }
        data.readingDigest = await newDigest(password)
        if (!data.readingDigest) throw new APIError('密码处理繁忙，请稍后再试。', 429)
      }
      if (visibility === 'password' && data._status === 'published' && !validDigest(data.readingDigest)) {
        throw new APIError('请先设置阅读密码，再发布。', 400)
      }
      return data
    }],
}

const soundtrack: Field = {
  name:'soundtrack', label:'配乐', type:'number', admin:{ components:{ Field:'./AudioField#SoundtrackField' } },
}
const checkSoundtrack: CollectionBeforeChangeHook = async ({req,data,originalDoc,operation,collection})=>{
  const value = data.soundtrack===undefined ? originalDoc?.soundtrack : data.soundtrack
  if (value==null || value==='') { data.soundtrack=null; return data }
  const id = relationshipID(value)
  if (!id) throw new APIError('请重新选择配乐。',400)
  // An unchanged stale reference must not prevent withdrawal or autosave.
  if (id!==originalDoc?.soundtrack || data._status==='published') {
    const result = await req.payload.count({collection:'music',req,overrideAccess:false,
      where:{and:[{id:{equals:id}},{owner:{equals:data.owner}},{_status:{equals:'published'}},{visibility:{equals:'public'}}]}})
    if (result.totalDocs!==1) {
      // Only a verified conflict copy may salvage the text without the unavailable track.
      if (collection.slug==='posts' && operation==='create' && req.headers.get('X-Copy-Post')) {
        data.soundtrack=null
        return data
      }
      throw new APIError('请移除失效配乐，或选择该作者已公开发布的音乐。',403)
    }
  }
  data.soundtrack=id
  return data
}

const music: CollectionConfig = {
  slug:'music', labels:{singular:'音乐',plural:'音乐'},
  admin:{useAsTitle:'title',hideAPIURL:true,listSearchableFields:['title','artist'],defaultColumns:['title','artist','visibility','owner','_status','updatedAt'],
    components:{edit:{UnpublishButton:'./WritingStatus#Unpublish'}}},
  access:{read:own(),create:signedIn,update:own(),readVersions:own('version.owner'),delete:()=>false},
  versions:{drafts:{autosave:{interval:1800,showSaveDraftButton:true}},maxPerDoc:30},
  disableDuplicate:true,
  hooks:{...editionHooks,beforeChange:[...editionHooks.beforeChange!,async({req,data,originalDoc})=>{
    for(const [name,limit] of [['title',160],['artist',100],['summary',600]] as const){
      const field=data[name]
      if(field!=null && (typeof field!=='string' || field.length>limit)) throw new APIError('请检查音乐文字长度。',400)
    }
    const key = data.sourceKey===undefined ? originalDoc?.sourceKey : data.sourceKey
    const clip = key ? await sound(data.owner,key) : null
    if (key && !clip) throw new APIError('仅可使用该作者的音频。',403)
    if (!clip && data._status==='published') throw new APIError('发布前请上传或选择一首音乐。',400)
    data.sourceKey=clip?.key ?? null
    data.seconds=clip?.seconds ?? null
    const cover=data.cover===undefined?originalDoc?.cover:data.cover
    if(cover!=null) {
      const id=relationshipID(cover)
      if(!id) throw new APIError('请检查音乐封面。',400)
      await checkImages(req,data.owner,new Set([id]))
    }
    return data
  }]},
  fields:[
    ...editionFields('private'),
    {name:'artist',label:'作者 / 演唱者',type:'text',maxLength:100},
    {name:'sourceKey',label:'音频',type:'text',admin:{components:{Field:'./AudioField#AudioField'}}},
    {name:'seconds',label:'时长（秒）',type:'number',admin:{hidden:true}},
    {name:'summary',label:'音乐手记',type:'textarea',maxLength:600},
    {name:'cover',label:'封面',type:'upload',relationTo:'media',admin:{position:'sidebar'}},
    {...owner},
  ],
}

const videos: CollectionConfig = {
  slug:'videos', labels:{singular:'视频',plural:'视频'},
  admin:{useAsTitle:'title',hideAPIURL:true,defaultColumns:['title','visibility','owner','_status','updatedAt'],
    components:{edit:{UnpublishButton:'./WritingStatus#Unpublish'}}},
  access:{read:own(),create:signedIn,update:own(),readVersions:own('version.owner'),delete:()=>false},
  versions:{drafts:{autosave:{interval:1800,showSaveDraftButton:true}},maxPerDoc:30},
  disableDuplicate:true,
  hooks:{...editionHooks,beforeChange:[...editionHooks.beforeChange!,async({req,data,originalDoc})=>{
    for(const [name,limit] of [['title',160],['artist',100],['place',80],['taken',40],['summary',600]] as const){
      const field=data[name]
      if(field!=null && (typeof field!=='string'||field.length>limit))throw new APIError('请检查视频文字长度。',400)
    }
    const key=data.sourceKey===undefined?originalDoc?.sourceKey:data.sourceKey
    const item=key?await clip(data.owner,key):null
    if(key&&!item)throw new APIError('只可选用该作者的视频。',403)
    if(!item&&data._status==='published')throw new APIError('发布前请上传或选择视频。',400)
    data.sourceKey=item?.key??null
    data.seconds=item?.seconds??null
    const cover=data.cover===undefined?originalDoc?.cover:data.cover
    if(cover!=null){
      const id=relationshipID(cover)
      if(!id)throw new APIError('请检查视频封面。',400)
      await checkImages(req,data.owner,new Set([id]))
    }
    return data
  }]},
  fields:[...editionFields('private'),
    {name:'sourceKey',type:'text',label:'视频',admin:{components:{Field:'./VideoField#VideoField'}}},
    {name:'seconds',type:'number',label:'时长（秒）',admin:{hidden:true}},
    {name:'artist',type:'text',label:'拍摄者',maxLength:100},
    {name:'place',type:'text',label:'拍摄地点（手填，随作品展示）',maxLength:80},
    {name:'taken',type:'text',label:'拍摄时间（手填，随作品展示）',maxLength:40},
    {name:'summary',type:'textarea',label:'影记',maxLength:600},
    {name:'cover',type:'upload',label:'自选封面（默认自动截帧）',relationTo:'media',admin:{position:'sidebar'}},
    {...owner}],
}

const albums: CollectionConfig = {
  slug: 'albums',
  labels: { singular: '相册', plural: '摄影相册' },
  admin: {
    useAsTitle: 'title', hideAPIURL: true, defaultColumns: ['title','visibility','owner','_status','updatedAt'],
    components: { edit: { UnpublishButton: './WritingStatus#Unpublish' } },
  },
  access: { read: own(), create: signedIn, update: own(), readVersions: own('version.owner'), delete: () => false },
  versions: { drafts: { autosave: { interval: 1800, showSaveDraftButton: true } }, maxPerDoc: 30 },
  disableDuplicate: true,
  hooks: {
    ...editionHooks,
    beforeChange: [...editionHooks.beforeChange!, checkSoundtrack, async ({ data, originalDoc, req }) => {
      for (const [name, limit] of [['title',160],['summary',600]] as const) {
        const field = data[name]
        if (field != null && (typeof field !== 'string' || field.length > limit))
          throw new APIError('标题最多 160 字，简介最多 600 字。', 400)
      }
      const photos = albumPhotos(data.photos === undefined ? originalDoc?.photos ?? [] : data.photos)
      if (!photos) throw new APIError('每册最多 80 张，照片不可重复，请检查封面、日期和图注。', 400)
      if (data._status === 'published' && !photos.length) throw new APIError('请至少添加一张照片再发布。', 400)
      data.photos = photos
      await checkImages(req, data.owner, new Set(photos.map(item => item.id)))
      return data
    }],
  },
  fields: [
    ...editionFields('private'),
    { name: 'summary', type: 'textarea', label: '相册简介', maxLength: 600 },
    { name: 'photos', type: 'json', label: '照片', defaultValue: [],
      admin: { components: { Field: './AlbumField#AlbumField' } } },
    { ...soundtrack }, { ...owner },
  ],
}

const posts: CollectionConfig = {
  slug: 'posts',
  labels: { singular: '手记', plural: '手记' },
  admin: {
    useAsTitle: 'title', hideAPIURL: true, defaultColumns: ['title', 'category', 'visibility', 'owner', '_status', 'updatedAt'],
    components: { edit: {
      beforeDocumentControls: ['./StudioEditor#EditorTools'],
      PublishButton: './StudioEditor#ConfirmPublish', UnpublishButton: './WritingStatus#Unpublish',
    } },
  },
  access: { read: own(), create: signedIn, update: own(), readVersions: own('version.owner'), delete: () => false },
  versions: { drafts: { autosave: { interval: 1800, showSaveDraftButton: true } }, maxPerDoc: 30 },
  hooks: {
    ...editionHooks,
    beforeChange: [...editionHooks.beforeChange!, checkSoundtrack, async ({ req, data, originalDoc }) => {
      const error = formatError(data.body)
      if (error) throw new APIError(error, 400)
      const cover = data.cover === undefined ? originalDoc?.cover : data.cover
      const images = postImageIDs(data.body === undefined ? originalDoc?.body : data.body, cover)
      if (!images) throw new APIError('请检查封面并完成正文图片上传', 400)
      if (images.size > postPhotoLimit) throw new APIError(`每篇最多使用 ${postPhotoLimit} 张不同图片`, 400)
      await checkImages(req, data.owner, images)
      const ids=filmIDs(data.body===undefined?originalDoc?.body:data.body)
      if(!ids)throw new APIError('视频编号有误或超过 12 部。',400)
      const previous=filmIDs(originalDoc?.body)
      const check=[...ids].filter(id=>data._status==='published'||!previous?.has(id))
      if(check.length){
        const result=await req.payload.count({collection:'videos',req,overrideAccess:false,
          where:{and:[{id:{in:check}},{owner:{equals:data.owner}},{_status:{equals:'published'}},{visibility:{equals:'public'}}]}})
        if(result.totalDocs!==check.length)throw new APIError('请移除失效视频，只能使用本作者已公开发布的视频。',403)
      }
      return data
    }],
  },
  fields: [
    ...editionFields('public', true),
    { name: 'category', label: '栏目', type: 'select', required: true, defaultValue: 'life', admin: { position: 'sidebar' },
      options: [{ label: '生活手记', value: 'life' }, { label: '技术笔记', value: 'tech' }, { label: '旅行手记', value: 'travel' }] },
    { name: 'likesEnabled', label: '允许点赞', type: 'checkbox', defaultValue: false,
      admin: { position: 'sidebar', description: '发布后生效，点赞最多保留 30 天。关闭后隐藏，密码或链接手记每次发布重新计数。' } },
    { name: 'commentsEnabled', label: '允许评论', type: 'checkbox', defaultValue: false,
      admin: { position: 'sidebar', description: '发布后生效。访客评论先审核，关闭后隐藏评论区。密码或链接手记每次发布均开始新讨论。' } },
    { name: 'cover', label: '封面', type: 'upload', relationTo: 'media',
      admin: { components: { Field: './StudioCoverField#StudioCoverField' } } },
    { name: 'body', label: '正文', type: 'richText', required: true,
      admin: { description: '「＋」可插入照片、视频、表格、代码、提示或折叠内容。连续照片自动组合；点图片编辑图注与地点。' } },
    { ...soundtrack, admin: { ...soundtrack.admin, position: 'sidebar' } }, { ...owner },
  ],
}

export default buildConfig({
  secret: siteSecret(secret, dataDir),
  cookiePrefix: 'shanwai',
  csrf: [origin],
  logger: { options: {
    hooks: {
      logMethod(args, method) {
        // Pino copies err.message to msg *before* applying field serializers.
        const [entry] = args
        if (entry instanceof Error || (entry && typeof entry === 'object' && 'err' in entry)) {
          method.call(this, { err: safeError(entry instanceof Error ? entry : entry.err) }, '后台请求错误')
          return
        }
        // Payload logs some API errors at info level as {msg: err.message}
        // without an err field. Multipart parser messages can contain filenames.
        if (entry && typeof entry === 'object' && 'msg' in entry && Object.keys(entry).length === 1) {
          method.call(this, '后台请求提示')
          return
        }
        method.apply(this, args)
      },
    },
    redact: {
      paths: ['password', 'token', 'email', 'req', 'headers', 'user', 'data', 'body'], remove: true,
    },
  } },
  // Never fall back to the console mail adapter (reset links contain credentials).
  email: () => ({
    name: 'disabled', defaultFromAddress: 'disabled@example.invalid', defaultFromName: '山外手记',
    sendEmail: async () => { throw new Error('邮件发送未启用') },
  }),
  admin: {
    user: 'users', avatar: { Component: './StudioNav#StudioAvatar' }, dateFormat: 'yyyy-MM-dd HH:mm',
    components: {
      Nav: './StudioNav#StudioNav',
      actions: ['./StudioNav#StudioActions'],
      beforeLogin: ['./StudioIcons#LoginIntro'],
      graphics: { Icon: './StudioIcons#Mountain' },
      views: {
        dashboard: { Component: './StudioDashboard#StudioDashboard' },
        studioList: { Component: './StudioList#StudioList', path: '/studio-list/:slug', exact: true },
      },
    },
    importMap: { baseDir: src }, meta: { titleSuffix: ' · 山外手记' },
  },
  i18n: { supportedLanguages: { zh }, fallbackLanguage: 'zh' },
  collections: [users, media, posts, albums, music, videos, comments, letters,
    travelCollection('places',editionFields('private'),editionHooks,owner),
    travelCollection('trips',editionFields('private'),editionHooks,owner),
    momentCollection(editionFields('private'),editionHooks,owner,checkImages)],
  graphQL: { disable: true },
  sharp: (input, options) => sharp(input, options).timeout({ seconds: 20 }),
  upload: { requestSizeLimit: 14 * 1024 ** 2, limits: { fileSize: 12 * 1024 ** 2, files: 1 }, abortOnLimit: true },
  editor: lexicalEditor({
    admin: { placeholder: '从这里开始记录今天的故事……' },
    features: [
      ParagraphFeature(), HeadingFeature({ enabledHeadingSizes: ['h2', 'h3', 'h4'] }),
      BoldFeature(), ItalicFeature(), InlineCodeFeature(), BlockquoteFeature(),
      OrderedListFeature(), UnorderedListFeature(), ChecklistFeature(), IndentFeature(), HorizontalRuleFeature(),
      LinkFeature({ enabledCollections: [], disableAutoLinks: true }), EXPERIMENTAL_TableFeature(),
      BlocksFeature({ blocks: [
        { slug:'film',labels:{singular:'视频',plural:'视频'},fields:[
          {name:'video',label:'公开视频',type:'number',required:true,admin:{components:{Field:'./VideoField#VideoPick'}}},
        ] },
        { slug: 'snippet', labels: { singular: '代码块', plural: '代码块' }, fields: [
          { type: 'select', name: 'language', label: '语言', options: [...languages], defaultValue: 'text' },
          { type: 'textarea', name: 'code', label: '代码', required: true, maxLength: 24000 },
        ] },
        { slug: 'callout', labels: { singular: '信息框', plural: '信息框' }, fields: [
          { type: 'select', name: 'tone', label: '类型', options: ['提示', '注意', '警告'], defaultValue: '提示' },
          { type: 'textarea', name: 'message', label: '内容', required: true },
        ] },
        { slug: 'fold', labels: { singular: '折叠内容', plural: '折叠内容' }, fields: [
          { type: 'text', name: 'summary', label: '小标题', required: true },
          { type: 'textarea', name: 'message', label: '展开内容', required: true },
        ] },
      ] }),
      FixedToolbarFeature(),
      UploadFeature({ enabledCollections: ['media'], collections: { media: { fields: [
        { name: 'caption', type: 'text', label: '本文图注（留空用图片说明）', maxLength: 160 },
        { name: 'place', type: 'text', label: '拍摄地点（可选，随文章公开）', maxLength: 80 },
      ] } } }), PhotoBatch(),
    ],
  }),
  db: sqliteAdapter({
    client: { url: 'file:' + path.join(dataDir, 'site.sqlite') },
    busyTimeout: 5000, wal: true, autoIncrement: true,
    push: process.env.SITE_INIT_SCHEMA === '1',
  }),
  typescript: { outputFile: path.join(src, 'payload-types.ts'), autoGenerate: false },
})
