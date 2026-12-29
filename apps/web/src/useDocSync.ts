import { useCallback, useEffect, useRef, useState } from 'react';
import { isConflict } from './api/client';
import { clearDraft, readDraft, writeDraft, type Doc } from './draft';
import { merge } from './merge';

const SAVE_DELAY_MS = 700;

interface State extends Doc {
  /** 서버에 있는 것으로 알고 있는 내용과 그 version */
  base: Doc;
  version: number;
  /** 보내는 중인 내용 */
  sending: Doc | null;
  /** 실패해서 다음 변화가 있을 때까지 자동 저장을 멈춤. stale = 최신본을 기다리는 중 */
  failed: 'stale' | 'error' | null;
  error: string | null;
  /** 같은 곳을 다른 쪽도 고쳤다 */
  conflict: boolean;
  /** (수동 저장) 저장을 눌렀고 아직 끝나지 않았다 */
  asked: boolean;
}

const same = (a: Doc, b: Doc) => a.title === b.title && a.body === b.body;

/** 서버의 새 내용을 받아들인다. 내가 고친 곳과 겹치지 않으면 합친다. */
function adopt(s: State, saved: Doc & { version: number }): State {
  const base = { title: saved.title, body: saved.body };
  const next = { ...s, base, version: saved.version, failed: null, error: null };
  // 내가 보낸 저장이 응답보다 실시간 이벤트로 먼저 돌아온 경우
  if (s.sending && same(s.sending, base)) return next;
  const title = merge(s.base.title, s.title, base.title);
  const body = merge(s.base.body, s.body, base.body);
  // 어느 쪽도 버리지 않는다. base를 옛것으로 남겨 두 내용을 나란히 보여주게 한다.
  if (title === null || body === null) return { ...s, conflict: true };
  return { ...next, title, body };
}

/**
 * 화면에서 고친 제목·본문을 잠깐 모았다가 자동 저장하고, 밖에서 바뀐 내용과 합친다.
 * 저장 전 내용은 브라우저에도 남긴다. 저장하지 못한 채 떠났다면 다시 열 때 이어진다.
 * manual이면 자동 저장만 빼고 같다 — 저장이 뒤따르는 일을 일으키는 문서(기획)에 쓴다.
 */
export function useDocSync({
  id,
  saved,
  manual,
  onSave,
  onStale,
  onConflict,
}: {
  id: string;
  saved: Doc & { version: number };
  /** 자동으로 저장하지 않고 save()를 기다린다 */
  manual: boolean;
  /** version을 근거로 저장하고 새 version을 돌려준다 */
  onSave: (doc: Doc, version: number) => Promise<number>;
  /** 내 version이 낡았다 — 최신본을 다시 받아 달라 */
  onStale: () => void;
  /** 내 내용은 초안으로 남겼으니 사용자가 고르게 하라 */
  onConflict: () => void;
}) {
  const [state, setState] = useState<State>(() => {
    const now = { title: saved.title, body: saved.body };
    const rest = { sending: null, failed: null, error: null, conflict: false, asked: false };
    const draft = readDraft(id);
    if (!draft) return { ...now, base: now, version: saved.version, ...rest };
    const { base, title, body } = draft;
    return adopt({ title, body, base, version: 0, ...rest }, saved);
  });
  // 떠나는 순간(언마운트)에도 최신 값을 읽도록 ref를 원본으로 두고 state는 화면용으로 쓴다.
  const ref = useRef(state);
  const apply = useCallback((fn: (s: State) => State) => {
    ref.current = fn(ref.current);
    setState(ref.current);
  }, []);
  // 렌더 중에 받아들여야 바뀐 내용이 같은 커밋에 그려진다.
  if (!ref.current.conflict && saved.version > ref.current.version) {
    apply((s) => adopt(s, saved));
  }

  const handlers = useRef({ onSave, onStale, onConflict });
  handlers.current = { onSave, onStale, onConflict };

  const dirty = !same(state, state.base);
  const wroteDraft = useRef(dirty);

  const send = useCallback(async () => {
    const { title, body, version } = ref.current;
    const sent = { title, body };
    apply((s) => ({ ...s, sending: sent }));
    try {
      const next = await handlers.current.onSave(sent, version);
      if (same(ref.current, sent)) clearDraft(id);
      apply((s) => ({
        ...s,
        sending: null,
        asked: false,
        ...(next > s.version ? { base: sent, version: next } : {}),
      }));
    } catch (e) {
      const stale = isConflict(e);
      apply((s) => ({
        ...s,
        sending: null,
        // 저장하는 사이 이미 최신본을 받았다면 바로 다시 보낸다.
        asked: stale && s.asked, // 낡았을 뿐이면 최신본과 합친 뒤 이어서 저장한다
        failed: stale ? (s.version > version ? null : 'stale') : 'error',
        error: stale ? null : e instanceof Error ? e.message : String(e),
      }));
      if (stale) handlers.current.onStale();
    }
  }, [id, apply]);

  useEffect(() => {
    if (!dirty) {
      if (wroteDraft.current) clearDraft(id);
      wroteDraft.current = false;
      return;
    }
    writeDraft(id, { title: state.title, body: state.body, base: state.base });
    wroteDraft.current = true;
    if (state.conflict) {
      handlers.current.onConflict();
      return;
    }
    // 제목은 비워 둘 수 없다. 다시 쓸 때까지 기다린다.
    if (state.sending || state.failed || !state.title.trim()) return;
    if (manual && !state.asked) return;
    const timer = window.setTimeout(() => void send(), manual ? 0 : SAVE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [id, dirty, state, send, manual]);

  // 다른 화면으로 떠날 때 모으던 것을 바로 저장한다. 수동 저장이면 초안으로만 남긴다.
  useEffect(
    () => () => {
      const s = ref.current;
      if (s.conflict || s.sending || !s.title.trim() || same(s, s.base)) return;
      writeDraft(id, { title: s.title, body: s.body, base: s.base });
      if (!manual) void send();
    },
    [id, send, manual],
  );

  const busy = dirty || state.sending !== null;
  useEffect(() => {
    if (!busy || manual) return; // 수동 저장은 초안이 남아 다시 열면 이어진다
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [busy, manual]);

  const update = useCallback(
    (patch: Partial<Doc>) =>
      apply((s) => {
        const next = { ...s, ...patch };
        if (same(next, s)) return s;
        return s.failed === 'error' ? { ...next, failed: null, error: null } : next;
      }),
    [apply],
  );
  const save = useCallback(
    () => apply((s) => ({ ...s, failed: null, error: null, asked: !same(s, s.base) })),
    [apply],
  );
  const discard = useCallback(
    () => apply((s) => ({ ...s, ...s.base, failed: null, error: null, asked: false })),
    [apply],
  );

  return {
    title: state.title,
    body: state.body,
    busy,
    dirty,
    /** 저장하는 중 (수동 저장에서 누른 뒤 끝날 때까지) */
    saving: state.sending !== null || state.asked,
    error: state.error,
    update,
    save,
    discard,
  };
}
