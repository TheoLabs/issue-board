import { useState } from 'react';
import type {
  Issue,
  IssueType,
  UpdateIssueDto,
  IssueStatus,
  IssueLevel,
  Plan,
  Domain,
} from '@issue-board/shared';
import { ISSUE_STATUS, ISSUE_LEVEL } from '@issue-board/shared';
import { Select } from './Select';
import { writeErrorMessage } from '../api/client';
import { DocEditor } from './DocEditor';
import { EditableDoc } from './EditableDoc';
import {
  ISSUE_STATUS_LABEL as STATUS_LABEL,
  ISSUE_PRIORITY_LABEL as LEVEL_LABEL,
  labelText,
  POSITIONS,
} from '../constants';

/** 이슈 상태 → 드롭다운 트리거 색 tone */
const STATUS_TONE: Record<IssueStatus, string> = {
  todo: 'tone-neutral',
  in_progress: 'tone-blue',
  done: 'tone-green',
  blocked: 'tone-red',
};

/**
 * 이슈 상세 드로어. 본문(마크다운) + 상태 변경 + 연동 링크(기획/화면).
 */
export function IssueDrawer({
  issue,
  linkedPlan,
  linkedDomain,
  canViewScreen,
  parentIssue,
  childIssues,
  onSelectIssue,
  onClose,
  onPatch,
  onViewPlan,
  onViewScreen,
  onViewDomain,
  onSave,
  onStale,
  onDelete,
  onAddChild,
  createdId,
  plans,
  domains,
  screens,
  parents,
}: {
  issue: Issue;
  linkedPlan: Plan | null;
  linkedDomain: Domain | null;
  canViewScreen: boolean;
  parentIssue: Issue | null;
  childIssues: Issue[];
  onSelectIssue: (issue: Issue) => void;
  onClose: () => void;
  /** 상태·분류·연결 등 본문 밖의 값 */
  onPatch: (dto: UpdateIssueDto) => void;
  onViewPlan: () => void;
  onViewScreen: () => void;
  onViewDomain: () => void;
  /** 제목·본문 저장. 새 version을 돌려주고, 실패하면 throw */
  onSave: (doc: { title: string; body: string }, version: number) => Promise<number>;
  onStale: () => void;
  onDelete: () => void;
  onAddChild: () => void;
  /** 방금 만든 이슈 — 제목부터 쓰도록 선택해 둔다 */
  createdId: string | null;
  /** 연결할 수 있는 대상들 */
  plans: Plan[];
  domains: Domain[];
  screens: string[];
  parents: Issue[];
}) {
  const [editing, setEditing] = useState(false);
  return (
    <>
      <div className="drawer-scrim" onClick={onClose} />
      <aside className={editing ? 'drawer drawer--editing' : 'drawer'}>
        <header className="drawer-head">
          <span className="drawer-head-badges">
            {issue.key && <span className="issue-key">{issue.key}</span>}
            <span className={`type-chip type-chip-${issue.type}`}>
              {issue.type === 'epic' ? '에픽' : '일반'}
            </span>
            <span className={`badge prio-badge-${issue.priority}`}>
              {issue.priority}
            </span>
          </span>
          <button className="drawer-close" onClick={onClose} title="닫기">
            ✕
          </button>
        </header>

        {editing ? (
          <DocEditor
            id={issue.id}
            title={issue.title}
            body={issue.body}
            onSave={async (doc) => {
              try {
                await onSave(doc, issue.version);
              } catch (e) {
                onStale(); // 충돌이면 최신본을 받아야 편집기가 비교해 보여줄 수 있다
                throw new Error(writeErrorMessage(e, '이 이슈'));
              }
            }}
            onClose={() => setEditing(false)}
          />
        ) : (
          <EditableDoc
            id={issue.id}
            title={issue.title}
            body={issue.body}
            version={issue.version}
            selectTitle={createdId === issue.id}
            onSave={onSave}
            onStale={onStale}
            onConflict={() => setEditing(true)}
          >
            {({ title, body, status }) => (
          <>
            {title}
            <div className="drawer-tools">
              {status}
              <button
                className="text-btn"
                title="마크다운 원문을 직접 편집합니다"
                onClick={() => setEditing(true)}
              >
                마크다운
              </button>
              <button className="danger-btn" onClick={onDelete}>
                삭제
              </button>
            </div>

            <div className="drawer-row">
              <label>상태</label>
              <Select
                ariaLabel="상태 변경"
                triggerClassName={STATUS_TONE[issue.status]}
                value={issue.status}
                onChange={(v) => onPatch({ status: v as IssueStatus })}
                options={ISSUE_STATUS.map((s) => ({
                  value: s,
                  label: STATUS_LABEL[s],
                }))}
              />
            </div>

            <div className="drawer-row">
              <label>가치</label>
              <Select
                ariaLabel="가치 변경"
                value={issue.value}
                onChange={(v) => onPatch({ value: v as IssueLevel })}
                options={ISSUE_LEVEL.map((l) => ({
                  value: l,
                  label: LEVEL_LABEL[l],
                }))}
              />
            </div>
            <div className="drawer-row">
              <label>노력</label>
              <Select
                ariaLabel="노력 변경"
                value={issue.effort}
                onChange={(v) => onPatch({ effort: v as IssueLevel })}
                options={ISSUE_LEVEL.map((l) => ({
                  value: l,
                  label: LEVEL_LABEL[l],
                }))}
              />
            </div>
            <div className="drawer-row">
              <label>우선순위</label>
              <span className={`prio-chip prio-chip--${issue.priority}`}>
                {LEVEL_LABEL[issue.priority]}
              </span>
              <span className="muted-hint">가치·노력에서 산출</span>
            </div>

            <div className="drawer-row">
              <label>종류</label>
              <Select
                ariaLabel="종류 변경"
                value={issue.type}
                onChange={(v) => onPatch({ type: v as IssueType })}
                options={[
                  { value: 'task', label: '일반' },
                  { value: 'epic', label: '에픽' },
                ]}
              />
            </div>
            <div className="drawer-row">
              <label>라벨</label>
              <span className="issue-meta">
                {POSITIONS.map((p) => (
                  <button
                    key={p}
                    className="label label-toggle"
                    aria-pressed={issue.labels.includes(p)}
                    onClick={() =>
                      onPatch({
                        labels: issue.labels.includes(p)
                          ? issue.labels.filter((l) => l !== p)
                          : [...issue.labels, p],
                      })
                    }
                  >
                    {labelText(p)}
                  </button>
                ))}
                {issue.labels
                  .filter((l) => !(POSITIONS as readonly string[]).includes(l))
                  .map((l) => (
                    <span className="label" key={l}>
                      {labelText(l)}
                    </span>
                  ))}
              </span>
            </div>
            <LinkRow
              label="기획"
              value={issue.planId}
              options={plans.map((p) => ({ value: p.id, label: p.title }))}
              onChange={(planId) => onPatch({ planId })}
            />
            <LinkRow
              label="상위 이슈"
              value={issue.parentId}
              options={parents.map((i) => ({
                value: i.id,
                label: `${i.key ?? ''} ${i.title}`,
              }))}
              onChange={(parentId) => onPatch({ parentId })}
            />
            <LinkRow
              label="도메인"
              value={issue.domainId}
              options={domains.map((d) => ({ value: d.id, label: d.name }))}
              onChange={(domainId) => onPatch({ domainId })}
            />
            <LinkRow
              label="화면"
              value={issue.screenId}
              options={screens.map((x) => ({ value: x, label: x }))}
              onChange={(screenId) => onPatch({ screenId })}
            />

            {(linkedPlan || canViewScreen || linkedDomain) && (
              <div className="drawer-links">
                {linkedPlan && (
                  <button className="link-btn" onClick={onViewPlan}>
                    📋 기획 보기 · {linkedPlan.title}
                  </button>
                )}
                {linkedDomain && (
                  <button className="link-btn" onClick={onViewDomain}>
                    🗂️ 도메인 보기 · {linkedDomain.name}
                  </button>
                )}
                {canViewScreen && (
                  <button className="link-btn" onClick={onViewScreen}>
                    🖼️ 관련 화면 보기
                  </button>
                )}
              </div>
            )}

            {parentIssue && (
              <div className="issue-rel">
                <div className="issue-rel-title">상위 이슈</div>
                <button
                  className="issue-rel-item"
                  onClick={() => onSelectIssue(parentIssue)}
                >
                  <span className={`type-chip type-chip-${parentIssue.type}`}>
                    {parentIssue.type === 'epic' ? '에픽' : '일반'}
                  </span>
                  <span className="issue-rel-name">{parentIssue.title}</span>
                </button>
              </div>
            )}

            {childIssues.length > 0 && (
              <div className="issue-rel">
                <div className="issue-rel-title">
                  하위 이슈 ({childIssues.length})
                </div>
                {childIssues.map((c) => (
                  <button
                    key={c.id}
                    className="issue-rel-item"
                    onClick={() => onSelectIssue(c)}
                  >
                    <span className={`status-chip status-chip--${c.status}`}>
                      {STATUS_LABEL[c.status]}
                    </span>
                    <span className="issue-rel-name">{c.title}</span>
                  </button>
                ))}
              </div>
            )}

            <button className="text-btn" onClick={onAddChild}>
              + 하위 이슈
            </button>
            <div className="drawer-body">{body}</div>
          </>
            )}
          </EditableDoc>
        )}
      </aside>
    </>
  );
}

/** 다른 항목과의 연결. "없음"을 고르면 푼다. */
function LinkRow({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string | null;
  options: { value: string; label: string }[];
  onChange: (value: string | null) => void;
}) {
  if (!options.length && !value) return null;
  // 지워진 화면처럼 목록에 없는 값도 지금 무엇이 걸려 있는지 보이게 한다.
  const missing = value !== null && !options.some((o) => o.value === value);
  return (
    <div className="drawer-row">
      <label>{label}</label>
      <Select
        ariaLabel={`${label} 변경`}
        value={value ?? ''}
        onChange={(v) => onChange(v || null)}
        options={[
          { value: '', label: '없음' },
          ...(missing ? [{ value, label: `${value} (없음)` }] : []),
          ...options,
        ]}
      />
    </div>
  );
}
