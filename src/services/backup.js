import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { listCategories } from '../db/categories.js'
import { getOriginal, getThumbnail, listCards } from '../db/postcards.js'
import { mergeBackup } from '../db/backups.js'

export const packLimit = 128 * 1024 ** 2
const maxEntryBytes = 1024 ** 3
const maxCards = 1000
const manifestPath = 'postcards.json'
const idIsValid = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(value)
const text = value => typeof value === 'string'
const positive = value => Number.isSafeInteger(value) && value > 0
const path = (kind, id) => kind + '/' + id

function makeManifest(category, cards) {
  const portable = cards.map(({ originalPath, removedGroup, ...card }) => card)
  return strToU8(JSON.stringify({ format: 'postcard-gallery', version: 1, category, cards: portable }))
}

async function makePack(category, records, part, prefix) {
  const entries = { [manifestPath]: makeManifest(category, records.map(record => record.card)) }
  for (const { card, thumb, original } of records) {
    entries[path('thumbs', card.id)] = new Uint8Array(await thumb.arrayBuffer())
    entries[path('originals', card.id)] = new Uint8Array(await original.arrayBuffer())
  }
  const name = (category?.name || '未分类').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(0, 65)
  const categoryKey = category?.id || 'unfiled'
  return { blob: new Blob([zipSync(entries, { level: 0 })], { type: 'application/zip' }),
    name: prefix + '-' + name + '-' + categoryKey + '-' + part + '.zip' }
}

export async function* exportBackups() {
  const [categories, cards] = await Promise.all([listCategories(), listCards()])
  const groups = new Map([...categories.map(category => [category.id, []]), [null, []]])
  for (const card of cards) {
    const categoryId = groups.has(card.categoryId) ? card.categoryId : null
    groups.get(categoryId).push({ ...card, categoryId })
  }
  const prefix = 'postcards-' + new Date().toISOString().slice(0, 10)
  for (const category of [...categories, null]) {
    let records = []
    let size = makeManifest(category, []).byteLength + 256
    let part = 1
    for (const card of groups.get(category?.id ?? null)) {
      const [thumb, original] = await Promise.all([getThumbnail(card.id), getOriginal(card.id)])
      if (!thumb || !original || original.size !== card.size) throw Error('无法读取「' + card.title + '」的原图或缩略图。')
      if (original.size + thumb.size > maxEntryBytes) throw Error('「' + card.title + '」超过单张 1 GiB 导出上限。')
      const extra = strToU8(JSON.stringify(card)).byteLength + thumb.size + original.size + 1024
      if (records.length && (size + extra > packLimit || records.length === maxCards)) {
        yield await makePack(category, records, part++, prefix)
        records = []
        size = makeManifest(category, []).byteLength + 256
      }
      records.push({ card, thumb, original })
      size += extra
    }
    if (records.length || category) yield await makePack(category, records, part, prefix)
  }
}

function validateCategory(category) {
  return category === null || (category && idIsValid(category.id) && text(category.name) && category.name.trim()
    && Number.isFinite(category.order) && Number.isFinite(category.createdAt)
    && (category.coverPostcardId === null || idIsValid(category.coverPostcardId)))
}

function validateCard(card, category) {
  return card && idIsValid(card.id) && card.categoryId === (category?.id ?? null)
    && [card.title, card.note, card.place, card.fileName, card.mimeType].every(text)
    && Array.isArray(card.tags) && card.tags.every(text)
    && (card.lonLat === null || (Array.isArray(card.lonLat) && card.lonLat.length === 2 && card.lonLat.every(Number.isFinite)))
    && [card.width, card.height, card.size].every(positive)
    && /^#[0-9a-f]{6}$/i.test(card.dominantColor) && typeof card.favorite === 'boolean'
    && [card.createdAt, card.updatedAt].every(Number.isFinite)
}

export async function importBackup(file) {
  if (file.size > maxEntryBytes + packLimit) throw Error('备份包超过可读取的大小。')
  let files
  let manifest
  try {
    let total = 0
    files = unzipSync(new Uint8Array(await file.arrayBuffer()), { filter(entry) {
      // Backups produced by the app use uncompressed ZIP entries.
      if (entry.compression !== 0 || entry.size !== entry.originalSize) throw Error()
      total += entry.originalSize
      if (total > maxEntryBytes + packLimit) throw Error()
      return entry.name === manifestPath || /^(thumbs|originals)\/[a-zA-Z0-9_-]{1,128}$/.test(entry.name)
    } })
    manifest = JSON.parse(strFromU8(files[manifestPath]))
  } catch { throw Error('无法读取此 ZIP，请选择本应用导出的备份。') }
  const { category, cards } = manifest || {}
  if (manifest?.format !== 'postcard-gallery' || manifest.version !== 1 || !validateCategory(category)
    || !Array.isArray(cards) || cards.length > maxCards || !cards.every(card => validateCard(card, category))
    || cards.length !== new Set(cards.map(card => card.id)).size) {
    throw Error('备份格式或明信片资料无效。')
  }
  const entries = cards.map(card => {
    const thumb = files[path('thumbs', card.id)]
    const original = files[path('originals', card.id)]
    if (!thumb?.length || original?.length !== card.size) throw Error('备份中的图片缺失或大小不符。')
    return { card, thumb: new Blob([thumb], { type: 'image/webp' }), original: new Blob([original], { type: card.mimeType }) }
  })
  return mergeBackup(category, entries)
}
