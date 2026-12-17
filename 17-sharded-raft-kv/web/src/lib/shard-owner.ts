// Match Go's fnv.New32a over UTF-8, including unsigned 32-bit overflow.
export function hashSteps(key: string) {
  let hash = 2166136261;
  return Array.from(new TextEncoder().encode(key), (byte) => {
    hash = Math.imul(hash ^ byte, 16777619) >>> 0;
    return { byte, hash };
  });
}

export function hashKey(key: string) {
  return hashSteps(key).at(-1)?.hash ?? 2166136261;
}

export function shardOwner(key: string, count: number) {
  return hashKey(key) % count;
}
