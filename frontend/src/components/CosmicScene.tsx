import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { OrbitControls, Stars, Ring, Html } from '@react-three/drei';
import { getDifficultyColor, useAppStore, type Planet, type Moon } from '../store/appStore';
import { useEffect, useMemo, useRef, useState } from 'react';
import { PLANET_KINDS, generateClouds, generateGlow, generateRings, generateSunSurface, generateSurface, planetLook, type SurfacePixels } from '../utils/planetSurface';
import * as THREE from 'three';
import { SpaceEventVisuals } from './SpaceEventVisuals';
import { ProbeVisual } from './ProbeVisual';
import { useLazyTexture } from './lazyTexture';

type SceneTime = { current: number };

// three.js can't read CSS variables; keep in step with --bg in index.css.
const SCENE_BACKGROUND = '#0a0b0d';

// --- procedural textures ---------------------------------------------------

function textureFrom(pixels: SurfacePixels, wrap: THREE.Wrapping = THREE.RepeatWrapping): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = pixels.width;
  canvas.height = pixels.height;
  const context = canvas.getContext('2d');
  if (context) context.putImageData(new ImageData(new Uint8ClampedArray(pixels.data), pixels.width, pixels.height), 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = wrap;
  texture.anisotropy = 4;
  return texture;
}

/** Ring with UVs running from the inner edge (u=0) to the outer edge (u=1), so a 1-px-tall band texture maps radially. */
function radialRingGeometry(inner: number, outer: number): THREE.RingGeometry {
  const geometry = new THREE.RingGeometry(inner, outer, 160, 1);
  const position = geometry.attributes.position;
  const uv = geometry.attributes.uv;
  const point = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    point.fromBufferAttribute(position, i);
    uv.setXY(i, (point.length() - inner) / (outer - inner), 0.5);
  }
  return geometry;
}

const atmosphereVertex = `
  varying vec3 vNormal;
  varying vec3 vView;
  void main() {
    vNormal = normalize(normalMatrix * normal);
    vec4 viewPosition = modelViewMatrix * vec4(position, 1.0);
    vView = normalize(-viewPosition.xyz);
    gl_Position = projectionMatrix * viewPosition;
  }
`;
// Limb haze: brightens toward the edge of the disk (front faces, just above the surface).
const limbFragment = `
  uniform vec3 glowColor;
  uniform float intensity;
  varying vec3 vNormal;
  varying vec3 vView;
  void main() {
    float rim = 1.0 - max(dot(normalize(vNormal), normalize(vView)), 0.0);
    float alpha = pow(rim, 3.0) * intensity;
    gl_FragColor = vec4(glowColor * alpha, alpha);
  }
`;
// Halo: back faces of a larger shell, strongest at the planet's edge and fading to nothing outward.
const haloFragment = `
  uniform vec3 glowColor;
  uniform float intensity;
  varying vec3 vNormal;
  varying vec3 vView;
  void main() {
    float facing = clamp(-dot(normalize(vNormal), normalize(vView)), 0.0, 1.0);
    float alpha = pow(facing, 2.2) * intensity;
    gl_FragColor = vec4(glowColor * alpha, alpha);
  }
`;

const useGlowMaterial = (fragmentShader: string, color: string, intensity: number, side: THREE.Side) => {
  const material = useMemo(() => new THREE.ShaderMaterial({
    uniforms: { glowColor: { value: new THREE.Color(color) }, intensity: { value: intensity } },
    vertexShader: atmosphereVertex,
    fragmentShader,
    transparent: true,
    depthWrite: false,
    side,
    blending: THREE.AdditiveBlending,
  }), [fragmentShader, color, intensity, side]);
  useEffect(() => () => material.dispose(), [material]);
  return material;
};

