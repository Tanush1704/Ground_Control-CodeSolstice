import {
  createContext, useCallback, useContext, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode,
} from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Group, Vector3 } from 'three'
import type { Position } from '../simulation/mall'

type Entry = {
  id: string
  layer: number
  content: ReactNode
  interactive: boolean
  attach: (element: HTMLDivElement | null) => void
}

function createRegistry() {
  let labels: Entry[] = []
  const subscribers = new Set<() => void>()
  const update = (next: Entry[]) => {
    labels = next
    subscribers.forEach(subscriber => subscriber())
  }
  return {
    current: () => labels,
    subscribe: (listener: () => void) => {
      subscribers.add(listener)
      return () => { subscribers.delete(listener) }
    },
    register: (entry: Entry) => update([...labels.filter(label => label.id !== entry.id), entry]),
    remove: (id: string) => update(labels.filter(label => label.id !== id)),
  }
}

type Registry = ReturnType<typeof createRegistry>
const LabelContext = createContext<Registry | null>(null)

function Overlay({ registry }: { registry: Registry }) {
  const labels = useSyncExternalStore(registry.subscribe, registry.current)
  return <div className="map-overlay">
    {labels.map(label => (
      <div className="projected-label" aria-hidden={label.interactive ? undefined : true} key={label.id} ref={label.attach} style={{ zIndex: label.layer }}>{label.content}</div>
    ))}
  </div>
}

export function MapOverlay({ children }: { children: ReactNode }) {
  const [registry] = useState(createRegistry)
  return <LabelContext.Provider value={registry}>
    {children}
    <Overlay registry={registry} />
  </LabelContext.Provider>
}

export function MapLabel({ position, children, layer = 10, interactive = false }: { position: Position; children: ReactNode; layer?: number; interactive?: boolean }) {
  const registry = useContext(LabelContext)!
  const id = useId()
  const anchor = useRef<Group>(null)
  const element = useRef<HTMLDivElement | null>(null)
  const point = useRef(new Vector3())
  const invalidate = useThree(state => state.invalidate)
  const attach = useCallback((next: HTMLDivElement | null) => {
    element.current = next
    if (next) invalidate()
  }, [invalidate])

  useLayoutEffect(() => () => registry.remove(id), [id, registry])
  useLayoutEffect(() => {
    registry.register({ id, layer, content: children, attach, interactive })
  }, [registry, id, layer, children, attach, interactive])

  useFrame(({ camera, size }) => {
    if (!anchor.current || !element.current) return
    camera.updateMatrixWorld()
    const projected = anchor.current.getWorldPosition(point.current).project(camera)
    const x = (projected.x + 1) * size.width / 2
    const y = (1 - projected.y) * size.height / 2
    element.current.style.transform = `translate3d(${x}px, ${y}px, 0) translate(-50%, -50%)`
    element.current.style.visibility = projected.z < -1 || projected.z > 1 ? 'hidden' : 'visible'
  })
  return <group ref={anchor} position={position} />
}
