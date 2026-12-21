import { Html, Trail } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useAppStore } from '../store/appStore';
import { RETURN_MS } from '../utils/exploration';
import { probeOffset } from '../utils/probePath';

/** The probe in space: leaves its planet with a glowing trail, circles far out while it
 *  explores (its light blinking), and flies home when the report is in. */
export const ProbeVisual = ({ sceneTime }: { sceneTime: { current: number } }) => {
  const probe = useAppStore(s => s.probe);
  const planet = useAppStore(s => s.planets.find(p => p.id === s.probe?.request.planetId));
  const holder = useRef<THREE.Group>(null);
  const body = useRef<THREE.Group>(null);
  const beacon = useRef<THREE.MeshBasicMaterial>(null);
  const scratch = useMemo(() => ({ planet: new THREE.Vector3(), at: new THREE.Vector3(), prev: new THREE.Vector3() }), []);

  useFrame(() => {
    if (!probe || !planet || !holder.current || !body.current) return;
    const angle = planet.initialAngle + sceneTime.current * planet.orbitSpeed;
    scratch.planet.set(Math.cos(angle) * planet.orbitRadius, 0, -Math.sin(angle) * planet.orbitRadius);
    const away = scratch.planet.clone().normalize();
    const { at, scale } = probeOffset([away.x, 0, away.z], probe.launchedAt, probe.returningAt, Date.now(), RETURN_MS);
    scratch.prev.copy(holder.current.position);
    scratch.at.set(at[0], at[1], at[2]).add(scratch.planet);
    holder.current.position.copy(scratch.at);
    holder.current.scale.setScalar(Math.max(scale, 0.0001));
    // Nose along the way it is going.
    if (scratch.prev.distanceToSquared(scratch.at) > 1e-8) body.current.lookAt(scratch.prev.lerp(scratch.at, 2));
    if (beacon.current) {
      const scanning = probe.returningAt === null && Date.now() - probe.launchedAt > 5000;
      beacon.current.color.set(scanning && Math.floor(Date.now() / 450) % 2 ? '#ffffff' : '#7fe7ff');
    }
  });

  if (!probe || !planet) return null;
  return (
    <group ref={holder} key={probe.launchedAt}>
      <Trail width={0.6} length={7} decay={1} color="#7fe7ff" attenuation={w => w * w}>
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
      </Trail>
      <Html position={[0, 0.3, 0]} center style={{ color: '#bfefff', fontSize: '13px', whiteSpace: 'nowrap', pointerEvents: 'none', textShadow: '0 0 6px #000' }}>
        탐사선
      </Html>
    </group>
  );
};
