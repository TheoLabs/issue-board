import { useEffect, useState } from 'react';
import { clearDraft, readDraft, writeDraft, type Doc, type Draft } from '../draft';
import { Markdown } from './Markdown';

const same = (a: Doc, b: Doc) => a.title === b.title && a.body === b.body;

/**
 * 마크다운 원문 편집기. 평소에는 화면에서 바로 고치고(EditableDoc), 원문을 직접 다루고 싶을 때나
 * 같은 곳을 다른 쪽도 고쳐 어느 내용을 살릴지 골라야 할 때 쓴다.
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
    if (dirty) writeDraft(id, draft);
    else clearDraft(id);
  }, [id, draft, dirty]);

  const close = () => {
    clearDraft(id);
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
