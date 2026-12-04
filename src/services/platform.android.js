import { Capacitor, registerPlugin } from '@capacitor/core'
import { Directory, Filesystem } from '@capacitor/filesystem'
import { Share } from '@capacitor/share'
import { App } from '@capacitor/app'

export const isAndroid = Capacitor.getPlatform() === 'android'
const chunkBytes = 512 * 1024

function base64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result.split(',')[1])
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

async function writeBinary(path, blob, directory) {
  const options = { path, directory }
  await Filesystem.writeFile({
    ...options, data: await base64(blob.slice(0, chunkBytes)), recursive: true
  })
  for (let offset = chunkBytes; offset < blob.size; offset += chunkBytes) {
    await Filesystem.appendFile({ ...options, data: await base64(blob.slice(offset, offset + chunkBytes)) })
  }
}

export const nativeOriginals = {
  save(path, blob) { return writeBinary(path, blob, Directory.Data) },
  async read(path, signal) {
    const { uri } = await Filesystem.getUri({ path, directory: Directory.Data })
    const response = await fetch(Capacitor.convertFileSrc(uri), { signal })
    if (!response.ok) throw Error('无法读取本地原图。')
    return response.blob()
  },
  async delete(path) {
    try { await Filesystem.deleteFile({ path, directory: Directory.Data }) }
    catch (error) {
      if (error.code !== 'OS-PLUG-FILE-0008') throw error
    }
  }
}

const giftInfo = registerPlugin('GiftInfo')
export function deviceInfo() { return giftInfo.read() }

export async function backupUri(name, blob) {
  const path = 'postcard-backups/' + crypto.randomUUID() + '-' + name
  await writeBinary(path, blob, Directory.Cache)
  const { uri } = await Filesystem.getUri({ path, directory: Directory.Cache })
  return uri
}

export async function shareFiles(files) {
  return Share.share({title:'备份回忆',files,dialogTitle:'把回忆存到哪里？'})
}

export async function sharePostcard(title, blob) {
  const extension = blob.type === 'image/webp' ? 'webp' : 'png'
  const uri = await backupUri('postcard.' + extension, blob)
  await Share.share({ title, files: [uri], dialogTitle: '分享明信片预览' })
}

export function initializeAndroid(router) {
  if (!isAndroid) return
  void App.addListener('backButton', async () => {
    const dialog = [...document.querySelectorAll('dialog[open]')].at(-1)
    if (dialog) {
      // Reuse the dialog's existing cancel handlers and busy-state guards.
      if (dialog.dispatchEvent(new Event('cancel', { cancelable: true }))) dialog.close()
      return
    }
    const route = router.currentRoute.value
    if (route.query.card) {
      await router.replace({ query: { ...route.query, card: undefined } })
    } else if (['/about','/trash','/letter'].includes(route.path)) {
      await router.replace('/settings')
    } else if (route.path !== '/' && route.path !== '/welcome') {
      await router.replace('/')
    } else {
      await App.exitApp()
    }
  })
}

