import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useNavigate, useLocation, useSearchParams } from 'react-router-dom';
import type {
  Project,
  Application,
  Plan,
  Issue,
  Wireframe,
  Domain,
  Design,
  IssueStatus,
  IssuePriority,
  IssueType,
  UpdateIssueDto,
} from '@issue-board/shared';
import { ISSUE_STATUS, ISSUE_PRIORITY } from '@issue-board/shared';
import { api, isConflict, writeErrorMessage } from './api/client';
import { useTheme } from './theme';
import { useBoardEvents } from './api/useBoardEvents';
import { IssueBoard } from './components/IssueBoard';
import { IssueTable } from './components/IssueTable';
import { Select } from './components/Select';
import {
  ISSUE_STATUS_LABEL,
  ISSUE_PRIORITY_LABEL,
  POSITIONS,
  POSITION_LABEL,
} from './constants';
import { IssueDrawer } from './components/IssueDrawer';
import { WireframeViewer } from './components/WireframeViewer';
import { DomainView } from './components/DomainView';
import { DesignSystem } from './components/DesignSystem';
import { Overview } from './components/Overview';
import { DailyReport } from './components/DailyReport';
import { Erd } from './components/Erd';
import { PlanPanel } from './components/PlanPanel';
import { ProjectDialog } from './components/ProjectDialog';
import { NewPlanChat } from './components/NewPlanChat';
import { ISSUE_TEMPLATE } from './templates';
import { clearDraft } from './draft';
import { captureLive, shimmerChanges, type LiveSnapshot } from './shimmer';

/** SSE 이벤트를 모으는 시간. 연속 쓰기 한 묶음을 한 번의 리로드로 합친다. */
const EVENT_RELOAD_DEBOUNCE_MS = 300;

type Tab =
  | 'overview'
  | 'daily'
  | 'plans'
  | 'issues'
  | 'wireframes'
  | 'domains'
  | 'design';

const TABS: Tab[] = [
  'overview',
  'daily',
  'plans',
  'issues',
  'wireframes',
  'domains',
  'design',
];
const TAB_STORAGE_KEY = 'issue-board:tab';


/** 프로젝트별 마지막 선택 앱(전달 표면)을 기억하는 localStorage 키 */
const appStorageKey = (projectId: string) => `issue-board:app:${projectId}`;
function readSavedApp(projectId: string): string | null {
  try {
    return localStorage.getItem(appStorageKey(projectId));
  } catch {
    return null;
  }
}

/** 이슈에 연결할 수 있는 화면 id — (앱, 이름)별 최신 버전에 있는 것만 (서버 검사와 같은 기준) */
function latestScreens(wireframes: Wireframe[]): string[] {
  const latest = new Map<string, Wireframe>();
  for (const w of wireframes) {
    const key = `${w.applicationId ?? ''}\u0000${w.name}`;
    const cur = latest.get(key);
    if (!cur || w.version > cur.version) latest.set(key, w);
  }
  return [...new Set([...latest.values()].flatMap((w) => w.screens))];
}

