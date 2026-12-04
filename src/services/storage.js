import { ref } from 'vue'

const attemptedKey = 'postcards-persistence-requested'
export const persistence = ref('checking')
let request

export async function checkPersistence() {
  if (!navigator.storage?.persisted) return persistence.value = 'unsupported'
  try {
    persistence.value = await navigator.storage.persisted() ? 'granted' : 'ungranted'
  } catch { persistence.value = 'unavailable' }
}

export function requestPersistence(once = false) {
  if (request) return request
  if (!navigator.storage?.persist) {
    persistence.value = 'unsupported'
    return Promise.resolve()
  }
  request = (async () => {
    try {
      if (await navigator.storage.persisted()) {
        persistence.value = 'granted'
        return
      }
      if (once && localStorage.getItem(attemptedKey)) return
      persistence.value = await navigator.storage.persist() ? 'granted' : 'ungranted'
      localStorage.setItem(attemptedKey, '1')
    } catch { persistence.value = 'unavailable' }
  })().finally(() => { request = undefined })
  return request
}
