import { lazy, Suspense, useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import type { Doc } from '../draft';
import { useDocSync } from '../useDocSync';
import { Markdown } from './Markdown';

// 편집기는 크다. 기획·이슈를 열 때만 받는다.
const BlockEditor = lazy(() => import('./BlockEditor'));

/**
 * 화면에서 바로 고치는 제목·본문. 자동 저장하거나(이슈), manual이면 저장 버튼을 기다린다(기획).
 * 배치는 쓰는 쪽(기획 화면·이슈 드로어)이 정하도록 조각을 넘긴다.
 */
export function EditableDoc({
  id,
  title,
  body,
  version,
  selectTitle = false,
  hideTopTitle = false,
  manual = false,
  onSave,
  onStale,
  onConflict,
  children,
}: Doc & {
  id: string;
  version: number;
  /** 방금 만든 문서 — 제목부터 쓰도록 선택해 둔다 */
  selectTitle?: boolean;
  hideTopTitle?: boolean;
  manual?: boolean;
  onSave: (doc: Doc, version: number) => Promise<number>;
  onStale: () => void;
  onConflict: () => void;
  children: (parts: {
    title: ReactNode;
    body: ReactNode;
    status: ReactNode;
    markdown: string;
    /** 아직 저장하지 않은 수정이 있다 */
    dirty: boolean;
  }) => ReactNode;
}) {
  const doc = useDocSync({
    id,
    saved: { title, body, version },
    manual,
    onSave,
    onStale,
    onConflict,
  });

  const flush = useRef<(() => void) | null>(null);
  const { save: saveDoc, discard: discardDoc } = doc;
  const save = () => {
    flush.current?.();
    saveDoc();
  };
  const discard = () => {
    if (!window.confirm('저장하지 않은 수정을 버릴까요?')) return;
    flush.current?.();
    discardDoc();
  };

  useEffect(() => {
    if (!manual) return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 's') return;
      e.preventDefault();
      flush.current?.();
      saveDoc();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [manual, saveDoc]);

  const noTitle = !doc.title.trim();
  return children({
    markdown: doc.body,
    dirty: doc.dirty,
    title: (
      <TitleInput
        value={doc.title}
        select={selectTitle}
        onChange={(t) => doc.update({ title: t })}
      />
    ),
    body: (
      <Suspense fallback={<Markdown>{doc.body}</Markdown>}>
        <BlockEditor
          value={doc.body}
          label="본문"
          hideTopTitle={hideTopTitle}
          flushRef={flush}
          onChange={(b) => doc.update({ body: b })}
        />
      </Suspense>
    ),
    status: manual ? (
      <span className="save-actions">
        {doc.error ? (
          <span className="save-status save-status--error" role="alert">
            저장하지 못했습니다: {doc.error}
          </span>
        ) : (
          <span className="save-status" role="status">
            {noTitle
              ? '제목을 입력하세요'
              : doc.saving
                ? '저장 중…'
                : doc.dirty
                  ? '저장하지 않은 수정이 있습니다'
                  : '저장됨'}
          </span>
        )}
        {doc.dirty && (
          <>
            <button className="btn" onClick={discard} disabled={doc.saving}>
              취소
            </button>
            <button
              className="btn btn--primary"
              onClick={save}
              disabled={doc.saving || noTitle}
              title="⌘S / Ctrl+S"
            >
              저장
            </button>
          </>
        )}
      </span>
    ) : doc.error ? (
      <span className="save-status save-status--error" role="alert">
        저장하지 못했습니다: {doc.error}{' '}
        <button className="text-btn" onClick={save}>
          다시 시도
        </button>
      </span>
    ) : (
      <span className="save-status" role="status">
        {noTitle ? '제목을 입력하세요' : doc.busy ? '저장 중…' : '저장됨'}
      </span>
    ),
  });
}

function TitleInput({
  value,
  select,
  onChange,
}: {
  value: string;
  select: boolean;
  onChange: (value: string) => void;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    if (select) ref.current?.select();
  }, [select]);
  // 긴 제목은 줄을 바꿔 전부 보여준다.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [value]);
  return (
    <textarea
      ref={ref}
      className="title-input"
      aria-label="제목"
      rows={1}
      maxLength={500}
      value={value}
      onChange={(e) => onChange(e.target.value.replace(/\n/g, ' '))}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
          e.preventDefault();
          e.currentTarget.blur();
        }
      }}
    />
  );
}