/** Atmosphere: a haze on the limb plus a soft halo that fades out into space. */
const Atmosphere = ({ radius, color, intensity = 1, haloScale = 1.18 }: { radius: number; color: string; intensity?: number; haloScale?: number }) => {
  const limb = useGlowMaterial(limbFragment, color, 0.9 * intensity, THREE.FrontSide);
  const halo = useGlowMaterial(haloFragment, color, 1.1 * intensity, THREE.BackSide);
  return (
    <>
      <mesh scale={radius * 1.008} material={limb} raycast={() => null}>
        <sphereGeometry args={[1, 64, 64]} />
      </mesh>
      <mesh scale={radius * haloScale} material={halo} raycast={() => null}>
        <sphereGeometry args={[1, 64, 64]} />
      </mesh>
    </>
  );
};

// --- bodies -----------------------------------------------------------------

const MoonMesh = ({ moon, sceneTime }: { moon: Moon; sceneTime: SceneTime }) => {
  const ref = useRef<THREE.Group>(null);
  const meshRef = useRef<THREE.Mesh>(null);
  const setSelectedMoonId = useAppStore(s => s.setSelectedMoonId);
  // Colour follows difficulty and the current palette, not the colour stored when the moon was created.
  const moonColor = getDifficultyColor(moon.difficulty);
  // Moons are airless: grey rock, or ice for the occasional icy one. The orbit carries the difficulty colour.
  const moonKind = planetLook(moon.id, moonColor).kind === 'ice' ? 'ice' : 'rocky';
  const surface = useLazyTexture(`moon:${moon.id}`, `moon:${moon.id}:${moonKind}`,
    () => textureFrom(generateSurface(moon.id, moonColor, moonKind, 256, 128)));

  useFrame((_, delta) => {
    if (ref.current) ref.current.rotation.y = moon.initialAngle + sceneTime.current * moon.orbitSpeed;
    if (meshRef.current) meshRef.current.rotation.y += delta * 0.25;
  });

  return (
    <group ref={ref}>
      <Ring args={[moon.orbitRadius - 0.01, moon.orbitRadius + 0.01, 128]} rotation={[-Math.PI / 2, 0, 0]}>
        <meshBasicMaterial color={moonColor} opacity={0.3} transparent side={THREE.DoubleSide} />
      </Ring>
      <group position={[moon.orbitRadius, 0, 0]}>
        <mesh
          ref={meshRef}
          onClick={(e) => {
            e.stopPropagation();
            setSelectedMoonId(moon.id);
          }}
        >
          <sphereGeometry args={[0.25, 48, 48]} />
          {/* Grey until its surface is drawn (see lazyTexture). */}
          <meshStandardMaterial key={surface ? 'textured' : 'plain'} map={surface} color={surface ? '#ffffff' : '#8d949c'} roughness={0.95} metalness={0} />
        </mesh>
        <Html position={[0, 0.6, 0]} center style={{ color: 'white', fontSize: '15px', whiteSpace: 'nowrap', pointerEvents: 'none', textShadow: '0 0 6px #000' }}>{moon.name}</Html>
      </group>
    </group>
  );
};

const PLANET_RADIUS = 0.8;

