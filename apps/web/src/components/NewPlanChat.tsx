import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import type { Plan, PlanChatMessage } from '@issue-board/shared';
import { api } from '../api/client';

interface Talk {
  messages: PlanChatMessage[];
  /** 마지막 질문에 고른 답 (질문 순서대로) */
  picked: (string | null)[];
  /** 쓰고 있는 글 */
  input: string;
  ready: boolean;
}
const EMPTY: Talk = { messages: [], picked: [], input: '', ready: false };
const UNSURE = '알아서 정해 주세요';

const storageKey = (projectId: string) => `ib.plan-chat.${projectId}`;

function load(projectId: string): Talk {
  try {
    const raw = localStorage.getItem(storageKey(projectId));
    return raw ? (JSON.parse(raw) as Talk) : EMPTY;
  } catch {
    return EMPTY;
  }
}

interface Session {
  talk: Talk;
  busy: 'ask' | 'write' | null;
  error: string | null;
  /** 방금 만든 기획 — 화면이 열려 있으면 그리로 옮겨 간다 */
  created: Plan | null;
}

/**
 * 프로젝트별 대화 상태. 답을 기다리는 동안 다른 화면에 다녀와도 진행 표시가 이어지고
 * 같은 요청을 두 번 보내지 않도록 컴포넌트 밖에 둔다.
 */
const sessions = new Map<string, Session>();
const listeners = new Map<string, Set<() => void>>();

function read(projectId: string): Session {
  let session = sessions.get(projectId);
  if (!session) {
    session = { talk: load(projectId), busy: null, error: null, created: null };
    sessions.set(projectId, session);
  }
  return session;
}

function patch(projectId: string, change: Partial<Session>) {
  sessions.set(projectId, { ...read(projectId), ...change });
  if (change.talk) {
    try {
      if (change.talk === EMPTY) localStorage.removeItem(storageKey(projectId));
      else localStorage.setItem(storageKey(projectId), JSON.stringify(change.talk));
    } catch {
      /* 저장 공간이 없어도 대화는 계속된다 */
    }
  }
  listeners.get(projectId)?.forEach((notify) => notify());
}

function useSession(projectId: string): Session {
  return useSyncExternalStore(
    (notify) => {
      const set = listeners.get(projectId) ?? new Set();
      listeners.set(projectId, set.add(notify));
      return () => set.delete(notify);
    },
    () => read(projectId),
  );
}

/**
 * 대화로 새 기획 만들기. 아는 만큼 말하면 Claude가 모자란 것만 되묻고, 준비되면 기획서로 정리한다.
 * 대화는 브라우저에 남아 나갔다 와도 이어진다. 프로젝트별로 key를 달리해 마운트한다.
 */
