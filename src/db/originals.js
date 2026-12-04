import { isAndroid, nativeOriginals } from '#platform'

export function originalStorage(db) {
  if (isAndroid) return nativeOriginals
  return {
    save(path, blob) { return db.put('blobs', blob, path) },
    read(path) { return db.get('blobs', path) },
    delete(path) { return db.delete('blobs', path) }
  }
}
