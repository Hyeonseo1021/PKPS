import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls, Sphere, Stars, Ring, Html } from '@react-three/drei';
import { EffectComposer, Bloom } from '@react-three/postprocessing';
import { useAppStore, type Planet, type Moon } from '../store/appStore';
import { useRef } from 'react';
import * as THREE from 'three';

type SceneTime = { current: number };

const SceneClock = ({ sceneTime }: { sceneTime: SceneTime }) => {
  // R3F resets its clock when frameloop changes; keep the orbit time across pauses.
  useFrame((_, delta) => {
    sceneTime.current += delta;
  }, -1);
  return null;
};

const MoonMesh = ({ moon, sceneTime }: { moon: Moon; sceneTime: SceneTime }) => {
  const ref = useRef<THREE.Group>(null);
  const meshRef = useRef<THREE.Mesh>(null);
  const setSelectedMoonId = useAppStore(s => s.setSelectedMoonId);

  useFrame(() => {
    if (ref.current) ref.current.rotation.y = moon.initialAngle + sceneTime.current * moon.orbitSpeed;
    if (meshRef.current) meshRef.current.rotation.y += 0.05;
  });

  return (
    <group ref={ref}>
      <Ring args={[moon.orbitRadius - 0.01, moon.orbitRadius + 0.01, 128]} rotation={[-Math.PI / 2, 0, 0]}>
        <meshBasicMaterial color={moon.color} opacity={0.15} transparent side={THREE.DoubleSide} />
      </Ring>
      <group position={[moon.orbitRadius, 0, 0]}>
        <Sphere 
          ref={meshRef} 
          args={[0.25, 32, 32]} 
          onClick={(e) => { 
            e.stopPropagation(); 
            setSelectedMoonId(moon.id);
          }}
        >
          <meshPhysicalMaterial color="#111" emissive={moon.color} emissiveIntensity={2.0} roughness={0.6} metalness={0.8} clearcoat={0.5} />
        </Sphere>
        <Html position={[0, 0.6, 0]} center style={{ color: 'white', fontSize: '11px', whiteSpace: 'nowrap', pointerEvents: 'none' }}>{moon.name}</Html>
      </group>
    </group>
  );
};

const PlanetMesh = ({ planet, sceneTime }: { planet: Planet; sceneTime: SceneTime }) => {
  const ref = useRef<THREE.Group>(null);
  const meshRef = useRef<THREE.Mesh>(null);
  const setSelected = useAppStore(s => s.setSelectedPlanetId);
  
  useFrame(() => {
    if (ref.current) ref.current.rotation.y = planet.initialAngle + sceneTime.current * planet.orbitSpeed;
    if (meshRef.current) meshRef.current.rotation.y += 0.02;
  });

  return (
    <group ref={ref}>
      <Ring args={[planet.orbitRadius - 0.02, planet.orbitRadius + 0.02, 256]} rotation={[-Math.PI / 2, 0, 0]}>
        <meshBasicMaterial color={planet.color} opacity={0.1} transparent side={THREE.DoubleSide} />
      </Ring>
      <group position={[planet.orbitRadius, 0, 0]}>
        <Sphere 
          ref={meshRef} 
          args={[0.8, 64, 64]} 
          onClick={(e) => { 
            e.stopPropagation(); 
            const currentSelected = useAppStore.getState().selectedPlanetId;
            if (currentSelected === planet.id) {
              useAppStore.getState().setAlienEncounterPlanetId(planet.id);
            } else {
              setSelected(planet.id); 
            }
          }}
        >
          <meshPhysicalMaterial color="#0a0a0a" emissive={planet.color} emissiveIntensity={1.5} roughness={0.8} metalness={0.2} clearcoat={0.2} />
        </Sphere>
        <Html position={[0, 1.5, 0]} center style={{ color: 'white', fontSize: '14px', whiteSpace: 'nowrap', pointerEvents: 'none' }}>{planet.name}</Html>
        {planet.moons.map(moon => <MoonMesh key={moon.id} moon={moon} sceneTime={sceneTime} />)}
      </group>
    </group>
  );
};

  const CameraRig = ({ sceneTime }: { sceneTime: SceneTime }) => {
    const selectedPlanetId = useAppStore(s => s.selectedPlanetId);
    const alienEncounterPlanetId = useAppStore(s => s.alienEncounterPlanetId);
    const planets = useAppStore(s => s.planets);
    const { camera } = useThree();
    const controlsRef = useRef<any>(null);
    
    useFrame(() => {
      const activePlanetId = alienEncounterPlanetId || selectedPlanetId;
      if (activePlanetId) {
        const planet = planets.find(p => p.id === activePlanetId);
        if (planet) {
          const angle = planet.initialAngle + sceneTime.current * planet.orbitSpeed;
          const x = Math.cos(angle) * planet.orbitRadius;
          const z = -Math.sin(angle) * planet.orbitRadius;
          const target = new THREE.Vector3(x, 0, z);
          
          // 외계인 조우 시 카메라를 훨씬 더 가깝게(밀착) 당김
          const cameraOffset = alienEncounterPlanetId 
            ? new THREE.Vector3(x + 1.2, 0.5, z + 1.5)
            : new THREE.Vector3(x + 3, 2, z + 5);
          
          camera.position.lerp(cameraOffset, 0.05);
        if (controlsRef.current) {
          controlsRef.current.target.lerp(target, 0.05);
          controlsRef.current.update();
        }
      }
    } else {
      // 선택 해제 시 중앙(항성)으로 카메라 복귀
      camera.position.lerp(new THREE.Vector3(0, 15, 30), 0.05);
      if (controlsRef.current) {
        controlsRef.current.target.lerp(new THREE.Vector3(0, 0, 0), 0.05);
        controlsRef.current.update();
      }
    }
  });

  return <OrbitControls ref={controlsRef} enablePan={false} enableZoom={true} enableRotate={true} maxDistance={100} minDistance={2} />;
};

export const CosmicScene = ({ paused = false }: { paused?: boolean }) => {
  const sceneTime = useRef(0);
  const planets = useAppStore(s => s.planets);
  const username = useAppStore(s => s.username);
  const setDiaryOpen = useAppStore(s => s.setDiaryOpen);
  const selectedPlanetId = useAppStore(s => s.selectedPlanetId);
  
  return (
    <div className="absolute inset-0 z-0 bg-[#010103]">
      <Canvas camera={{ position: [0, 15, 30], fov: 45 }} frameloop={paused ? 'never' : 'always'}>
        <color attach="background" args={['#010103']} />
        <ambientLight intensity={0.02} />
        <pointLight position={[0, 0, 0]} intensity={150} color="#ffaa00" distance={150} decay={2} />
        
        <SceneClock sceneTime={sceneTime} />
        <CameraRig sceneTime={sceneTime} />
        
        <Stars radius={150} depth={50} count={3000} factor={4} saturation={0.5} fade speed={0.5} />
        
        <Sphere args={[2.5, 64, 64]} onClick={(e) => {
          e.stopPropagation();
          if (!selectedPlanetId) setDiaryOpen(true);
        }}>
          <meshBasicMaterial color="#ffcc00" />
        </Sphere>
        <Html position={[0, 3.5, 0]} center style={{ color: 'white', fontSize: '18px', whiteSpace: 'nowrap', pointerEvents: 'none' }}>{username}</Html>
        
        {planets.map(p => <PlanetMesh key={p.id} planet={p} sceneTime={sceneTime} />)}

        <EffectComposer>
          <Bloom luminanceThreshold={0.5} mipmapBlur intensity={1.5} />
        </EffectComposer>

      </Canvas>
    </div>
  );
};
