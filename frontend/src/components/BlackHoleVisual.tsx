import { useFrame, useThree } from '@react-three/fiber';
import { Billboard, Html, useFBO } from '@react-three/drei';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useAppStore } from '../store/appStore';
import type { SpaceEvent } from '../utils/spaceEvents';

const setCursor = (value: string) => { document.body.style.cursor = value; };

/** Size of the square the black hole is drawn on, in world units. The shader works in -1..1. */
const SIZE = 12;
const HALF = SIZE / 2;
// Kept in step with the shader: shadow radius, disc edges and how far the disc is tipped toward us.
const RS = 0.23;
const ROUT = 0.97;
/** The disc lies in the plane of the planets' orbits, tipped a little; how open it looks depends on the camera. */
const DISC_NORMAL = new THREE.Vector3(0, 1, 0).applyEuler(new THREE.Euler(0.18, 0, 0.1)).normalize();
/** Never quite edge-on, never face-on. */
const MIN_TILT = 0.08;
const MAX_TILT = 0.7;
type DiscView = { tilt: number };

const vertexShader = /* glsl */ `
  varying vec2 vP;
  void main() {
    vP = uv * 2.0 - 1.0;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

/** A black hole after the scientists' renderings: a dark shadow inside a glowing golden halo
 *  (the far side of the disc bent round by gravity) and a thin fiery disc crossing in front.
 *  Output is premultiplied; the scene behind is bent round the hole (lensing). */
const fragmentShader = /* glsl */ `
  uniform float uTime;
  uniform sampler2D uScene;
  uniform vec2 uCenter;
  uniform float uShadowPx;
  uniform vec2 uResolution;
  uniform float uExposure;
  uniform float uTilt;
  varying vec2 vP;
  const float RS = ${RS.toFixed(3)};
  const float ROUT = ${ROUT.toFixed(3)};

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = hash(i), b = hash(i + vec2(1.0, 0.0)), c = hash(i + vec2(0.0, 1.0)), d = hash(i + vec2(1.0, 1.0));
    return a + (b - a) * u.x + (c - a) * u.y + (a - b - c + d) * u.x * u.y;
  }
  float fbm(vec2 p) {
    float v = 0.0, a = 0.5;
    for (int i = 0; i < 5; i++) { v += a * noise(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; }
    return v;
  }

  // The scene behind is captured before tone mapping, so it gets the same ACES curve and sRGB step here.
  vec3 rrtOdt(vec3 v) { vec3 a = v * (v + 0.0245786) - 0.000090537; vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081; return a / b; }
  vec3 toScreen(vec3 c) {
    const mat3 inM = mat3(vec3(0.59719, 0.07600, 0.02840), vec3(0.35458, 0.90834, 0.13383), vec3(0.04823, 0.01566, 0.83777));
    const mat3 outM = mat3(vec3(1.60475, -0.10208, -0.00327), vec3(-0.53108, 1.10813, -0.07276), vec3(-0.07367, -0.00605, 1.07602));
    c = clamp(outM * rrtOdt(inM * (c * uExposure / 0.6)), 0.0, 1.0);
    return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
  }

  float sq(float v) { return v * v; }

  // Heat to colour: deep orange, then gold, then white-hot.
  vec3 fire(float h) { return vec3(clamp(h * 1.15, 0.0, 1.0), clamp(h * 0.78 - 0.16, 0.0, 1.0), clamp(h * 0.55 - 0.5, 0.0, 1.0)); }

  void main() {
    vec2 p = vP;
    float r = length(p);
    float phi = atan(p.y, p.x);
    float heat = 0.0;

    // The far side and underside of the disc, bent by gravity into a full halo round the shadow,
    // sitting a little high; tangled wisps flow round it.
    float u = (length(vec2(p.x, p.y - RS * 0.06)) - RS * 1.02) / (RS * 0.78);
    if (u > 0.0) {
      float prof = smoothstep(0.0, 0.05, u) * (1.0 - smoothstep(0.55, 1.0, u)) * (1.0 - 0.35 * clamp(u, 0.0, 1.0));
      vec2 c = vec2(cos(phi + uTime * 0.12), sin(phi + uTime * 0.12));
      float q = fbm(c * 3.0 + vec2(u * 6.0, u * 2.0));
      float n = fbm(c * 2.6 + vec2(u * 12.0 + q * 1.8, u * 3.0 + q * 1.2));
      float wisps = 0.12 + 5.76 * pow(n, 3.2);
      heat += prof * (wisps * (0.8 + 0.2 * abs(sin(phi))) * 1.6 + 0.25) * (1.0 - 0.35 * smoothstep(0.1, 0.5, uTilt));
      heat += exp(-max(u - 0.7, 0.0) / 0.25) * 0.12 * step(RS, r);
    }
    heat += exp(-sq((r - RS) / 0.004)) * 1.6;
    // Inside the shadow: almost black, with one faint inner ring.
    if (r < RS * 0.97) heat = exp(-sq((r - RS * 0.88) / 0.003)) * 0.35 + 0.06;
    float shadow = 1.0 - smoothstep(RS * 0.97, RS, r);

    // The thin disc seen almost edge-on; its near side crosses in front of the shadow.
    float dz = -p.y / uTilt;
    float rad = length(vec2(p.x, dz));
    float x = (rad - RS * 1.15) / (ROUT - RS * 1.15);
    if (x > 0.0 && x < 1.0 && (dz > 0.0 || r > RS)) {
      float prof = pow(1.0 - x, 1.4) * smoothstep(0.0, 0.03, x);
      // Inner gas turns faster than outer gas.
      float pd = atan(dz, p.x) + uTime * 0.3 / pow(max(rad, 0.2), 1.5);
      vec2 c = vec2(cos(pd), sin(pd));
      float dq = fbm(c * 3.0 + vec2(rad * 5.0, 0.0));
      float n = fbm(vec2(rad * 16.0, rad * 2.5) + c * 2.2 + vec2(dq * 1.6, dq));
      float wisps = 0.2 + 5.4 * pow(n, 3.0);
      float dop = 1.0 - 0.3 * p.x / max(rad, 0.001);
      // Seen edge-on the light piles up into a thin bright line; opened out it spreads.
      heat += prof * wisps * dop * 2.3 * pow(0.1 / uTilt, 0.75) * (1.0 + 1.2 * exp(-(rad - RS) / 0.15));
    }

    float outside = step(RS * 0.98, r);
    heat += exp(-max(r - RS, 0.0) / 0.12) * 0.3 * outside
          + exp(-abs(p.y) / (0.025 + 0.25 * uTilt)) * exp(-abs(p.x) / 0.5) * 0.25
          + exp(-max(r - RS, 0.0) / 0.3) * 0.12 * outside;
    vec3 col = fire(heat);
    col = col / (1.0 + col * 0.15);
    col *= 1.0 - smoothstep(0.9, 1.0, r);
    float a = clamp(max(shadow, max(col.r, max(col.g, col.b))), 0.0, 1.0);

    // Gravitational lensing: light from behind is bent round the hole, so stars and the planet
    // next to it smear into arcs, with a mirrored image just outside the shadow.
    vec2 d = gl_FragCoord.xy - uCenter;
    float rp = max(length(d), 1.0);
    float einstein = uShadowPx * 1.6;
    float lens = 1.0 - smoothstep(0.5, 0.95, r);
    vec2 bent = uCenter + d * (1.0 - einstein * einstein / (rp * rp));
    vec2 src = clamp(mix(gl_FragCoord.xy, bent, lens), vec2(0.5), uResolution - 0.5);
    vec3 behind = toScreen(texture2D(uScene, src / uResolution).rgb);
    // A little dimmer close in, where the bent light is spread thin.
    behind *= 0.55 + 0.45 * smoothstep(RS, 0.45, r);
    gl_FragColor = vec4(col + (1.0 - a) * lens * behind, 1.0 - (1.0 - a) * (1.0 - lens));
  }
`;

/** Where a record falling in sits at progress t (0 = far out, 1 = gone), in the black hole's own
 *  frame: x to the right, y up, z toward the camera. It spirals in along the disc, faster near the middle. */
const spiralPoint = (t: number, startAngle: number, tilt: number) => {
  const radius = (ROUT * 0.95 - (ROUT * 0.95 - RS * 0.9) * Math.pow(t, 1.7)) * HALF;
  // Turning counter to the bright (approaching) left side: angle grows, so the near side moves left.
  const angle = startAngle + 1.2 * t + 5.5 * Math.pow(t, 3);
  const dx = Math.cos(angle) * radius;
  const dz = Math.sin(angle) * radius;
  return { x: dx, y: -dz * tilt, z: dz * Math.sqrt(1 - tilt * tilt), radius, behind: dz < 0 };
};

const FALL_SECONDS = 9;

/** One forgotten record drifting into the black hole again and again, with its title on it. */
const FallingRecord = ({ title, index, count, source, view }: { title: string; index: number; count: number; source: THREE.Vector3; view: { current: DiscView } }) => {
  const group = useRef<THREE.Group>(null);
  const card = useRef<THREE.Mesh>(null);
  const label = useRef<HTMLDivElement>(null);
  const startAngle = (index / count) * Math.PI * 2 + 0.6;
  const offset = (index / count) * FALL_SECONDS;
  const material = useRef<THREE.MeshBasicMaterial>(null);
  const hot = useMemo(() => new THREE.Color('#ff7a2e'), []);
  const cool = useMemo(() => new THREE.Color('#fff4e6'), []);
  useFrame(({ clock }) => {
    if (!group.current || !card.current || !material.current) return;
    const t = ((clock.elapsedTime + offset) % FALL_SECONDS) / FALL_SECONDS;
    const pos = spiralPoint(t, startAngle, view.current.tilt);
    // Torn off the planet first, then caught by the disc.
    const pull = THREE.MathUtils.smoothstep(t, 0, 0.3);
    group.current.position.set(
      THREE.MathUtils.lerp(source.x, pos.x, pull),
      THREE.MathUtils.lerp(source.y, pos.y, pull),
      THREE.MathUtils.lerp(source.z, pos.z, pull),
    );
    // Stretched along its path and squeezed as it nears the middle, then gone.
    const near = Math.pow(t, 2.5);
    const shrink = 1 - 0.85 * near;
    card.current.scale.set(shrink * (1 + 2.2 * near), shrink * (1 - 0.6 * near), 1);
    card.current.rotation.z = Math.atan2(pos.y, pos.x) + Math.PI / 2;
    const hidden = pos.behind && pos.radius < RS * 1.4 * HALF;
    const fadeIn = Math.min(1, t / 0.08);
    const fadeOut = 1 - THREE.MathUtils.smoothstep(t, 0.82, 0.97);
    const opacity = hidden ? 0 : fadeIn * fadeOut;
    material.current.opacity = opacity * 0.9;
    material.current.color.copy(cool).lerp(hot, near);
    if (label.current) {
      label.current.style.opacity = String(opacity * (1 - near));
      label.current.style.transform = `scale(${0.7 + 0.3 * shrink})`;
    }
  });
  return (
    <group ref={group}>
      <mesh ref={card} raycast={() => null}>
        <planeGeometry args={[0.5, 0.34]} />
        <meshBasicMaterial ref={material} color="#fff4e6" transparent toneMapped={false} depthWrite={false} />
      </mesh>
      <Html center position={[0, 0.32, 0]} style={{ pointerEvents: 'none' }}>
        <div ref={label} style={{ color: '#ffe6cf', fontSize: '12px', whiteSpace: 'nowrap', maxWidth: '160px', overflow: 'hidden', textOverflow: 'ellipsis', textShadow: '0 0 6px #000, 0 0 2px #000' }}>{title}</div>
      </Html>
    </group>
  );
};

/** Bits of dust spiralling in with the records. */
const Dust = ({ view }: { view: { current: DiscView } }) => {
  const COUNT = 260;
  const seeds = useMemo(() => Array.from({ length: COUNT }, (_, i) => ({ angle: (i * 2.399) % (Math.PI * 2), phase: (i * 0.618) % 1, speed: 0.07 + ((i * 37) % 10) * 0.006 })), []);
  const points = useRef<THREE.Points>(null);
  const initial = useMemo(() => new Float32Array(COUNT * 3), []);
  useFrame(({ clock }) => {
    const attribute = points.current?.geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
    if (!attribute) return;
    const positions = attribute.array as Float32Array;
    seeds.forEach((s, i) => {
      const t = (clock.elapsedTime * s.speed + s.phase) % 1;
      const pos = spiralPoint(t, s.angle, view.current.tilt);
      const hide = pos.behind && pos.radius < RS * 1.4 * HALF;
      positions[i * 3] = hide ? 0 : pos.x;
      positions[i * 3 + 1] = hide ? 0 : pos.y;
      positions[i * 3 + 2] = hide ? -50 : pos.z;
    });
    attribute.needsUpdate = true;
  });
  return (
    <points ref={points} raycast={() => null} frustumCulled={false}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[initial, 3]} />
      </bufferGeometry>
      <pointsMaterial color="#ffc79a" size={0.05} transparent opacity={0.7} blending={THREE.AdditiveBlending} depthWrite={false} toneMapped={false} />
    </points>
  );
};

const PLANET_GAP = 3.2;

/** The black hole event: it opens right beside the planet that holds the most forgotten records,
 *  follows it round its orbit and pulls those records off it. Clicking it takes the event. */
export const BlackHole = ({ event, sceneTime }: { event: SpaceEvent; sceneTime: { current: number } }) => {
  const acceptEvent = useAppStore(s => s.acceptEvent);
  const records = useAppStore(s => s.knowledgeRecords);
  const planets = useAppStore(s => s.planets);
  const { camera } = useThree();
  const holder = useRef<THREE.Group>(null);
  const roll = useRef<THREE.Group>(null);
  const view = useRef<DiscView>({ tilt: 0.3 });
  const shader = useRef<THREE.ShaderMaterial>(null);
  const fbo = useFBO();
  const uniforms = useMemo(() => ({
    uTime: { value: 0 }, uScene: { value: null as THREE.Texture | null }, uCenter: { value: new THREE.Vector2() },
    uShadowPx: { value: 1 }, uResolution: { value: new THREE.Vector2(1, 1) }, uExposure: { value: 1 }, uTilt: { value: 0.3 },
  }), []);
  /** The victim planet as seen from the black hole, in the black hole's camera-facing frame. */
  const source = useMemo(() => new THREE.Vector3(-HALF * 0.6, 0, 0), []);
  const scratch = useMemo(() => ({ planet: new THREE.Vector3(), right: new THREE.Vector3(), back: new THREE.Vector3(), q: new THREE.Quaternion(), a: new THREE.Vector3(), b: new THREE.Vector3(), n: new THREE.Vector3(), z: new THREE.Vector3(0, 0, 1) }), []);

  const { titles, planet } = useMemo(() => {
    const byId = new Map(records.map(r => [r.id, r]));
    const picked = event.recordIds.map(id => byId.get(id)).filter((r): r is NonNullable<typeof r> => Boolean(r));
    const count = new Map<string, number>();
    for (const r of picked) {
      const owner = planets.find(p => p.moons.some(m => m.id === r.moonId));
      if (owner) count.set(owner.id, (count.get(owner.id) ?? 0) + 1);
    }
    const best = [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    return {
      titles: picked.length > 0 ? picked.slice(0, 6).map(r => r.title) : ['기록'],
      planet: planets.find(p => p.id === best) ?? planets[0] ?? null,
    };
  }, [records, planets, event.recordIds]);

  useFrame(({ clock, gl, scene }) => {
    if (!holder.current || !shader.current) return;
    const u = shader.current.uniforms;
    u.uTime.value = clock.elapsedTime;
    const { planet: at, right, back, q } = scratch;
    if (planet) {
      const angle = planet.initialAngle + sceneTime.current * planet.orbitSpeed;
      at.set(Math.cos(angle) * planet.orbitRadius, 0, -Math.sin(angle) * planet.orbitRadius);
    } else {
      at.set(-16, 2, -20);
    }
    // Beside the planet on screen, on the side away from the sun, and a little behind it so the planet stays in front.
    right.set(1, 0, 0).applyQuaternion(camera.quaternion);
    const side = at.dot(right) < 0 ? -1 : 1;
    back.subVectors(at, camera.position).normalize();
    holder.current.position.copy(at).addScaledVector(right, side * PLANET_GAP).addScaledVector(back, 1.2);
    holder.current.position.y += 0.3;
    // How the disc looks from here: how open it is, and which way its axis points on screen.
    q.copy(camera.quaternion).invert();
    const n = scratch.n.copy(DISC_NORMAL).applyQuaternion(q);
    if (n.z < 0) n.negate();
    const tilt = THREE.MathUtils.clamp(n.z, MIN_TILT, MAX_TILT);
    const angle = Math.atan2(-n.x, n.y);
    view.current.tilt = tilt;
    u.uTilt.value = tilt;
    if (roll.current) roll.current.rotation.z = angle;
    source.subVectors(at, holder.current.position).applyQuaternion(q).applyAxisAngle(scratch.z, -angle);

    // Where the hole sits on screen and how big its shadow is there, in drawing-buffer pixels.
    gl.getDrawingBufferSize(u.uResolution.value);
    const res = u.uResolution.value as THREE.Vector2;
    const { a: center, b: edge } = scratch;
    center.copy(holder.current.position).project(camera);
    edge.copy(holder.current.position).addScaledVector(right, RS * HALF).project(camera);
    u.uCenter.value.set((center.x + 1) * 0.5 * res.x, (center.y + 1) * 0.5 * res.y);
    u.uShadowPx.value = Math.hypot((edge.x - center.x) * 0.5 * res.x, (edge.y - center.y) * 0.5 * res.y);
    u.uExposure.value = gl.toneMappingExposure;

    // Capture everything else (the hole hidden) for the lens to bend.
    if (fbo.width !== res.x || fbo.height !== res.y) fbo.setSize(res.x, res.y);
    holder.current.visible = false;
    gl.setRenderTarget(fbo);
    gl.render(scene, camera);
    gl.setRenderTarget(null);
    holder.current.visible = true;
    u.uScene.value = fbo.texture;
  });

  return (
    <group ref={holder}>
      <Billboard>
        <group ref={roll}>
          <mesh raycast={() => null} renderOrder={-10}>
            <planeGeometry args={[SIZE, SIZE]} />
            <shaderMaterial
              ref={shader} vertexShader={vertexShader} fragmentShader={fragmentShader} uniforms={uniforms}
              transparent depthWrite={false} toneMapped={false}
              blending={THREE.CustomBlending} blendSrc={THREE.OneFactor} blendDst={THREE.OneMinusSrcAlphaFactor} blendSrcAlpha={THREE.OneFactor} blendDstAlpha={THREE.OneMinusSrcAlphaFactor}
            />
          </mesh>
          <Dust view={view} />
          {titles.map((title, i) => <FallingRecord key={`${i}-${title}`} title={title} index={i} count={titles.length} source={source} view={view} />)}
          <mesh
            onClick={e => { e.stopPropagation(); setCursor(''); acceptEvent(); }}
            onPointerOver={() => setCursor('pointer')}
            onPointerOut={() => setCursor('')}
          >
            <circleGeometry args={[RS * HALF * 3, 32]} />
            <meshBasicMaterial transparent opacity={0} depthWrite={false} />
          </mesh>
        </group>
        <Html position={[0, RS * HALF + 1.2, 0]} center style={{ color: '#f0d2bc', fontSize: '15px', whiteSpace: 'nowrap', pointerEvents: 'none', textShadow: '0 0 8px #000' }}>블랙홀</Html>
      </Billboard>
    </group>
  );
};
