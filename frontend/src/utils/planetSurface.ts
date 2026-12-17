// Procedural planet surfaces. Everything is derived from a seed (the planet id), so a
// planet keeps the same look across launches.
//
// Each kind of world has its own natural colours (since 12/16: tinting whole surfaces with
// the difficulty colour made every planet the same ball in another colour, and pink or
// orange veins and craters looked like skin). The difficulty colour now only lights the
// atmosphere, rings and orbit, so how hard a subject is still shows at a glance.

export type PlanetKind = 'gas' | 'terran' | 'desert' | 'ocean' | 'lava' | 'ice' | 'rocky';

/** The kinds a planet can be set to, with a word and a typical colour for the picker. */
export const PLANET_KINDS: { kind: PlanetKind; label: string; swatch: string }[] = [
  { kind: 'gas', label: '가스 거인', swatch: '#c8a965' },
  { kind: 'terran', label: '지구형', swatch: '#4f8f45' },
  { kind: 'desert', label: '사막', swatch: '#cf7a4a' },
  { kind: 'ocean', label: '바다', swatch: '#2a6fb0' },
  { kind: 'lava', label: '용암', swatch: '#ff7a2a' },
  { kind: 'ice', label: '얼음', swatch: '#dfeaf4' },
  { kind: 'rocky', label: '바위', swatch: '#8d949c' },
];

export interface SurfacePixels {
  width: number;
  height: number;
  /** RGBA, row 0 is the north pole. */
  data: Uint8ClampedArray;
}

export interface PlanetLook {
  kind: PlanetKind;
  /** Axial tilt in radians. */
  tilt: number;
  hasRings: boolean;
  hasClouds: boolean;
  /** Atmosphere glow colour as #rrggbb (the difficulty colour), or null for airless bodies. */
  atmosphere: string | null;
  /** Size relative to the usual planet: gas giants are bigger. */
  scale: number;
  /** Glowing cracks (lava worlds): use generateGlow as an emissive map. */
  glows: boolean;
}

