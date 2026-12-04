import gift from '../../gift.json'
import { cleanOriginals, database } from './postcards'

export const day = 86400000
export async function giftState() {
  const db = await database()
  const tx = db.transaction(['gift','categories','postcards'], 'readwrite')
  const prefs = tx.objectStore('gift')
  let state = await prefs.get('state')
  if (!state) {
    const categories = tx.objectStore('categories')
    const count = await tx.objectStore('postcards').count()
    if (!count && !await categories.count()) {
      for (const [order, name] of gift.examples.entries()) {
        await categories.add({ id: crypto.randomUUID(), name, order, createdAt: Date.now(), coverPostcardId: null })
      }
    }
    state = { started: Date.now(), additions: count, backedCount: 0, lastBackup: 0, welcomed: false, nickname: '' }
    await prefs.put(state, 'state')
  }
  await tx.done
  return state
}
export async function changeGift(fields) {
  const tx = (await database()).transaction('gift','readwrite')
  await tx.store.put({ ...await tx.store.get('state'), ...fields }, 'state')
  await tx.done
}
export function needsBackup(state, count, now = Date.now()) {
  return count > 0 && (state.additions - state.backedCount >= 20 || now - (state.lastBackup || state.started) > 30 * day)
}
export async function trashItems() {
  await purgeTrash()
  return (await (await database()).getAll('trash')).sort((a,b) => b.deletedAt - a.deletedAt)
}
export async function purgeTrash() {
  const db = await database()
  const tx = db.transaction(['trash','thumbs','originalCleanup'], 'readwrite')
  const trash = tx.objectStore('trash')
  const expired = await trash.index('deletedAt').getAll(IDBKeyRange.upperBound(Date.now() - 7 * day))
  for (const item of expired) {
    if (item.kind === 'card') {
      await tx.objectStore('thumbs').delete(item.row.id)
      await tx.objectStore('originalCleanup').put(true, item.row.originalPath || item.row.id)
    }
    await trash.delete(item.key)
  }
  await tx.done
  await cleanOriginals(db, expired.filter(item => item.kind === 'card').map(({row}) => row.originalPath || row.id))
  return expired.length
}
export async function restoreItem(key) {
  const tx = (await database()).transaction(['postcards','categories','trash'],'readwrite')
  const trash = tx.objectStore('trash')
  const item = await trash.get(key)
  if (!item || Date.now() - item.deletedAt >= 7 * day) return false
  const cards = tx.objectStore('postcards')
  const categories = tx.objectStore('categories')
  const row = item.row
  if (item.kind === 'card') {
    const previous = row.categoryId || row.removedGroup
    if (previous) {
      if (await categories.get(previous)) {
        row.categoryId = previous
        delete row.removedGroup
      } else {
        row.removedGroup = previous
        row.categoryId = null
      }
    }
    await cards.add(row)
  } else {
    for (const member of await cards.getAll()) {
      if (member?.removedGroup === row.id && !member.categoryId) {
        delete member.removedGroup
        await cards.put({ ...member, categoryId: row.id })
      }
    }
    if (row.coverPostcardId && (await cards.get(row.coverPostcardId))?.categoryId !== row.id) row.coverPostcardId = null
    await categories.add(row)
  }
  await trash.delete(key)
  await tx.done
  return true
}
