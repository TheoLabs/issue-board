/**
 * 밖에서(Claude 세션·다른 탭) 바뀐 내용이 화면에 들어올 때, 달라진 부분만 반짝이게 한다.
 *
 * 새 데이터를 그리기 직전에 captureLive()로 화면을 기억하고, 그린 직후 shimmerChanges()로
 * 비교한다. 데이터 갱신 전후만 비교하므로 탭 이동·필터·사용자가 직접 바꾼 값에는 반응하지 않는다.
 *  - data-live="<키>"      행·카드처럼 통째로 비교할 요소. data-live-state는 글자에 안 드러나는 상태
 *  - data-live-doc="<키>"  본문. 안의 문단·목록·표 행 단위로 비교한다
 */
const BLOCKS = 'h1,h2,h3,h4,p,li,tr,pre';
/** 한 번 반짝이는 시간 — styles.css의 shimmer-sweep과 같다. */
export const SHIMMER_MS = 1400;
/** 여러 곳이 바뀌면 위에서부터 차례로 */
export const shimmerDelay = (index: number) => Math.min(index * 70, 700);

export type LiveSnapshot = Map<string, Set<string>>;

function signature(el: HTMLElement): string {
  const checks = [...el.querySelectorAll<HTMLInputElement>('input[type=checkbox]')]
    .map((c) => (c.checked ? '1' : '0'))
    .join('');
  return `${el.textContent ?? ''}|${checks}|${el.dataset.liveState ?? ''}`;
}

function* liveUnits(): Generator<[string, HTMLElement[]]> {
  for (const el of document.querySelectorAll<HTMLElement>('[data-live]')) {
    yield [`item:${el.dataset.live}`, [el]];
  }
  for (const el of document.querySelectorAll<HTMLElement>('[data-live-doc]')) {
    yield [
      `doc:${el.dataset.liveDoc}`,
      [...el.querySelectorAll<HTMLElement>(BLOCKS)],
    ];
  }
}

export function captureLive(): LiveSnapshot {
  const snap: LiveSnapshot = new Map();
  for (const [key, els] of liveUnits()) snap.set(key, new Set(els.map(signature)));
  return snap;
}

export function shimmerChanges(before: LiveSnapshot): void {
  const changed: HTMLElement[] = [];
  for (const [key, els] of liveUnits()) {
    const old = before.get(key); // 없으면 새로 생긴 항목 — 전체를 반짝인다
    const fresh = els.filter((el) => !old?.has(signature(el)));
    // 중첩 목록은 하위만 바뀌어도 상위 글자가 달라진다. 가장 안쪽만 남긴다.
    changed.push(
      ...fresh.filter((el) => !fresh.some((o) => o !== el && el.contains(o))),
    );
  }
  changed.forEach((el, i) => {
    const delay = shimmerDelay(i);
    el.style.setProperty('--shimmer-delay', `${delay}ms`);
    // class는 React가 다시 그릴 때 덮어쓰므로 속성으로 표시한다.
    el.setAttribute('data-shimmer', '');
    window.setTimeout(() => {
      el.removeAttribute('data-shimmer');
      el.style.removeProperty('--shimmer-delay');
    }, delay + SHIMMER_MS);
  });
}
