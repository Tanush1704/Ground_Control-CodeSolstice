import { Component, Suspense, useCallback, useLayoutEffect, useRef, type ReactNode } from 'react'
import { Canvas, useThree } from '@react-three/fiber'
import { OrbitControls } from '@react-three/drei'
import type { OrthographicCamera } from 'three'
import { Building2, BookOpen, DoorOpen, Utensils, type LucideIcon } from 'lucide-react'
import { MallGeometry } from './MallGeometry'
import { MapLabel, MapOverlay } from './MapLabel'
import { floorY, positionOf, type Floor } from '../simulation/mall'

export type CameraView = 'iso' | 'top'
export type ViewCommand = { action: 'in' | 'out' | 'reset'; sequence: number }

function CameraRig({ floor, view, command }: { floor: Floor; view: CameraView; command: ViewCommand }) {
  const { camera, size, controls, invalidate } = useThree()
  const orthographic = camera as OrthographicCamera
  const fit = useCallback(() => {
    const orbit = controls as { target: { set: (x: number, y: number, z: number) => void }; update: () => void } | null
    if (!orbit) return
    const centerY = floor === 'all' ? 2.85 : floorY(floor, floor) + .4
    const centerZ = floor === 1 ? -1.6 : -.4
    if (view === 'iso') camera.position.set(28, centerY + 32, centerZ + 41)
    else camera.position.set(0, centerY + 55, centerZ + .01)
    orbit.target.set(0, centerY, centerZ)
    orthographic.zoom = Math.min(size.width / 42, size.height / (floor === 'all' && view === 'iso' ? 29.5 : 26.5))
    orthographic.updateProjectionMatrix()
    orbit.update()
    invalidate()
  }, [camera, controls, floor, view, size.width, size.height, orthographic, invalidate])
  useLayoutEffect(fit, [fit])
  const lastCommand = useRef(command.sequence)

  useLayoutEffect(() => {
    if (lastCommand.current === command.sequence) return
    lastCommand.current = command.sequence
    if (command.action === 'reset') { fit(); return }
    orthographic.zoom *= command.action === 'in' ? 1.19 : 1 / 1.19
    orthographic.zoom = Math.min(90, Math.max(4, orthographic.zoom))
    orthographic.updateProjectionMatrix()
    invalidate()
  }, [command, fit, orthographic, invalidate])
  return <OrbitControls makeDefault enableDamping minZoom={4} maxZoom={90} maxPolarAngle={Math.PI * .48} panSpeed={.8} />
}

function PlaceTag({ id, floor, icon: Icon, label }: { id: string; floor: Floor; icon: LucideIcon; label: string }) {
  return (
    <MapLabel position={positionOf(id, floor, .5)}>
      <span className="map-tag secondary-tag"><Icon size={13} strokeWidth={2.3} />{label}</span>
    </MapLabel>
  )
}

class SceneBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() {
    return this.state.failed
      ? <div className="scene-error"><Building2 size={26} />The 3D view needs WebGL. Routing and analysis are still available.</div>
      : this.props.children
  }
}

export function Scene({ floor, view, command, proposed = false, children }: { floor: Floor; view: CameraView; command: ViewCommand; proposed?: boolean; children?: ReactNode }) {
  return (
    <SceneBoundary>
      <MapOverlay>
        <Canvas
          orthographic
          shadows
          dpr={[1, 1.65]}
          frameloop="demand"
          camera={{ position: [28, 35, 41], zoom: 17, near: .1, far: 150 }}
          gl={{ alpha: true, antialias: true }}
          aria-label="Interactive 3D model of Grandview Mall"
        >
          <Suspense fallback={null}>
            <hemisphereLight args={['#fffaf0', '#808e81', 2.48]} />
            <directionalLight
              position={[-13, 37, 19]} intensity={2.5} color="#fff7e6" castShadow
              shadow-mapSize-width={1024} shadow-mapSize-height={1024}
              shadow-camera-left={-24} shadow-camera-right={24} shadow-camera-top={23}
              shadow-camera-bottom={-23} shadow-camera-near={.5} shadow-camera-far={80}
              shadow-bias={-.0005} shadow-normalBias={.037}
            />
            <directionalLight position={[22, 14, -18]} intensity={.48} color="#d7eae5" />
            <mesh rotation-x={-Math.PI / 2} position-y={floor === 1 ? floorY(floor, floor) - .75 : -.78} receiveShadow>
              <planeGeometry args={[160, 160]} />
              <shadowMaterial transparent opacity={.13} />
            </mesh>
            <CameraRig floor={floor} view={view} command={command} />
            <MallGeometry floor={floor} proposed={proposed} />
            {floor === 0 && <PlaceTag id="exit" floor={floor} icon={DoorOpen} label="East exit" />}
            {floor !== 0 && <>
              <PlaceTag id="books" floor={floor} icon={BookOpen} label="Bookshop" />
              <PlaceTag id="food" floor={floor} icon={Utensils} label="Food court" />
            </>}
            {children}
          </Suspense>
        </Canvas>
      </MapOverlay>
    </SceneBoundary>
  )
}
