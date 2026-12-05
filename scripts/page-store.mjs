// A map of built files that keeps each large page compressed (Forge, Nov 23: the build held every page
// as a JS string, about 840 MB of HTML that V8 stores as two-byte strings, so 1.7 GB of heap, and the
// intake build ran out of memory at the 6 GB heap CI allows).
//
// pageStore() looks and acts like the plain object the build used before: files[name] = html,
// files[name], delete files[name], name in files, Object.keys(files), Object.assign(files, more).
// A string of PAGE_MIN characters or more is kept as raw deflate (level 1, about 3.5x smaller in
// UTF-8, so about 7x smaller than the string) and inflated again when it is read. Shorter values and
// non-strings are kept as they are. The bytes read back are the bytes written, so the output is the same.
//
// Object.entries(files) and Object.values(files) still work, but they inflate every page at once.
// Loops over a whole store use entriesOf(files), which inflates one page at a time.
import { deflateRawSync, inflateRawSync } from 'node:zlib';

export const PAGE_MIN = 4096;
const RAW = Symbol('pageStore.raw');

class Packed {
  constructor(buf) {
    this.buf = buf;
  }
}

const pack = (v) => (typeof v === 'string' && v.length >= PAGE_MIN ? new Packed(deflateRawSync(v, { level: 1 })) : v);
const unpack = (v) => (v instanceof Packed ? inflateRawSync(v.buf).toString('utf8') : v);

export function pageStore(init = {}) {
  const m = new Map();
  const store = new Proxy(
    {},
    {
      get(t, k) {
        if (k === RAW) return m;
        if (typeof k === 'symbol') return undefined;
        return m.has(k) ? unpack(m.get(k)) : undefined;
      },
      set(t, k, v) {
        if (typeof k === 'symbol') return false;
        m.set(k, pack(v));
        return true;
      },
      deleteProperty(t, k) {
        m.delete(k);
        return true;
      },
      has(t, k) {
        return typeof k === 'string' && m.has(k);
      },
      ownKeys() {
        return [...m.keys()];
      },
      // An accessor, so Object.keys (which asks only whether a key is enumerable) never inflates a page.
      getOwnPropertyDescriptor(t, k) {
        if (typeof k !== 'string' || !m.has(k)) return undefined;
        return { get: () => unpack(m.get(k)), set: (v) => m.set(k, pack(v)), enumerable: true, configurable: true };
      },
      defineProperty(t, k, d) {
        if (typeof k === 'symbol') return false;
        m.set(k, pack('value' in d ? d.value : d.get?.()));
        return true;
      },
    },
  );
  for (const [k, v] of Object.entries(init)) store[k] = v;
  return store;
}

export const isPageStore = (x) => !!(x && x[RAW]);

/** Object.assign(files, more), without inflating and packing again when both are stores. */
export function absorb(files, more) {
  if (isPageStore(files) && isPageStore(more)) {
    const to = files[RAW];
    for (const [k, v] of more[RAW]) to.set(k, v);
  } else Object.assign(files, more);
  return files;
}

/** [name, value] pairs, one page inflated at a time (Object.entries would inflate them all at once). */
export function* entriesOf(files) {
  for (const k of Object.keys(files)) yield [k, files[k]];
}
