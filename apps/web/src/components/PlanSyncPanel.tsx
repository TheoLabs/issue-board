import { useEffect, useState } from 'react';
import type { IssueSyncChange, Plan, PlanSync } from '@issue-board/shared';
import { api, writeErrorMessage } from '../api/client';
import { lineDiff } from '../lineDiff';

const KIND_LABEL = { update: '수정', create: '추가', delete: '삭제' } as const;
const DONE_LABEL: Partial<Record<IssueSyncChange['state'], string>> = {
  dismissed: '반영 안 함',
  reverted: '되돌림',
};
const HIDDEN_KEY = 'ib.sync-hidden';

/**
 * 기획을 저장한 뒤 이슈를 맞춘 결과. Claude가 확인하는 중인지, 무엇을 바꿨는지, 사람이 고를 것이
 * 남았는지를 보여준다. 기획별로 key를 달리해 마운트한다.
 */
export function PlanSyncPanel({
  plan,
  onChanged,
  onError,
  onOpenIssue,
}: {
  plan: Plan;
  onChanged: () => void;
  onError: (message: string) => void;
  onOpenIssue: (issueId: string) => void;
}) {
  const [sync, setSync] = useState<PlanSync | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  // 다 읽은 결과는 닫아 두고, 새 결과가 나오면 다시 보인다.
  const [hiddenId, setHiddenId] = useState(() => localStorage.getItem(HIDDEN_KEY));

  // 판정이 끝나거나 변경을 처리하면 plan:changed로 기획이 다시 실려 온다(plan이 새 객체가 된다).
  useEffect(() => {
    let cancelled = false;
    api
      .getPlanSync(plan.id)
      .then((s) => {
        if (cancelled) return;
        setSync(s);
        setLoaded(true);
      })
      .catch(() => !cancelled && setLoaded(true));
    return () => {
      cancelled = true;
    };
  }, [plan]);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      onError(writeErrorMessage(e, '이 이슈'));
    }
    setSync(await api.getPlanSync(plan.id).catch(() => sync));
    setBusy(false);
    onChanged();
  };

  if (!loaded) return null;

  const running = sync?.status === 'running';
  // 신호가 켜졌는데 이 결과가 다 끝난 것이면, 그 뒤에 (에이전트가) 기획을 또 고친 것이다.
  const waiting = sync?.changes.filter((c) => c.state === 'proposed') ?? [];
  const outdated =
    plan.needsSync && !running && (sync?.status !== 'done' || waiting.length === 0);
  const shown = sync?.changes.filter((c) => c.state !== 'superseded') ?? [];

  const markSynced = (
    <button
      className="btn"
      disabled={busy}
      title="이슈는 그대로 두고 이 알림만 끕니다"
      onClick={() => void run(() => api.markPlanSynced(plan.id, plan.version))}
    >
      이슈에 영향 없음
    </button>
  );
  const start = (label: string) => (
    <button
      className="btn"
      disabled={busy}
      onClick={() => void run(() => api.startPlanSync(plan.id))}
    >
      {label}
    </button>
  );

  if (running) {
    return (
      <div className="sync-panel" role="status">
        <div className="sync-head">
          <span className="sync-spinner" aria-hidden="true" />
          <span className="sync-text">
            <strong>이슈 확인 중…</strong> 바뀐 내용이 이슈에 영향을 주는지 Claude가 보고 있습니다.
            다른 작업을 계속해도 됩니다.
          </span>
        </div>
      </div>
    );
  }

  if (outdated) {
    return (
      <div className="sync-panel sync-panel--warn" role="status">
        <div className="sync-head">
          <span className="sync-text">
            {sync?.status === 'error' ? (
              <>
                <strong>이슈를 확인하지 못했습니다.</strong> 기획은 저장됐습니다. ({sync.error})
              </>
            ) : plan.status === 'approved' ? (
              <>
                <strong>이슈 확인 필요</strong> — {plan.syncReason}.
              </>
            ) : (
              <>
                <strong>이슈 확인 필요</strong> — 기획을 확정하면 연결된 이슈를 자동으로 맞춥니다.
              </>
            )}
          </span>
          {plan.status === 'approved' &&
            start(sync?.status === 'error' ? '다시 시도' : '이슈 맞추기')}
          {markSynced}
        </div>
        {sync?.status === 'error' && shown.length > 0 && changeList(shown)}
      </div>
    );
  }

  if (!sync || sync.status !== 'done' || (hiddenId === sync.id && !waiting.length)) return null;

  const applied = shown.filter((c) => c.state === 'applied');
  const count = (kind: IssueSyncChange['kind']) => applied.filter((c) => c.kind === kind).length;
  const counts = [
    count('update') && `${count('update')}개 변경`,
    count('create') && `${count('create')}개 추가`,
    count('delete') && `${count('delete')}개 삭제`,
    waiting.length && `${waiting.length}개 확인 필요`,
  ].filter(Boolean);

  return (
    <div className={waiting.length ? 'sync-panel sync-panel--warn' : 'sync-panel'} role="status">
      <div className="sync-head">
        <span className="sync-text">
          <strong>
            {counts.length
              ? `이슈 ${counts.join(', ')}`
              : sync.verdict === 'none'
                ? '이슈에 영향 없음'
                : '맞출 이슈 없음'}
          </strong>{' '}
          {sync.summary}
        </span>
        {waiting.length > 0 ? (
          start('다시 확인')
        ) : (
          <button
            className="text-btn"
            onClick={() => {
              localStorage.setItem(HIDDEN_KEY, sync.id);
              setHiddenId(sync.id);
            }}
          >
            닫기
          </button>
        )}
      </div>
      {shown.length > 0 && changeList(shown)}
    </div>
  );

  function changeList(changes: IssueSyncChange[]) {
    // 골라야 할 것부터
    const sorted = [...changes].sort(
      (a, b) => Number(b.state === 'proposed') - Number(a.state === 'proposed'),
    );
    return (
      <ul className="sync-list">
        {sorted.map((c) => (
          <ChangeRow
            key={c.id}
            change={c}
            busy={busy}
            onOpen={onOpenIssue}
            onAct={(action) => {
              if (
                action === 'apply' &&
                c.kind === 'delete' &&
                !window.confirm(
                  `${c.issueKey ?? ''} "${c.before?.title}" 이슈를 삭제할까요? 되돌릴 수 없습니다.`,
                )
              )
                return;
              void run(() => api.resolveSyncChange(c.id, action));
            }}
          />
        ))}
      </ul>
    );
  }
}

