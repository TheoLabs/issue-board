import { useEffect, useRef, useState } from 'react';
import type { Domain, DomainColumn, DomainStatus, UpdateDomainDto } from '@issue-board/shared';
import { DOMAIN_STATUS } from '@issue-board/shared';
import { api, writeErrorMessage } from '../api/client';
import { Lifecycle } from './Lifecycle';
import { Select } from './Select';

const STATUS_LABEL: Record<DomainStatus, string> = {
  draft: '초안',
  approved: '확정',
  archived: '보관',
};
const FIELDS = ['name', 'type', 'constraints', 'description'] as const;
const FIELD_LABEL = { name: '컬럼', type: '타입', constraints: '제약조건', description: '설명' };

/**
 * 도메인을 표로 보여주고 칸을 눌러 바로 고친다. 칸을 벗어나면 저장된다.
 * 상태 흐름(생명주기)은 보기만 한다. 도메인별로 key를 달리해 마운트한다.
 */
export function DomainView({
  domain,
  selectName,
  onChanged,
  onError,
  onDelete,
}: {
  domain: Domain;
  /** 방금 만든 도메인 — 이름부터 쓰도록 선택해 둔다 */
  selectName: boolean;
  onChanged: () => void;
  onError: (message: string) => void;
  onDelete: () => void;
}) {
  const [draft, setDraft] = useState(domain);
  const latest = useRef(domain); // 저장의 근거가 되는 서버본(updatedAt)
  const pending = useRef(0);
  const queue = useRef(Promise.resolve());
  const nameRef = useRef<HTMLInputElement>(null);

  // 밖에서 바뀐 내용은 내 저장이 끝났을 때만 받아들인다.
  useEffect(() => {
    if (pending.current || domain.updatedAt <= latest.current.updatedAt) return;
    latest.current = domain;
    setDraft(domain);
  }, [domain]);

  useEffect(() => {
    if (selectName) nameRef.current?.select();
  }, [selectName]);

  // 칸을 연달아 옮기며 고치면 저장이 겹친다. 순서대로 보내 서로 충돌하지 않게 한다.
  const save = (dto: UpdateDomainDto) => {
    pending.current++;
    queue.current = queue.current.then(async () => {
      try {
        latest.current = await api.updateDomain(domain.id, dto, latest.current.updatedAt);
      } catch (e) {
        onError(writeErrorMessage(e, '이 도메인'));
        try {
          latest.current = await api.getDomain(domain.id);
          setDraft(latest.current);
        } catch {
          /* 지워졌거나 서버가 멈춤 — 위 알림으로 충분하다 */
        }
      } finally {
        pending.current--;
        if (!pending.current) onChanged();
      }
    });
  };

  const saveColumns = (columns: DomainColumn[]) => {
    // 이름을 아직 안 쓴 줄은 화면에만 둔다.
    const ready = columns.filter((c) => c.name.trim());
    if (JSON.stringify(ready) !== JSON.stringify(latest.current.columns)) {
      save({ columns: ready });
    }
  };
  const setCell = (row: number, field: (typeof FIELDS)[number], value: string) =>
    setDraft((d) => ({
      ...d,
      columns: d.columns.map((c, i) => (i === row ? { ...c, [field]: value } : c)),
    }));

  return (
    <div className="domain-view">
      <div className="domain-head">
        <input
          ref={nameRef}
          className="title-input"
          aria-label="도메인 이름"
          maxLength={191}
          value={draft.name}
          onChange={(e) => setDraft({ ...draft, name: e.target.value })}
          onBlur={() => {
            const name = draft.name.trim();
            if (!name) setDraft({ ...draft, name: latest.current.name });
            else if (name !== latest.current.name) save({ name });
          }}
        />
        <Select
          ariaLabel="도메인 상태"
          value={draft.status}
          onChange={(v) => {
            setDraft({ ...draft, status: v as DomainStatus });
            save({ status: v as DomainStatus });
          }}
          options={DOMAIN_STATUS.map((s) => ({ value: s, label: STATUS_LABEL[s] }))}
        />
        <button className="danger-btn" onClick={onDelete}>
          삭제
        </button>
      </div>
      <textarea
        className="cell-input domain-desc"
        aria-label="도메인 설명"
        rows={2}
        placeholder="이 도메인이 무엇인지 설명"
        value={draft.description ?? ''}
        onChange={(e) => setDraft({ ...draft, description: e.target.value })}
        onBlur={() => {
          const description = draft.description?.trim() || null;
          if (description !== latest.current.description) save({ description });
        }}
      />

      <div className="table-scroll">
        <table className="domain-table domain-table--edit">
          <thead>
            <tr>
              {FIELDS.map((f) => (
                <th key={f}>{FIELD_LABEL[f]}</th>
              ))}
              <th aria-label="삭제" />
            </tr>
          </thead>
          <tbody>
            {draft.columns.map((c, i) => (
              <tr key={i} data-live={`${domain.id}:${i}`}>
                {FIELDS.map((f) => (
                  <td key={f} className={f === 'name' ? 'col-name' : f === 'type' ? 'col-type' : ''}>
                    <textarea
                      className="cell-input"
                      rows={1}
                      aria-label={`${i + 1}행 ${FIELD_LABEL[f]}`}
                      placeholder={f === 'name' ? '이름' : ''}
                      value={c[f] ?? ''}
                      onChange={(e) => setCell(i, f, e.target.value.replace(/\n/g, ' '))}
                      onBlur={() => saveColumns(draft.columns)}
                    />
                  </td>
                ))}
                <td>
                  <button
                    className="row-delete"
                    aria-label={`${c.name || i + 1} 컬럼 삭제`}
                    onClick={() => {
                      const columns = draft.columns.filter((_, n) => n !== i);
                      setDraft({ ...draft, columns });
                      saveColumns(columns);
                    }}
                  >
                    ✕
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <button
        className="btn"
        onClick={() =>
          setDraft({ ...draft, columns: [...draft.columns, { name: '', type: '' }] })
        }
      >
        + 컬럼
      </button>

      {domain.lifecycle && domain.lifecycle.transitions.length > 0 && (
        <div className="domain-lifecycle">
          <h4 className="domain-lifecycle-title">상태 흐름 (생명주기)</h4>
          <Lifecycle lifecycle={domain.lifecycle} />
        </div>
      )}
    </div>
  );
}
