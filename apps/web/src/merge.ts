interface Region {
  start: number;
  endA: number;
  endB: number;
}

/** a와 b가 달라지는 구간 (공통 앞·뒤를 뺀 나머지) */
function changed(a: string, b: string): Region {
  const max = Math.min(a.length, b.length);
  let p = 0;
  while (p < max && a[p] === b[p]) p++;
  let s = 0;
  while (s < max - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++;
  return { start: p, endA: a.length - s, endB: b.length - s };
}

/**
 * base에서 갈라진 두 수정을 합친다. 서로 떨어진 곳을 고쳤으면 둘 다 살리고,
 * 겹치거나 맞닿으면 null — 어느 쪽을 살릴지는 사람이 고른다.
 */
export function merge(base: string, local: string, remote: string): string | null {
  if (local === remote || local === base) return remote;
  if (remote === base) return local;
  const l = changed(base, local);
  const r = changed(base, remote);
  if (l.endA < r.start) {
    return local.slice(0, l.endB) + base.slice(l.endA, r.start) + remote.slice(r.start);
  }
  if (r.endA < l.start) {
    return remote.slice(0, r.endB) + base.slice(r.endA, l.start) + local.slice(l.start);
  }
  return null;
}
