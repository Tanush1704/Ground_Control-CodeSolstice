import { detectNotice, type Notice, type ObjectLabel } from './review'

export const assetPath = (file: string) => import.meta.env.BASE_URL + 'scanner/' + file

type Sample = {
  id: string
  label: string
  image?: string
  sign?: string
  filter?: string
  notice: Notice | null
  objects: ObjectLabel[]
}

export const samples: Sample[] = [
  { id: 'elevator', label: 'Clear elevator notice', image: 'elevator.jpg', notice: 'Out of service', objects: [] },
  { id: 'blur', label: 'Blurry elevator notice', image: 'elevator.jpg', filter: 'blur(9px)', notice: 'Out of service', objects: [] },
  { id: 'dark', label: 'Poorly lit elevator notice', image: 'elevator.jpg', filter: 'brightness(.24) contrast(.7)', notice: 'Out of service', objects: [] },
  { id: 'entrance', label: 'Entrance closure', sign: 'ENTRANCE CLOSED', notice: 'Entrance closed', objects: [] },
  { id: 'irrelevant', label: 'Irrelevant wayfinding sign', sign: 'ELEVATORS THIS WAY', notice: null, objects: [] },
  { id: 'chair', label: 'Chair in a passage', image: 'chair.jpg', notice: null, objects: ['chair', 'potted plant'] },
  { id: 'ambiguous', label: 'Ambiguous maintenance scene', image: 'ambiguous.jpg', notice: null, objects: ['chair', 'potted plant'] },
  { id: 'scheduled', label: 'Scheduled closure tomorrow', sign: 'ELEVATOR CLOSED TOMORROW', notice: null, objects: [] },
]

export function canvasImage(source: CanvasImageSource, width: number, height: number, filter = 'none') {
  if (!width || !height) throw new Error('The image has no readable frame.')
  const scale = Math.min(1, 1200 / Math.max(width, height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Image processing is unavailable in this browser.')
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.filter = filter
  context.drawImage(source, 0, 0, canvas.width, canvas.height)
  return canvas
}

export async function sampleImage(sample: Sample): Promise<HTMLCanvasElement> {
  if (sample.image) {
    const image = new Image()
    image.src = assetPath('samples/' + sample.image)
    await image.decode()
    return canvasImage(image, image.naturalWidth, image.naturalHeight, sample.filter)
  }
  const canvas = document.createElement('canvas')
  canvas.width = 900
  canvas.height = 550
  const context = canvas.getContext('2d')!
  context.fillStyle = '#344c48'
  context.fillRect(0, 0, 900, 550)
  context.fillStyle = '#ffffff'
  context.fillRect(65, 140, 770, 270)
  context.fillStyle = '#000000'
  context.font = 'bold 48px Arial'
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  context.fillText(sample.sign ?? '', 450, 275, 720)
  return canvas
}

export type ScanResult = {
  text: string | null
  objects: ObjectLabel[] | null
  ocrMs: number | null
  detectionMs: number | null
  elapsedMs: number
}

type Score<T extends string> = { matched: T[]; missed: T[]; extra: T[] } | null
function score<T extends string>(expected: T[], actual: T[] | null): Score<T> {
  if (actual === null) return null
  return {
    matched: expected.filter(label => actual.includes(label)),
    missed: expected.filter(label => !actual.includes(label)),
    extra: actual.filter(label => !expected.includes(label)),
  }
}

export function scoreSample(sample: Sample, result: ScanResult) {
  const notice = result.text === null ? null : detectNotice(result.text)
  return {
    sample, result, notice,
    notices: score(sample.notice ? [sample.notice] : [], result.text === null ? null : notice ? [notice] : []),
    objects: score(sample.objects, result.objects),
  }
}

export type SampleScore = ReturnType<typeof scoreSample>
