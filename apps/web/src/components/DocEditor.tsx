import { useEffect, useState } from 'react';
import { Markdown } from './Markdown';

interface Doc {
  title: string;
  body: string;
}
/** base = 편집을 시작할 때의 내용. 지금 저장된 내용과 다르면 그사이 누가 고친 것이다. */
interface Draft extends Doc {
  base: Doc;
}

const same = (a: Doc, b: Doc) => a.title === b.title && a.body === b.body;
const draftKey = (id: string) => `ib.draft.${id}`;

function readDraft(id: string): Draft | null {
  try {
    const raw = localStorage.getItem(draftKey(id));
    return raw ? (JSON.parse(raw) as Draft) : null;
  } catch {
    return null;
  }
}

/** 저장하지 않고 떠난 편집 내용이 있는지. "이어서 수정"으로 알려준다. */
export const hasDraft = (id: string): boolean => readDraft(id) !== null;

/**
 * 제목·본문(마크다운) 편집기. 기획과 이슈가 함께 쓴다.
 * 쓰던 내용은 브라우저에 남겨 탭을 옮기거나 창을 닫아도 이어 쓸 수 있다.
 */
export function DocEditor({
  id,
  title,
  body,
  note,
  onSave,
  onClose,
}: {
  id: string;
  /** 지금 저장돼 있는 내용 (실시간으로 갱신된다) */
  title: string;
  body: string;
  note?: string;
  /** 실패하면 throw — 편집기를 닫지 않고 내용을 지킨다 */
  onSave: (doc: Doc) => Promise<void>;
  onClose: () => void;
}) {
  const saved: Doc = { title, body };
  const [draft, setDraft] = useState<Draft>(
    () => readDraft(id) ?? { ...saved, base: saved },
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showSaved, setShowSaved] = useState(false);

  const dirty = !same(draft, draft.base);
  const conflict = !same(draft.base, saved);

  useEffect(() => {
    try {
      if (dirty) localStorage.setItem(draftKey(id), JSON.stringify(draft));
      else localStorage.removeItem(draftKey(id));
    } catch {
      /* 저장 공간이 없어도 편집은 계속된다 */
    }
  }, [id, draft, dirty]);

  const close = () => {
    localStorage.removeItem(draftKey(id));
    onClose();
  };

  const save = async () => {
    if (saving || conflict || !dirty || !draft.title.trim()) return;
    setSaving(true);
    setError(null);
    try {
      await onSave({ title: draft.title.trim(), body: draft.body });
      close();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setSaving(false);
    }
  };

  const cancel = () => {
    if (dirty && !window.confirm('수정한 내용을 버릴까요?')) return;
    close();
  };

  return (
    <form
      className="doc-editor"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
      onKeyDown={(e) => {
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
          e.preventDefault();
          void save();
        }
      }}
    >
      <div className="doc-editor-head">
        <input
          className="doc-editor-title"
          aria-label="제목"
          maxLength={500}
          value={draft.title}
          onChange={(e) => setDraft({ ...draft, title: e.target.value })}
        />
        <button type="button" className="link-btn" onClick={cancel} disabled={saving}>
          취소
        </button>
        <button
          type="submit"
          className="link-btn doc-editor-save"
          disabled={saving || conflict || !dirty || !draft.title.trim()}
          title="⌘S / Ctrl+S"
        >
          {saving ? '저장 중…' : '저장'}
        </button>
      </div>

      {note && <p className="doc-editor-note">{note}</p>}
      {error && (
        <p className="doc-editor-alert" role="alert">
          저장하지 못했습니다: {error}
        </p>
      )}
      {conflict && (
        <div className="doc-editor-alert" role="alert">
          편집하는 동안 다른 곳(Claude·다른 탭)에서 이 내용이 바뀌었습니다. 최신본을 확인하고
          필요한 부분을 옮긴 뒤 진행하세요.
          <div className="doc-editor-actions">
            <button type="button" className="link-btn" onClick={() => setShowSaved(!showSaved)}>
              {showSaved ? '내 미리보기' : '최신본 보기'}
            </button>
            <button
              type="button"
              className="link-btn"
              onClick={() => {
                setDraft({ ...draft, base: saved });
                setShowSaved(false);
              }}
            >
              내 내용으로 계속
            </button>
            <button
              type="button"
              className="link-btn"
              onClick={() => {
                if (!window.confirm('내가 수정한 내용을 버리고 최신본으로 바꿀까요?')) return;
                setDraft({ ...saved, base: saved });
                setShowSaved(false);
              }}
            >
              최신본으로 바꾸기
            </button>
          </div>
        </div>
      )}

      <div className="doc-editor-panes">
        <textarea
          aria-label="본문 (마크다운)"
          autoFocus
          spellCheck={false}
          value={draft.body}
          onChange={(e) => setDraft({ ...draft, body: e.target.value })}
        />
        <div className="doc-editor-preview" aria-label="미리보기">
          {conflict && showSaved ? (
            <>
              <h2>{title}</h2>
              <Markdown>{body}</Markdown>
            </>
          ) : (
            <Markdown>{draft.body}</Markdown>
          )}
        </div>
      </div>
    </form>
  );
}
