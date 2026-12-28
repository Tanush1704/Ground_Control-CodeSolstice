import { Quaternion, Vector3 } from 'three'
import { activeBuilding } from '../simulation/building'
import { floorY, mall, nodes, positionOf, showsFloor, type SceneFloor } from '../simulation/mall'
import { MapLabel } from './MapLabel'
import { palette } from '../palette'

export function BuildingGeometry({ floor, labels }: { floor: SceneFloor; labels: boolean }) {
  const doc = activeBuilding?.document
  if (!doc) return null
  return <>
    {doc.floors.filter(level => showsFloor(floor, level.id)).map(level => <group key={level.id} position-y={floorY(level.id, floor)}>
      <mesh position-y={-.16} receiveShadow><boxGeometry args={[mall.width, .3, mall.depth]} /><meshStandardMaterial color="#edeae1" /></mesh>
      {doc.rooms?.filter(room => room.floor === level.id).map(room => <mesh key={room.id} position={[room.x, .026, room.z]}>
        <boxGeometry args={[room.width, .04, room.depth]} /><meshStandardMaterial color={palette.lavender} />
      </mesh>)}
    </group>)}
    {doc.connections.filter(edge => showsFloor(floor, nodes[edge.source].floor) && showsFloor(floor, nodes[edge.target].floor)).map(edge => {
      const a = new Vector3(...positionOf(edge.source, floor, .055)), b = new Vector3(...positionOf(edge.target, floor, .055))
      const axis = b.clone().sub(a)
      const rotation = new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), axis.clone().normalize())
      const color = edge.kind === 'elevator' ? palette.lavender : edge.kind === 'stairs' ? palette.coral : edge.measurement === 'measured' ? '#c4d2c7' : '#e1d9c9'
      return <mesh key={edge.id} position={a.add(b).multiplyScalar(.5)} quaternion={rotation}>
        <boxGeometry args={[Math.min(edge.width ?? .5, 3), .08, axis.length()]} /><meshStandardMaterial color={color} />
      </mesh>
    })}
    {doc.nodes.filter(node => showsFloor(floor, node.floor)).map(node => <group key={node.id} position={positionOf(node.id, floor, .11)}>
      <mesh><cylinderGeometry args={[.19, .19, .08, 10]} />
        <meshStandardMaterial color={node.kind === 'entrance' ? palette.lime : palette.ink} /></mesh>
      {labels && node.kind !== 'junction' && <MapLabel position={[0, .55, 0]}>
        <span className="map-tag secondary-tag">{node.label}</span>
      </MapLabel>}
    </group>)}
  </>
}
