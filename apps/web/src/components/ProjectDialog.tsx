import { useEffect, useRef, useState } from 'react';
import type { Application, Project } from '@issue-board/shared';
import { api } from '../api/client';

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** 프로젝트 만들기(project 없음) 또는 설정(이름·설명·경로·앱·삭제). */
export function ProjectDialog({
  project,
  applications,
  onSaved,
  onAppsChanged,
  onDeleted,
  onClose,
}: {
  project: Project | null;
  applications: Application[];
  onSaved: (project: Project) => void;
  onAppsChanged: () => void;
  onDeleted: () => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState(project?.name ?? '');
  const [description, setDescription] = useState(project?.description ?? '');
  const [repoPath, setRepoPath] = useState(project?.repoPath ?? '');
  const [confirmName, setConfirmName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => ref.current?.showModal(), []);

  const run = async (fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <dialog ref={ref} className="dialog" onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            const dto = { name, description, repoPath };
            onSaved(
              project
                ? await api.updateProject(project.id, dto)
                : await api.createProject(dto),
            );
          });
        }}
      >
        <h3>{project ? '프로젝트 설정' : '새 프로젝트'}</h3>
        <label className="field">
          이름
          <input value={name} maxLength={191} required onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="field">
          설명
          <textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
        </label>
        {project && (
          <label className="field">
            코드 폴더 경로
            <input
              value={repoPath}
              maxLength={191}
              placeholder="/Users/me/my-app"
              onChange={(e) => setRepoPath(e.target.value)}
            />
            <small>
              터미널의 Claude Code가 이 폴더에서 이 프로젝트를 찾습니다. 웹에서만 쓰면 비워 두세요.
            </small>
          </label>
        )}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <div className="dialog-actions">
          <button type="button" className="btn" onClick={() => ref.current?.close()}>
            닫기
          </button>
          <button type="submit" className="btn btn--primary" disabled={busy || !name.trim()}>
            {project ? '저장' : '만들기'}
          </button>
        </div>
      </form>

      {project && (
        <>
          <section className="dialog-section">
            <h4>앱</h4>
            <p className="muted-hint">
              고객 앱·관리자처럼 나눠 관리할 때 추가합니다. 접두사는 이슈 번호 앞에 붙습니다.
            </p>
            {applications.map((a) => (
              <AppRow
                key={a.id}
                name={a.name}
                prefix={a.issuePrefix ?? ''}
                busy={busy}
                onSave={(dto) =>
                  run(async () => {
                    await api.updateApplication(a.id, dto);
                    onAppsChanged();
                  })
                }
                onDelete={() => {
                  if (
                    !window.confirm(
                      `"${a.name}" 앱을 삭제할까요? 기획·이슈·화면은 남고 앱 연결만 풀립니다.`,
                    )
                  )
                    return;
                  void run(async () => {
                    await api.deleteApplication(a.id);
                    onAppsChanged();
                  });
                }}
              />
            ))}
            <AppRow
              key={`new-${applications.length}`}
              name=""
              prefix=""
              busy={busy}
              onSave={(dto) =>
                run(async () => {
                  await api.createApplication(project.id, dto);
                  onAppsChanged();
                })
              }
            />
          </section>

          <section className="dialog-section">
            <h4>프로젝트 삭제</h4>
            <p className="muted-hint">
              기획·이슈·도메인·와이어프레임이 모두 함께 지워지고 되돌릴 수 없습니다. 삭제하려면
              프로젝트 이름을 입력하세요.
            </p>
            <div className="app-row">
              <input
                aria-label="삭제 확인용 프로젝트 이름"
                placeholder={project.name}
                value={confirmName}
                onChange={(e) => setConfirmName(e.target.value)}
              />
              <button
                type="button"
                className="danger-btn"
                disabled={busy || confirmName !== project.name}
                onClick={() =>
                  void run(async () => {
                    await api.deleteProject(project.id);
                    onDeleted();
                  })
                }
              >
                삭제
              </button>
            </div>
          </section>
        </>
      )}
    </dialog>
  );
}

function AppRow({
  name,
  prefix,
  busy,
  onSave,
  onDelete,
}: {
  name: string;
  prefix: string;
  busy: boolean;
  onSave: (dto: { name: string; issuePrefix?: string }) => void;
  /** 없으면 새 앱을 추가하는 줄 */
  onDelete?: () => void;
}) {
  const [draft, setDraft] = useState({ name, prefix });
  const changed = draft.name !== name || draft.prefix !== prefix;
  return (
    <form
      className="app-row"
      onSubmit={(e) => {
        e.preventDefault();
        onSave({ name: draft.name, issuePrefix: draft.prefix || undefined });
      }}
    >
      <input
        aria-label={onDelete ? '앱 이름' : '새 앱 이름'}
        placeholder="새 앱 이름"
        value={draft.name}
        onChange={(e) => setDraft({ ...draft, name: e.target.value })}
      />
      <input
        className="app-prefix"
        aria-label="이슈 키 접두사"
        placeholder="접두사"
        maxLength={6}
        value={draft.prefix}
        onChange={(e) => setDraft({ ...draft, prefix: e.target.value.toUpperCase() })}
      />
      <button type="submit" className="btn" disabled={busy || !changed || !draft.name.trim()}>
        {onDelete ? '저장' : '추가'}
      </button>
      {onDelete && (
        <button type="button" className="danger-btn" disabled={busy} onClick={onDelete}>
          삭제
        </button>
      )}
    </form>
  );
}
