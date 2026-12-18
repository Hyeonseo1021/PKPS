import { useFrame, useThree } from '@react-three/fiber';
import { Billboard, Html, useFBO } from '@react-three/drei';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useAppStore } from '../store/appStore';
import type { SpaceEvent } from '../utils/spaceEvents';

const setCursor = (value: string) => { document.body.style.cursor = value; };

// The black hole is ray traced in its own units, where the event horizon has radius 1.
/** World size of one unit (the horizon radius). */
const UNIT = 0.5;
/** Light is traced inside this sphere; outside it the bending is faded out. */
const BOUND = 14;
/** Inner and outer edges of the glowing disc of gas. */
const DISC_IN = 2.6;
const DISC_OUT = 11;
/** The disc lies close to the plane of the planets' orbits, tipped a little. */
const DISC_TILT = new THREE.Euler(0.18, 0, 0.1);
/** How far a planet sits from the hole, in world units. */
const PLANET_GAP = 3.2;

const vertexShader = /* glsl */ `
  varying vec3 vLocal;
  void main() {
    vLocal = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

/** Follows light from the camera through the black hole's gravity (Schwarzschild photon paths),
 *  picking up the disc each time the path crosses it, and then the scene behind where the bent
 *  ray finally points. The ring round the shadow, the bright approaching side and the warped
 *  background all come out of that; nothing is painted on. */
const fragmentShader = /* glsl */ `
  uniform float uTime;
  uniform sampler2D uScene;
  uniform vec2 uResolution;
  uniform float uExposure;
  uniform vec3 uCamLocal;
  uniform mat4 uModel;
  uniform mat4 uViewProj;
  uniform float uCenterDepth;
  varying vec3 vLocal;
  const float BOUND = ${BOUND.toFixed(1)};
  const float DISC_IN = ${DISC_IN.toFixed(2)};
  const float DISC_OUT = ${DISC_OUT.toFixed(2)};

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

  // Heat to colour: deep orange, then gold, then white-hot.
  vec3 fire(float h) { return vec3(clamp(h * 1.15, 0.0, 1.0), clamp(h * 0.78 - 0.16, 0.0, 1.0), clamp(h * 0.55 - 0.5, 0.0, 1.0)); }

  void main() {
    vec3 ro = uCamLocal;
    vec3 rd = normalize(vLocal - ro);
    float b = dot(ro, rd);
    float h = b * b - (dot(ro, ro) - BOUND * BOUND);
    if (h < 0.0) discard;
    vec3 pos = ro + rd * max(-b - sqrt(h), 0.0);
    vec3 vel = rd;
    vec3 L = cross(pos, vel);
    float h2 = dot(L, L);
    float impact = length(cross(ro, rd));

    vec3 col = vec3(0.0);
    float trans = 1.0;
    float minR = 99.0;
    bool captured = false;
    for (int i = 0; i < 220; i++) {
      float r = length(pos);
      float dt = clamp(0.08 * r, 0.03, 1.0);
      float r2 = r * r;
      vec3 v2 = vel - 1.5 * h2 * pos / (r2 * r2 * r) * dt;
      vec3 next = pos + v2 * dt;

      // Crossing the disc plane: add the glowing gas there.
      if (pos.y * next.y < 0.0) {
        vec3 cp = mix(pos, next, pos.y / (pos.y - next.y));
        float rr = length(cp.xz);
        if (rr > DISC_IN && rr < DISC_OUT) {
          float x = (rr - DISC_IN) / (DISC_OUT - DISC_IN);
          // Gas orbits faster near the middle (Kepler), slowed right down to be watchable.
          float turn = atan(cp.z, cp.x) - uTime * 5.4 * sqrt(0.5 / (rr * rr * rr));
          vec2 c = vec2(cos(turn), sin(turn));
          float q = fbm(c * 3.0 + vec2(rr * 0.5, 0.0));
          float n = fbm(vec2(rr * 1.4, rr * 0.25) + c * 2.2 + vec2(q * 1.6, q));
          float wisps = 0.2 + 5.4 * n * n * n;
          float heat = pow(1.0 - x, 1.4) * clamp(x / 0.03, 0.0, 1.0) * pow(DISC_IN / rr, 0.6);
          // Doppler beaming: gas coming toward us is brighter; plus gravitational redshift.
          vec3 gas = vec3(-cp.z, 0.0, cp.x) / rr;
          float beta = min(sqrt(0.5 / max(rr, 1.5)), 0.6);
          float toward = dot(gas, -normalize(v2));
          float D = 1.0 / (sqrt(1.0 - beta * beta) * (1.0 - beta * toward));
          float g = sqrt(clamp(1.0 - 1.0 / rr, 0.05, 1.0));
          float lum = heat * wisps * pow(D, 2.5) * g * 4.2;
          float dens = clamp((0.45 + 0.65 * n) * sqrt(1.0 - x) * 1.6, 0.0, 0.97);
          col += trans * fire(lum) * dens;
          trans *= 1.0 - dens;
        }
      }
      pos = next;
      vel = v2;
      r = length(pos);
      minR = min(minR, r);
      if (r < 1.0) { captured = true; break; }
      if (trans < 0.01) break;
      if (r > BOUND + 0.5 && dot(pos, vel) > 0.0) break;
    }

    // Where the bent ray ends up pointing: find that spot on screen and take the scene there.
    float lens = 1.0 - smoothstep(0.6 * BOUND, 0.98 * BOUND, impact);
    vec3 behind = vec3(0.0);
    float open = captured ? 0.0 : trans;
    if (!captured) {
      vec4 clip = uViewProj * uModel * vec4(pos + normalize(vel) * 400.0, 1.0);
      vec2 here = gl_FragCoord.xy / uResolution;
      vec2 there = clip.w > 0.0 ? clip.xy / clip.w * 0.5 + 0.5 : here;
      behind = toScreen(texture2D(uScene, clamp(mix(here, there, lens), 0.001, 0.999)).rgb);
      // A soft glow from light that skimmed close to the hole.
      col += trans * exp(-max(minR - 1.5, 0.0) / 1.2) * 0.22 * vec3(1.0, 0.6, 0.25);
    }
    col = col / (1.0 + col * 0.15);
    // Objects nearer than the hole's centre hide it; ones farther away are seen bent round it.
    gl_FragDepth = uCenterDepth;
    gl_FragColor = vec4(col + open * lens * behind, 1.0 - open * (1.0 - lens));
  }
