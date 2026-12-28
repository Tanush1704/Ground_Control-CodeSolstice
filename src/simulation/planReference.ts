import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import type { ReferencePlan } from './building'

export type PlanPoint = { x: number; z: number }
type Footprint = { width: number; depth: number }

export function referenceScale(plan: ReferencePlan, footprint: Footprint) {
  return plan.metres_per_pixel ?? Math.min(footprint.width / plan.pixel_width, footprint.depth / plan.pixel_height)
}

export function calibratedScale(current: number, first: PlanPoint, second: PlanPoint, distance: number) {
  const run = Math.hypot(second.x - first.x, second.z - first.z)
  if (!Number.isFinite(distance) || distance <= 0 || run < .01) throw new Error('Mark two distinct points and enter a positive distance.')
  const scale = current * distance / run
  if (!Number.isFinite(scale) || scale > 10) throw new Error('The reference scale is outside the supported range.')
  return scale
}

export async function readReference(file: File, pageNumber: number): Promise<ReferencePlan> {
  if (file.size > 25_000_000) throw new Error('Choose a floor-plan file under 25 MB.')
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('2d', { alpha: false })
  if (!context) throw new Error('This browser could not create a floor-plan preview.')
  let source = file.name
  if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
    const pdfjs = await import('pdfjs-dist')
    pdfjs.GlobalWorkerOptions.workerSrc = workerUrl
    const job = pdfjs.getDocument({ data: await file.arrayBuffer(), isEvalSupported: false, useSystemFonts: true })
    try {
      const pdf = await job.promise
      if (!Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > pdf.numPages) {
        throw new Error('Choose a PDF page between 1 and ' + pdf.numPages + '.')
      }
      const page = await pdf.getPage(pageNumber)
      const original = page.getViewport({ scale: 1 })
      const viewport = page.getViewport({ scale: 1600 / Math.max(original.width, original.height) })
      canvas.width = Math.ceil(viewport.width)
      canvas.height = Math.ceil(viewport.height)
      await page.render({ canvas, viewport }).promise
      source += ' · page ' + pageNumber
    } finally { await job.destroy() }
  } else {
    if (!['image/png', 'image/jpeg'].includes(file.type) && !/\.(png|jpe?g)$/i.test(file.name)) {
      throw new Error('Choose a PNG, JPG or PDF floor plan.')
    }
    const bitmap = await createImageBitmap(file)
    try {
      const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height))
      canvas.width = Math.max(1, Math.round(bitmap.width * scale))
      canvas.height = Math.max(1, Math.round(bitmap.height * scale))
      context.fillStyle = '#ffffff'
      context.fillRect(0, 0, canvas.width, canvas.height)
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    } finally { bitmap.close() }
  }
  return { image: canvas.toDataURL('image/jpeg', .88), pixel_width: canvas.width, pixel_height: canvas.height,
    source: source.slice(0, 100), metres_per_pixel: null }
}
