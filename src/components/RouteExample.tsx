import { Armchair, ArrowUpDown, Flag, MapPin } from 'lucide-react'

/** Illustrative only. Never show a sample as a route calculated for the visitor. */
export function RouteExample() {
  return <figure className="route-example">
    <figcaption>Example journey</figcaption>
    <ol>
      <li><MapPin aria-hidden="true" />Main entrance</li>
      <li><Armchair aria-hidden="true" />Rest at a bench</li>
      <li><ArrowUpDown aria-hidden="true" />Take the elevator</li>
      <li><Flag aria-hidden="true" />Cinema</li>
    </ol>
  </figure>
}
