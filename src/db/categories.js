import { database } from './postcards'

function compareOrder(a, b) {
  return a.order - b.order || a.createdAt - b.createdAt || a.id.localeCompare(b.id)
}

export async function listCategories() {
  return (await (await database()).getAll('categories')).sort(compareOrder)
}

export async function writeCategory({ id, name, coverPostcardId, position }) {
  const db = await database()
  const tx = db.transaction(['categories', 'postcards'], 'readwrite')
  const store = tx.objectStore('categories')
  const rows = (await store.getAll()).sort(compareOrder)
  const current = rows.find(row => row.id === id)
  if (id && !current) throw Error('这个合集已被删除。')
  if (!name.trim()) throw Error('请输入合集名称。')
  if (coverPostcardId && (await tx.objectStore('postcards').get(coverPostcardId))?.categoryId !== id)
    throw Error('这张封面已经移出合集，请重新选择。')
  const remaining = rows.filter(row => row.id !== id)
  const category = {
    id: id || Array.from(crypto.getRandomValues(new Uint32Array(4)), n => n.toString(16).padStart(8, '0')).join(''),
    name: name.trim(), coverPostcardId, createdAt: current?.createdAt ?? Date.now()
  }
  remaining.splice(id ? Math.min(position, remaining.length) : remaining.length, 0, category)
  await Promise.all([...remaining.map((row, order) => store.put({ ...row, order })), tx.done])
}

export async function removeCategory(id) {
  const tx = (await database()).transaction(['categories', 'postcards','trash'], 'readwrite')
  const cards = tx.objectStore('postcards')
  const row = await tx.objectStore('categories').get(id)
  if (!row) return
  const members = await cards.index('categoryId').getAll(id)
  await Promise.all([
    tx.objectStore('trash').add({ key:'category/'+id, kind:'category', row, deletedAt:Date.now() }),
    ...members.map(card => cards.put({ ...card, removedGroup:id, categoryId: null, updatedAt: Date.now() })),
    tx.objectStore('categories').delete(id), tx.done
  ])
}


export async function moveCards(ids, categoryId) {
  const tx = (await database()).transaction(['categories', 'postcards'], 'readwrite')
  const cards = tx.objectStore('postcards')
  const categories = tx.objectStore('categories')
  if (categoryId && !(await categories.get(categoryId))) throw Error('目标合集已被删除。')
  const selected = await Promise.all(ids.map(id => cards.get(id)))
  if (selected.some(card => !card)) throw Error('有明信片已被删除，请刷新列表。')
  const origins = [...new Set(selected.map(card => card.categoryId).filter(id => id && id !== categoryId))]
  const covers = await Promise.all(origins.map(id => categories.get(id)))
  const selectedIds = new Set(ids)
  const now = Date.now()
  await Promise.all([
    ...selected.map(card => cards.put({ ...card, removedGroup:null, categoryId, updatedAt: now })),
    ...covers.filter(category => selectedIds.has(category?.coverPostcardId))
      .map(category => categories.put({ ...category, coverPostcardId: null })),
    tx.done
  ])
}

export function moveCard(id, categoryId) {
  return moveCards([id], categoryId)
}