const PROJECT_STORAGE_KEY = 'issue-board:project';
function readSavedProject(): string | null {
  try {
    return localStorage.getItem(PROJECT_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function App() {
  const [theme, toggleTheme] = useTheme();
  const [projects, setProjects] = useState<Project[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [applications, setApplications] = useState<Application[]>([]);
  const [selectedAppId, setSelectedAppId] = useState<string | null>(null);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [issues, setIssues] = useState<Issue[]>([]);
  const [wireframes, setWireframes] = useState<Wireframe[]>([]);
  const [domains, setDomains] = useState<Domain[]>([]);
  const [designs, setDesigns] = useState<Design[]>([]);
  const [activeDomainId, setActiveDomainId] = useState<string | null>(null);
  // 서버가 거부한 동작의 사유를 띄우는 알림 (기획 확정 가드 등)
  const [notice, setNotice] = useState<string | null>(null);
  const [domainView, setDomainView] = useState<'table' | 'erd'>('table');
  const [issueView, setIssueView] = useState<'kanban' | 'table'>('table');
  // 라우팅: 탭·기획 상세는 URL 경로, 이슈 상세 드로어는 ?issue= 쿼리에서 파생
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const pathSegs = location.pathname.split('/').filter(Boolean);
  const tab: Tab = (TABS as string[]).includes(pathSegs[0] ?? '')
    ? (pathSegs[0] as Tab)
    : 'overview';
  const routePlanId = tab === 'plans' ? (pathSegs[1] ?? null) : null;
  const selectedIssueId = searchParams.get('issue');
  // 딥링크: ?project=<id> 로 특정 프로젝트를 지정할 수 있다(보고서 링크 등)
  const urlProjectId = searchParams.get('project');
  // 이슈 기획 필터: null=전체, '__none__'=기획 없음, 그 외=planId
  const [filterPlanId, setFilterPlanId] = useState<string | null>(null);
  const [filterStatus, setFilterStatus] = useState<IssueStatus | ''>('');
  const [filterPriority, setFilterPriority] = useState<IssuePriority | ''>('');
  const [filterType, setFilterType] = useState<IssueType | ''>('');
  // 포지션 필터 — 전체 / front / back
  const [filterLabel, setFilterLabel] = useState<string>('');
  const [issueQuery, setIssueQuery] = useState('');
  // 와이어프레임은 name으로 묶고, 선택된 이름 + 선택된 버전(id)으로 표시한다.
  const [activeName, setActiveName] = useState<string | null>(null);
  const [activeVersionId, setActiveVersionId] = useState<string | null>(null);
  const [gotoScreen, setGotoScreen] = useState<string | null>(null);

  useEffect(() => {
    api.listProjects().then((p) => {
      setProjects(p);
      if (p.length === 0) return;
      const saved = readSavedProject();
      const initial = p.find((x) => x.id === saved) ?? p[0];
      setSelectedId((cur) => cur ?? initial.id);
    });
  }, []);

  // 탭·기획으로 이동하면 URL에서 ?project=가 빠진다. 새로고침해도 보던 프로젝트로 돌아오게 기억한다.
  useEffect(() => {
    if (!selectedId) return;
    try {
      localStorage.setItem(PROJECT_STORAGE_KEY, selectedId);
    } catch {
      /* ignore */
    }
  }, [selectedId]);

  // 딥링크 수신: URL의 ?project=<id> 가 유효하면 그 프로젝트를 선택한다.
  // (보고서의 '점검 필요' 딥링크로 진입 시 올바른 프로젝트로 전환되게 함)
  useEffect(() => {
    if (urlProjectId && projects.some((p) => p.id === urlProjectId)) {
      setSelectedId(urlProjectId);
    }
  }, [urlProjectId, projects]);

  // 로드 요청 순번. 응답은 보낸 순서대로 오지 않는다 — 프로젝트를 바꾸는 사이 이전 프로젝트의
  // 응답이 늦게 오거나, 연속 이벤트로 겹친 로드의 옛 응답이 나중에 오면 화면(과 version)을
  // 옛 상태로 덮어쓴다. 가장 마지막에 보낸 요청의 응답만 반영한다.
  const loadSeq = useRef(0);
  // 같은 프로젝트를 다시 받았을 때만 바뀐 곳을 반짝인다(첫 로드·프로젝트 전환 제외).
  const loadedProject = useRef<string | null>(null);
  const beforeReload = useRef<LiveSnapshot | null>(null);
  useLayoutEffect(() => {
    if (!beforeReload.current) return;
    shimmerChanges(beforeReload.current);
    beforeReload.current = null;
  });
  const loadProject = useCallback((projectId: string) => {
    const seq = ++loadSeq.current;
    Promise.all([
      api.listApplications(projectId),
      api.listPlans(projectId),
      api.listIssues(projectId),
      api.listWireframes(projectId),
      api.listDomains(projectId),
      api.listDesigns(projectId),
    ])
      .then(([apps, pl, is, wf, dm, ds]) => {
        if (seq !== loadSeq.current) return; // 더 새 요청이 있다 — 이 응답은 낡았다
        if (loadedProject.current === projectId) {
          beforeReload.current = captureLive();
        }
        loadedProject.current = projectId;
        setApplications(apps);
        // 선택 앱 유지: 현재 선택이 이 프로젝트 앱에 있으면 그대로(같은 프로젝트 리로드),
        // 아니면 저장값 → 첫 앱 순으로. 다른 프로젝트 id는 apps에 없어 자연히 리셋된다.
        setSelectedAppId((prev) => {
          if (prev && apps.some((a) => a.id === prev)) return prev;
          const saved = readSavedApp(projectId);
          if (saved && apps.some((a) => a.id === saved)) return saved;
          return apps[0]?.id ?? null;
        });
        setPlans(pl);
        setIssues(is);
        setDomains(dm);
        setDesigns(ds);
        setActiveDomainId((prev) =>
          prev && dm.some((d) => d.id === prev) ? prev : (dm[0]?.id ?? null),
        );
        // IA sequence 오름차순 → 이름(숫자 자연 정렬) → 같은 이름은 버전 내림차순(최신 먼저).
        const sortedWf = [...wf].sort(
          (a, b) =>
            a.sequence - b.sequence ||
            a.name.localeCompare(b.name, undefined, { numeric: true }) ||
            b.version - a.version,
        );
        setWireframes(sortedWf);
        // 선택 유지: 기존 이름이 아직 있으면 그대로, 없으면 첫 이름.
        setActiveName((prev) => {
          const next =
            prev && sortedWf.some((w) => w.name === prev)
              ? prev
              : (sortedWf[0]?.name ?? null);
          // 그 이름의 최신 버전을 기본 선택
          setActiveVersionId(sortedWf.find((w) => w.name === next)?.id ?? null);
          return next;
        });
      })
      .catch((e: unknown) => {
        if (seq !== loadSeq.current) return;
        setNotice(
          `보드를 불러오지 못했습니다: ${e instanceof Error ? e.message : String(e)}`,
        );
      });
  }, []);

  useEffect(() => {
    if (selectedId) loadProject(selectedId);
  }, [selectedId, loadProject]);

  // 탭 변경 시 localStorage에 저장 → 새로고침 후에도 마지막 탭 유지
  useEffect(() => {
    try {
      localStorage.setItem(TAB_STORAGE_KEY, tab);
    } catch {
      // 저장 실패는 무시(기능에 영향 없음)
    }
  }, [tab]);

  // 선택 앱을 프로젝트별로 저장 → 재방문 시 마지막 앱 유지
  useEffect(() => {
    if (!selectedId || !selectedAppId) return;
    try {
      localStorage.setItem(appStorageKey(selectedId), selectedAppId);
    } catch {
      // 저장 실패 무시
    }
  }, [selectedId, selectedAppId]);

  // 앱 전환 시 선택된 와이어프레임 화면이 그 앱에 없으면 첫 화면으로 옮긴다.
  useEffect(() => {
    const active = applications.length >= 2 && selectedAppId != null;
    const vis = active
      ? wireframes.filter((w) => w.applicationId === selectedAppId)
      : wireframes;
    if (activeName && vis.some((w) => w.name === activeName)) return;
    const first = vis[0] ?? null;
    setActiveName(first?.name ?? null);
    setActiveVersionId(first?.id ?? null);
  }, [selectedAppId, applications, wireframes, activeName]);

  // 외부 Claude 세션(MCP) 변경을 실시간 반영.
  // 이벤트마다 보드 전체(와이어프레임 HTML 포함 수백 KB)를 다시 받으면, /ib-generate처럼
  // 수십 건을 연달아 쓰는 동안 같은 로드가 수십 번 겹친다. 잠깐 모았다가 한 번만 다시 받는다.
  // 모으는 동안 한 건이라도 보고 있는 프로젝트의 변경이었으면 그 프로젝트를 다시 받는다.
  const reloadTimer = useRef<number | undefined>(undefined);
  const reloadSelected = useRef(false);
  useEffect(
    () => () => {
      window.clearTimeout(reloadTimer.current);
      reloadSelected.current = false;
    },
    [selectedId],
  );
  useBoardEvents(
    useCallback(
      (event) => {
        if (event.projectId === selectedId) reloadSelected.current = true;
        window.clearTimeout(reloadTimer.current);
        reloadTimer.current = window.setTimeout(() => {
          if (reloadSelected.current && selectedId) loadProject(selectedId);
          reloadSelected.current = false;
          api
            .listProjects()
            .then(setProjects)
            .catch(() => {
              /* 목록 갱신 실패는 다음 이벤트에서 다시 시도된다 */
            });
        }, EVENT_RELOAD_DEBOUNCE_MS);
      },
      [selectedId, loadProject],
    ),
  );

  // 선택된 이슈는 URL(?issue=)에서 파생 → issues 갱신 시 자동으로 최신 반영됨
  const selectedIssue = selectedIssueId
    ? (issues.find((i) => i.id === selectedIssueId) ?? null)
    : null;

  // 내비게이션 헬퍼 (URL이 화면의 진실)
  const goTab = (t: Tab) => navigate('/' + t);
  // 프로젝트 선택: 상태 + URL(?project=)을 함께 갱신해 딥링크가 항상 정확한 프로젝트를 가리키게 한다.
  const selectProject = (id: string) => {
    setSelectedId(id);
    const sp = new URLSearchParams(location.search);
    sp.set('project', id);
    sp.delete('issue'); // 프로젝트가 바뀌면 열린 이슈 드로어는 닫는다
    navigate({ pathname: location.pathname, search: sp.toString() });
  };
  const openIssue = (issue: Issue) => {
    const sp = new URLSearchParams(location.search);
    sp.set('issue', issue.id);
    navigate({ pathname: location.pathname, search: sp.toString() });
  };
  const closeIssue = () => {
    if (location.key !== 'default') navigate(-1);
    else navigate(location.pathname, { replace: true });
  };
  const openPlan = (planId: string) => navigate('/plans/' + planId);
  const closePlan = () => {
    if (location.key !== 'default') navigate(-1);
    else navigate('/plans');
  };

  // 마지막 탭 저장 + '/' 진입 시 복원
  useEffect(() => {
    if (location.pathname === '/') {
      let saved = 'overview';
      try {
        const s = localStorage.getItem(TAB_STORAGE_KEY);
        if (s && (TABS as string[]).includes(s)) saved = s;
      } catch {
        /* ignore */
      }
      navigate('/' + saved, { replace: true });
    } else if ((TABS as string[]).includes(tab)) {
      try {
        localStorage.setItem(TAB_STORAGE_KEY, tab);
      } catch {
        /* ignore */
      }
    }
  }, [location.pathname, navigate, tab]);

  // selectedIssue는 issues에서 파생되므로 setIssues만 하면 드로어도 자동 갱신됨.
  // 이슈 수정은 모두 이 경로로 보낸다 — 실패를 조용히 삼키지 않기 위해서다.
  //  - 403: 기획 확정 가드(착수/완료 전이) — 사유를 그대로 보여준다.
  //  - 409: 그사이 에이전트(MCP)나 다른 탭이 고쳤다 — 사유를 보여주고 최신본을 다시
  //    불러온다. 사용자의 조작은 반영되지 않았으므로 최신 내용을 보고 다시 하게 한다.
  const writeIssue = useCallback(
    (issue: Issue, dto: UpdateIssueDto) => {
      api
        .updateIssue(issue.id, dto, issue.version)
        .then((updated) => {
          setIssues((cur) =>
            cur.map((i) => (i.id === updated.id ? updated : i)),
          );
        })
        .catch((e: unknown) => {
          setNotice(writeErrorMessage(e, '이 이슈'));
          if (isConflict(e)) loadProject(issue.projectId);
        });
    },
    [loadProject],
  );

  const changeStatus = useCallback(
    (issue: Issue, status: IssueStatus) => writeIssue(issue, { status }),
    [writeIssue],
  );

  // 편집기가 실패를 직접 보여주고 쓰던 내용을 지키므로, 여기서는 알림을 띄우지 않고 throw한다.
  const saveIssueDoc = useCallback(
    async (issue: Issue, doc: { title: string; body: string }, version: number) => {
      const saved = await api.updateIssue(issue.id, doc, version);
      setIssues((cur) => cur.map((i) => (i.id === saved.id ? saved : i)));
      return saved.version;
    },
    [],
  );

  // 방금 만든 항목. 열리면 제목부터 고칠 수 있게 선택해 둔다.
  const [createdId, setCreatedId] = useState<string | null>(null);
  const fail = (what: string) => (e: unknown) =>
    setNotice(writeErrorMessage(e, what));

  const newPlan = () => navigate('/plans/new');
  const showNewPlan = (plan: Plan) => {
    setPlans((cur) => [plan, ...cur.filter((p) => p.id !== plan.id)]);
    navigate('/plans/' + plan.id, { replace: true });
  };
  const createBlankPlan = () => {
    if (!selectedId) return;
    api
      .createPlan(selectedId, { title: '새 기획', content: '', applicationId: appActive ? selectedAppId : null })
      .then((plan) => {
        setCreatedId(plan.id);
        showNewPlan(plan);
      })
      .catch(fail('기획'));
  };

  const deletePlan = (plan: Plan) => {
    const n = issues.filter((i) => i.planId === plan.id).length;
    if (
      !window.confirm(
        `"${plan.title}" 기획을 삭제할까요?${
          n ? ` 연결된 이슈 ${n}개도 함께 삭제됩니다.` : ''
        } 되돌릴 수 없습니다.`,
      )
    )
      return;
    api
      .deletePlan(plan.id)
      .then(() => {
        clearDraft(plan.id);
        navigate('/plans', { replace: true });
        loadProject(plan.projectId);
      })
      .catch(fail('기획'));
  };

  const createIssue = (parent?: Issue) => {
    if (!selectedId) return;
    const planId =
      parent?.planId ??
      (filterPlanId && filterPlanId !== '__none__'
        ? filterPlanId
        : visiblePlans.length === 1
          ? visiblePlans[0].id
          : null);
    api
      .createIssue(selectedId, {
        title: '새 이슈',
        body: ISSUE_TEMPLATE,
        parentId: parent?.id ?? null,
        planId,
        applicationId: parent?.applicationId ?? (appActive ? selectedAppId : null),
      })
      .then((issue) => {
        setIssues((cur) => [...cur.filter((i) => i.id !== issue.id), issue]);
        setCreatedId(issue.id);
        openIssue(issue);
      })
      .catch(fail('이슈'));
  };

  const deleteIssue = (issue: Issue) => {
    const n = issues.filter((i) => i.parentId === issue.id).length;
    if (
      !window.confirm(
        `${issue.key ?? ''} "${issue.title}" 이슈를 삭제할까요?${
          n ? ` 하위 이슈 ${n}개는 남고 상위 연결만 풀립니다.` : ''
        } 되돌릴 수 없습니다.`,
      )
    )
      return;
    api
      .deleteIssue(issue.id)
      .then(() => {
        clearDraft(issue.id);
        closeIssue();
        loadProject(issue.projectId);
      })
      .catch(fail('이슈'));
  };

  const createDomain = () => {
    if (!selectedId) return;
    const names = new Set(domains.map((d) => d.name));
    let name = '새 도메인';
    for (let n = 2; names.has(name); n++) name = `새 도메인 ${n}`;
    api
      .createDomain(selectedId, { name, columns: [] })
      .then((domain) => {
        setDomains((cur) => [...cur.filter((d) => d.id !== domain.id), domain]);
        setDomainView('table');
        setActiveDomainId(domain.id);
        setCreatedId(domain.id);
      })
      .catch(fail('도메인'));
  };

  // null = 닫힘, 'new' = 새 프로젝트, 'edit' = 선택한 프로젝트 설정
  const [projectDialog, setProjectDialog] = useState<'new' | 'edit' | null>(null);
  const refreshProjects = () => api.listProjects().then(setProjects);

  const viewPlan = useCallback(
    (planId: string) => navigate('/plans/' + planId),
    [navigate],
  );

  // 이슈의 screenId를 담고 있는 와이어프레임(이름별 최신 버전)을 찾아 그 화면으로 이동
  const viewScreen = useCallback(
    (screenId: string) => {
      const seen = new Set<string>();
      let target: Wireframe | undefined;
      for (const w of wireframes) {
        // wireframes는 이름별 최신이 먼저 오도록 정렬돼 있음. 앱이 다르면 같은 이름도 별개 화면.
        const key = `${w.applicationId ?? ''}\u0000${w.name}`;
        if (seen.has(key)) continue;
        seen.add(key);
        if (w.content.includes(`data-screen="${screenId}"`)) {
          target = w;
          break;
        }
      }
      if (target) {
        setActiveName(target.name);
        setActiveVersionId(target.id);
      }
      setGotoScreen(screenId);
      navigate('/wireframes');
    },
    [wireframes, navigate],
  );

  // 와이어프레임 안 버튼(wfGo)으로 이동: target은 data-screen id 또는 화면 이름(구버전 호환).
  // 이름별 최신 버전만 대상으로 하고, 다른 앱의 화면이면 앱 선택도 함께 옮긴다.
  const wfHistory = useRef<string[]>([]);
  const showWireframe = useCallback(
    (w: Wireframe) => {
      if (applications.length >= 2 && w.applicationId) setSelectedAppId(w.applicationId);
      setActiveName(w.name);
      setActiveVersionId(w.id);
      setGotoScreen(null);
    },
    [applications],
  );
  const navigateWireframe = useCallback(
    (target: string): boolean => {
      const latest: Wireframe[] = [];
      const seen = new Set<string>();
      for (const w of wireframes) {
        const key = `${w.applicationId ?? ''}\u0000${w.name}`;
        if (seen.has(key)) continue;
        seen.add(key);
        latest.push(w);
      }
      const t = target.trim();
      const hit =
        latest.find((w) => w.content.includes(`data-screen="${t}"`)) ??
        latest.find((w) => w.name === t);
      if (!hit) return false;
      if (activeName && activeName !== hit.name) wfHistory.current.push(activeName);
      showWireframe(hit);
      return true;
    },
    [wireframes, activeName, showWireframe],
  );
  const navigateWireframeBack = useCallback((): boolean => {
    while (wfHistory.current.length > 0) {
      const name = wfHistory.current.pop()!;
      const w = wireframes.find((x) => x.name === name);
      if (w) {
        showWireframe(w);
        return true;
      }
    }
    return false;
  }, [wireframes, showWireframe]);
  // 프로젝트가 바뀌면 이동 이력은 무의미하다.
  useEffect(() => {
    wfHistory.current = [];
  }, [selectedId]);

  const deleteWireframe = useCallback(
    (wf: Wireframe) => {
      const ok = window.confirm(
        `"${wf.name}" v${wf.version}을(를) 삭제할까요? 되돌릴 수 없습니다.`,
      );
      if (!ok) return;
      api
        .deleteWireframe(wf.id)
        .then(() => {
          if (selectedId) loadProject(selectedId);
        })
        .catch((e: unknown) => setNotice(writeErrorMessage(e, '화면')));
    },
    [selectedId, loadProject],
  );

  const deleteDomain = useCallback(
    (domain: Domain) => {
      if (!window.confirm(`도메인 "${domain.name}"을(를) 삭제할까요?`)) return;
      api
        .deleteDomain(domain.id)
        .then(() => {
          if (selectedId) loadProject(selectedId);
        })
        .catch((e: unknown) => setNotice(writeErrorMessage(e, '도메인')));
    },
    [selectedId, loadProject],
  );

  const viewDomain = useCallback(
    (domainId: string) => {
      setActiveDomainId(domainId);
      navigate('/domains');
    },
    [navigate],
  );

  const selected = projects.find((p) => p.id === selectedId) ?? null;
  const linkedPlan = selectedIssue?.planId
    ? (plans.find((p) => p.id === selectedIssue.planId) ?? null)
    : null;
  const linkedDomain = selectedIssue?.domainId
    ? (domains.find((d) => d.id === selectedIssue.domainId) ?? null)
    : null;
  // 앱 스위처: 앱이 2개 이상일 때만 활성. 선택 앱 기준으로 뷰에 넘길 리스트를 좁힌다.
  // (전체 issues/plans/wireframes는 딥링크·드로어 조회용으로 그대로 둔다.)
  const appActive = applications.length >= 2 && selectedAppId != null;
  // 디자인 시스템: 선택한 앱 전용 → 없으면 프로젝트 공통을 이어받는다.
  const appDesign = (() => {
    const shared = designs.find((d) => d.applicationId === null) ?? null;
    if (!appActive) return { design: shared ?? (designs.length === 1 ? designs[0] : null), inherited: false };
    const own = designs.find((d) => d.applicationId === selectedAppId);
    return own ? { design: own, inherited: false } : { design: shared, inherited: shared !== null };
  })();
  const inApp = <T extends { applicationId: string | null }>(xs: T[]): T[] =>
    appActive ? xs.filter((x) => x.applicationId === selectedAppId) : xs;
  const visiblePlans = inApp(plans);
  const visibleWireframes = inApp(wireframes);
  const visibleIssues = inApp(issues);

  // 포지션은 front/back 딱 두 가지다 (issue-spec.md "포지션 분리").
  // 다른 라벨(infra·qa 등)은 칩으로 보이기만 하고 이 필터의 대상이 아니다.
  // 라벨이 하나도 없어도 필터는 항상 보인다. 조건부로 숨기면 "포지션이 안 붙었다"는
  // 사실을 확인하려는 순간에 컨트롤이 사라져 버린다.
  const activePosition = filterLabel;

  const issueQ = issueQuery.trim().toLowerCase();
  const filteredIssues = visibleIssues.filter((i) => {
    if (filterPlanId === '__none__') {
      if (i.planId) return false;
    } else if (filterPlanId && i.planId !== filterPlanId) {
      return false;
    }
    if (filterType && i.type !== filterType) return false;
    if (filterStatus && i.status !== filterStatus) return false;
    if (filterPriority && i.priority !== filterPriority) return false;
    if (activePosition && !i.labels.includes(activePosition)) return false;
    if (issueQ && !`${i.title} ${i.body}`.toLowerCase().includes(issueQ))
      return false;
    return true;
  });
  // viewScreen과 동일하게 "이름별 최신 버전" 중에서만 화면 존재 여부를 판단
  const screenAvailable =
    !!selectedIssue?.screenId &&
    (() => {
      const marker = `data-screen="${selectedIssue.screenId}"`;
      const seen = new Set<string>();
      for (const w of wireframes) {
        if (seen.has(w.name)) continue;
        seen.add(w.name);
        if (w.content.includes(marker)) return true;
      }
      return false;
    })();

  return (
    <div className="app">
      {notice && (
        <div className="notice" role="alert">
          <span>{notice}</span>
          <button
            className="notice-close"
            aria-label="알림 닫기"
            onClick={() => setNotice(null)}
          >
            ✕
          </button>
        </div>
      )}
      <aside className="sidebar">
        <h1>Issue Board</h1>
        <nav>
          {projects.map((p) => (
            <div key={p.id} className="nav-project">
              <button
                className={p.id === selectedId ? 'active' : ''}
                onClick={() => selectProject(p.id)}
              >
                {p.name}
              </button>
              {/* 선택된 프로젝트에 앱이 2개 이상이면 하위 앱을 트리로 노출 */}
              {p.id === selectedId && applications.length >= 2 && (
                <div className="nav-apps">
                  {applications.map((a) => (
                    <button
                      key={a.id}
                      className={
                        a.id === selectedAppId ? 'nav-app active' : 'nav-app'
                      }
                      onClick={() => setSelectedAppId(a.id)}
                      title={a.description ?? undefined}
                    >
                      {a.name}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))}
          <button className="nav-new" onClick={() => setProjectDialog('new')}>
            + 새 프로젝트
          </button>
        </nav>
        <button
          className="theme-toggle"
          onClick={toggleTheme}
          title={theme === 'dark' ? '라이트 모드로 전환' : '다크 모드로 전환'}
          aria-label={theme === 'dark' ? '라이트 모드로 전환' : '다크 모드로 전환'}
        >
          {theme === 'dark' ? '☀️ 라이트 모드' : '🌙 다크 모드'}
        </button>
      </aside>

      <main className="content">
        {!selected ? (
          <div className="placeholder">
            {projects.length
              ? '프로젝트를 선택하세요.'
              : "왼쪽의 '+ 새 프로젝트'로 시작하세요."}
          </div>
        ) : (
          <>
            <header className="content-header">
              <div className="content-title">
                <h2>{selected.name}</h2>
                <button className="text-btn" onClick={() => setProjectDialog('edit')}>
                  설정
                </button>
              </div>
              {selected.description && <p>{selected.description}</p>}
              <div className="tabs">
                {(
                  [
                    'overview',
                    'daily',
                    'issues',
                    'plans',
                    'domains',
                    'wireframes',
                    'design',
                  ] as Tab[]
                ).map((t) => (
                  <button
                    key={t}
                    className={tab === t ? 'active' : ''}
                    onClick={() => goTab(t)}
                  >
                    {t === 'overview'
                      ? '대시보드'
                      : t === 'daily'
                        ? '일일 업무'
                        : t === 'issues'
                          ? `이슈 (${visibleIssues.length})`
                          : t === 'plans'
                            ? `기획 (${visiblePlans.length})`
                            : t === 'domains'
                              ? `도메인 (${domains.length})`
                              : t === 'wireframes'
                                ? `와이어프레임 (${new Set(visibleWireframes.map((w) => w.name)).size})`
                                : '디자인 시스템'}
                  </button>
                ))}
              </div>
            </header>

            <section className="panel">
              {tab === 'overview' && (
                <Overview
                  projectId={selectedId}
                  plans={visiblePlans}
                  issues={visibleIssues}
                  domains={domains}
                  wireframes={visibleWireframes}
                  design={appDesign.design}
                  applicationId={appActive ? selectedAppId : null}
                  onGoTab={goTab}
                  onSelectIssue={openIssue}
                />
              )}

              {tab === 'daily' && (
                <DailyReport
                  projectId={selectedId}
                  projectName={selected?.name ?? ''}
                  issues={issues}
                />
              )}

              {tab === 'issues' && (
                <>
                  <div className="issue-controls">
                    <button className="btn btn--primary" onClick={() => createIssue()}>
                      + 새 이슈
                    </button>
                    <div className="filter-bar">
                      <div className="filter-row">
                        <div className="filter-field">
                          <label>기획</label>
                          <Select
                            ariaLabel="기획 필터"
                            minWidth={160}
                            value={filterPlanId ?? ''}
                            onChange={(v) => setFilterPlanId(v || null)}
                            options={[
                              {
                                value: '',
                                label: `전체 (${visibleIssues.length})`,
                              },
                              ...visiblePlans.map((p) => ({
                                value: p.id,
                                label: `${p.title} (${
                                  visibleIssues.filter((i) => i.planId === p.id)
                                    .length
                                })`,
                              })),
                              ...(visibleIssues.some((i) => !i.planId)
                                ? [
                                    {
                                      value: '__none__',
                                      label: `기획 없음 (${
                                        visibleIssues.filter((i) => !i.planId)
                                          .length
                                      })`,
                                    },
                                  ]
                                : []),
                            ]}
                          />
                        </div>
                      </div>
                      <div className="filter-row">
                        <input
                          className="search-input"
                          type="search"
                          placeholder="제목·본문 검색"
                          value={issueQuery}
                          onChange={(e) => setIssueQuery(e.target.value)}
                        />
                        <div className="filter-field">
                          <label>상태</label>
                          <Select
                            ariaLabel="상태 필터"
                            value={filterStatus}
                            onChange={(v) =>
                              setFilterStatus(v as IssueStatus | '')
                            }
                            options={[
                              { value: '', label: '전체' },
                              ...ISSUE_STATUS.map((s) => ({
                                value: s,
                                label: ISSUE_STATUS_LABEL[s],
                              })),
                            ]}
                          />
                        </div>
                        <div className="filter-field">
                          <label>우선순위</label>
                          <Select
                            ariaLabel="우선순위 필터"
                            value={filterPriority}
                            onChange={(v) =>
                              setFilterPriority(v as IssuePriority | '')
                            }
                            options={[
                              { value: '', label: '전체' },
                              ...ISSUE_PRIORITY.map((p) => ({
                                value: p,
                                label: ISSUE_PRIORITY_LABEL[p],
                              })),
                            ]}
                          />
                        </div>
                        <div className="filter-field">
                          <label>종류</label>
                          <Select
                            ariaLabel="종류 필터"
                            value={filterType}
                            onChange={(v) => setFilterType(v as IssueType | '')}
                            options={[
                              { value: '', label: '전체' },
                              {
                                value: 'epic',
                                label: `에픽 (${
                                  visibleIssues.filter((i) => i.type === 'epic')
                                    .length
                                })`,
                              },
                              {
                                value: 'task',
                                label: `일반 (${
                                  visibleIssues.filter((i) => i.type === 'task')
                                    .length
                                })`,
                              },
                            ]}
                          />
                        </div>
                        <div className="filter-field">
                          <label>포지션</label>
                          <Select
                            ariaLabel="포지션 필터"
                            value={activePosition}
                            onChange={(v) => setFilterLabel(v)}
                            options={[
                              { value: '', label: '전체' },
                              ...POSITIONS.map((p) => ({
                                value: p,
                                label: POSITION_LABEL[p],
                              })),
                            ]}
                          />
                        </div>
                        {(filterStatus ||
                          filterPriority ||
                          filterType ||
                          activePosition ||
                          issueQ ||
                          filterPlanId) && (
                          <span className="muted-hint">
                            {filteredIssues.length} / {issues.length}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="view-toggle">
                      <button
                        className={issueView === 'table' ? 'active' : ''}
                        onClick={() => setIssueView('table')}
                      >
                        테이블
                      </button>
                      <button
                        className={issueView === 'kanban' ? 'active' : ''}
                        onClick={() => setIssueView('kanban')}
                      >
                        칸반
                      </button>
                    </div>
                  </div>
                  {issueView === 'kanban' ? (
                    <IssueBoard
                      issues={filteredIssues}
                      onSelect={openIssue}
                      onMove={changeStatus}
                      selectedId={selectedIssue?.id ?? null}
                    />
                  ) : (
                    <IssueTable
                      issues={filteredIssues}
                      onSelect={openIssue}
                      onMove={changeStatus}
                      selectedId={selectedIssue?.id ?? null}
                    />
                  )}
                </>
              )}

              {tab === 'plans' &&
                (routePlanId === 'new' ? (
                  <NewPlanChat
                    key={selected.id}
                    projectId={selected.id}
                    applicationId={appActive ? selectedAppId : null}
                    onCreated={showNewPlan}
                    onBlank={createBlankPlan}
                    onClose={closePlan}
                  />
                ) : visiblePlans.length === 0 ? (
                  <div className="empty">
                    <p>기획서가 없습니다.</p>
                    <button className="btn btn--primary" onClick={newPlan}>
                      + 새 기획
                    </button>
                  </div>
                ) : (
                  <PlanPanel
                    plans={visiblePlans}
                    openPlanId={routePlanId}
                    onOpen={openPlan}
                    onClose={closePlan}
                    onChanged={() => selectedId && loadProject(selectedId)}
                    onError={setNotice}
                    onCreate={newPlan}
                    onDelete={deletePlan}
                    onOpenIssue={(id) => {
                      const issue = issues.find((i) => i.id === id);
                      if (issue) openIssue(issue);
                    }}
                    createdId={createdId}
                  />
                ))}

              {tab === 'wireframes' &&
                (wireframes.length === 0 ? (
                  <p className="empty">와이어프레임이 없습니다.</p>
                ) : (
                  (() => {
                    // 이름별 그룹 (등장 순서 = 이미 정렬됨). 각 그룹은 버전 내림차순.
                    // 선택 앱으로 좁힌 목록만 네비에 노출한다.
                    const names: string[] = [];
                    for (const wf of visibleWireframes) {
                      if (!names.includes(wf.name)) names.push(wf.name);
                    }
                    const versions = visibleWireframes.filter(
                      (w) => w.name === activeName,
                    );
                    const activeWf =
                      visibleWireframes.find((w) => w.id === activeVersionId) ??
                      versions[0];
                    return (
                      <div className="wireframe-layout">
                        <nav className="wireframe-nav">
                          {names.map((name, i) => {
                            const latest = visibleWireframes.find(
                              (w) => w.name === name,
                            )!;
                            return (
                              <button
                                key={name}
                                className={activeName === name ? 'active' : ''}
                                onClick={() => {
                                  setActiveName(name);
                                  setActiveVersionId(latest.id);
                                }}
                              >
                                <span className="wf-nav-num">{i + 1}.</span>
                                {name}
                              </button>
                            );
                          })}
                        </nav>
                        <div className="wireframe-stage">
                          {activeWf && (
                            <div className="stage-toolbar">
                              {versions.length > 1 && (
                                <div className="version-bar">
                                  <label>버전</label>
                                  <Select
                                    ariaLabel="버전 선택"
                                    value={activeWf.id}
                                    onChange={(v) => setActiveVersionId(v)}
                                    options={versions.map((v, i) => ({
                                      value: v.id,
                                      label: `v${v.version}${
                                        i === 0 ? ' (최신)' : ''
                                      }`,
                                    }))}
                                  />
                                </div>
                              )}
                              <button
                                className="danger-btn"
                                onClick={() => deleteWireframe(activeWf)}
                                title="이 버전 삭제"
                              >
                                삭제
                              </button>
                            </div>
                          )}
                          {activeWf ? (
                            <WireframeViewer
                              wireframe={activeWf}
                              gotoScreen={gotoScreen}
                              onNavigate={navigateWireframe}
                              onBack={navigateWireframeBack}
                            />
                          ) : null}
                        </div>
                      </div>
                    );
                  })()
                ))}

              {tab === 'domains' &&
                (domains.length === 0 ? (
                  <div className="empty">
                    <p>도메인이 없습니다.</p>
                    <button className="btn btn--primary" onClick={createDomain}>
                      + 새 도메인
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="view-toggle">
                      <button
                        className={domainView === 'table' ? 'active' : ''}
                        onClick={() => setDomainView('table')}
                      >
                        표
                      </button>
                      <button
                        className={domainView === 'erd' ? 'active' : ''}
                        onClick={() => setDomainView('erd')}
                      >
                        ERD
                      </button>
                    </div>

                    {domainView === 'erd' ? (
                      <Erd domains={domains} theme={theme} />
                    ) : (
                      <div className="domain-layout">
                        <nav className="wireframe-nav">
                          <button className="nav-new" onClick={createDomain}>
                            + 새 도메인
                          </button>
                          {domains.map((d) => (
                            <button
                              key={d.id}
                              className={activeDomainId === d.id ? 'active' : ''}
                              onClick={() => setActiveDomainId(d.id)}
                            >
                              {d.name}
                              {d.status === 'draft' && (
                                <span className="nav-badge">초안</span>
                              )}
                            </button>
                          ))}
                        </nav>
                        <div className="domain-stage">
                          {(() => {
                            const d =
                              domains.find((x) => x.id === activeDomainId) ??
                              domains[0];
                            return d ? (
                              <DomainView
                                key={d.id}
                                domain={d}
                                selectName={createdId === d.id}
                                onChanged={() => loadProject(d.projectId)}
                                onError={setNotice}
                                onDelete={() => deleteDomain(d)}
                              />
                            ) : null;
                          })()}
                        </div>
                      </div>
                    )}
                  </>
                ))}

              {tab === 'design' && (
                <DesignSystem
                  design={appDesign.design}
                  inherited={appDesign.inherited}
                  appName={appActive ? applications.find((a) => a.id === selectedAppId)?.name : undefined}
                />
              )}
            </section>
          </>
        )}
      </main>

      {projectDialog && (projectDialog === 'new' || selected) && (
        <ProjectDialog
          key={projectDialog}
          project={projectDialog === 'edit' ? selected : null}
          applications={applications}
          onSaved={(project) => {
            setProjectDialog(null);
            void refreshProjects();
            if (projectDialog === 'new') selectProject(project.id);
          }}
          onAppsChanged={() => selectedId && loadProject(selectedId)}
          onDeleted={() => {
            setProjectDialog(null);
            const next = projects.find((p) => p.id !== selectedId);
            setProjects((cur) => cur.filter((p) => p.id !== selectedId));
            setSelectedId(next?.id ?? null);
            navigate('/overview');
          }}
          onClose={() => setProjectDialog(null)}
        />
      )}

      {selectedIssue && (
        <IssueDrawer
          key={selectedIssue.id}
          issue={selectedIssue}
          linkedPlan={linkedPlan}
          linkedDomain={linkedDomain}
          canViewScreen={screenAvailable}
          parentIssue={
            selectedIssue.parentId
              ? (issues.find((i) => i.id === selectedIssue.parentId) ?? null)
              : null
          }
          childIssues={issues.filter((i) => i.parentId === selectedIssue.id)}
          onSelectIssue={openIssue}
          onClose={closeIssue}
          onPatch={(dto) => writeIssue(selectedIssue, dto)}
          onViewPlan={() => selectedIssue.planId && viewPlan(selectedIssue.planId)}
          onViewDomain={() =>
            selectedIssue.domainId && viewDomain(selectedIssue.domainId)
          }
          onViewScreen={() =>
            selectedIssue.screenId && viewScreen(selectedIssue.screenId)
          }
          onSave={(doc, version) => saveIssueDoc(selectedIssue, doc, version)}
          onStale={() => loadProject(selectedIssue.projectId)}
          onDelete={() => deleteIssue(selectedIssue)}
          onAddChild={() => createIssue(selectedIssue)}
          createdId={createdId}
          plans={plans}
          domains={domains}
          screens={latestScreens(wireframes)}
          parents={issues.filter(
            (i) => i.id !== selectedIssue.id && i.parentId !== selectedIssue.id && i.type === 'epic',
          )}
        />
      )}
    </div>
  );
}
