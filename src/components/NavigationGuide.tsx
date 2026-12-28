import { Armchair, ArrowDownUp, ArrowUp, CornerUpLeft, CornerUpRight, Flag, RotateCcw, TriangleAlert } from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'
import { floorName, nextInstruction } from '../simulation/guidance'
import { nodes } from '../simulation/mall'
import { motionFloor } from '../simulation/motion'
import { useSimulator } from '../simulation/store'

const icons = { rest: Armchair, lift: ArrowDownUp, ahead: ArrowUp, left: CornerUpLeft, right: CornerUpRight, flag: Flag, warning: TriangleAlert, turn: RotateCcw }

export function NavigationGuide() {
  const { end, destinationFloor, status, warning, floor, text, detail, icon } = useSimulator(useShallow(state => {
    const floor = motionFloor(state.motion)
    const destination = nodes[state.end].label
    const destinationFloor = floorName(nodes[state.end].floor)
    const warning = state.error || state.notice
    const result = { end: destination, destinationFloor, status: state.status, warning, floor: floor === null ? 'Between floors' : floorName(floor) }
    if (state.loading) return { ...result, icon: 'ahead' as const, text: 'Updating route', detail: 'Visitor holding position' }
    if (state.status === 'blocked' || state.error) return { ...result, icon: 'warning' as const, text: 'Visitor stopped', detail: state.error ? 'Routing is unavailable' : 'No accessible route available' }
    if (state.status === 'arrived') return { ...result, icon: 'flag' as const, text: 'Destination reached', detail: result.floor }
    return { ...result, ...nextInstruction(state.motion, state.end) }
  }))
  const Icon = icons[icon]
  return (
    <>
      <div className="navigation-target">
        <Flag size={15} /><div><strong>{end} · {destinationFloor}</strong><span>{floor}</span></div>
      </div>
      <div className={'navigation-guide' + (icon === 'warning' ? ' warning' : '')}>
        <span className="navigation-direction"><Icon size={22} strokeWidth={2} /></span>
        <div><strong>{text}</strong><small>{status === 'paused' && icon !== 'warning' ? 'Paused · ' : ''}{detail}</small></div>
      </div>
      {warning && <div className="navigation-warning"><TriangleAlert size={15} /><span>{warning}</span></div>}
    </>
  )
}
