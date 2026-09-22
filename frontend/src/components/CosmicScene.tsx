import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls, Sphere, Text, Stars, Ring, Billboard } from '@react-three/drei';
import { EffectComposer, Bloom } from '@react-three/postprocessing';
import { useAppStore, type Planet, type Moon } from '../store/appStore';
import { useRef } from 'react';
import * as THREE from 'three';

const MoonMesh = ({ moon }: { moon: Moon }) => {
  const ref = useRef<THREE.Group>(null);
  const meshRef = useRef<THREE.Mesh>(null);
  const setSelectedMoonId = useAppStore(s => s.setSelectedMoonId);

  useFrame((state) => {
    if (ref.current) ref.current.rotation.y = moon.initialAngle + state.clock.elapsedTime * moon.orbitSpeed;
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
        <Billboard position={[0, 0.6, 0]}>
          <Text fontSize={0.2} color="white" fillOpacity={0.8}>{moon.name}</Text>
        </Billboard>
      </group>
    </group>
  );
};

const PlanetMesh = ({ planet }: { planet: Planet }) => {
  const ref = useRef<THREE.Group>(null);
  const meshRef = useRef<THREE.Mesh>(null);
  const setSelected = useAppStore(s => s.setSelectedPlanetId);
  
  useFrame((state) => {
    if (ref.current) ref.current.rotation.y = planet.initialAngle + state.clock.elapsedTime * planet.orbitSpeed;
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
        <Billboard position={[0, 1.5, 0]}>
          <Text fontSize={0.35} color="white" fillOpacity={0.9}>{planet.name}</Text>
        </Billboard>
        {planet.moons.map(moon => <MoonMesh key={moon.id} moon={moon} />)}
      </group>
    </group>
  );
};

  const CameraRig = () => {
    const selectedPlanetId = useAppStore(s => s.selectedPlanetId);
    const alienEncounterPlanetId = useAppStore(s => s.alienEncounterPlanetId);
    const planets = useAppStore(s => s.planets);
    const { camera } = useThree();
    const controlsRef = useRef<any>(null);
    
    useFrame((state) => {
      const activePlanetId = alienEncounterPlanetId || selectedPlanetId;
      if (activePlanetId) {
        const planet = planets.find(p => p.id === activePlanetId);
        if (planet) {
          const angle = planet.initialAngle + state.clock.elapsedTime * planet.orbitSpeed;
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

export const CosmicScene = () => {
  const planets = useAppStore(s => s.planets);
  const username = useAppStore(s => s.username);
  const setDiaryOpen = useAppStore(s => s.setDiaryOpen);
  const selectedPlanetId = useAppStore(s => s.selectedPlanetId);
  
  return (
    <div className="absolute inset-0 z-0 bg-[#010103]">
      <Canvas camera={{ position: [0, 15, 30], fov: 45 }}>
        <color attach="background" args={['#010103']} />
        <ambientLight intensity={0.02} />
        <pointLight position={[0, 0, 0]} intensity={150} color="#ffaa00" distance={150} decay={2} />
        
        <CameraRig />
        
        <Stars radius={150} depth={50} count={3000} factor={4} saturation={0.5} fade speed={0.5} />
        
        <Sphere args={[2.5, 64, 64]} onClick={(e) => { 
          e.stopPropagation(); 
          if (!selectedPlanetId) setDiaryOpen(true); 
        }}>
          <meshBasicMaterial color="#ffcc00" />
        </Sphere>
        <Billboard position={[0, 3.5, 0]}>
          <Text fontSize={0.7} color="white">{username}</Text>
        </Billboard>
        
        {planets.map(p => <PlanetMesh key={p.id} planet={p} />)}

        <EffectComposer>
          <Bloom luminanceThreshold={0.5} mipmapBlur intensity={1.5} />
        </EffectComposer>
      </Canvas>
    </div>
  );
};
