import { palette } from '../palette'
import { mall, type Position, type Room } from './mall'

export type Shape = {
  kind: 'box' | 'round' | 'leaves'
  at: Position
  size: Position
  color: string
  rotation?: number
  wall?: boolean
  finish?: 'glass' | 'metal' | 'light' | 'stone'
}

export function makeFloor(level: number) {
  const shapes: Shape[] = []
  const box = (at: Position, size: Position, color: string, finish?: Shape['finish']) => shapes.push({ kind: 'box', at, size, color, finish })
  const round = (at: Position, size: Position, color: string) => shapes.push({ kind: 'round', at, size, color })
  const leaf = (at: Position, size: Position, color: string) => shapes.push({ kind: 'leaves', at, size, color })
  const floor = (x: number, z: number, w: number, d: number) => {
    box([x, -.31, z], [w, .47, d], '#a7b3aa')
    box([x, -.058, z], [w, .072, d], '#526761')
    box([x, -.012, z], [w, .024, d], '#e0dfd4', 'stone')
  }
  const wall = (x: number, z: number, w: number, d: number, height = 2.1) => {
    shapes.push({ kind: 'box', at: [x, height / 2, z], size: [w, height, d], color: '#eeeee6', wall: true })
    box([x, height + .02, z], [w + .015, .07, d + .015], '#d2d8cd')
  }
  const rail = (x: number, z: number, length: number, alongX: boolean) => {
    const size = (span: number, height: number, depth: number): Position => alongX ? [span, height, depth] : [depth, height, span]
    const panels = Math.ceil(length / 1.45)
    const spacing = length / panels
    box([x, 1.02, z], size(length, .055, .076), palette.ink, 'metal')
    box([x, .08, z], size(length, .08, .071), '#84988d', 'metal')
    for (let i = 0; i <= panels; i++) {
      const offset = -length / 2 + i * spacing
      box([x + (alongX ? offset : 0), .53, z + (alongX ? 0 : offset)], [.045, 1.02, .045], '#758a81', 'metal')
      if (i === panels) break
      const px = x + (alongX ? offset + spacing / 2 : 0)
      const pz = z + (alongX ? 0 : offset + spacing / 2)
      box([px, .54, pz], size(spacing - .055, .9, .022), '#c2dfd9', 'glass')
      box([px, .65, pz], size(spacing - .065, .025, .028), '#e4f5ee', 'glass')
    }
  }
  const plant = (x: number, z: number, scale = 1) => {
    round([x, .21 * scale, z], [.65 * scale, .42 * scale, .65 * scale], '#ae9f87')
    round([x, .402 * scale, z], [.61 * scale, .04 * scale, .61 * scale], '#6d5d4a')
    round([x, .62 * scale, z], [.075 * scale, .7 * scale, .075 * scale], '#86674f')
    const canopy = [
      [0, 1.08, 0, .62, '#416a52'], [-.21, .94, .08, .47, '#69845b'],
      [.18, 1.28, -.13, .47, '#88a670'], [.26, 1.01, .17, .43, '#577e60'],
      [-.16, 1.29, -.17, .46, '#6b8e61'], [.04, 1.46, .011, .40, '#9ab680'],
    ] as const
    for (const [dx, y, dz, width, color] of canopy) leaf([x + dx * scale, y * scale, z + dz * scale], [width * scale, width * .92 * scale, width * scale], color)
  }
  const bench = (x: number, z: number) => {
    for (const dz of [-.215, -.07, .07, .215]) box([x, .43, z + dz], [1.64, .065, .124], '#b68a61')
    for (const dx of [-.56, .56]) {
      box([x + dx, .19, z], [.13, .38, .48], palette.ink, 'metal')
      box([x + dx, .59, z + .235], [.07, .31, .05], palette.ink, 'metal')
    }
    box([x, .66, z + .235], [1.59, .115, .065], '#bf9468')
  }
  const table = (x: number, z: number, color: string) => {
    round([x, .61, z], [.91, .11, .91], '#f5efe1')
    round([x, .29, z], [.14, .56, .14], '#8e826d')
    for (const dx of [-.72, .72]) {
      round([x + dx, .36, z], [.42, .12, .42], color)
      round([x + dx, .15, z], [.08, .30, .08], '#8e826d')
    }
  }
  const shop = (room: Room) => {
    const { x, z, width: w, depth: d, door, entry, color, theme } = room
    const left = x - w / 2
    const right = x + w / 2
    const front = z + (entry === 'north' ? -1 : 1) * d / 2
    const back = z - (entry === 'north' ? -1 : 1) * d / 2
    box([x, .025, z], [w, .05, d], color)
    wall(x, back, w, .19, 2.15)
    wall(left, z, .18, d, 1.95)
    wall(right, z, .18, d, 1.95)
    const doorWidth = theme === 'washroom' ? 1.55 : 1.85
    for (const [from, to] of [[left, door - doorWidth / 2], [door + doorWidth / 2, right]]) {
      if (to - from < .08) continue
      const midpoint = (from + to) / 2
      const solid = theme === 'cinema' || theme === 'washroom' || theme === 'lounge'
      const span = to - from
      shapes.push({ kind: 'box', at: [midpoint, .71, front], size: [span, 1.42, .11], color: solid ? '#ada3b9' : '#c3ded8', wall: true, finish: solid ? undefined : 'glass' })
      box([midpoint, .085, front], [span, .13, .16], '#657d73', 'metal')
      box([midpoint, 1.43, front], [span, .075, .16], palette.ink, 'metal')
      for (const edge of [from + .035, midpoint, to - .035]) box([edge, .72, front], [.047, 1.42, .14], '#6e857c', 'metal')
    }
    box([door, .039, front], [doorWidth, .023, .36], '#afbcac')
    const signWidth = Math.min(w - .3, Math.max(2.5, doorWidth + 1.2))
    const signX = Math.max(left + signWidth / 2 + .1, Math.min(right - signWidth / 2 - .1, door))
    box([signX, 1.94, front], [signWidth, .42, .14], palette.ink)
    box([signX, 1.69, front], [signWidth - .15, .023, .085], '#fff2d3', 'light')
    box([x, 2.08, back + (entry === 'north' ? -.16 : .16)], [w * .72, .035, .075], '#fff2d3', 'light')
    if (theme === 'food') {
      for (let dx = left + 1.5; dx < right - .9; dx += 2.35) {
        table(dx, z + (entry === 'north' ? .3 : -.1), '#ae8269')
        if (d > 5) table(dx, z - 1.72, '#ae8269')
      }
      box([right - .6, .51, z], [.74, 1.02, d - .85], '#ae8d72')
    } else if (theme === 'cinema') {
      box([x, .67, back + .4], [w - 1.5, 1.03, .21], '#6c617c')
      box([x, 1.0, back + .54], [w - 2.2, .63, .046], '#e4e8e1')
      for (let row = 0; row < 3; row++) {
        for (let seat = 0; seat < 7; seat++) {
          const px = left + .98 + seat * .78 + (seat > 2 ? .52 : 0)
          const pz = back + 1.75 + row * 1.06
          box([px, .34, pz], [.55, .23, .5], '#8b6482')
          box([px, .62, pz + .2], [.55, .44, .15], '#79536f')
        }
      }
    } else if (theme === 'lounge') {
      bench(x + .2, back - .58)
      table(x - .64, z, '#849b75')
      plant(x + 1.62, z + .45, .72)
    } else if (theme === 'washroom') {
      for (let i = 0; i < 3; i++) {
        box([left + .8 + i * 1.25, .6, back - .6], [1.13, 1.2, 1], '#e0efea')
        round([left + .81 + i * 1.25, .33, back - 1.13], [.5, .6, .5], '#f4f6ed')
      }
    } else {
      for (let dx = left + 1.22; dx < right - .8; dx += 2.36) {
        const shelf = theme === 'books' ? '#ad8560' : '#b3997b'
        box([dx, .44, z - .82], [1.34, .87, .62], shelf)
        box([dx, .91, z - .82], [1.4, .09, .69], '#eadbc2')
        for (let i = 0; i < 4; i++) {
          box([dx - .46 + i * .29, 1.045, z - .83], [.14, .19 + (i % 2) * .12, .39], ['#b17c72', '#91a28d', '#d6b373', '#969bb4'][i])
        }
      }
      box([right - .92, .46, front - 1.32], [1.03, .91, .69], '#b59472')
    }
  }

  if (level === 0) {
    floor(0, 0, mall.width, mall.depth)
    box([0, -.53, .02], [32.45, .19, 22.45], palette.ink)
    box([0, -.68, .02], [33.05, .14, 23.05], '#a6b6a8')
    box([-5, -.2, 11.45], [4.25, .34, 1.32], '#dce4d8')
    for (const x of [-7.04, -2.96]) {
      box([x, 1.02, 9.88], [.14, 2.05, .17], '#6d8d78')
    }
    box([-5, 2.09, 9.88], [4.24, .35, .42], palette.ink)
    box([-5, 1.90, 9.88], [3.94, .04, .16], '#fff2d3', 'light')
    box([-5, .03, 9.65], [3.65, .055, .72], '#adbdae')
    rail(-11.5, 10.6, 7.3, true)
    rail(.6, 10.6, 4.9, true)
    for (const [x, z, scale] of [[-14.1, 7.45, 1.47], [-9.25, 8.25, 1.12], [-.65, 8.9, 1.35], [8.8, -2.65, .92], [-13.7, -2.8, .95], [14.1, -.0, .82]]) plant(x, z, scale)
    box([-11.8, .035, 7.58], [6.15, .06, 3.4], '#d9e2d0')
    bench(-12.9, 8.38)
    bench(-10.64, 7.31)
    bench(.35, 7.92)
    box([13.8, .044, 4.56], [1.48, .08, 2.7], '#8c9d6f')
    for (const x of [13.08, 14.52]) box([x, .094, 4.56], [.045, .015, 2.7], palette.lime)
    for (let i = 0; i < 7; i++) box([13.8, .089, 3.5 + i * .33], [1.43, .013, .035], '#ccd8c8')
    for (let i = 0; i < 4; i++) box([11.3 + i * .55, .045 + i * .024, 5.35], [.55, .09 + i * .048, .65], '#b7b8ab')
  } else {
    floor(0, -6.82, 32, 8.36)
    floor(-13.95, -1.98, 4.10, 1.32)
    floor(0, -1.98, 20.2, 1.32)
    floor(13.95, -1.98, 4.10, 1.32)
    floor(0, -1.06, 32, .52)
    floor(-8.48, .19, 15.04, 1.98)
    floor(2.6, .19, 3.34, 1.98)
    floor(10.54, .19, 10.92, 1.98)
    floor(-11.6, 5.07, 8.8, 7.8)
    floor(12.8, 3.05, 6.4, 3.8)
    rail(-11.6, 8.94, 8.8, true)
    rail(-7.2, 5.1, 7.6, false)
    rail(-4.23, 1.16, 5.86, true)
    rail(2.62, 1.16, 3.4, true)
    rail(8.26, 1.16, 3.0, true)
    rail(12.8, 4.91, 6.38, true)
    rail(9.6, 3.06, 3.68, false)
    plant(-14.6, 2.2, 1.14)
    plant(-8.2, 7.85, 1.08)
    plant(13.9, 3.78, 1.3)
    plant(4.2, -2.3, .82)
    box([-11.5, .077, 3.68], [.85, .145, 1.3], '#bbb6a4')
    for (let i = 0; i < 4; i++) box([-11.5, .086 + i * .026, 3.8 + i * .18], [.85, .17 + i * .052, .18], '#ccbeaa')
    bench(12, 3.55)
  }
  for (const z of [-2.12, .12]) {
    box([15.5, .96, z], [.15, 1.92, .15], '#769485')
  }
  box([15.5, 1.96, -1], [.22, .14, 2.39], '#769485')
  box([15.39, 1.96, -1], [.055, .36, 1.74], palette.ink)
  box([15.49, .018, -1], [.9, .036, 2], '#c2d7c4')

  for (const x of [-11, 11]) {
    box([x, .021, -1.185], [1.72, .05, .27], '#bfd3c2')
    box([x - .91, 1.04, -1.99], [.13, 2.08, 1.36], '#9dacaa', 'metal')
    box([x + .91, 1.04, -1.99], [.13, 2.08, 1.36], '#9dacaa', 'metal')
    box([x, 1.04, -2.65], [1.93, 2.08, .16], '#c0c7be', 'metal')
    box([x, 2.09, -1.28], [1.97, .24, .16], palette.ink, 'metal')
    box([x + .94, 1.08, -1.24], [.17, .30, .055], palette.ink)
    box([x + .94, 1.11, -1.204], [.068, .076, .018], '#def2bc', 'light')
    box([x, 1.97, -1.52], [1.4, .032, .11], '#fff2d3', 'light')
  }
  for (const room of mall.rooms.filter(item => item.floor === level)) shop(room)
  return shapes
}

// Door panels are cosmetic. Give the avatar clearance while crossing or clearing the sill.
export function liftDoorOffset(lateral: number, z: number, atLanding: boolean, online: boolean, clearing: boolean) {
  const nearby = atLanding && Math.abs(lateral) < .86 && Math.abs(z + 1.32) < 1.1
  const immediate = nearby && z < -1.08 && Math.abs(z + 1.32) < .53
  return { displacement: nearby && (online || immediate || clearing) ? 1.18 : .41, immediate }
}