function ChangeRow({
  change: c,
  busy,
  onOpen,
  onAct,
}: {
  change: IssueSyncChange;
  busy: boolean;
  onOpen: (issueId: string) => void;
  onAct: (action: 'apply' | 'dismiss' | 'revert') => void;
}) {
  const title = c.after?.title ?? c.before?.title ?? '';
  const exists =
    c.issueId !== null &&
    !(c.kind === 'delete' && c.state === 'applied') &&
    !(c.kind === 'create' && c.state === 'reverted');
  const text = (t: IssueSyncChange['before']) => (t ? `${t.title}\n\n${t.body.trimEnd()}` : '');
  return (
    <li className="sync-item">
      <div className="sync-item-head">
        <span className={`sync-kind sync-kind--${c.kind}`}>{KIND_LABEL[c.kind]}</span>
        <span className="sync-item-title">
          {c.issueKey && <span className="issue-key">{c.issueKey}</span>}{' '}
          {exists ? (
            <button className="sync-open" onClick={() => onOpen(c.issueId!)}>
              {title}
            </button>
          ) : (
            title
          )}
        </span>
        {c.state === 'proposed' && (
          <>
            <button className="btn btn--primary" disabled={busy} onClick={() => onAct('apply')}>
              {c.kind === 'delete' ? '삭제' : '반영'}
            </button>
            <button className="btn" disabled={busy} onClick={() => onAct('dismiss')}>
              그대로 두기
            </button>
          </>
        )}
        {c.state === 'applied' && c.kind !== 'delete' && (
          <button className="btn" disabled={busy} onClick={() => onAct('revert')}>
            되돌리기
          </button>
        )}
        {DONE_LABEL[c.state] && <span className="save-status">{DONE_LABEL[c.state]}</span>}
      </div>
      <p className="sync-reason">{c.reason}</p>
      {c.kind !== 'delete' && (
        <details>
          <summary>{c.kind === 'create' ? '내용 보기' : '바뀐 곳 보기'}</summary>
          <pre className="sync-diff">
            {c.before
              ? lineDiff(text(c.before), text(c.after)).map((l, i) => (
                  <span key={i} className={`diff-${l.kind}`}>
                    {{ same: '  ', add: '+ ', del: '− ' }[l.kind]}
                    {l.text}
                  </span>
                ))
              : text(c.after)}
          </pre>
        </details>
      )}
    </li>
  );
}
