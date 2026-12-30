import { SharedReportWriteDisabled } from '../simulation/api'
import { Camera, ScanLine, Upload, Volume2, X } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { detectNotice, reviewedEvidence, scannerLandmarks } from '../scanner/review'
import { canvasImage, sampleImage, samples, scoreSample, type SampleScore, type ScanResult } from '../scanner/samples'
import { scannerReport } from '../simulation/community'
import { useCommunitySubmission } from '../simulation/useCommunitySubmission'
import type { createScanner } from '../scanner/engine'
import { landmarkLabel } from '../simulation/checkpoints'
import type { ScanDisruption, ScanInput } from '../simulation/evidence'
import { featureById, isMall } from '../simulation/mall'
import { useSimulator } from '../simulation/store'
import { ScannerEvaluation } from './ScannerEvaluation'

type Scan = { result: ScanResult; preview: string; input: ScanInput; label: string; sampleId?: string }

export default function AccessibilityScanner({ demo, close, personal = false }: { personal?: boolean; demo: boolean; close: () => void }) {
  const { routingBusy, eastRoute, evidenceBusy } = useSimulator(useShallow(state => ({
    routingBusy: state.loading || state.recoveryBusy,
    evidenceBusy: state.evidenceBusy,
    eastRoute: state.routes?.accessible?.evidence?.features.east_lift === 'verified' &&
      state.routes.accessible.legs.some(leg => leg.elevator === 'east_lift'),
  })))
  const [sample, setSample] = useState(samples[0].id)
  const [scan, setScan] = useState<Scan | null>(null)
  const [transcript, setTranscript] = useState('')
  const [landmark, setLandmark] = useState('')
  const [feature, setFeature] = useState('')
  const [kind, setKind] = useState<ScanDisruption | ''>('')
  const [minutes, setMinutes] = useState(15)
  const [confirmed, setConfirmed] = useState(false)
  const [camera, setCamera] = useState<'off' | 'starting' | 'live'>('off')
  const [frameReady, setFrameReady] = useState(false)
  const [work, setWork] = useState('')
  const [message, setMessage] = useState('')
  const [reporting, setReporting] = useState(false)
  const [demoReported, setDemoReported] = useState(false)
  const [results, setResults] = useState<SampleScore[]>([])
  const heading = useRef<HTMLHeadingElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  const stream = useRef<MediaStream | null>(null)
  const engine = useRef<ReturnType<typeof createScanner> | null>(null)
  const alive = useRef(false)
  const request = useRef(0)
  const communitySubmission = useCommunitySubmission()

  useEffect(() => {
    alive.current = true
    heading.current?.focus({ preventScroll: true })
    heading.current?.scrollIntoView({ block: 'start' })
    return () => {
      alive.current = false
      request.current++
      stream.current?.getTracks().forEach(track => track.stop())
      stream.current = null
      engine.current?.close()
      engine.current = null
    }
  }, [])

  useEffect(() => {
    if (camera === 'live' && video.current) video.current.srcObject = stream.current
  }, [camera])

  function stopCamera() {
    request.current++
    stream.current?.getTracks().forEach(track => track.stop())
    stream.current = null
    setFrameReady(false)
    setCamera('off')
  }

  async function startCamera() {
    if (!navigator.mediaDevices?.getUserMedia) {
      setMessage('Camera access is unavailable. Use HTTPS or localhost, or upload a photo instead.')
      return
    }
    const attempt = ++request.current
    setCamera('starting')
    setMessage('')
    try {
      const incoming = await navigator.mediaDevices.getUserMedia({ audio: false, video: {
        facingMode: { ideal: 'environment' }, width: { ideal: 1280 },
      } })
      if (attempt !== request.current) {
        incoming.getTracks().forEach(track => track.stop())
        return
      }
      stream.current = incoming
      incoming.getVideoTracks().forEach(track => track.addEventListener('ended', () => {
        if (stream.current === incoming) {
          stopCamera()
          setMessage('The camera stopped. You can upload a photo instead.')
        }
      }, { once: true }))
      setCamera('live')
    } catch (error) {
      if (attempt !== request.current) return
      setCamera('off')
      setMessage(error instanceof DOMException && error.name === 'NotAllowedError'
        ? 'Camera permission was denied. You can upload a photo instead.'
        : 'A camera could not be opened. You can upload a photo instead.')
    }
  }

  async function models() {
    if (!engine.current) {
      const { createScanner } = await import('../scanner/engine')
      if (!alive.current) throw new Error('Scanner closed')
      engine.current = createScanner()
    }
    return engine.current
  }

  function clearReview() {
    communitySubmission.clear()
    setScan(null)
    setTranscript('')
    setKind('')
    setLandmark('')
    setFeature('')
    setConfirmed(false)
  }

  async function runScan(frame: () => HTMLCanvasElement | Promise<HTMLCanvasElement>, input: ScanInput, label: string, sampleId?: string) {
    stopCamera()
    clearReview()
    setWork('Opening the on-device scanner…')
    setMessage('')
    try {
      const image = await frame()
      const model = await models()
      if (!alive.current) return
      setWork('Reading text and checking for objects…')
      const result = await model.scan(image)
      if (!alive.current) return
      setScan({ result, preview: image.toDataURL('image/jpeg', .85), input, label, sampleId })
      setTranscript(result.text ?? '')
    } catch {
      if (alive.current) setMessage('The image could not be read. Try another JPEG, PNG, WebP, or sample image.')
    } finally {
      if (alive.current) setWork('')
    }
  }

  function capture() {
    const player = video.current
    if (!player?.videoWidth) return
    try {
      const frame = canvasImage(player, player.videoWidth, player.videoHeight)
      void runScan(() => frame, 'camera', 'Camera capture')
    } catch {
      setMessage('The camera frame was unavailable. Try capture again or upload a photo.')
    }
  }

  function upload(file?: File) {
    if (!file) return
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 20 * 1024 * 1024) {
      setMessage('Choose a JPEG, PNG or WebP image up to 20 MB.')
      return
    }
    void runScan(async () => {
      const image = await createImageBitmap(file)
      try { return canvasImage(image, image.width, image.height) } finally { image.close() }
    }, 'upload', 'Uploaded photo')
  }

  function runSample(id: string) {
    const selected = samples.find(item => item.id === id)
    if (!selected) return
    setSample(id)
    void runScan(() => sampleImage(selected), 'sample', 'Sample · ' + selected.label, id)
  }

  async function evaluate() {
    stopCamera()
    setMessage('')
    setWork('Opening local models…')
    setResults([])
    try {
      const model = await models()
      const rows = []
      for (const item of samples) {
        if (!alive.current) return
        setWork('Scanning sample ' + (rows.length + 1) + ' of ' + samples.length + '…')
        const result = await model.scan(await sampleImage(item))
        rows.push(scoreSample(item, result))
      }
      if (alive.current) setResults(rows)
    } catch {
      if (alive.current) setMessage('The sample evaluation could not finish. Try it again.')
    } finally {
      if (alive.current) setWork('')
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!scan || !kind || routingBusy || evidenceBusy || reporting) return
    const state = useSimulator.getState()
    const now = new Date().toISOString()
    const input = personal && state.evidence ? { ...state.evidence, as_of: now } : state.evidence
    const evidence = reviewedEvidence(input, { landmark, feature, kind, input: scan.input, minutes, confirmed }, now)
    if (!evidence) {
      setMessage('Check the landmark, disruption, and confirmation. The simulation holds up to 200 reports.')
      return
    }
    stopCamera()
    setReporting(true)
    const saved = await state.setEvidence(evidence, 'Visitor-confirmed disruption at ' + featureById[feature].label + '.')
    if (!alive.current) return
    setReporting(false)
    if (!saved) {
      setMessage('The report could not be saved. Review the simulation evidence and try again.')
      return
    }
    useSimulator.getState().selectEvidence(feature)
    setMessage('Report added to simulated evidence. Routing reassesses relevant changes from the visitor’s current progress.')
    if (demo && scan.sampleId === 'elevator' && feature === 'west_lift') setDemoReported(true)
    clearReview()
  }

  async function submitCommunity() {
    if (demo || !scan || !kind || !confirmed || !scannerLandmarks[landmark]?.includes(feature) || reporting) return
    stopCamera()
    setReporting(true)
    try {
      const result = await communitySubmission.save(scannerReport(landmark, feature, kind, scan.input, minutes))
      if (!alive.current) return
      setMessage(result.duplicate ? 'Community report is already saved.' : useSimulator.getState().useSavedReports
        ? 'Community report saved. Navigation will check for relevant changes.'
        : 'Community report saved. Enable community reports to use it in navigation.')
      clearReview()
    } catch (issue) {
      if (alive.current) setMessage(issue instanceof SharedReportWriteDisabled ? issue.message : 'Could not save the community report. Try again.')
    } finally {
      if (alive.current) setReporting(false)
    }
  }

  const notice = detectNotice(transcript)
  const working = Boolean(work) || reporting
  const speak = 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window
  function speakSummary() {
    const text = [notice ? 'Possible notice: ' + notice : 'No clear disruption notice.',
      scan?.result.objects?.length ? 'Possible objects: ' + scan.result.objects.join(', ') : '',
      'Confirm the landmark and whether the disruption is current before reporting.'].filter(Boolean).join('. ')
    window.speechSynthesis.cancel()
    const utterance = new SpeechSynthesisUtterance(text)
    utterance.lang = 'en'
    window.speechSynthesis.speak(utterance)
  }

  return <section id="accessibility-scanner" className="panel scanner-panel" aria-labelledby="scanner-title">
    <div className="resilience-heading">
      <div className="panel-heading"><span className="section-icon"><ScanLine size={19} /></span>
        <h2 ref={heading} id="scanner-title" tabIndex={-1}>{demo ? 'See it. Report it. Reroute.' : 'Accessibility scanner'}</h2></div>
      <button className="resilience-button" aria-label="Close scanner" onClick={close}><X size={17} /></button>
    </div>
    <p className="scanner-intro">Read a notice or inspect a possible obstruction. The photo and extracted text stay on this device. Review what the scanner finds before sharing an observation.</p>
    {demo && <div className="scanner-demo">
      <p>{!demoReported ? 'Scan the West elevator sample. Review the detected text, then confirm the outage at the ground-floor West elevator lobby.'
        : eastRoute ? 'The confirmed West elevator disruption changed the route. The East elevator has a separate current simulated inspection.'
        : 'The report was saved. Check which alternative the simulator can verify.'}</p>
      <button className="checkpoint-primary" disabled={working || routingBusy || evidenceBusy}
        onClick={() => runSample(demoReported ? 'ambiguous' : 'elevator')}>
        {demoReported ? 'Scan ambiguous sample' : 'Scan West elevator sample'}
      </button>
    </div>}
    <div className="scanner-actions">
      {camera === 'off' ? <button className="resilience-button" disabled={working} onClick={() => void startCamera()}><Camera size={17} /> Start camera</button>
        : <button className="resilience-button" onClick={stopCamera}>{camera === 'starting' ? 'Cancel camera request' : 'Stop camera'}</button>}
      {camera === 'live' && <button className="checkpoint-primary" disabled={!frameReady || working} onClick={capture}>Capture and scan</button>}
      <label className="scanner-upload"><Upload size={17} /> <span>Upload photo</span>
        <input aria-label="Upload photo" type="file" accept="image/jpeg,image/png,image/webp" disabled={working}
          onChange={event => { upload(event.currentTarget.files?.[0]); event.currentTarget.value = '' }} />
      </label>
      {!personal && <><label className="scanner-sample">Sample image<select aria-label="Sample image" value={sample} onChange={event => setSample(event.target.value)} disabled={working}>
        {samples.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
      </select></label>
      <button className="resilience-button" disabled={working} onClick={() => runSample(sample)}>Scan sample</button></>}
    </div>
    {camera === 'live' && <video ref={video} aria-label="Live camera preview" autoPlay muted playsInline onCanPlay={() => setFrameReady(true)} />}
    {camera === 'starting' && <p role="status">Waiting for camera permission…</p>}
    <div role="status" aria-live="polite">{(work || message) && <p className="scanner-status">{work || message}</p>}</div>
    {scan && <div className="scanner-review">
      <div className="scan-findings">
        <h3>Review the scan</h3>
        <p className="scan-recognition" data-found={Boolean(notice)} role="status">
          {notice ? 'Possible notice · ' + notice : 'Clarification needed. No clear, current disruption notice was identified.'}
        </p>
        <figure><img src={scan.preview} alt={scan.label} /><figcaption>{scan.label}</figcaption></figure>
        <label>Detected text · edit if needed<textarea aria-label="Detected text" rows={3} value={transcript} placeholder={scan.result.text === null ? 'OCR unavailable' : 'No readable text'}
          onChange={event => { setTranscript(event.target.value); setConfirmed(false) }} /></label>
        <p>{scan.result.objects === null ? 'Object detection unavailable.' : scan.result.objects.length
          ? 'Possible objects · ' + scan.result.objects.join(', ') : 'No supported objects detected.'}
          {' '}Check the passage in person before drawing conclusions about clearance.</p>
        {speak && <button className="resilience-button" type="button" onClick={speakSummary}><Volume2 size={17} /> Speak scan summary</button>}
      </div>
      <form className="scan-confirmation" onSubmit={event => void submit(event)}>
        <h3>Confirm an observation</h3>
        <p>Select the place and what you can verify yourself. A scan alone leaves the route unchanged.</p>
        <label>Infrastructure landmark<select aria-label="Infrastructure landmark" required value={landmark}
          onChange={event => { setLandmark(event.target.value); setFeature(''); setConfirmed(false) }}>
          <option value="">Choose a landmark you can identify</option>
          {Object.keys(scannerLandmarks).map(id => <option value={id} key={id}>{landmarkLabel(id)}</option>)}
        </select></label>
        <label>Affected infrastructure<select aria-label="Affected infrastructure" required disabled={!landmark} value={feature}
          onChange={event => { setFeature(event.target.value); setConfirmed(false) }}>
          <option value="">Choose the affected feature</option>
          {scannerLandmarks[landmark]?.map(id => <option key={id} value={id}>{featureById[id].label}</option>)}
        </select></label>
        <label>What can you confirm?<select aria-label="What can you confirm?" required value={kind}
          onChange={event => { setKind(event.target.value as ScanDisruption | ''); setConfirmed(false) }}>
          <option value="">I haven’t confirmed a disruption</option>
          <option value="notice">A current notice says the feature is unavailable</option>
          <option value="obstruction">An object is blocking the passage</option>
        </select></label>
        <label>Keep the observation current for<select aria-label="Report validity" value={minutes} onChange={event => setMinutes(Number(event.target.value))}>
          {[5, 15, 30].map(value => <option value={value} key={value}>{value} minutes</option>)}
        </select></label>
        <label className="scanner-check"><input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} />
          <span>I confirm this landmark and disruption.</span></label>
        <p id="scanner-observation-scope">Confirm disruption applies to this journey. {demo ? 'The guided sample is simulated.' : 'A shared report also appears in Community reports. Routing uses it where shared evidence is enabled.'}</p>
        <div className="scanner-actions">
          <button className="checkpoint-primary" aria-describedby="scanner-observation-scope" disabled={working || evidenceBusy || routingBusy || !confirmed || !kind || !feature}>
            {reporting ? 'Saving report…' : 'Confirm disruption'}
          </button>
          {!demo && <button className="resilience-button" aria-describedby="scanner-observation-scope" type="button" disabled={working || !confirmed || !kind || !feature}
            onClick={() => void submitCommunity()}>Save community report</button>}
          <button className="resilience-button" type="button" disabled={reporting} onClick={() => {
            clearReview()
            setMessage('Scan discarded. No evidence was added.')
          }}>Discard scan</button>
        </div>
      </form>
    </div>}
    {!personal && <details className="mobility-disclosure scanner-evaluation">
      <summary>Sample evaluation</summary>
      <p>Run the same OCR and object detector on eight fixed synthetic images. The object model looks for chairs, benches, couches, suitcases, backpacks and potted plants. Generic boxes are outside its labels.</p>
      <button className="resilience-button" disabled={working} onClick={() => void evaluate()}>Run sample evaluation</button>
      {results.length > 0 && <ScannerEvaluation rows={results} />}
    </details>}
  </section>
}
