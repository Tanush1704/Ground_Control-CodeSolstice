import type { MouseEventHandler } from 'react'

export function Brand({ onHome }: { onHome?: MouseEventHandler<HTMLAnchorElement> }) {
  return (
    <a href="./" className="brand" aria-label="GroundControl home" onClick={onHome}>
      <span className="brand-mark"><svg width="23" height="23" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m12 2.75 8.1 4.65v9.2L12 21.25 3.9 16.6V7.4L12 2.75Z" stroke="currentColor" strokeWidth="1.65" strokeLinejoin="round"/><path d="m4.1 7.5 7.9 4.6 7.9-4.6M12 12.15v8.85M8.1 5.05l8 4.6v4" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round"/></svg></span>
      <span>Ground<span>Control</span></span>
    </a>
  )
}
