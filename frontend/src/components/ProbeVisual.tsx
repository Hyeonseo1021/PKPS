import { Html, Trail } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useAppStore, type Planet } from '../store/appStore';
import { RETURN_MS } from '../utils/exploration';
import { probeOffset } from '../utils/probePath';

type Probe = NonNullable<ReturnType<typeof useAppStore.getState>['probe']>;

/** The probe in space: leaves its planet with a glowing trail, circles far out while it
 *  explores (its light blinking), and flies home when the report is in. */
export const ProbeVisual = ({ sceneTime }: { sceneTime: { current: number } }) => {
  const probe = useAppStore(s => s.probe);
  const planet = useAppStore(s => s.planets.find(p => p.id === s.probe?.request.planetId));
  if (!probe || !planet) return null;
  return <Craft key={probe.launchedAt} probe={probe} planet={planet} sceneTime={sceneTime} />;
};

const Craft = ({ probe, planet, sceneTime }: { probe: Probe; planet: Planet; sceneTime: { current: number } }) => {
  const holder = useRef<THREE.Group>(null);
  const body = useRef<THREE.Group>(null);
  const beacon = useRef<THREE.MeshBasicMaterial>(null);
  // The trail starts only once the craft is in place: it fills its first points from where its target is.
  const [trailOn, setTrailOn] = useState(false);
  const placed = useRef(false);
  const scratch = useMemo(() => ({ planet: new THREE.Vector3(), at: new THREE.Vector3(), prev: new THREE.Vector3(), ahead: new THREE.Vector3() }), []);

  useFrame(() => {
    if (!holder.current || !body.current) return;
    const angle = planet.initialAngle + sceneTime.current * planet.orbitSpeed;
    scratch.planet.set(Math.cos(angle) * planet.orbitRadius, 0, -Math.sin(angle) * planet.orbitRadius);
    const away = scratch.planet.clone().normalize();
    const { at, scale } = probeOffset([away.x, 0, away.z], probe.launchedAt, probe.returningAt, Date.now(), RETURN_MS);
    scratch.prev.copy(holder.current.position);
    scratch.at.set(at[0], at[1], at[2]).add(scratch.planet);
    holder.current.position.copy(scratch.at);
    holder.current.scale.setScalar(Math.max(scale, 0.0001));
    // Nose along the way it is going.
    if (placed.current && scratch.prev.distanceToSquared(scratch.at) > 1e-8) {
      body.current.lookAt(scratch.ahead.copy(scratch.at).multiplyScalar(2).sub(scratch.prev));
    }
    if (!placed.current) { placed.current = true; setTrailOn(true); }
    if (beacon.current) {
      const scanning = probe.returningAt === null && Date.now() - probe.launchedAt > 5000;
      beacon.current.color.set(scanning && Math.floor(Date.now() / 450) % 2 ? '#ffffff' : '#7fe7ff');
    }
  });

  return (
    <>
      {trailOn && <Trail target={holder as React.RefObject<THREE.Object3D>} width={0.6} length={7} decay={1} color="#7fe7ff" attenuation={w => w * w} />}
      <group ref={holder}>
        <group ref={body}>
          {/* body */}
          <mesh rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.05, 0.07, 0.22, 12]} />
            <meshStandardMaterial color="#d9dee8" metalness={0.6} roughness={0.35} />
          </mesh>
          {/* solar panels */}
          <mesh position={[0.17, 0, 0]}>
            <boxGeometry args={[0.2, 0.012, 0.09]} />
            <meshStandardMaterial color="#2c4f8f" emissive="#16306a" emissiveIntensity={0.6} metalness={0.3} roughness={0.5} />
          </mesh>
          <mesh position={[-0.17, 0, 0]}>
            <boxGeometry args={[0.2, 0.012, 0.09]} />
            <meshStandardMaterial color="#2c4f8f" emissive="#16306a" emissiveIntensity={0.6} metalness={0.3} roughness={0.5} />
          </mesh>
          {/* beacon */}
          <mesh position={[0, 0, 0.13]}>
            <sphereGeometry args={[0.03, 10, 8]} />
            <meshBasicMaterial ref={beacon} color="#7fe7ff" toneMapped={false} />
          </mesh>
        </group>
        <Html position={[0, 0.3, 0]} center style={{ color: '#bfefff', fontSize: '13px', whiteSpace: 'nowrap', pointerEvents: 'none', textShadow: '0 0 6px #000' }}>
          탐사선
        </Html>
      </group>
    </>
  );
};
