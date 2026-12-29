/** 저장 전 편집 내용을 브라우저에 남긴다. 자동 저장(useDocSync)과 마크다운 편집기가 함께 쓴다. */
export interface Doc {
  title: string;
  body: string;
}
/** base = 편집을 시작할 때의 내용. 지금 저장된 내용과 다르면 그사이 누가 고친 것이다. */
export interface Draft extends Doc {
  base: Doc;
}

const key = (id: string) => `ib.draft.${id}`;

export function readDraft(id: string): Draft | null {
  try {
    const raw = localStorage.getItem(key(id));
    return raw ? (JSON.parse(raw) as Draft) : null;
  } catch {
    return null;
  }
}

export function writeDraft(id: string, draft: Draft): void {
  try {
    localStorage.setItem(key(id), JSON.stringify(draft));
  } catch {
    /* 저장 공간이 없어도 편집은 계속된다 */
  }
}

export function clearDraft(id: string): void {
  try {
    localStorage.removeItem(key(id));
  } catch {
    /* ignore */
  }
}
