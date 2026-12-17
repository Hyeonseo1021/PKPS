import { useEffect, useState } from 'react';
import type * as THREE from 'three';

// Planet and moon surfaces are drawn in JavaScript (about half a million pixels each).
// Drawing all of them in the first frame froze the main screen for a moment, more so
// with many planets, so they are drawn one at a time between frames and kept: going
// into a planet and back out does not draw them again.

const cache = new Map<string, THREE.Texture>();
/** The key now held for each slot (one surface, cloud layer, ... of one body). */
const slots = new Map<string, string>();
const queue: (() => void)[] = [];
let pumping = false;

function pump() {
  const job = queue.shift();
  if (!job) { pumping = false; return; }
  job();
  window.setTimeout(pump, 0); // let a frame render between drawings
}

function schedule(job: () => void) {
  queue.push(job);
  if (!pumping) { pumping = true; window.setTimeout(pump, 0); }
}

/** A texture made by `make`, drawn when its turn comes; null until then (or when `key` is null).
 *  `slot` names what the texture is for: a new key for the same slot frees the old texture. */
export function useLazyTexture(slot: string, key: string | null, make: () => THREE.Texture): THREE.Texture | null {
  const [ready, setReady] = useState<{ key: string; texture: THREE.Texture } | null>(() => {
    const hit = key ? cache.get(key) : undefined;
    return key && hit ? { key, texture: hit } : null;
  });

  useEffect(() => {
    if (!key || cache.has(key)) return;
    let alive = true;
    schedule(() => {
      if (!alive) return;
      const texture = cache.get(key) ?? make();
      const previous = slots.get(slot);
      if (previous && previous !== key) {
        cache.get(previous)?.dispose();
        cache.delete(previous);
      }
      cache.set(key, texture);
      slots.set(slot, key);
      setReady({ key, texture });
    });
    return () => { alive = false; };
    // `make` is new on every render; the key says when the texture changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slot, key]);

  if (!key) return null;
  if (ready?.key === key) return ready.texture;
  return cache.get(key) ?? null;
}
