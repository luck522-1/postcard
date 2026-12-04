export const isAndroid = false
export const nativeOriginals = null
export function initializeAndroid() {}
export async function deviceInfo() { return {version:__APP_VERSION__} }
export const backupUri = null
export function shareFiles() { throw Error('仅安卓端支持原生分享。') }

export async function sharePostcard(title, blob) {
  const extension = blob.type === 'image/webp' ? 'webp' : 'png'
  const file = new File([blob], 'postcard.' + extension, { type: blob.type })
  if (navigator.canShare?.({ files: [file] })) await navigator.share({ title, files: [file] })
  else {
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = file.name
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
}