const PlanetMesh = ({ planet, sceneTime }: { planet: Planet; sceneTime: SceneTime }) => {
  const ref = useRef<THREE.Group>(null);
  const surfaceRef = useRef<THREE.Mesh>(null);
  const cloudRef = useRef<THREE.Mesh>(null);
  const setSelected = useAppStore(s => s.setSelectedPlanetId);
  const eclipsed = useAppStore(s => s.activeEvent?.kind === 'eclipse' && s.activeEvent.planetId === planet.id);
  const planetColor = getDifficultyColor(planet.difficulty);

  const look = useMemo(() => planetLook(planet.id, planetColor, planet.surfaceKind), [planet.id, planetColor, planet.surfaceKind]);
  // Drawn one at a time between frames (lazyTexture); until then the planet is its kind's plain colour.
  const surface = useLazyTexture(`surface:${planet.id}`, `surface:${planet.id}:${look.kind}`,
    () => textureFrom(generateSurface(planet.id, planetColor, look.kind)));
  const clouds = useLazyTexture(`clouds:${planet.id}`, look.hasClouds ? `clouds:${planet.id}:${look.kind}` : null,
    () => textureFrom(generateClouds(planet.id, 512, 256, look.kind === 'ocean' ? 0.5 : 0.45)));
  const glow = useLazyTexture(`glow:${planet.id}`, look.glows ? `glow:${planet.id}` : null, () => textureFrom(generateGlow(planet.id)));
  const rings = useLazyTexture(`rings:${planet.id}`, look.hasRings ? `rings:${planet.id}:${planetColor}` : null,
    () => textureFrom(generateRings(planet.id, planetColor), THREE.ClampToEdgeWrapping));
  const placeholder = PLANET_KINDS.find(k => k.kind === look.kind)?.swatch ?? '#8d949c';
  const ringGeometry = useMemo(() => (look.hasRings ? radialRingGeometry(PLANET_RADIUS * 1.35, PLANET_RADIUS * 2.3) : null), [look.hasRings]);
  useEffect(() => () => {
    ringGeometry?.dispose();
  }, [ringGeometry]);

  useFrame((_, delta) => {
    if (ref.current) ref.current.rotation.y = planet.initialAngle + sceneTime.current * planet.orbitSpeed;
    if (surfaceRef.current) surfaceRef.current.rotation.y += delta * 0.18;
    if (cloudRef.current) cloudRef.current.rotation.y += delta * 0.23;
  });

  return (
    <group ref={ref}>
      <Ring args={[planet.orbitRadius - 0.02, planet.orbitRadius + 0.02, 256]} rotation={[-Math.PI / 2, 0, 0]}>
        {/* The surface keeps its own colours; the orbit and the glow carry the difficulty colour. */}
        <meshBasicMaterial color={planetColor} opacity={0.22} transparent side={THREE.DoubleSide} />
      </Ring>
      <group position={[planet.orbitRadius, 0, 0]}>
        {/* Axial tilt and size: surface, clouds and rings share them. */}
        <group rotation={[0, 0, look.tilt]} scale={look.scale}>
          <mesh
            ref={surfaceRef}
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
            <sphereGeometry args={[PLANET_RADIUS, 96, 96]} />
            {/* Rebuilt when a map arrives: three.js compiles a material for the maps it has. */}
            <meshStandardMaterial
              key={`${surface ? 'map' : 'plain'}-${glow ? 'glow' : 'dark'}`}
              map={surface}
              color={surface ? '#ffffff' : placeholder}
              roughness={look.kind === 'gas' ? 0.75 : look.kind === 'ocean' ? 0.6 : 0.9}
              metalness={0}
              emissiveMap={glow}
              emissive={glow ? '#ffffff' : '#000000'}
              emissiveIntensity={glow ? 1.4 : 0}
            />
          </mesh>
          {clouds && (
            <mesh ref={cloudRef} scale={1.015} raycast={() => null}>
              <sphereGeometry args={[PLANET_RADIUS, 96, 96]} />
              <meshStandardMaterial map={clouds} transparent depthWrite={false} roughness={1} />
            </mesh>
          )}
          {look.atmosphere && <Atmosphere radius={PLANET_RADIUS} color={look.atmosphere} />}
          {eclipsed && (
            <>
              {/* Eclipse: the planet goes dark with a bright rim. */}
              <mesh scale={1.02} raycast={() => null}>
                <sphereGeometry args={[PLANET_RADIUS, 64, 64]} />
                <meshBasicMaterial color="#000000" transparent opacity={0.72} depthWrite={false} />
              </mesh>
              <Atmosphere radius={PLANET_RADIUS * 1.02} color="#bfe0ff" intensity={1.8} haloScale={1.45} />
            </>
          )}
          {rings && ringGeometry && (
            <mesh geometry={ringGeometry} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null}>
              <meshStandardMaterial map={rings} transparent side={THREE.DoubleSide} depthWrite={false} roughness={1} />
            </mesh>
          )}
        </group>
        <Html position={[0, 1.6 * Math.max(1, look.scale), 0]} center style={{ color: 'white', fontSize: '19px', fontWeight: 500, whiteSpace: 'nowrap', pointerEvents: 'none', textShadow: '0 0 8px #000' }}>{planet.name}</Html>
        {planet.moons.map(moon => <MoonMesh key={moon.id} moon={moon} sceneTime={sceneTime} />)}
      </group>
    </group>
  );
};

