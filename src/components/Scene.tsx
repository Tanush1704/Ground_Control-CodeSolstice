import { Component, Suspense, useCallback, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { OrbitControls } from '@react-three/drei'
import { OrthographicCamera } from 'three'
import { Building2, BookOpen, DoorOpen, Utensils, type LucideIcon } from 'lucide-react'
import { VisitorCamera } from './VisitorCamera'
import { BuildingGeometry } from './BuildingGeometry'
import { MallGeometry } from './MallGeometry'
import { MapLabel, MapOverlay } from './MapLabel'
import { floorY, isMall, mall, positionOf, type CameraMode, type Floor, type SceneFloor } from '../simulation/mall'

export type CameraView = 'iso' | 'top'
export type ViewCommand = { action: 'in' | 'out' | 'reset'; sequence: number }

function CameraRig({ floor, view, command }: { floor: SceneFloor; view: CameraView; command: ViewCommand }) {
  const { camera, size, controls, invalidate } = useThree()
  const orthographic = camera as OrthographicCamera
  const fitScale = isMall ? 1 : Math.max(1, mall.width / 36, mall.depth / 26, mall.floors.length / 3)
  const minZoom = isMall ? 4 : 4 / fitScale
  const fit = useCallback(() => {
    const orbit = controls as { target: { set: (x: number, y: number, z: number) => void }; update: () => void } | null
    if (!orbit) return
    const centerY = typeof floor === 'number' ? floorY(floor, floor) + .4 : isMall ? 2.85 : floorY(mall.floors.length - 1, 'all') / 2
    const centerZ = floor === 1 ? -1.6 : -.4
    if (view === 'iso') camera.position.set(28 * fitScale, centerY + 31 * fitScale, centerZ + 43 * fitScale)
    else camera.position.set(0, centerY + 55 * fitScale, centerZ + .01)
    orbit.target.set(0, centerY, centerZ)
    orthographic.zoom = isMall ? Math.min(size.width / 42, size.height / (floor === 'all' && view === 'iso' ? 30.1 : 27.1))
      : Math.min(size.width / (mall.width * 1.35 + 4), size.height / (mall.depth + (floor === 'all' ? centerY * 1.6 : 0) + 5))
    orthographic.updateProjectionMatrix()
    orbit.update()
    invalidate()
  }, [camera, controls, floor, view, size.width, size.height, orthographic, invalidate, fitScale])
  useLayoutEffect(fit, [fit])
  const lastCommand = useRef(command.sequence)

  useLayoutEffect(() => {
    if (lastCommand.current === command.sequence) return
    lastCommand.current = command.sequence
    if (command.action === 'reset') { fit(); return }
    orthographic.zoom *= command.action === 'in' ? 1.19 : 1 / 1.19
    orthographic.zoom = Math.min(90, Math.max(minZoom, orthographic.zoom))
    orthographic.updateProjectionMatrix()
    invalidate()
  }, [command, fit, orthographic, invalidate, minZoom])
  return <OrbitControls makeDefault enableDamping minZoom={minZoom} maxZoom={90} maxPolarAngle={Math.PI * .48} panSpeed={.8} />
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

function SceneReady({ onReady }: { onReady: (ready: boolean) => void }) {
  const shown = useRef(false)
  useFrame(() => {
    if (shown.current) return
    shown.current = true
    requestAnimationFrame(() => onReady(true))
  })
  return null
}

export function Scene({ floor, mode, view, command, proposed = false, onReady, children }: { floor: SceneFloor; mode: CameraMode; view: CameraView; command: ViewCommand; proposed?: boolean; onReady: (ready: boolean) => void; children?: ReactNode }) {
  const [baseCamera] = useState(() => {
    const camera = new OrthographicCamera(0, 0, 0, 0, .1, isMall ? 150 : Math.max(150, mall.width * 3, mall.depth * 3))
    camera.position.set(28, 35, 41)
    camera.lookAt(0, 0, 0)
    return camera
  })
  return (
    <SceneBoundary>
      <MapOverlay>
        <Canvas
          orthographic
          shadows
          dpr={[1, 1.65]}
          frameloop="demand"
          camera={baseCamera}
          gl={{ alpha: true, antialias: true }}
          aria-label={'Interactive 3D model of ' + mall.name}
        >
          <Suspense fallback={null}>
            <SceneReady onReady={onReady} />
            <hemisphereLight args={['#ffffff', '#818982', 1.9]} />
            <directionalLight
              position={[-17, 31, 14]} intensity={2.7} color="#fff4df" castShadow
              shadow-mapSize-width={1024} shadow-mapSize-height={1024}
              shadow-camera-left={-24} shadow-camera-right={24} shadow-camera-top={23}
              shadow-camera-bottom={-23} shadow-camera-near={.5} shadow-camera-far={80}
              shadow-bias={-.0005} shadow-normalBias={.037}
            />
            <directionalLight position={[22, 14, -18]} intensity={.64} color="#e3e7ff" />
            <mesh rotation-x={-Math.PI / 2} position-y={floor === 1 ? floorY(floor, floor) - .75 : -.78} receiveShadow>
              <planeGeometry args={[160, 160]} />
              <shadowMaterial transparent opacity={.19} />
            </mesh>
            {mode !== 'overview' && <>
              <pointLight position={[-8, 3.7, -4.8]} color="#fff0d7" intensity={11} distance={14} />
              <pointLight position={[9, 3.65, -3.9]} color="#ffefda" intensity={12} distance={14} />
            </>}
            {mode === 'overview' && <CameraRig floor={floor} view={view} command={command} />}
            <VisitorCamera mode={mode} />
            {isMall ? <MallGeometry floor={floor} proposed={proposed} /> : <BuildingGeometry floor={floor} labels={mode === 'overview'} />}
            {isMall && mode === 'overview' && floor === 0 && <PlaceTag id="exit" floor={floor} icon={DoorOpen} label="East exit" />}
            {isMall && mode === 'overview' && floor !== 0 && floor !== 'building' && <>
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
