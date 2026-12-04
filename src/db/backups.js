import { database, withOriginals } from './postcards'

export async function mergeBackup(category, entries) {
  const db = await database()
  const initial = await Promise.all(entries.map(({ card }) => db.getKey('postcards', card.id)))
  const fresh = entries.filter((_, index) => initial[index] === undefined)

  return withOriginals(db, fresh, async prepared => {
    const tx = db.transaction(['categories', 'postcards', 'thumbs', 'originalCleanup','trash'], 'readwrite')
    const categories = tx.objectStore('categories')
    const cards = tx.objectStore('postcards')
    const current = category && await categories.get(category.id)
    const existing = await Promise.all(entries.map(({ card }) => cards.get(card.id)))
    const existingById = new Map(existing.filter(Boolean).map(card => [card.id, card]))
    const deleted = new Set(await tx.objectStore('trash').getAllKeys())
    const added = prepared.filter(({ card }) => !existingById.has(card.id) && !deleted.has('card/'+card.id))
    if (category && deleted.has('category/'+category.id)) {
      for (const entry of added) entry.card.categoryId = null
      category = null
    }
    const writes = added.flatMap(({ card, thumb }) => [
      cards.add(card), tx.objectStore('thumbs').add(thumb, card.id),
      tx.objectStore('originalCleanup').delete(card.originalPath)
    ])
    if (category) {
      const coverId = category.coverPostcardId
      const cover = existingById.get(coverId) || added.find(({ card }) => card.id === coverId)?.card
      const restoredCover = cover?.categoryId === category.id ? coverId : null
      if (!current) {
        writes.push(categories.add({ ...category, coverPostcardId: restoredCover }))
      } else if (!current.coverPostcardId && restoredCover) {
        writes.push(categories.put({ ...current, coverPostcardId: restoredCover }))
      }
    }
    await Promise.all([...writes, tx.done])
    return {
      kept: added.map(({ card }) => card.originalPath),
      result: { added: added.length, skipped: entries.length - added.length }
    }
  })
}