`;

const FALL_SECONDS = 9;
/** Disc-plane point (in hole units) of a record falling in at progress t, spiralling faster near the middle. */
const spiralPoint = (t: number, startAngle: number, out: THREE.Vector3) => {
  const radius = DISC_OUT * 0.85 - (DISC_OUT * 0.85 - 1.3) * Math.pow(t, 1.7);
  const angle = startAngle + 1.2 * t + 5.5 * Math.pow(t, 3);
  return out.set(Math.cos(angle) * radius, 0.15, Math.sin(angle) * radius);
};
/** Is a disc-frame point hidden behind the shadow as seen from the camera (also in disc frame)? */
const behindHole = (p: THREE.Vector3, cam: THREE.Vector3) => {
  const toCam = cam.length();
  const along = p.dot(cam) / toCam;
  if (along > 0) return false;
  const off = Math.sqrt(Math.max(p.lengthSq() - along * along, 0));
  return off < 3.2;
};

type View = { cam: THREE.Vector3; source: THREE.Vector3 };

/** One forgotten record torn off its planet and spiralling into the hole, again and again. */
const FallingRecord = ({ title, index, count, view }: { title: string; index: number; count: number; view: { current: View } }) => {
  const group = useRef<THREE.Group>(null);
  const card = useRef<THREE.Mesh>(null);
  const label = useRef<HTMLDivElement>(null);
  const material = useRef<THREE.MeshBasicMaterial>(null);
  const startAngle = (index / count) * Math.PI * 2 + 0.6;
  const offset = (index / count) * FALL_SECONDS;
  const spot = useMemo(() => new THREE.Vector3(), []);
  const hot = useMemo(() => new THREE.Color('#ff7a2e'), []);
  const cool = useMemo(() => new THREE.Color('#fff4e6'), []);
  useFrame(({ clock }) => {
    if (!group.current || !card.current || !material.current) return;
    const t = ((clock.elapsedTime + offset) % FALL_SECONDS) / FALL_SECONDS;
    spiralPoint(t, startAngle, spot);
    // Torn off the planet first, then caught by the disc.
    spot.lerpVectors(view.current.source, spot, THREE.MathUtils.smoothstep(t, 0, 0.3));
    group.current.position.copy(spot);
    const near = Math.pow(t, 2.5);
    const shrink = 1 - 0.85 * near;
    card.current.scale.set(shrink * (1 + 2.2 * near), shrink * (1 - 0.6 * near), 1);
    const fade = Math.min(1, t / 0.08) * (1 - THREE.MathUtils.smoothstep(t, 0.82, 0.97));
    const opacity = behindHole(spot, view.current.cam) ? 0 : fade;
    material.current.opacity = opacity * 0.9;
    material.current.color.copy(cool).lerp(hot, near);
    if (label.current) {
      label.current.style.opacity = String(opacity * (1 - near));
      label.current.style.transform = `scale(${0.7 + 0.3 * shrink})`;
    }
  });
  return (
    <group ref={group}>
      <Billboard>
        <mesh ref={card} raycast={() => null}>
          <planeGeometry args={[1, 0.68]} />
          <meshBasicMaterial ref={material} color="#fff4e6" transparent toneMapped={false} depthWrite={false} />
        </mesh>
      </Billboard>
      <Html center position={[0, 0.9, 0]} style={{ pointerEvents: 'none' }}>
        <div ref={label} style={{ color: '#ffe6cf', fontSize: '12px', whiteSpace: 'nowrap', maxWidth: '160px', overflow: 'hidden', textOverflow: 'ellipsis', textShadow: '0 0 6px #000, 0 0 2px #000' }}>{title}</div>
      </Html>
    </group>
  );
};

/** Bits of dust spiralling in with the records. */
const Dust = ({ view }: { view: { current: View } }) => {
  const COUNT = 260;
  const seeds = useMemo(() => Array.from({ length: COUNT }, (_, i) => ({ angle: (i * 2.399) % (Math.PI * 2), phase: (i * 0.618) % 1, speed: 0.07 + ((i * 37) % 10) * 0.006 })), []);
  const points = useRef<THREE.Points>(null);
  const initial = useMemo(() => new Float32Array(COUNT * 3), []);
  const spot = useMemo(() => new THREE.Vector3(), []);
  useFrame(({ clock }) => {
    const attribute = points.current?.geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
    if (!attribute) return;
    const positions = attribute.array as Float32Array;
    seeds.forEach((s, i) => {
      spiralPoint((clock.elapsedTime * s.speed + s.phase) % 1, s.angle, spot);
      if (behindHole(spot, view.current.cam)) spot.set(0, 0, 0);
      positions[i * 3] = spot.x;
      positions[i * 3 + 1] = spot.y;
      positions[i * 3 + 2] = spot.z;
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

/** The black hole event: it opens right beside the planet that holds the most forgotten records,
 *  follows it round its orbit and pulls those records off it. Clicking it takes the event. */
export const BlackHole = ({ event, sceneTime }: { event: SpaceEvent; sceneTime: { current: number } }) => {
  const acceptEvent = useAppStore(s => s.acceptEvent);
  const records = useAppStore(s => s.knowledgeRecords);
  const planets = useAppStore(s => s.planets);
  const { camera } = useThree();
  const holder = useRef<THREE.Group>(null);
  const disc = useRef<THREE.Group>(null);
  const shader = useRef<THREE.ShaderMaterial>(null);
  const fbo = useFBO();
  const view = useRef<View>({ cam: new THREE.Vector3(0, 10, 30), source: new THREE.Vector3(-6, 0, 0) });
  const uniforms = useMemo(() => ({
    uTime: { value: 0 }, uScene: { value: null as THREE.Texture | null }, uResolution: { value: new THREE.Vector2(1, 1) },
    uExposure: { value: 1 }, uCamLocal: { value: new THREE.Vector3() }, uModel: { value: new THREE.Matrix4() },
    uViewProj: { value: new THREE.Matrix4() }, uCenterDepth: { value: 0.5 },
  }), []);
  const scratch = useMemo(() => ({ planet: new THREE.Vector3(), right: new THREE.Vector3(), back: new THREE.Vector3(), center: new THREE.Vector3() }), []);
  const discRotation = useMemo(() => DISC_TILT.clone(), []);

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
    if (!holder.current || !disc.current || !shader.current) return;
    const u = shader.current.uniforms;
    const { planet: at, right, back, center } = scratch;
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
    holder.current.updateMatrixWorld();

    // Everything the shader and the falling records need, in the hole's own units.
    disc.current.worldToLocal(view.current.cam.copy(camera.position));
    disc.current.worldToLocal(view.current.source.copy(at));
    u.uCamLocal.value.copy(view.current.cam);
    u.uModel.value.copy(disc.current.matrixWorld);
    u.uViewProj.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    center.copy(holder.current.position).project(camera);
    u.uCenterDepth.value = center.z * 0.5 + 0.5;
    u.uTime.value = clock.elapsedTime;
    u.uExposure.value = gl.toneMappingExposure;
    gl.getDrawingBufferSize(u.uResolution.value);

    // Capture everything else (the hole hidden) for the bent light to pick from.
    const res = u.uResolution.value as THREE.Vector2;
    // At half size: the bent light only shows the scene stretched and blurred, and this second pass
    // of the whole scene every frame was the heaviest part of the event (a quarter of the pixels now).
    const w = Math.max(1, Math.floor(res.x / 2));
    const h = Math.max(1, Math.floor(res.y / 2));
    if (fbo.width !== w || fbo.height !== h) fbo.setSize(w, h);
    holder.current.visible = false;
    gl.setRenderTarget(fbo);
    gl.render(scene, camera);
    gl.setRenderTarget(null);
    holder.current.visible = true;
    u.uScene.value = fbo.texture;
  });

  return (
    <group ref={holder}>
      <group ref={disc} rotation={discRotation} scale={UNIT}>
        <mesh raycast={() => null} renderOrder={-10}>
          <sphereGeometry args={[BOUND, 48, 32]} />
          <shaderMaterial
            ref={shader} vertexShader={vertexShader} fragmentShader={fragmentShader} uniforms={uniforms}
            side={THREE.BackSide} transparent depthWrite={false} toneMapped={false}
            blending={THREE.CustomBlending} blendSrc={THREE.OneFactor} blendDst={THREE.OneMinusSrcAlphaFactor} blendSrcAlpha={THREE.OneFactor} blendDstAlpha={THREE.OneMinusSrcAlphaFactor}
          />
        </mesh>
        <Dust view={view} />
        {titles.map((title, i) => <FallingRecord key={`${i}-${title}`} title={title} index={i} count={titles.length} view={view} />)}
        <mesh
          onClick={e => { e.stopPropagation(); setCursor(''); acceptEvent(); }}
          onPointerOver={() => setCursor('pointer')}
          onPointerOut={() => setCursor('')}
        >
          <sphereGeometry args={[3.5, 16, 12]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} />
        </mesh>
      </group>
      <Html position={[0, 3.2, 0]} center style={{ color: '#f0d2bc', fontSize: '15px', whiteSpace: 'nowrap', pointerEvents: 'none', textShadow: '0 0 8px #000' }}>블랙홀</Html>
    </group>
  );
};
