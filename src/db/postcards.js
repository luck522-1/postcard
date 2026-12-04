import { openDB } from 'idb'
import { originalStorage } from './originals'

let connection
export function database() {
  if (!connection) {
    connection = openDB('postcard-gallery', 3, {
      upgrade(db, oldVersion) {
        if (oldVersion < 3) {
          db.createObjectStore('gift')
          db.createObjectStore('trash', { keyPath: 'key' }).createIndex('deletedAt', 'deletedAt')
        }
        if (oldVersion < 2) db.createObjectStore('originalCleanup')
        if (oldVersion !== 0) return
        db.createObjectStore('categories', { keyPath: 'id' })
        const cards = db.createObjectStore('postcards', { keyPath: 'id' })
        cards.createIndex('categoryId', 'categoryId')
        cards.createIndex('createdAt', 'createdAt')
        db.createObjectStore('thumbs')
        db.createObjectStore('blobs')
      },
      terminated() { connection = undefined }
    }).catch(error => { connection = undefined; throw error })
  }
  return connection
}


export async function cleanOriginals(db, paths) {
  const storage = originalStorage(db)
  for (const path of paths) {
    try {
      await storage.delete(path)
      await db.delete('originalCleanup', path)
    } catch (error) { console.warn('原图清理待重试', error) }
  }
}

export async function retryOriginalCleanup() {
  const db = await database()
  await cleanOriginals(db, await db.getAllKeys('originalCleanup'))
}

// A path stays in the cleanup journal until its metadata transaction commits.
export async function withOriginals(db, entries, commit) {
  const storage = originalStorage(db)
  const staged = []
  let kept = []
  try {
    for (const { card, thumb, original } of entries) {
      const path = 'originals/' + crypto.randomUUID() + '.bin'
      await db.add('originalCleanup', true, path)
      staged.push({ card: { ...card, originalPath: path }, thumb })
      await storage.save(path, original)
    }
    const committed = await commit(staged)
    kept = committed.kept
    return committed.result
  } finally {
    const retained = new Set(kept)
    await cleanOriginals(db, staged.map(({ card }) => card.originalPath).filter(path => !retained.has(path)))
  }
}

export async function saveCard(card, thumb, original) {
  const db = await database()
  await withOriginals(db, [{ card, thumb, original }], async ([entry]) => {
    const tx = db.transaction(['categories', 'postcards', 'thumbs', 'originalCleanup','gift'], 'readwrite')
    if (card.categoryId && !(await tx.objectStore('categories').get(card.categoryId))) throw Error('目标合集已被删除。')
    const prefs = tx.objectStore('gift')
    const state = await prefs.get('state')
    if (state) await prefs.put({ ...state, additions: state.additions + 1 }, 'state')
    await Promise.all([
      tx.objectStore('postcards').add(entry.card),
      tx.objectStore('thumbs').add(thumb, card.id),
      tx.objectStore('originalCleanup').delete(entry.card.originalPath),
      tx.done
    ])
    return { kept: [entry.card.originalPath] }
  })
}

export async function listCards() {
  const db = await database()
  return (await db.getAllFromIndex('postcards', 'createdAt')).reverse()
}

export async function getThumbnail(id) {
  return (await database()).get('thumbs', id)
}

export async function getOriginal(id, signal) {
  const db = await database()
  const card = await db.get('postcards', id)
  if (!card) return undefined
  signal?.throwIfAborted()
  const blob = await originalStorage(db).read(card.originalPath || id, signal)
  return blob && blob.type !== card.mimeType ? blob.slice(0, blob.size, card.mimeType) : blob
}

export async function updateCard(id, fields) {
  const tx = (await database()).transaction('postcards', 'readwrite')
  const current = await tx.store.get(id)
  if (!current) throw Error('找不到这张明信片。')
  await Promise.all([tx.store.put({ ...current, ...fields, updatedAt: Date.now() }), tx.done])
}


export async function addCardTags(ids, tags) {
  const tx = (await database()).transaction('postcards', 'readwrite')
  const selected = await Promise.all(ids.map(id => tx.store.get(id)))
  if (selected.some(card => !card)) throw Error('有明信片已被删除，请刷新列表。')
  await Promise.all([
    ...selected.map(card => tx.store.put({
      ...card, tags: [...new Set([...(card.tags || []), ...tags])], updatedAt: Date.now()
    })),
    tx.done
  ])
}

export async function deleteCards(ids) {
  const db = await database()
  const tx = db.transaction(['categories', 'postcards', 'trash'], 'readwrite')
  const categories = tx.objectStore('categories')
  const cards = tx.objectStore('postcards')
  const selectedIds = new Set(ids)
  const [allCategories, selected] = await Promise.all([
    categories.getAll(), Promise.all(ids.map(id => cards.get(id)))
  ])
  const deletedAt = Date.now()
  await Promise.all([
    ...selected.filter(Boolean).map(row => tx.objectStore('trash').add({key:'card/'+row.id, kind:'card', row, deletedAt})),
    ...ids.map(id => cards.delete(id)),
    ...allCategories.filter(category => selectedIds.has(category.coverPostcardId))
      .map(category => categories.put({ ...category, coverPostcardId: null })),
    tx.done
  ])
}

export function deleteCard(id) {
  return deleteCards([id])
}
