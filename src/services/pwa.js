import { ref } from 'vue'

export const waitingWorker = ref(null)
export const offlineReady = ref(false)
let reloadRequested = false
export const applyingUpdate = ref(false)

export async function registerWorker() {
  if (!import.meta.env.PROD || !isSecureContext || !['http:', 'https:'].includes(location.protocol) || !navigator.serviceWorker) return
  const workers = navigator.serviceWorker
  workers.addEventListener('controllerchange', () => {
    offlineReady.value = !!workers.controller
    if (reloadRequested) location.reload()
  })
  try {
    const registration = await workers.register('./sw.js', { updateViaCache: 'none' })
    offlineReady.value = !!workers.controller
    const observe = () => {
      if (registration.waiting && workers.controller) waitingWorker.value = registration.waiting
    }
    const observeInstalling = () => registration.installing?.addEventListener('statechange', observe)
    registration.addEventListener('updatefound', observeInstalling)
    observeInstalling()
    observe()
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && navigator.onLine) registration.update().catch(() => {})
    })
  } catch (e) { console.warn('离线缓存注册失败', e) }
}

export function applyUpdate() {
  if (!waitingWorker.value || applyingUpdate.value) return
  applyingUpdate.value = true
  reloadRequested = true
  waitingWorker.value.postMessage('SKIP_WAITING')
}
