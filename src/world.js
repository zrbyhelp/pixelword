const PREFIX = 'pixelword.v1.';
const BLOCK = 32;
const key = (x, y) => PREFIX + Math.floor(x / BLOCK) + ',' + Math.floor(y / BLOCK);
const offset = (x, y) => (y & 31) * 32 + (x & 31);

// A missing bit means one coin is still on the tile. Only visited chunks use space.
export class World {
  #chunks = new Map();
  #pending = new Set();
  #pose;
  #scheduled = false;
  #cachedX;
  #cachedY;
  #cachedChunk;
  collected = 0;
  spent = 0;
  get total() {
    return Math.max(0, this.collected - this.spent);
  }
  start = { x: 0, y: 0, dir: 0 };

  constructor() {
    try {
      const pose = JSON.parse(localStorage.getItem(PREFIX + 'pose'));
      if (Number.isFinite(pose?.x) && Number.isFinite(pose?.y) && [0, 1, 2, 3].includes(pose.dir))
        this.start = pose;
      for (let i = 0; i < localStorage.length; i++) {
        const id = localStorage.key(i);
        if (id?.startsWith(PREFIX) && id.includes(',')) this.#read(id, localStorage.getItem(id));
      }
    } catch {
      /* Private windows may only have session memory. */
    }
    window.addEventListener('storage', (e) => {
      if (e.key?.startsWith(PREFIX) && e.key.includes(',')) this.#read(e.key, e.newValue);
    });
  }
  #read(id, b64) {
    const bytes = b64 ? Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)) : new Uint8Array(128);
    if (bytes.length !== 128) return;
    function bits(block) {
      let n = 0;
      if (block)
        for (let b of block)
          while (b) {
            b &= b - 1;
            n++;
          }
      return n;
    }
    this.collected += bits(bytes) - bits(this.#chunks.get(id));
    this.#chunks.set(id, bytes);
    this.#cachedX = undefined;
  }
  hasCoin(x, y) {
    const blockX = Math.floor(x / BLOCK),
      blockY = Math.floor(y / BLOCK);
    if (blockX !== this.#cachedX || blockY !== this.#cachedY) {
      this.#cachedX = blockX;
      this.#cachedY = blockY;
      this.#cachedChunk = this.#chunks.get(key(x, y));
    }
    const i = offset(x, y);
    return !(this.#cachedChunk?.[i >>> 3] & (1 << (i & 7)));
  }
  visit(x, y) {
    if (!this.hasCoin(x, y)) return false;
    const id = key(x, y),
      i = offset(x, y);
    const bytes = this.#chunks.get(id) ?? new Uint8Array(128);
    bytes[i >>> 3] |= 1 << (i & 7);
    this.#chunks.set(id, bytes);
    this.#cachedChunk = bytes;
    this.#pending.add(id);
    this.collected++;
    return true;
  }
  save(x, y, dir) {
    this.#pose = { x, y, dir };
    if (this.#scheduled) return;
    this.#scheduled = true;
    const write = () => {
      this.#scheduled = false;
      this.flush();
    };
    if (window.requestIdleCallback) window.requestIdleCallback(write, { timeout: 150 });
    else setTimeout(write, 0);
  }
  // A hide/navigation flush must finish before the page can be suspended.
  flush() {
    try {
      for (const id of this.#pending) {
        localStorage.setItem(id, btoa(String.fromCharCode(...this.#chunks.get(id))));
      }
      if (this.#pose) localStorage.setItem(PREFIX + 'pose', JSON.stringify(this.#pose));
    } catch {}
    this.#pending.clear();
    this.#pose = undefined;
  }
}
