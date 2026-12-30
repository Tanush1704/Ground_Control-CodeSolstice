import { storefrontSignHeight } from '../simulation/geometry'
import { useEffect, useMemo } from 'react'
import { useThree } from '@react-three/fiber'
import { CanvasTexture, RepeatWrapping, SRGBColorSpace } from 'three'
import { palette } from '../palette'
import { lifts, mall, nodes, type Position } from '../simulation/mall'
import type { Shape } from '../simulation/geometry'

function terrazzoTexture() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 256
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#e5e3d8'
  ctx.fillRect(0, 0, 256, 256)
  let seed = 54
  const next = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296)
  const chips = ['#c9c7bc', '#b8bfb3', '#d5c5b4', '#edece3', '#cac8d5']
  for (let index = 0; index < 1230; index++) {
    const x = next() * 256, y = next() * 256, size = .45 + next() * 2.5
    ctx.fillStyle = chips[index % chips.length]
    ctx.beginPath()
    ctx.moveTo(x - size, y)
    ctx.lineTo(x + size * .68, y - size)
    ctx.lineTo(x + size, y + size * .42)
    ctx.lineTo(x, y + size * .88)
    ctx.fill()
  }
  ctx.fillStyle = '#b6bab0'
  ctx.fillRect(0, 0, 256, 2)
  ctx.fillRect(0, 0, 2, 256)
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  texture.wrapS = texture.wrapT = RepeatWrapping
  return texture
}

export function FloorFinish({ shape }: { shape: Shape }) {
  const [x, y, z] = shape.at
  const [w, h, d] = shape.size
  const gl = useThree(state => state.gl)
  const tile = useMemo(() => {
    const texture = terrazzoTexture()
    texture.repeat.set(w / 1.45, d / 1.45)
    texture.offset.set((x - w / 2) / 1.45, -(z + d / 2) / 1.45)
    texture.anisotropy = Math.min(4, gl.capabilities.getMaxAnisotropy())
    return texture
  }, [w, d, x, z, gl])
  useEffect(() => () => tile.dispose(), [tile])

  return <mesh position={[x, y + h / 2 + .001, z]} rotation-x={-Math.PI / 2} receiveShadow>
    <planeGeometry args={[w, d]} />
    <meshStandardMaterial map={tile} roughness={.72} />
  </mesh>
}

function signTexture(label: string, accent: string) {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 80
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = palette.ink
  ctx.fillRect(0, 0, 512, 80)
  ctx.fillStyle = accent
  ctx.fillRect(0, 0, 512, 5)
  ctx.fillStyle = palette.white
  ctx.font = '600 43px Arial, sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(label.toUpperCase(), 256, 44, 464)
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  return texture
}
const storefronts: Record<string, string> = {
  fashion: 'Fashion', home: 'Market', gallery: 'Gallery', cafe: 'Garden café', washroom: 'Washrooms',
  books: 'Bookshop', cinema: 'Cinema', food: 'Food court', lounge: 'Quiet lounge',
}

export function Sign({ label, width, at, height = .34, facing = 1, accent = palette.lavender, rotation }: {
  label: string; width: number; height?: number; at: Position; facing?: 1 | -1; accent?: string; rotation?: number
}) {
  const map = useMemo(() => signTexture(label, accent), [label, accent])
  useEffect(() => () => map.dispose(), [map])
  return <mesh position={at} rotation-y={rotation ?? (facing === 1 ? 0 : Math.PI)}>
    <planeGeometry args={[width, height]} />
    <meshBasicMaterial map={map} toneMapped={false} />
  </mesh>
}

export function MallSigns({ level }: { level: number }) {
  return <>
    {mall.rooms.filter(room => room.floor === level).map(room => {
      const facing = room.entry === 'north' ? -1 : 1
      const width = Math.min(room.width - .3, Math.max(2.5, room.opening.clearWidth + 1.2))
      const margin = room.width / 2 - width / 2 - .1
      const x = Math.max(room.x - margin, Math.min(room.x + margin, room.door))
      return <Sign key={room.id} label={storefronts[room.id]} width={width - .08}
        facing={facing} at={[x, storefrontSignHeight + (nodes[room.id]?.elevation ?? 0), room.z + (room.depth / 2 + .073) * facing]}
        accent={room.id === 'washroom' || room.id === 'lounge' ? palette.lime : palette.lavender} />
    })}
    {level === 0 && <Sign label="Grandview Mall" width={3.7} at={[-5, 2.09, 10.094]} accent={palette.lime} />}
    {lifts.map(([id, lift]) => <Sign key={id} label={(id === 'west_lift' ? 'West lift' : 'East lift') + ' · ' + lift.clearWidth.toFixed(2) + ' m'}
      width={lift.cabinWidth} height={.18} at={[lift.x, 2.09, lift.front + .084]} />)}
    <Sign label={level ? 'Emergency exit' : 'East exit'} width={1.65} at={[15.353, 2.24, -1]} rotation={-Math.PI / 2} accent={palette.lime} />
  </>
}