export function NewPlanChat({
  projectId,
  applicationId,
  onCreated,
  onBlank,
  onClose,
}: {
  projectId: string;
  applicationId: string | null;
  onCreated: (plan: Plan) => void;
  onBlank: () => void;
  onClose: () => void;
}) {
  const { talk, busy, error, created } = useSession(projectId);
  const dockRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!created) return;
    patch(projectId, { created: null });
    onCreated(created);
  }, [created, onCreated, projectId]);

  const save = (next: Talk) => patch(projectId, { talk: next });

  const { messages, picked, input } = talk;
  const last = messages.at(-1);
  const questions = last?.role === 'assistant' ? (last.questions ?? []) : [];
  const started = messages.length > 0;

  useLayoutEffect(() => {
    // 입력칸이 sticky라 scrollIntoView는 이미 보인다고 여긴다. 스크롤 영역을 끝까지 내린다.
    const area = dockRef.current?.closest('.content');
    if (area) area.scrollTop = area.scrollHeight;
  }, [started, messages.length, busy]);
  useEffect(() => {
    if (!busy) inputRef.current?.focus({ preventScroll: true });
  }, [busy]);

  /** 고른 답과 쓴 글을 한 번의 답으로 합친다. 없으면 대화는 그대로다. */
  const withAnswer = (): PlanChatMessage[] => {
    const text = [
      ...questions.flatMap((q, i) => (picked[i] ? [`${q.text}\n→ ${picked[i]}`] : [])),
      input.trim(),
    ]
      .filter(Boolean)
      .join('\n\n');
    return text ? [...messages, { role: 'user', text }] : messages;
  };

  const ask = async () => {
    const next = withAnswer();
    if (busy || next.at(-1)?.role !== 'user') return;
    patch(projectId, {
      talk: { ...EMPTY, messages: next, ready: talk.ready },
      busy: 'ask',
      error: null,
    });
    try {
      const reply = await api.planChat(projectId, next);
      patch(projectId, {
        talk: {
          ...EMPTY,
          messages: [
            ...next,
            { role: 'assistant', text: reply.message, questions: reply.questions },
          ],
          ready: reply.ready,
        },
        busy: null,
      });
    } catch (e) {
      patch(projectId, { busy: null, error: e instanceof Error ? e.message : String(e) });
    }
  };

  const write = async () => {
    const next = withAnswer();
    if (busy || !next.length) return;
    patch(projectId, {
      talk: { ...EMPTY, messages: next, ready: true },
      busy: 'write',
      error: null,
    });
    try {
      const plan = await api.writePlan(projectId, { messages: next, applicationId });
      // 다른 화면에 가 있으면 끌어오지 않는다. 기획은 목록에 생겨 있다.
      const watching = Boolean(listeners.get(projectId)?.size);
      patch(projectId, { talk: EMPTY, busy: null, created: watching ? plan : null });
    } catch (e) {
      patch(projectId, { busy: null, error: e instanceof Error ? e.message : String(e) });
    }
  };

  const pick = (index: number, option: string) =>
    save({
      ...talk,
      picked: questions.map((_, i) =>
        i !== index ? (picked[i] ?? null) : picked[i] === option ? null : option,
      ),
    });

  const canSend = !busy && withAnswer().at(-1)?.role === 'user';

  const form = (
    <form
      className="plan-chat-form"
      onSubmit={(e) => {
        e.preventDefault();
        void ask();
      }}
    >
      <textarea
        ref={inputRef}
        aria-label={started ? '답' : '만들고 싶은 것'}
        rows={1}
        disabled={busy !== null}
        placeholder={started ? '답이나 고칠 점을 적어 주세요' : '만들고 싶은 것을 편하게 적어 주세요'}
        value={input}
        onChange={(e) => save({ ...talk, input: e.target.value })}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            void ask();
          }
        }}
      />
      <button
        type="submit"
        className="plan-chat-send"
        disabled={!canSend}
        aria-label="보내기"
        title="Enter 보내기 · Shift+Enter 줄바꿈"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 19V5M6 11l6-6 6 6" />
        </svg>
      </button>
    </form>
  );

  if (!started) {
    return (
      <div className="plan-chat plan-chat--start">
        <button className="back-btn" onClick={onClose}>
          ← 기획 목록
        </button>
        <div className="plan-chat-hero">
          <svg className="plan-chat-mark" viewBox="0 0 64 64" aria-hidden="true">
            <path d="M14 8h36a8 8 0 0 1 8 8v24a8 8 0 0 1-8 8H32L19 58V48h-5a8 8 0 0 1-8-8V16a8 8 0 0 1 8-8Z" />
            <path className="plan-chat-mark-lines" d="M19 21h26M19 30h17" />
          </svg>
          <h2>
            새로운 기획을
            <br />
            이야기해 보세요
          </h2>
          <p>
            회의 메모나 메신저 대화를 그대로 붙여 넣어도 됩니다. 모자란 것만 되묻고 기획서로 정리해
            드려요.
          </p>
          {form}
          <button className="plan-chat-blank" onClick={onBlank}>
            빈 문서에 직접 쓰기
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="plan-chat">
      <div className="plan-chat-head">
        <button className="back-btn" onClick={onClose}>
          ← 기획 목록
        </button>
        <button
          className="text-btn"
          disabled={busy !== null}
          onClick={() => {
            if (!window.confirm('지금까지의 대화를 지우고 새로 시작할까요?')) return;
            patch(projectId, { talk: EMPTY, error: null });
          }}
        >
          새 대화
        </button>
      </div>

      <div className="plan-chat-log" aria-live="polite">
        {messages.map((m, i) => (
          <div key={i} className={`chat-msg chat-msg--${m.role}`}>
            <p>{m.text}</p>
            {m.questions?.map((q, qi) => (
              <div className="chat-question" key={qi}>
                <strong>{q.text}</strong>
                {m === last && (
                  <div className="chat-options">
                    {[...q.options, UNSURE].map((o) => (
                      <button
                        key={o}
                        className="chat-option"
                        aria-pressed={picked[qi] === o}
                        disabled={busy !== null}
                        onClick={() => pick(qi, o)}
                      >
                        {o}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        ))}
        {busy && (
          <div className="chat-wait" role="status">
            <span className="sync-spinner" aria-hidden="true" />
            {busy === 'ask'
              ? '읽고 있습니다…'
              : '기획서로 정리하고 있습니다. 1분쯤 걸릴 수 있고, 다른 화면에 다녀와도 됩니다.'}
          </div>
        )}
        {error && (
          <p className="form-error" role="alert">
            답을 받지 못했습니다: {error}
          </p>
        )}
        {!busy && last?.role === 'user' && (
          <button className="btn plan-chat-retry" onClick={() => void ask()}>
            다시 보내기
          </button>
        )}
      </div>

      <div className="plan-chat-dock" ref={dockRef}>
        {!busy && (
          <button
            className={talk.ready ? 'btn btn--primary' : 'btn'}
            onClick={() => void write()}
          >
            {talk.ready ? '기획서 만들기' : '여기까지로 기획서 만들기'}
          </button>
        )}
        {form}
      </div>
    </div>
  );
}
