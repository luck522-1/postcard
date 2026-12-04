function encodeThumbnail(canvas) {
  return new Promise((resolve, reject) => canvas.toBlob(blob => {
    if (blob?.type === 'image/webp') resolve(blob)
    else reject(new Error('当前浏览器无法生成 WebP 缩略图'))
  }, 'image/webp', .8))
}

export async function prepareImage(file) {
  // The image element decodes the displayed orientation, including JPEG EXIF.
  const image = new Image()
  const url = URL.createObjectURL(file)
  try {
    await new Promise((resolve, reject) => {
      image.onload = resolve
      image.onerror = () => reject(new Error('浏览器无法读取这张图片'))
      image.src = url
    })
    const width = image.naturalWidth
    const height = image.naturalHeight
    if (!width || !height) throw new Error('无法读取图片尺寸')
    const factor = Math.min(1, 480 / Math.max(width, height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(width * factor))
    canvas.height = Math.max(1, Math.round(height * factor))
    const context = canvas.getContext('2d')
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    const thumb = await encodeThumbnail(canvas)
    const sample = document.createElement('canvas')
    sample.width = sample.height = 1
    const color = sample.getContext('2d')
    color.drawImage(canvas, 0, 0, 1, 1)
    const rgb = color.getImageData(0, 0, 1, 1).data.slice(0, 3)
    const dominantColor = '#' + Array.from(rgb, channel => channel.toString(16).padStart(2, '0')).join('')
    return { width, height, thumb, dominantColor }
  } finally {
    image.removeAttribute('src')
    URL.revokeObjectURL(url)
  }
}
