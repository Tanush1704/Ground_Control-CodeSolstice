import type { SampleScore } from '../scanner/samples'

function totals(rows: SampleScore[], key: 'notices' | 'objects') {
  let matches = 0, misses = 0, extras = 0, unavailable = 0
  for (const row of rows) {
    const score = row[key]
    if (!score) { unavailable++; continue }
    matches += score.matched.length
    misses += score.missed.length
    extras += score.extra.length
  }
  return `${matches} matched · ${extras} extra · ${misses} missed${unavailable ? ` · ${unavailable} unavailable` : ''}`
}

export function ScannerEvaluation({ rows }: { rows: SampleScore[] }) {
  return <section aria-label="Sample evaluation results" className="scanner-evaluation">
    <p><b>Notice phrases</b> {totals(rows, 'notices')}<br /><b>Object labels</b> {totals(rows, 'objects')}</p>
    <div className="benchmark-scroll" role="region" aria-label="Individual sample results" tabIndex={0}>
      <table className="comparison-table benchmark-table">
        <thead><tr>{['Sample', 'Expected notice / detected', 'Expected objects / detected', 'OCR', 'Objects', 'Total'].map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
        <tbody>{rows.map(({ sample, result, notice }) => <tr key={sample.id}>
          <th scope="row">{sample.label}</th>
          <td>{sample.notice ?? 'None'} / {result.text === null ? 'Unavailable' : notice ?? 'None'}</td>
          <td>{sample.objects.join(', ') || 'None'} / {result.objects?.join(', ') || (result.objects === null ? 'Unavailable' : 'None')}</td>
          <td>{result.ocrMs === null ? '—' : result.ocrMs + ' ms'}</td>
          <td>{result.detectionMs === null ? '—' : result.detectionMs + ' ms'}</td>
          <td>{result.elapsedMs} ms</td>
        </tr>)}</tbody>
      </table>
    </div>
    <p className="mobility-hint">The first total may include model loading. Object labels are scored once per image. They describe visible objects and carry no clearance or obstruction judgment.</p>
  </section>
}
