import { useFrame } from '@react-three/fiber';
import { Html, Trail } from '@react-three/drei';
import { useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useAppStore } from '../store/appStore';
import type { SpaceEvent } from '../utils/spaceEvents';

const setCursor = (value: string) => { document.body.style.cursor = value; };

/** A comet crossing the system over the event's lifetime; clicking it takes the event. */
const Comet = ({ event }: { event: SpaceEvent }) => {
  const ref = useRef<THREE.Group>(null);
  const acceptEvent = useAppStore(s => s.acceptEvent);
  const from = useMemo(() => new THREE.Vector3(-46, 11, -28), []);
  const to = useMemo(() => new THREE.Vector3(46, 2, 18), []);
  useFrame(() => {
    if (!ref.current || !event.expiresAt) return;
    const progress = Math.min(1, (Date.now() - event.startedAt) / (event.expiresAt - event.startedAt));
    ref.current.position.lerpVectors(from, to, progress);
  });
  return (
    <group ref={ref} position={from}>
      <Trail width={3.2} length={10} color="#9fd8ff" attenuation={t => t * t} decay={1}>
        <mesh>
          <sphereGeometry args={[0.32, 24, 24]} />
          <meshBasicMaterial color="#eaf7ff" toneMapped={false} />
        </mesh>
      </Trail>
      {/* A generous invisible target: the head itself is tiny at this distance. */}
      <mesh
        onClick={e => { e.stopPropagation(); setCursor(''); acceptEvent(); }}
        onPointerOver={() => setCursor('pointer')}
        onPointerOut={() => setCursor('')}
      >
        <sphereGeometry args={[1.8, 12, 12]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>
      <Html position={[0, 1.4, 0]} center style={{ color: '#cfe9ff', fontSize: '16px', whiteSpace: 'nowrap', pointerEvents: 'none', textShadow: '0 0 8px #000' }}>혜성</Html>
    </group>
  );
};

/** Short streaks falling through the system again and again.
 *  Each starts above the top edge of the main view and ends below the bottom one, so none
 *  stops in mid-screen. Its trail starts afresh every pass (the key), or the jump back up
 *  would draw a line across the screen. */
const Meteor = ({ seed }: { seed: number }) => {
  const ref = useRef<THREE.Group>(null);
  const [pass, setPass] = useState(0);
  const path = useMemo(() => {
    const x = -34 + ((seed * 37) % 60);
    const z = -25 + ((seed * 53) % 35);
    // Checked against the main camera (0, 15, 30), fov 45: every start is just above the view, every end below it.
    return { start: new THREE.Vector3(x, 16, z), end: new THREE.Vector3(x + 14, -36, z + 12), period: 3.2 + (seed % 5) * 0.5, offset: seed * 0.7 };
  }, [seed]);
  useFrame(({ clock }) => {
    if (!ref.current) return;
    const elapsed = clock.elapsedTime + path.offset;
    const t = (elapsed % path.period) / path.period;
    ref.current.position.lerpVectors(path.start, path.end, t);
    const current = Math.floor(elapsed / path.period);
    if (current !== pass) setPass(current);
  });
  return (
    <group ref={ref} position={path.start}>
      <Trail key={pass} width={1} length={5} color="#f2e3b6" attenuation={t => t * t}>
        <mesh>
          <sphereGeometry args={[0.08, 8, 8]} />
          <meshBasicMaterial color="#fff6dc" toneMapped={false} />
        </mesh>
      </Trail>
    </group>
  );
};

const MeteorShower = () => (
  <>{[1, 2, 3, 4, 5, 6, 7].map(seed => <Meteor key={seed} seed={seed} />)}</>
);

/** A black hole at the edge of the system with a slowly turning accretion disc; clicking it takes the event. */
const BlackHole = () => {
  const discRef = useRef<THREE.Mesh>(null);
  const acceptEvent = useAppStore(s => s.acceptEvent);
  useFrame((_, delta) => {
    if (discRef.current) discRef.current.rotation.z += delta * 0.6;
  });
  return (
    <group position={[-22, 3, -26]} rotation={[0.5, 0, 0.2]}>
      <mesh
        onClick={e => { e.stopPropagation(); setCursor(''); acceptEvent(); }}
        onPointerOver={() => setCursor('pointer')}
        onPointerOut={() => setCursor('')}
      >
        <sphereGeometry args={[1.6, 48, 48]} />
        <meshBasicMaterial color="#000000" />
      </mesh>
      <mesh ref={discRef} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null}>
        <ringGeometry args={[1.9, 4.2, 96]} />
        <meshBasicMaterial color="#d9a27f" transparent opacity={0.45} side={THREE.DoubleSide} toneMapped={false} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} raycast={() => null}>
        <ringGeometry args={[1.62, 1.85, 96]} />
        <meshBasicMaterial color="#ffe2c4" transparent opacity={0.8} side={THREE.DoubleSide} toneMapped={false} />
      </mesh>
      <Html position={[0, 3.2, 0]} center style={{ color: '#f0d2bc', fontSize: '16px', whiteSpace: 'nowrap', pointerEvents: 'none', textShadow: '0 0 8px #000' }}>블랙홀</Html>
    </group>
  );
};

/** Scene pieces for the current space event. The eclipse itself is drawn on its planet. */
export const SpaceEventVisuals = () => {
  const activeEvent = useAppStore(s => s.activeEvent);
  if (!activeEvent) return null;
  if (activeEvent.kind === 'comet') return <Comet key={activeEvent.id} event={activeEvent} />;
  if (activeEvent.kind === 'meteor') return <MeteorShower />;
  if (activeEvent.kind === 'blackhole') return <BlackHole />;
  return null;
};