const Sun = ({ onClick }: { onClick: (e: ThreeEvent<MouseEvent>) => void }) => {
  const meshRef = useRef<THREE.Mesh>(null);
  const surface = useMemo(() => textureFrom(generateSunSurface()), []);
  useEffect(() => () => surface.dispose(), [surface]);
  useFrame((_, delta) => {
    if (meshRef.current) meshRef.current.rotation.y += delta * 0.03;
  });
  return (
    <>
      <mesh ref={meshRef} onClick={onClick}>
        <sphereGeometry args={[2.5, 96, 96]} />
        <meshBasicMaterial map={surface} toneMapped={false} />
      </mesh>
      <Atmosphere radius={2.5} color="#ffb347" intensity={1.6} haloScale={1.4} />
    </>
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
          
          // View from the sun's side, turned ~40° so the planet shows a lit three-quarter phase
          // instead of its night side. 외계인 조우 시 카메라를 훨씬 더 가깝게(밀착) 당김
          const toSun = new THREE.Vector3(-x, 0, -z).normalize().applyAxisAngle(new THREE.Vector3(0, 1, 0), 0.7);
          const distance = alienEncounterPlanetId ? 1.9 : 5.8;
          const cameraOffset = new THREE.Vector3(x, 0, z)
            .addScaledVector(toSun, distance)
            .add(new THREE.Vector3(0, alienEncounterPlanetId ? 0.5 : 2, 0));
          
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

const SceneContent = () => {
  const sceneTime = useRef(0);
  const planets = useAppStore(s => s.planets);
  const username = useAppStore(s => s.username);
  const openPractice = useAppStore(s => s.openPractice);
  const selectedPlanetId = useAppStore(s => s.selectedPlanetId);

  // R3F resets its clock when frameloop changes; keep the orbit time across pauses.
  useFrame((_, delta) => {
    sceneTime.current += delta;
  }, -1);

  return (
    <>
        <color attach="background" args={[SCENE_BACKGROUND]} />
        {/* Faint fill so night sides keep a hint of their colour; the sun lights every orbit equally (no falloff). */}
        <ambientLight intensity={0.2} />
        <pointLight position={[0, 0, 0]} intensity={3.2} color="#fff1d6" decay={0} />
        
        <CameraRig sceneTime={sceneTime} />
        
        <Stars radius={150} depth={50} count={3000} factor={4} saturation={0} fade speed={0.5} />
        
        {/* The sun is "me": clicking it opens today's review. */}
        <Sun onClick={(e) => {
          e.stopPropagation();
          if (!selectedPlanetId) openPractice({ kind: 'today' });
        }} />
        <Html position={[0, 0, 0]} center style={{ pointerEvents: 'none' }}>
          <div className="sun-halo" aria-hidden="true" />
        </Html>
        <Html position={[0, 3.5, 0]} center style={{ color: 'white', fontSize: '23px', whiteSpace: 'nowrap', pointerEvents: 'none' }}>{username}</Html>
        
        {planets.map(p => <PlanetMesh key={p.id} planet={p} sceneTime={sceneTime} />)}
        {!selectedPlanetId && <SpaceEventVisuals sceneTime={sceneTime} />}
        <ProbeVisual sceneTime={sceneTime} />

    </>
  );
};

export const CosmicScene = ({ paused = false }: { paused?: boolean }) => {
  // If the graphics card drops the 3D canvas (driver reset, out of memory), start a fresh one
  // instead of leaving a blank white screen.
  const [generation, setGeneration] = useState(0);
  return (
    <div className="absolute inset-0 z-0 bg-base">
      <Canvas
        key={generation}
        camera={{ position: [0, 15, 30], fov: 45 }}
        frameloop={paused ? 'never' : 'always'}
        onCreated={({ gl }) => {
          gl.domElement.addEventListener('webglcontextlost', (event) => {
            event.preventDefault();
            window.setTimeout(() => setGeneration(g => g + 1), 300);
          }, { once: true });
        }}
      >
        <SceneContent />
      </Canvas>
    </div>
  );
};
