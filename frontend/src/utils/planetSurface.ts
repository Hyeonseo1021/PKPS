// Procedural planet surfaces. Everything is derived from a seed (the planet id), so a
// planet keeps the same look across launches, and from its difficulty colour, so the
// colour still tells you how hard the subject is.

export type PlanetKind = 'gas' | 'rocky' | 'terran' | 'ice';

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
  /** Atmosphere glow colour as #rrggbb, or null for airless bodies. */
  atmosphere: string | null;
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

function hsl(h: number, s: number, l: number): RGB {
  h = ((h % 1) + 1) % 1;
  s = Math.min(1, Math.max(0, s));
  l = Math.min(1, Math.max(0, l));
  if (s === 0) return [l, l, l];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const channel = (t: number) => {
    t = ((t % 1) + 1) % 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  return [channel(h + 1 / 3), channel(h), channel(h - 1 / 3)];
}

const mix = (a: RGB, b: RGB, t: number): RGB => {
  t = Math.min(1, Math.max(0, t));
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
};
const smooth = (e0: number, e1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};
const toHex = (c: RGB) => '#' + c.map(v => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0')).join('');

/** Which kind of world a seed makes, plus its tilt, rings and atmosphere. */
export function planetLook(seed: string, color: string): PlanetLook {
  const random = seededRandom(hashString(seed) ^ 0x9e3779b9);
  const roll = random();
  const kind: PlanetKind = roll < 0.35 ? 'gas' : roll < 0.6 ? 'terran' : roll < 0.82 ? 'rocky' : 'ice';
  const [h, s] = hexToHsl(color);
  const atmosphere =
    kind === 'rocky' ? null :
    kind === 'terran' ? toHex(hsl(h + 0.05, Math.max(0.5, s), 0.65)) :
    kind === 'ice' ? toHex(hsl(h, 0.4, 0.8)) :
    toHex(hsl(h, Math.max(0.4, s * 0.8), 0.6));
  return {
    kind,
    tilt: (random() - 0.5) * (kind === 'gas' ? 0.9 : 0.7),
    hasRings: kind === 'gas' ? random() < 0.6 : kind === 'ice' ? random() < 0.3 : false,
    hasClouds: kind === 'terran',
    atmosphere,
  };
}

/** Equirectangular surface texture; sampled on the sphere so there is no seam. */
export function generateSurface(seed: string, color: string, kind: PlanetKind, width = 512, height = 256): SurfacePixels {
  const random = seededRandom(hashString(seed));
  const noise = new Noise3(random);
  const [h, s] = hexToHsl(color);
  const data = new Uint8ClampedArray(width * height * 4);

  // Crater centres for rocky/ice worlds, as unit vectors with a radius in radians.
  const craters = kind === 'rocky' || kind === 'ice'
    ? Array.from({ length: kind === 'rocky' ? 38 : 14 }, () => {
        const z = random() * 2 - 1, a = random() * Math.PI * 2, r = Math.sqrt(1 - z * z);
        return { x: r * Math.cos(a), y: z, z: r * Math.sin(a), size: 0.03 + Math.pow(random(), 3) * 0.22 };
      })
    : [];
  const stormLat = (random() - 0.5) * 0.9, stormLon = random() * Math.PI * 2;
  const bandFrequency = 9 + random() * 10;
  const seaLevel = -0.02 + random() * 0.08;

  for (let j = 0; j < height; j++) {
    const lat = (0.5 - (j + 0.5) / height) * Math.PI;
    const cosLat = Math.cos(lat), y = Math.sin(lat);
    for (let i = 0; i < width; i++) {
      const lon = ((i + 0.5) / width) * Math.PI * 2;
      const x = cosLat * Math.cos(lon), z = cosLat * Math.sin(lon);
      let c: RGB;

      if (kind === 'gas') {
        // Bands at two scales, bent by turbulence, so they read as cloud belts not stripes.
        const warp = noise.fbm(x * 2.2, y * 2.2, z * 2.2, 5);
        const yy = y + warp * 0.12;
        const fine = noise.fbm(x * 6, y * 30, z * 6, 4);
        const band = Math.sin(yy * bandFrequency) * 0.35 + Math.sin(yy * bandFrequency * 2.7 + 1.3) * 0.2
          + noise.fbm(0, yy * 14, 0.5, 3) * 0.6 + 0.5;
        const dark = hsl(h + 0.03, s * 0.5, 0.3);
        const mid = hsl(h, s * 0.6, 0.5);
        const light = hsl(h - 0.05, s * 0.3, 0.76);
        c = band < 0.5 ? mix(dark, mid, band * 2) : mix(mid, light, (band - 0.5) * 2);
        c = mix(c, band > 0.5 ? dark : light, Math.abs(fine) * 0.35);
        // One large oval storm.
        const dLat = (lat - stormLat) / 0.12, dLon = Math.atan2(Math.sin(lon - stormLon), Math.cos(lon - stormLon)) / 0.22;
        const storm = 1 - smooth(0.6, 1, Math.sqrt(dLat * dLat + dLon * dLon));
        c = mix(c, hsl(h + 0.03, Math.min(1, s * 1.1), 0.62), storm * 0.75);
      } else if (kind === 'terran') {
        const height_ = noise.fbm(x * 1.7, y * 1.7, z * 1.7, 6);
        // Real-looking blue oceans; the land carries the planet's colour, muted toward earth tones.
        const ocean = mix(hsl(0.6, 0.7, 0.1), hsl(0.57, 0.6, 0.3), smooth(-0.5, seaLevel, height_));
        const earth = mix(hsl(0.09, 0.35, 0.3), hsl(h, s * 0.55, 0.35), 0.55);
        const highland = mix(hsl(0.08, 0.2, 0.55), hsl(h, s * 0.3, 0.6), 0.4);
        const land = mix(earth, highland, smooth(seaLevel + 0.05, 0.45, height_) + noise.fbm(x * 8, y * 8, z * 8, 3) * 0.3);
        const coast = smooth(seaLevel - 0.01, seaLevel + 0.015, height_);
        c = mix(ocean, land, coast);
        const ice = smooth(0.78, 0.9, Math.abs(y) + noise.fbm(x * 4, y * 4, z * 4, 3) * 0.12);
        c = mix(c, [0.93, 0.96, 1], ice);
      } else if (kind === 'ice') {
        const base = noise.fbm(x * 2, y * 2, z * 2, 5);
        const ridges = 1 - Math.abs(noise.fbm(x * 3.5, y * 3.5, z * 3.5, 3));
        c = mix(hsl(h, s * 0.3, 0.62), hsl(h, s * 0.12, 0.9), base * 0.6 + 0.5);
        c = mix(c, hsl(h + 0.02, s * 0.5, 0.48), smooth(0.93, 0.985, ridges) * 0.55);
      } else {
        const base = noise.fbm(x * 2.5, y * 2.5, z * 2.5, 6);
        const detail = noise.fbm(x * 12, y * 12, z * 12, 3);
        c = mix(hsl(h, s * 0.3, 0.2), hsl(h + 0.03, s * 0.25, 0.58), base * 0.6 + 0.5 + detail * 0.15);
      }

      for (const crater of craters) {
        const dot = x * crater.x + y * crater.y + z * crater.z;
        if (dot < Math.cos(crater.size * 1.3)) continue;
        const d = Math.acos(Math.min(1, dot)) / crater.size;
        const floor = 1 - smooth(0.75, 1, d);
        const rim = Math.max(0, 1 - Math.abs(d - 1) / 0.25);
        c = mix(c, [c[0] * 0.55, c[1] * 0.55, c[2] * 0.55], floor * 0.7);
        c = mix(c, [Math.min(1, c[0] * 1.5), Math.min(1, c[1] * 1.5), Math.min(1, c[2] * 1.5)], rim * 0.6);
      }

      const k = (j * width + i) * 4;
      data[k] = c[0] * 255;
      data[k + 1] = c[1] * 255;
      data[k + 2] = c[2] * 255;
      data[k + 3] = 255;
    }
  }
  return { width, height, data };
}

/** Wispy cloud layer (white with alpha) for terran worlds. */
export function generateClouds(seed: string, width = 512, height = 256): SurfacePixels {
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
      data[k + 3] = smooth(0.08, 0.45, n) * 200;
    }
  }
  return { width, height, data };
}

/** Radial ring bands: one row, u goes from the inner edge to the outer edge. */
export function generateRings(seed: string, color: string, width = 256): SurfacePixels {
  const random = seededRandom(hashString(seed) ^ 0x2545f491);
  const [h, s] = hexToHsl(color);
  const data = new Uint8ClampedArray(width * 4);
  const gaps = Array.from({ length: 3 }, () => ({ at: 0.2 + random() * 0.7, width: 0.01 + random() * 0.04 }));
  let phase = random() * 100;
  for (let i = 0; i < width; i++) {
    const u = i / (width - 1);
    phase += 0.35 + random() * 0.4;
    let alpha = (0.35 + 0.45 * (Math.sin(phase) * 0.5 + 0.5)) * smooth(0, 0.08, u) * (1 - smooth(0.9, 1, u));
    for (const gap of gaps) alpha *= smooth(0, 1, Math.abs(u - gap.at) / gap.width);
    const c = hsl(h, s * 0.35, 0.55 + 0.25 * Math.sin(phase * 0.37));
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