export function hashString(text: string): number {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Seeded 3D gradient noise (Perlin's improved noise), roughly in [-1, 1]. */
class Noise3 {
  private readonly perm = new Uint8Array(512);

  constructor(random: () => number) {
    const p = Array.from({ length: 256 }, (_, i) => i);
    for (let i = 255; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [p[i], p[j]] = [p[j], p[i]];
    }
    for (let i = 0; i < 512; i++) this.perm[i] = p[i & 255];
  }

  private static fade(t: number) { return t * t * t * (t * (t * 6 - 15) + 10); }
  private static lerp(t: number, a: number, b: number) { return a + t * (b - a); }
  private static grad(hash: number, x: number, y: number, z: number) {
    const h = hash & 15;
    const u = h < 8 ? x : y;
    const v = h < 4 ? y : h === 12 || h === 14 ? x : z;
    return ((h & 1) === 0 ? u : -u) + ((h & 2) === 0 ? v : -v);
  }

  noise(x: number, y: number, z: number): number {
    const X = Math.floor(x) & 255, Y = Math.floor(y) & 255, Z = Math.floor(z) & 255;
    x -= Math.floor(x); y -= Math.floor(y); z -= Math.floor(z);
    const u = Noise3.fade(x), v = Noise3.fade(y), w = Noise3.fade(z);
    const p = this.perm;
    const A = p[X] + Y, AA = p[A] + Z, AB = p[A + 1] + Z;
    const B = p[X + 1] + Y, BA = p[B] + Z, BB = p[B + 1] + Z;
    const { lerp, grad } = Noise3;
    return lerp(w,
      lerp(v, lerp(u, grad(p[AA], x, y, z), grad(p[BA], x - 1, y, z)),
              lerp(u, grad(p[AB], x, y - 1, z), grad(p[BB], x - 1, y - 1, z))),
      lerp(v, lerp(u, grad(p[AA + 1], x, y, z - 1), grad(p[BA + 1], x - 1, y, z - 1)),
              lerp(u, grad(p[AB + 1], x, y - 1, z - 1), grad(p[BB + 1], x - 1, y - 1, z - 1))));
  }

  fbm(x: number, y: number, z: number, octaves: number): number {
    let sum = 0, amplitude = 0.5, frequency = 1, norm = 0;
    for (let i = 0; i < octaves; i++) {
      sum += amplitude * this.noise(x * frequency, y * frequency, z * frequency);
      norm += amplitude;
      amplitude *= 0.5;
      frequency *= 2.03;
    }
    return sum / norm;
  }
}

// --- colour helpers (HSL in 0..1) ---
type RGB = [number, number, number];

export function hexToHsl(hex: string): [number, number, number] {
  const n = parseInt(hex.replace('#', ''), 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, s, l];
}

const rgb = (hex: string): RGB => {
  const n = parseInt(hex.replace('#', ''), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};

const mix = (a: RGB, b: RGB, t: number): RGB => {
  t = Math.min(1, Math.max(0, t));
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
};
const scaleRgb = (c: RGB, k: number): RGB => [c[0] * k, c[1] * k, c[2] * k];
const smooth = (e0: number, e1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};
/** Several colour stops spread over 0..1. */
const ramp = (stops: RGB[], t: number): RGB => {
  t = Math.min(1, Math.max(0, t)) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(t));
  return mix(stops[i], stops[i + 1], t - i);
};

// Natural palettes, darkest first. A seed picks one where a kind has several.
const GAS_PALETTES: RGB[][] = [
  ['#7a4e34', '#b5865c', '#dcc39c', '#efe4cf'].map(rgb), // banded, Jupiter-like
  ['#9a7a45', '#c8a965', '#e3cf98', '#f3ead0'].map(rgb), // pale gold, Saturn-like
  ['#1f3f9a', '#3a6ad0', '#78a2ee', '#c9dcff'].map(rgb), // deep blue, Neptune-like
  ['#4f9aa8', '#7cc3cc', '#a9e0e2', '#dff6f5'].map(rgb), // soft cyan, Uranus-like
  ['#6d4a7f', '#9a74a8', '#c8a9cf', '#eadff0'].map(rgb), // lilac haze
];
const ROCK_TONES: RGB[][] = [
  ['#4a4744', '#6f6a65', '#9b958e', '#c4bdb4'].map(rgb), // grey
  ['#4c4038', '#76665a', '#a2917f', '#c9b9a6'].map(rgb), // warm grey-brown
  ['#3f4348', '#626870', '#8d949c', '#b8bec4'].map(rgb), // cool slate
];
const DESERT_TONES: RGB[][] = [
  ['#6e2f1d', '#a84f2e', '#cf7a4a', '#e6a676'].map(rgb), // rust, Mars-like
  ['#7a5a32', '#b48a52', '#d8b47a', '#efdcae'].map(rgb), // sand dunes
];

/** Which kind of world a seed makes (or the one chosen for it), plus its tilt, size, rings and atmosphere. */
export function planetLook(seed: string, color: string, chosen?: PlanetKind | null): PlanetLook {
  const random = seededRandom(hashString(seed) ^ 0x9e3779b9);
  const roll = random(); // drawn even when a kind is chosen, so tilt and size stay the same
  const kind: PlanetKind = chosen ?? (
    roll < 0.24 ? 'gas' : roll < 0.4 ? 'terran' : roll < 0.55 ? 'desert' : roll < 0.67 ? 'ocean'
      : roll < 0.77 ? 'lava' : roll < 0.88 ? 'ice' : 'rocky');
  const size = random();
  return {
    kind,
    tilt: (random() - 0.5) * (kind === 'gas' ? 0.9 : 0.7),
    scale: kind === 'gas' ? 1.15 + size * 0.25 : 0.8 + size * 0.25,
    hasRings: kind === 'gas' ? random() < 0.55 : kind === 'ice' ? random() < 0.25 : kind === 'rocky' ? random() < 0.12 : false,
    hasClouds: kind === 'terran' || kind === 'ocean',
    atmosphere: kind === 'rocky' ? null : color,
    glows: kind === 'lava',
  };
}

const pick = <T,>(list: T[], random: () => number) => list[Math.floor(random() * list.length) % list.length];

/** Equirectangular surface texture; sampled on the sphere so there is no seam.
 *  `color` is kept for callers; surfaces use their kind's own palette. */
export function generateSurface(seed: string, color: string, kind: PlanetKind, width = 512, height = 256): SurfacePixels {
  void color;
  const random = seededRandom(hashString(seed));
  const noise = new Noise3(random);
  const data = new Uint8ClampedArray(width * height * 4);

  const gas = pick(GAS_PALETTES, random);
  const rock = pick(ROCK_TONES, random);
  const desert = pick(DESERT_TONES, random);
  // A few soft craters on airless worlds: a slightly darker floor and a faint lit edge, no bright ring.
  const craters = kind === 'rocky'
    ? Array.from({ length: 9 }, () => {
        const z = random() * 2 - 1, a = random() * Math.PI * 2, r = Math.sqrt(1 - z * z);
        return { x: r * Math.cos(a), y: z, z: r * Math.sin(a), size: 0.05 + Math.pow(random(), 2) * 0.18 };
      })
    : [];
  const stormLat = (random() - 0.5) * 0.8, stormLon = random() * Math.PI * 2;
  const hasStorm = gas === GAS_PALETTES[0] || gas === GAS_PALETTES[2];
  const bandFrequency = 7 + random() * 7;
  const seaLevel = kind === 'ocean' ? 0.22 + random() * 0.06 : -0.02 + random() * 0.08;

  for (let j = 0; j < height; j++) {
    const lat = (0.5 - (j + 0.5) / height) * Math.PI;
    const cosLat = Math.cos(lat), y = Math.sin(lat);
    for (let i = 0; i < width; i++) {
      const lon = ((i + 0.5) / width) * Math.PI * 2;
      const x = cosLat * Math.cos(lon), z = cosLat * Math.sin(lon);
      let c: RGB;

      if (kind === 'gas') {
        // Soft belts with a little turbulence: clouds, not marble.
        const warp = noise.fbm(x * 1.8, y * 1.8, z * 1.8, 4);
        const yy = y + warp * 0.07;
        const band = Math.sin(yy * bandFrequency) * 0.3 + Math.sin(yy * bandFrequency * 2.3 + 1.1) * 0.15
          + noise.fbm(0.3, yy * 9, 0.7, 3) * 0.45 + 0.5;
        c = ramp(gas, band);
        c = mix(c, ramp(gas, band + 0.15), Math.abs(noise.fbm(x * 5, y * 22, z * 5, 3)) * 0.4);
        if (hasStorm) {
          const dLat = (lat - stormLat) / 0.1, dLon = Math.atan2(Math.sin(lon - stormLon), Math.cos(lon - stormLon)) / 0.2;
          const storm = 1 - smooth(0.55, 1, Math.sqrt(dLat * dLat + dLon * dLon));
          c = mix(c, gas === GAS_PALETTES[2] ? scaleRgb(gas[0], 0.7) : rgb('#b0583a'), storm * 0.7);
        }
      } else if (kind === 'terran' || kind === 'ocean') {
        const h = noise.fbm(x * 1.7, y * 1.7, z * 1.7, 6);
        const deep = rgb(kind === 'ocean' ? '#0b2a5c' : '#0d2f5e'), shallow = rgb(kind === 'ocean' ? '#2f9fb0' : '#2a6fa8');
        const water = mix(deep, shallow, smooth(seaLevel - 0.35, seaLevel, h));
        const lowland = mix(rgb('#3f6f34'), rgb('#7d8f45'), smooth(-0.2, 0.4, noise.fbm(x * 3, y * 3, z * 3, 3)));
        const dry = rgb('#b89a64'), mountain = rgb('#8a7c6c');
        let land = mix(lowland, dry, smooth(0.15, 0.45, noise.fbm(x * 2.2 + 5, y * 2.2, z * 2.2, 3)) * (1 - Math.abs(y)));
        land = mix(land, mountain, smooth(seaLevel + 0.2, seaLevel + 0.45, h));
        const beach = kind === 'ocean' ? mix(rgb('#b9ad84'), land, smooth(seaLevel + 0.004, seaLevel + 0.02, h)) : land;
        c = mix(water, beach, smooth(seaLevel - 0.005, seaLevel + 0.012, h));
        const ice = smooth(0.82, 0.92, Math.abs(y) + noise.fbm(x * 4, y * 4, z * 4, 3) * 0.1);
        c = mix(c, rgb('#eef4fa'), ice);
      } else if (kind === 'desert') {
        const base = noise.fbm(x * 2.2, y * 2.2, z * 2.2, 6) * 0.6 + 0.5;
        const dunes = Math.sin((x * 9 + noise.fbm(x * 3, y * 3, z * 3, 3) * 4) * 2.2) * 0.5 + 0.5;
        c = ramp(desert, base * 0.85 + dunes * 0.15);
        // A few faint canyons; dark patches instead of a web of lines.
        const canyon = 1 - Math.abs(noise.fbm(x * 1.6 + 9, y * 1.6, z * 1.6, 3));
        c = mix(c, scaleRgb(desert[0], 0.85), smooth(0.97, 0.995, canyon) * 0.35);
        c = mix(c, scaleRgb(desert[1], 0.8), smooth(0.15, 0.5, noise.fbm(x * 1.3 + 3, y * 1.3, z * 1.3, 4)) * 0.5);
        c = mix(c, rgb('#f2ede4'), smooth(0.9, 0.96, Math.abs(y) + noise.fbm(x * 5, y * 5, z * 5, 2) * 0.05));
      } else if (kind === 'lava') {
        const base = noise.fbm(x * 2.5, y * 2.5, z * 2.5, 5) * 0.6 + 0.5;
        c = mix(rgb('#1a1514'), rgb('#3d302b'), base);
        const crack = lavaCrack(noise, x, y, z);
        c = mix(c, rgb('#d9561c'), crack);
        c = mix(c, rgb('#ffc266'), crack * crack * 0.5);
      } else if (kind === 'ice') {
        const base = noise.fbm(x * 2, y * 2, z * 2, 5) * 0.6 + 0.5;
        c = mix(rgb('#b8d0e4'), rgb('#f1f6fb'), base);
        // Faint wide streaks, a shade bluer: frost, not veins.
        const streak = 1 - Math.abs(noise.fbm(x * 2.6, y * 2.6, z * 2.6, 3));
        c = mix(c, rgb('#9dbdd8'), smooth(0.86, 0.98, streak) * 0.35);
      } else {
        const base = noise.fbm(x * 2.5, y * 2.5, z * 2.5, 6);
        const detail = noise.fbm(x * 10, y * 10, z * 10, 3);
        c = ramp(rock, base * 0.6 + 0.5 + detail * 0.12);
      }

      for (const crater of craters) {
        const dot = x * crater.x + y * crater.y + z * crater.z;
        if (dot < Math.cos(crater.size * 1.25)) continue;
        const d = Math.acos(Math.min(1, dot)) / crater.size;
        c = mix(c, scaleRgb(c, 0.8), (1 - smooth(0.6, 1, d)) * 0.6);
        c = mix(c, scaleRgb(c, 1.12), Math.max(0, 1 - Math.abs(d - 1.02) / 0.18) * 0.35);
      }

      const k = (j * width + i) * 4;
      data[k] = Math.min(1, c[0]) * 255;
      data[k + 1] = Math.min(1, c[1]) * 255;
      data[k + 2] = Math.min(1, c[2]) * 255;
      data[k + 3] = 255;
    }
  }
  return { width, height, data };
}

/** How much a point of a lava world is a glowing crack, 0..1. */
function lavaCrack(noise: Noise3, x: number, y: number, z: number): number {
  // Thin rivers of light between dark plates; a wider threshold read as leopard spots.
  const ridge = 1 - Math.abs(noise.fbm(x * 2.2, y * 2.2, z * 2.2, 5));
  return smooth(0.955, 0.993, ridge);
}

/** Emissive map for lava worlds: only the cracks light up. */
export function generateGlow(seed: string, width = 512, height = 256): SurfacePixels {
  const random = seededRandom(hashString(seed));
  const noise = new Noise3(random); // the same noise as generateSurface, so the cracks line up
  const data = new Uint8ClampedArray(width * height * 4);
  for (let j = 0; j < height; j++) {
    const lat = (0.5 - (j + 0.5) / height) * Math.PI;
    const cosLat = Math.cos(lat), y = Math.sin(lat);
    for (let i = 0; i < width; i++) {
      const lon = ((i + 0.5) / width) * Math.PI * 2;
      const crack = lavaCrack(noise, cosLat * Math.cos(lon), y, cosLat * Math.sin(lon));
      const c = mix([0, 0, 0], [0.85, 0.36, 0.1], crack);
      const k = (j * width + i) * 4;
      data[k] = c[0] * 255;
      data[k + 1] = c[1] * 255;
      data[k + 2] = c[2] * 255;
      data[k + 3] = 255;
    }
  }
  return { width, height, data };
}

/** Wispy cloud layer (white with alpha) for terran and ocean worlds. */
export function generateClouds(seed: string, width = 512, height = 256, cover = 0.45): SurfacePixels {
  const noise = new Noise3(seededRandom(hashString(seed) ^ 0x51ed270b));
  const data = new Uint8ClampedArray(width * height * 4);
  for (let j = 0; j < height; j++) {
    const lat = (0.5 - (j + 0.5) / height) * Math.PI;
    const cosLat = Math.cos(lat), y = Math.sin(lat);
    for (let i = 0; i < width; i++) {
      const lon = ((i + 0.5) / width) * Math.PI * 2;
      const x = cosLat * Math.cos(lon), z = cosLat * Math.sin(lon);
      const warp = noise.fbm(x * 1.5, y * 1.5, z * 1.5, 3);
      const n = noise.fbm(x * 2.5 + warp, y * 5, z * 2.5 + warp, 6);
      const k = (j * width + i) * 4;
      data[k] = data[k + 1] = data[k + 2] = 255;
      data[k + 3] = smooth(0.08 + (0.45 - cover) * 0.6, cover, n) * 190;
    }
  }
  return { width, height, data };
}

/** Radial ring bands: one row, u goes from the inner edge to the outer edge.
 *  Natural ice-and-dust tones with a touch of the difficulty colour. */
export function generateRings(seed: string, color: string, width = 256): SurfacePixels {
  const random = seededRandom(hashString(seed) ^ 0x2545f491);
  const tint = rgb(color);
  const data = new Uint8ClampedArray(width * 4);
  const gaps = Array.from({ length: 3 }, () => ({ at: 0.2 + random() * 0.7, width: 0.01 + random() * 0.04 }));
  let phase = random() * 100;
  for (let i = 0; i < width; i++) {
    const u = i / (width - 1);
    phase += 0.35 + random() * 0.4;
    let alpha = (0.3 + 0.45 * (Math.sin(phase) * 0.5 + 0.5)) * smooth(0, 0.08, u) * (1 - smooth(0.9, 1, u));
    for (const gap of gaps) alpha *= smooth(0, 1, Math.abs(u - gap.at) / gap.width);
    const dust = mix(rgb('#b9a98f'), rgb('#ece4d4'), Math.sin(phase * 0.37) * 0.5 + 0.5);
    const c = mix(dust, tint, 0.3);
    data[i * 4] = c[0] * 255;
    data[i * 4 + 1] = c[1] * 255;
    data[i * 4 + 2] = c[2] * 255;
    data[i * 4 + 3] = alpha * 255;
  }
  return { width, height: 1, data };
}

/** Bright, slowly varying granulation for the sun. */
export function generateSunSurface(width = 512, height = 256): SurfacePixels {
  const noise = new Noise3(seededRandom(0x50f0f0));
  const data = new Uint8ClampedArray(width * height * 4);
  for (let j = 0; j < height; j++) {
    const lat = (0.5 - (j + 0.5) / height) * Math.PI;
    const cosLat = Math.cos(lat), y = Math.sin(lat);
    for (let i = 0; i < width; i++) {
      const lon = ((i + 0.5) / width) * Math.PI * 2;
      const x = cosLat * Math.cos(lon), z = cosLat * Math.sin(lon);
      const n = noise.fbm(x * 8, y * 8, z * 8, 4) * 0.5 + noise.fbm(x * 2, y * 2, z * 2, 3) * 0.5;
      const c = mix([1, 0.62, 0.12], [1, 0.95, 0.6], n * 0.9 + 0.55);
      const k = (j * width + i) * 4;
      data[k] = c[0] * 255;
      data[k + 1] = c[1] * 255;
      data[k + 2] = c[2] * 255;
      data[k + 3] = 255;
    }
  }
  return { width, height, data };
}
