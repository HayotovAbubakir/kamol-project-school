function canvasToBlob(canvas, type, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Rasm yaratilmadi.'))), type, quality)
  })
}

/** Kamera kadri — o‘lcham va hajm qisqartirilmaydi. */
export async function videoFrameToFaceImage(video) {
  const canvas = document.createElement('canvas')
  canvas.width = video.videoWidth
  canvas.height = video.videoHeight
  canvas.getContext('2d').drawImage(video, 0, 0)
  return canvasToBlob(canvas, 'image/jpeg', 0.92)
}

/** Galereya fayli asl holatida (JPG, PNG, WebP, HEIC va boshqalar). */
export function fileToFaceImage(file) {
  if (!(file instanceof Blob) || file.size <= 0) return Promise.reject(new Error('Rasm yuborilmadi.'))
  return Promise.resolve(file)
}

export const videoFrameToFaceJpeg = videoFrameToFaceImage
export const fileToFaceJpeg = fileToFaceImage
