import { useCallback, useEffect, useRef, useState } from 'react';
import type { ChatRequest } from '@issue-board/shared';
import { streamChat } from '../api/client';
import { Markdown } from './Markdown';

interface ChatMessage {
  role: 'user' | 'assistant';
  text: string;
  /** 이 답변에서 쓴 도구 이름 (순서대로) */
  tools?: string[];
  error?: string;
}

interface SavedChat {
  sessionId: string | null;
  messages: ChatMessage[];
}

/** 보드를 바꾸는 도구는 무엇을 했는지 보이게 이름을 붙인다. 없는 이름은 "조회"로 묶는다. */
const WRITE_LABEL: Record<string, string> = {
  create_application: '앱 저장',
  create_plan: '기획 생성',
  update_plan: '기획 수정',
  snapshot_plan: '기획 버전 저장',
  mark_plan_synced: '동기화 완료 표시',
  create_wireframe: '화면 생성',
  create_domain: '도메인 저장',
  create_design: '디자인 저장',
  create_issue: '이슈 생성',
  update_issue: '이슈 수정',
  update_issue_status: '이슈 상태 변경',
  link_issue: '이슈 연결',
};

const MAX_SAVED = 100;
const storageKey = (projectId: string) => `ib.chat.${projectId}`;

// 대화는 이 브라우저에만 저장한다. 이어지는 CLI 세션 자체가 이 컴퓨터에만 있기 때문이다.
function load(projectId: string): SavedChat {
  try {
    const raw = localStorage.getItem(storageKey(projectId));
    if (raw) return JSON.parse(raw) as SavedChat;
  } catch {
    /* 저장본을 못 읽으면 새 대화로 시작 */
  }
  return { sessionId: null, messages: [] };
}

function toolSummary(tools: string[]): string {
  const counts = new Map<string, number>();
  for (const t of tools) {
    const label = WRITE_LABEL[t] ?? '조회';
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  return [...counts].map(([l, n]) => (n > 1 ? `${l} ${n}` : l)).join(' · ');
}

/** 프로젝트별로 key를 달리해 마운트한다. 닫아도 언마운트하지 않아 진행 중인 답변이 이어진다. */
export function ChatPanel({
  projectId,
  open,
  context,
  onClose,
}: {
  projectId: string;
  open: boolean;
  context: NonNullable<ChatRequest['context']>;
  onClose: () => void;
}) {
  const [chat, setChat] = useState<SavedChat>(() => load(projectId));
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const stick = useRef(true); // 맨 아래를 보고 있을 때만 새 글을 따라 내려간다

  useEffect(() => {
    try {
      localStorage.setItem(
        storageKey(projectId),
        JSON.stringify({ ...chat, messages: chat.messages.slice(-MAX_SAVED) }),
      );
    } catch {
      /* 저장 공간이 없어도 대화는 계속된다 */
    }
  }, [chat, projectId]);

  useEffect(() => () => abortRef.current?.abort(), []);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  useEffect(() => {
    const el = listRef.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [chat.messages, open]);

  const send = useCallback(async () => {
    const message = draft.trim();
    if (!message || busy) return;
    const abort = new AbortController();
    abortRef.current = abort;
    stick.current = true;
    setDraft('');
    setBusy(true);
    setChat((c) => ({
      ...c,
      messages: [
        ...c.messages,
        { role: 'user', text: message },
        { role: 'assistant', text: '' },
      ],
    }));
    const patchLast = (fn: (m: ChatMessage) => ChatMessage) =>
      setChat((c) => ({
        ...c,
        messages: c.messages.map((m, i) =>
          i === c.messages.length - 1 ? fn(m) : m,
        ),
      }));
    try {
      await streamChat(
        projectId,
        { message, sessionId: chat.sessionId, context },
        (e) => {
          if (e.type === 'session') {
            setChat((c) => ({ ...c, sessionId: e.sessionId }));
          } else if (e.type === 'text') {
            patchLast((m) => ({ ...m, text: m.text + e.text }));
          } else if (e.type === 'tool') {
            patchLast((m) => ({ ...m, tools: [...(m.tools ?? []), e.name] }));
          } else if (e.type === 'error') {
            patchLast((m) => ({ ...m, error: e.message }));
          }
        },
        abort.signal,
      );
    } catch (e) {
      const error = abort.signal.aborted
        ? '중단했습니다. 이미 반영된 변경은 보드에 남아 있습니다.'
        : e instanceof Error
          ? e.message
          : String(e);
      patchLast((m) => ({ ...m, error }));
    } finally {
      setBusy(false);
      abortRef.current = null;
    }
  }, [draft, busy, projectId, chat.sessionId, context]);

  const reset = () => {
    if (!window.confirm('새 대화를 시작할까요? 지금 대화 내용은 지워집니다.')) return;
    setChat({ sessionId: null, messages: [] });
    inputRef.current?.focus();
  };

  return (
    <aside className="chat" hidden={!open} aria-label="Claude와 대화">
      <header className="chat-head">
        <strong>Claude와 대화</strong>
        <button
          type="button"
          onClick={reset}
          disabled={busy || chat.messages.length === 0}
        >
          새 대화
        </button>
        <button type="button" onClick={onClose} aria-label="대화 닫기">
          ✕
        </button>
      </header>

      <div
        className="chat-list"
        ref={listRef}
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
        }}
      >
        {chat.messages.length === 0 && (
          <p className="empty">
            이 프로젝트의 기획·이슈·화면에 대해 묻거나 생성·수정을 요청하세요. 삭제와 기획
            확정은 대시보드에서 직접 합니다.
          </p>
        )}
        {chat.messages.map((m, i) => {
          const live = busy && i === chat.messages.length - 1;
          return (
            <div key={i} className={`chat-msg chat-msg--${m.role}`}>
              {m.tools && <div className="chat-tools">{toolSummary(m.tools)}</div>}
              {m.role === 'user' ? m.text : m.text && <Markdown>{m.text}</Markdown>}
              {live && (
                <div className="chat-live" role="status">
                  작업 중…
                </div>
              )}
              {m.error && (
                <div className="chat-error" role="alert">
                  {m.error}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <form
        className="chat-form"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        <textarea
          ref={inputRef}
          rows={3}
          value={draft}
          maxLength={20000}
          aria-label="메시지"
          placeholder="예: 이 기획에서 빠진 이슈가 있어?"
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            // 한글 조합 중의 Enter는 글자 확정이지 전송이 아니다.
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void send();
            }
          }}
        />
        {busy ? (
          <button type="button" onClick={() => abortRef.current?.abort()}>
            중단
          </button>
        ) : (
          <button type="submit" className="primary" disabled={!draft.trim()}>
            보내기
          </button>
        )}
      </form>
    </aside>
  );
}
