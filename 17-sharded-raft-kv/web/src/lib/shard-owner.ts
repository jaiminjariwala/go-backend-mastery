// Match Go's fnv.New32a over UTF-8, including unsigned 32-bit overflow.
export function hashKey(key: string) {
  let hash = 2166136261;
  for (const byte of new TextEncoder().encode(key)) {
    hash = Math.imul(hash ^ byte, 16777619) >>> 0;
  }
  return hash;
}

export function shardOwner(key: string, count: number) {
  return hashKey(key) % count;
}
