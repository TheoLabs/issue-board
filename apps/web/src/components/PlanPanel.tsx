import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { Plan, PlanVersion, PlanStatus } from '@issue-board/shared';
import { PLAN_STATUS } from '@issue-board/shared';
import { api, writeErrorMessage } from '../api/client';
import { Markdown } from './Markdown';
import { Select } from './Select';
import { DocEditor } from './DocEditor';
import { PlanSyncPanel } from './PlanSyncPanel';
import { EditableDoc } from './EditableDoc';

/** 마크다운에서 h2(## ) 섹션 목차 추출 (Markdown의 sec-N id와 순서 일치) */
function extractToc(md: string): { id: string; text: string }[] {
  const out: { id: string; text: string }[] = [];
  let i = 0;
  for (const line of md.split('\n')) {
    const m = line.match(/^##\s+(.+?)\s*$/);
    if (m) out.push({ id: `sec-${i++}`, text: m[1] });
  }
  return out;
}

const fmtDate = (iso: string) =>
  new Date(iso).toLocaleString('ko-KR', {
    year: '2-digit',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });

const STATUS_LABEL: Record<PlanStatus, string> = {
  draft: '초안',
  approved: '승인',
  archived: '보관',
};

/** 기획 상태 → 드롭다운 트리거 색 tone */
const STATUS_TONE: Record<PlanStatus, string> = {
  draft: 'tone-amber',
  approved: 'tone-green',
  archived: 'tone-neutral',
};

/** 편집 중인 글을 렌더가 끝난 뒤 바깥 상태로 올린다. */
function Sync({ value, onChange }: { value: string; onChange: (v: string | null) => void }) {
  useEffect(() => onChange(value), [value, onChange]);
  useEffect(() => () => onChange(null), [onChange]);
  return null;
}

/** 본문 최상단 H1(제목)은 헤더 제목과 중복되므로 제거 */
const stripLeadingH1 = (md: string) => md.replace(/^\s*#\s+.*(?:\r?\n)+/, '');

const CURRENT = '__current__'; // 작업본(현재)을 뜻하는 특수 선택값

/**
 * 기획 탭: 표로 관리하고, 행 클릭 시 상세 드로어(작업본 + 마일스톤 버전 이력)를 연다.
 * - 편집(작업본)은 버전을 쌓지 않음. 승인/명시적 저장 시에만 마일스톤 스냅샷.
 */
export function PlanPanel({
  plans,
  openPlanId,
  onOpen,
  onClose,
  onChanged,
  onError,
  onCreate,
  onDelete,
  onOpenIssue,
  createdId,
}: {
  plans: Plan[];
  openPlanId: string | null;
  onOpen: (id: string) => void;
  onClose: () => void;
  onChanged: () => void;
  /** 쓰기 실패(확정 충돌 등)를 사용자에게 알린다. */
  onError: (message: string) => void;
  onCreate: () => void;
  onDelete: (plan: Plan) => void;
  onOpenIssue: (issueId: string) => void;
  /** 방금 만든 기획 — 제목부터 쓰도록 선택해 둔다 */
  createdId: string | null;
}) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [versions, setVersions] = useState<PlanVersion[]>([]);
  const [selected, setSelected] = useState<string>(CURRENT); // CURRENT 또는 PlanVersion.id
  const [reloadKey, setReloadKey] = useState(0);
  const [query, setQuery] = useState('');

  // 열려는 기획이 실제 존재할 때만 상세 표시 (잘못된 URL 방어)
  const openPlan = plans.find((p) => p.id === openPlanId) ?? null;
  const openId = openPlan?.id ?? null;

  useEffect(() => setSelected(CURRENT), [openId]);

  useEffect(() => {
    if (!openId) {
      setVersions([]);
      return;
    }
    let cancelled = false;
    api.listPlanVersions(openId).then((vs) => {
      if (!cancelled) {
        setVersions(vs);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [openId, plans, reloadKey]);
  const shownVersion =
    selected === CURRENT ? null : versions.find((v) => v.id === selected);
  const content = stripLeadingH1(
    shownVersion?.content ?? openPlan?.content ?? '',
  );

  // 작업본은 쓰는 동안 바뀐다. 목차가 따라오도록 편집 중인 글에서 뽑는다.
  const [liveMarkdown, setLiveMarkdown] = useState<string | null>(null);
  const tocSource =
    selected === CURRENT ? (liveMarkdown ?? content) : content;
  const toc = useMemo(() => extractToc(tocSource), [tocSource]);
  const [activeSec, setActiveSec] = useState<string | null>(null);

  // 스크롤 연동: "읽는 기준선"을 문서 끝으로 갈수록 아래로 내려, 하단 여백 없이도
  // 마지막 섹션까지 순서대로 하이라이트한다.
  useEffect(() => {
    if (!openPlan || toc.length === 0) return;
    const scroller = document.querySelector('.content') as HTMLElement | null;
    const compute = () => {
      const base = 120;
      let line = base;
      if (scroller) {
        const vh = scroller.clientHeight;
        const remaining =
          scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop;
        // 끝에서 한 화면 이내로 들어오면 기준선을 점점 아래로 (최대 vh-20)
        if (remaining < vh) {
          line = base + (1 - Math.max(remaining, 0) / vh) * (vh - base - 20);
        }
      }
      let current = toc[0].id;
      for (const t of toc) {
        const el = document.getElementById(t.id);
        if (el && el.getBoundingClientRect().top <= line) current = t.id;
      }
      setActiveSec(current);
    };
    compute();
    const target: HTMLElement | Window = scroller ?? window;
    target.addEventListener('scroll', compute, { passive: true });
    window.addEventListener('resize', compute);
    return () => {
      target.removeEventListener('scroll', compute);
      window.removeEventListener('resize', compute);
    };
  }, [openPlan, content, toc]);

  const scrollToSection = (id: string) => {
    document.getElementById(id)?.scrollIntoView({
      behavior: 'smooth',
      block: 'start',
    });
  };

  const refresh = useCallback(() => {
    setReloadKey((k) => k + 1);
    onChanged();
  }, [onChanged]);

  const saveSnapshot = useCallback(async () => {
    if (!openPlan) return;
    const label =
      window.prompt('이 버전의 이름/사유 (선택):', '') ?? undefined;
    try {
      await api.snapshotPlan(openPlan.id, label || undefined);
    } catch (e) {
      onError(writeErrorMessage(e, '이 기획'));
    }
    refresh();
  }, [openPlan, refresh, onError]);

  const changeStatus = useCallback(
    async (status: PlanStatus) => {
      if (!openPlan || status === openPlan.status) return;
      // 확정은 착수 게이트다 — 실패를 삼키면 사용자는 확정된 줄 안다.
      // 충돌이면 그사이 Claude 세션이 본문을 고친 것이니, 최신본을 다시 보고 확정하게 한다.
      try {
        await api.updatePlan(openPlan.id, { status }, openPlan.version);
      } catch (e) {
        onError(writeErrorMessage(e, '이 기획'));
      }
      refresh();
    },
    [openPlan, refresh, onError],
  );

  const q = query.trim().toLowerCase();
  const visible = q
    ? plans.filter((p) => p.title.toLowerCase().includes(q))
    : plans;

  if (openPlan && editingId === openPlan.id) {
    return (
      <div className="plan-page">
        <DocEditor
          key={openPlan.id}
          id={openPlan.id}
          title={openPlan.title}
          body={openPlan.content}
          note={
            openPlan.status === 'approved'
              ? '확정된 기획입니다. 저장하면 버전 이력에 남고 확정 상태는 유지됩니다.'
              : undefined
          }
          onSave={async ({ title, body }) => {
            try {
              await api.updatePlan(
                openPlan.id,
                { title, content: body },
                openPlan.version,
              );
            } catch (e) {
              refresh(); // 충돌이면 최신본을 받아야 편집기가 비교해 보여줄 수 있다
              throw new Error(writeErrorMessage(e, '이 기획'));
            }
            refresh();
          }}
          onClose={() => setEditingId(null)}
        />
      </div>
    );
  }

  // 상세는 별도 전체 페이지로 (목록 대신 표시)
  if (openPlan) {
    const layout = (
      titleNode: ReactNode,
      bodyNode: ReactNode,
      status: ReactNode,
      dirty = false,
    ) => (
      <div className="plan-page">
        <button className="back-btn" onClick={onClose}>
          ← 기획 목록
        </button>

        <div className="plan-page-head">
          {titleNode}
          <div className="plan-page-controls">
            <div className="plan-status-ctl">
              <label>상태</label>
              <Select
                ariaLabel="기획 상태 변경"
                triggerClassName={STATUS_TONE[openPlan.status]}
                value={openPlan.status}
                onChange={(v) => {
                  // 화면의 글과 확정되는 글이 달라지면 안 된다.
                  if (dirty) onError('저장하지 않은 수정이 있습니다. 먼저 저장하거나 취소하세요.');
                  else void changeStatus(v as PlanStatus);
                }}
                options={PLAN_STATUS.map((s) => ({
                  value: s,
                  label: STATUS_LABEL[s],
                }))}
              />
            </div>
            <div className="version-bar">
              <label>버전</label>
              <Select
                ariaLabel="버전 선택"
                minWidth={180}
                value={selected}
                onChange={(v) => setSelected(v)}
                options={[
                  { value: CURRENT, label: '현재 (작업본)' },
                  ...versions.map((v) => ({
                    value: v.id,
                    label: `v${v.version}${
                      v.label ? ` · ${v.label}` : ''
                    } · ${fmtDate(v.createdAt)}`,
                  })),
                ]}
              />
            </div>
            <button
              className="link-btn snapshot-btn"
              onClick={saveSnapshot}
              disabled={openPlan.status !== 'approved' || dirty}
              title={
                openPlan.status !== 'approved'
                  ? '승인된 기획만 버전 이력을 남깁니다 (확정 후 사용)'
                  : dirty
                    ? '수정한 내용을 먼저 저장하세요'
                    : '현재 작업본을 버전으로 저장'
              }
            >
              📌 버전 저장
            </button>
            <button className="danger-btn" onClick={() => onDelete(openPlan)}>
              삭제
            </button>
            {status}
          </div>
        </div>

        <PlanSyncPanel
          key={openPlan.id}
          plan={openPlan}
          onChanged={onChanged}
          onError={onError}
          onOpenIssue={onOpenIssue}
        />

        <div className="plan-doc">
          <div className="plan-page-body">{bodyNode}</div>
          {toc.length > 1 && (
            <nav className="toc">
              <div className="toc-title">목차</div>
              <ul>
                {toc.map((t) => (
                  <li key={t.id}>
                    <button
                      className={activeSec === t.id ? 'active' : ''}
                      onClick={() => scrollToSection(t.id)}
                    >
                      {t.text}
                    </button>
                  </li>
                ))}
              </ul>
            </nav>
          )}
        </div>
      </div>
    );
    if (selected !== CURRENT) {
      return layout(
        <h2>{shownVersion?.title ?? openPlan.title}</h2>,
        <Markdown>{content}</Markdown>,
        <span className="save-status">지난 버전은 볼 수만 있습니다</span>,
      );
    }
    return (
      <EditableDoc
        key={openPlan.id}
        id={openPlan.id}
        title={openPlan.title}
        body={openPlan.content}
        version={openPlan.version}
        selectTitle={createdId === openPlan.id}
        hideTopTitle
        manual
        onSave={async ({ title, body }, version) => {
          const saved = await api.updatePlan(openPlan.id, { title, content: body }, version);
          onChanged();
          return saved.version;
        }}
        onStale={onChanged}
        onConflict={() => setEditingId(openPlan.id)}
      >
        {({ title, body, status, markdown, dirty }) => (
          <>
            <Sync value={markdown} onChange={setLiveMarkdown} />
            {layout(title, body, status, dirty)}
          </>
        )}
      </EditableDoc>
    );
  }

  return (
    <>
      <div className="filter-bar filter-bar--row">
        <button className="btn btn--primary" onClick={onCreate}>
          + 새 기획
        </button>
        <input
          className="search-input"
          type="search"
          placeholder="제목 검색…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {q && (
          <span className="muted-hint">
            {visible.length} / {plans.length}
          </span>
        )}
      </div>
      <div className="table-scroll">
        <table className="list-table">
          <thead>
            <tr>
              <th>제목</th>
              <th>상태</th>
              <th>수정일</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((p) => (
              <tr
                key={p.id}
                data-live={p.id}
                className={openId === p.id ? 'selected' : ''}
                onClick={() => onOpen(p.id)}
              >
                <td className="col-name">{p.title}</td>
                <td>
                  <span className={`status-chip status-chip--${p.status}`}>
                    {STATUS_LABEL[p.status]}
                  </span>
                  {p.needsSync && (
                    <span
                      className="status-chip status-chip--sync"
                      title={p.syncReason ?? '이슈 재동기화 필요'}
                    >
                      동기화 필요
                    </span>
                  )}
                </td>
                <td className="col-constraints">{fmtDate(p.updatedAt)}</td>
              </tr>
            ))}
            {visible.length === 0 && (
              <tr>
                <td colSpan={3} className="empty">
                  "{query}" 검색 결과가 없습니다.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}
