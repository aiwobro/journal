import { APIError, type CollectionBeforeOperationHook, type CollectionConfig } from 'payload'
import { checkRevision } from './writing'
import { claimMutation } from './writeQueue'

// Checking inside beforeChange alone is too late: two Local API calls could
// already have read the same version. Reject unqueued operations at entry.
export const guardMutation: CollectionBeforeOperationHook = ({ operation, args, collection, overrideAccess }) => {
  if (!['create','update','delete','restoreVersion'].includes(operation)) return
  const lease = claimMutation()
  if (!lease) throw new APIError('请通过统一写入入口逐条保存。', 409)
  // Payload Local API defaults overrideAccess to true. A queue is not authorization.
  const comment = lease.readerComment && collection.slug === 'comments' && operation === 'create'
  if (operation === 'delete' || (overrideAccess && !comment) || (lease.readerComment && !comment)) {
    throw new APIError('请使用当前账号权限保存。', 403)
  }
  if (operation === 'update' && !('id' in args && args.id)) {
    throw new APIError('请逐条打开并确认当前版本后保存。', 428)
  }
}

export const moderationHooks: NonNullable<CollectionConfig['hooks']> = {
  beforeOperation: [guardMutation, ({ operation, args, req }) => {
    if (operation === 'update') req.context.reviewBase = args.data?.updatedAt
  }],
  beforeChange: [({ operation, req, originalDoc, data }) => {
    if (operation !== 'update') return data
    const status = checkRevision(req.context.reviewBase, originalDoc?.updatedAt)
    if (status !== 200) {
      const message = status === 409 ? '审核状态已更新，本次没有覆盖。请刷新后重新确认。' :
        '缺少审核版本，请刷新后重新确认。'
      throw new APIError(message, status, { errors: [{ path: 'status', message }] })
    }
    return data
  }],
}
