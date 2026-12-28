import { ObjectDetector } from '@mediapipe/tasks-vision'
import { createWorker, OEM, PSM, type Worker } from 'tesseract.js'
import tesseractWorker from 'tesseract.js/dist/worker.min.js?url'
import tesseractCore from 'tesseract.js-core/tesseract-core-lstm.wasm.js?url'
import visionLoader from '../../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_nosimd_internal.js?url'
import visionWasm from '../../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_nosimd_internal.wasm?url'
import { objectLabels, objectThreshold, type ObjectLabel } from './review'
import { assetPath, type ScanResult } from './samples'

async function loadOcr(): Promise<Worker> {
  const worker = await new Promise<Worker>((resolve, reject) => {
    void createWorker('eng', OEM.LSTM_ONLY, {
      langPath: assetPath(''),
      workerPath: tesseractWorker,
      corePath: tesseractCore,
      workerBlobURL: false,
      cacheMethod: 'none',
      errorHandler: reject,
    }).then(resolve, reject)
  })
  try {
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT })
    return worker
  } catch (error) {
    await worker.terminate()
    throw error
  }
}

function loadDetector() {
  return ObjectDetector.createFromOptions({ wasmLoaderPath: visionLoader, wasmBinaryPath: visionWasm }, {
    baseOptions: { modelAssetPath: assetPath('efficientdet-lite0-int8.tflite'), delegate: 'CPU' },
    runningMode: 'IMAGE',
    scoreThreshold: objectThreshold,
    maxResults: 8,
    categoryAllowlist: [...objectLabels],
  })
}

export function createScanner() {
  let ocr: Promise<Worker> | undefined
  let detector: Promise<ObjectDetector> | undefined
  let closed = false

  async function scan(image: HTMLCanvasElement): Promise<ScanResult> {
    const started = performance.now()
    if (closed) throw new Error('Scanner closed')
    ocr ??= loadOcr()
    detector ??= loadDetector()
    const [ocrResult, objectResult] = await Promise.allSettled([
      ocr.then(async worker => {
        if (closed) return null
        const timer = performance.now()
        const result = await worker.recognize(image)
        return { text: result.data.text.trim(), ms: Math.round(performance.now() - timer) }
      }),
      detector.then(model => {
        if (closed) return null
        const timer = performance.now()
        const found = model.detect(image).detections.flatMap(item => item.categories.map(category => category.categoryName))
        const labels = objectLabels.filter(label => found.includes(label)) as ObjectLabel[]
        return { labels, ms: Math.round(performance.now() - timer) }
      }),
    ])
    const text = ocrResult.status === 'fulfilled' ? ocrResult.value : null
    const objects = objectResult.status === 'fulfilled' ? objectResult.value : null
    if (ocrResult.status === 'rejected') {
      void ocr.then(worker => worker.terminate()).catch(() => {})
      ocr = undefined
    }
    if (objectResult.status === 'rejected') {
      void detector.then(model => model.close()).catch(() => {})
      detector = undefined
    }
    return {
      text: text?.text ?? null,
      objects: objects?.labels ?? null,
      ocrMs: text?.ms ?? null,
      detectionMs: objects?.ms ?? null,
      elapsedMs: Math.round(performance.now() - started),
    }
  }

  function close() {
    closed = true
    void ocr?.then(worker => worker.terminate()).catch(() => {})
    void detector?.then(model => model.close()).catch(() => {})
  }
  return { scan, close }
}
