import type {
  Project,
  Application,
  Plan,
  PlanSync,
  PlanVersion,
  Issue,
  Wireframe,
  Domain,
  Design,
  DailySummary,
  DailyReport,
  DailyCount,
  WeeklyActivityPoint,
  DailyActivityPoint,
  UpdateIssueDto,
  UpdatePlanDto,
  CreateApplicationDto,
  CreateIssueDto,
  CreatePlanDto,
  PlanChatMessage,
  PlanChatReply,
  WritePlanDto,
  UpdateApplicationDto,
  UpdateDomainDto,
  UpdateProjectDto,
  UpsertDomainDto,
} from '@issue-board/shared';

const BASE = '/api';

/** 서버 오류. status로 409(버전 충돌)·403(기획 확정 가드) 등을 구분한다. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** 그사이 다른 곳(Claude 세션·다른 탭)이 먼저 고쳐 쓰기가 거부됐다(낙관적 잠금). */
export const isConflict = (e: unknown): boolean =>
  e instanceof ApiError && e.status === 409;

/** 쓰기 실패를 사람에게 보여줄 문장으로. 충돌이면 무엇을 해야 하는지까지 말한다. */
export function writeErrorMessage(e: unknown, what: string): string {
  if (isConflict(e)) {
    return `그사이 다른 곳(Claude 세션·다른 탭)에서 ${what}이(가) 수정돼 반영하지 못했습니다. 최신 내용을 불러왔으니 확인 후 다시 시도하세요.`;
  }
  return e instanceof Error ? e.message : String(e);
}

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    // init.headers(예: If-Match)를 병합하되 Content-Type이 덮이지 않도록 마지막에 둔다
    headers: { 'Content-Type': 'application/json', ...init?.headers },
  });
  if (!res.ok) {
    const text = await res.text().catch(() => res.statusText);
    // 서버(Nest)는 { message, error, statusCode } 형태로 준다. 사람에게 보여줄 수 있게
    // message만 꺼내고, 아니면 원문을 그대로 쓴다.
    let message = text;
    try {
      const body = JSON.parse(text) as { message?: string | string[] };
      if (body.message) {
        message = Array.isArray(body.message)
          ? body.message.join(', ')
          : body.message;
      }
    } catch {
      /* JSON이 아니면 원문 사용 */
    }
    throw new ApiError(message || `${res.status} ${res.statusText}`, res.status);
  }
  if (res.status === 204) return undefined as T;
  // 삭제 등 돌려줄 것이 없으면 본문이 비어 온다.
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

const send = <T>(
  method: 'POST' | 'PATCH' | 'DELETE',
  path: string,
  body?: unknown,
  ifMatch?: string,
) =>
  req<T>(path, {
    method,
    ...(ifMatch ? { headers: { 'If-Match': ifMatch } } : {}),
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

export const api = {
  createProject: (dto: UpdateProjectDto & { name: string }) =>
    send<Project>('POST', '/projects', dto),
  updateProject: (id: string, dto: UpdateProjectDto) =>
    send<Project>('PATCH', `/projects/${id}`, dto),
  deleteProject: (id: string) => send<void>('DELETE', `/projects/${id}`),
  createApplication: (projectId: string, dto: CreateApplicationDto) =>
    send<Application>('POST', `/projects/${projectId}/applications`, dto),
  updateApplication: (id: string, dto: UpdateApplicationDto) =>
    send<Application>('PATCH', `/applications/${id}`, dto),
  deleteApplication: (id: string) => send<void>('DELETE', `/applications/${id}`),
  createPlan: (projectId: string, dto: CreatePlanDto) =>
    send<Plan>('POST', `/projects/${projectId}/plans`, dto),
  planChat: (projectId: string, messages: PlanChatMessage[]) =>
    send<PlanChatReply>('POST', `/projects/${projectId}/plan-chat`, { messages }),
  writePlan: (projectId: string, dto: WritePlanDto) =>
    send<Plan>('POST', `/projects/${projectId}/plan-chat/write`, dto),
  getPlanSync: (planId: string) =>
    req<{ sync: PlanSync | null }>(`/plans/${planId}/sync`).then((r) => r.sync),
  startPlanSync: (planId: string) => send<void>('POST', `/plans/${planId}/sync`),
  /** 이슈는 그대로 두고 재동기화 신호만 끈다 */
  markPlanSynced: (planId: string, version: number) =>
    send<Plan>('POST', `/plans/${planId}/synced`, undefined, String(version)),
  resolveSyncChange: (id: string, action: 'apply' | 'dismiss' | 'revert') =>
    send<void>('POST', `/sync-changes/${id}/${action}`),
  deletePlan: (id: string) =>
    send<{ deletedIssues: number }>('DELETE', `/plans/${id}`),
  createIssue: (projectId: string, dto: CreateIssueDto) =>
    send<Issue>('POST', `/projects/${projectId}/issues`, dto),
  deleteIssue: (id: string) => send<void>('DELETE', `/issues/${id}`),
  getDomain: (id: string) => req<Domain>(`/domains/${id}`),
  createDomain: (projectId: string, dto: UpsertDomainDto) =>
    send<Domain>('POST', `/projects/${projectId}/domains`, dto),
  /** updatedAt은 근거로 읽은 값 — 그사이 바뀌었으면 409 */
  updateDomain: (id: string, dto: UpdateDomainDto, updatedAt: string) =>
    send<Domain>('PATCH', `/domains/${id}`, dto, updatedAt),

  listProjects: () => req<Project[]>('/projects'),
  getProject: (id: string) => req<Project>(`/projects/${id}`),

  listApplications: (projectId: string) =>
    req<Application[]>(`/projects/${projectId}/applications`),

  listPlans: (projectId: string) =>
    req<Plan[]>(`/projects/${projectId}/plans`),
  listPlanVersions: (planId: string) =>
    req<PlanVersion[]>(`/plans/${planId}/versions`),
  updatePlan: (id: string, dto: UpdatePlanDto, version: number) =>
    req<Plan>(`/plans/${id}`, {
      method: 'PATCH',
      headers: { 'If-Match': String(version) },
      body: JSON.stringify(dto),
    }),
  snapshotPlan: (id: string, label?: string) =>
    req<Plan>(`/plans/${id}/snapshot`, {
      method: 'POST',
      body: JSON.stringify({ label }),
    }),
  listIssues: (projectId: string) =>
    req<Issue[]>(`/projects/${projectId}/issues`),
  listWireframes: (projectId: string) =>
    req<Wireframe[]>(`/projects/${projectId}/wireframes`),
  deleteWireframe: (id: string) =>
    req<void>(`/wireframes/${id}`, { method: 'DELETE' }),
  listDomains: (projectId: string) =>
    req<Domain[]>(`/projects/${projectId}/domains`),
  /** 공통 + 앱별 디자인 시스템 전체 */
  listDesigns: (projectId: string) =>
    req<Design[]>(`/projects/${projectId}/designs`),
  getDesign: async (projectId: string): Promise<Design | null> => {
    const res = await fetch(`${BASE}/projects/${projectId}/design`);
    if (!res.ok) return null;
    const text = await res.text();
    return text ? (JSON.parse(text) as Design) : null;
  },
  deleteDomain: (id: string) => req<void>(`/domains/${id}`, { method: 'DELETE' }),

  updateIssue: (id: string, dto: UpdateIssueDto, version: number) =>
    req<Issue>(`/issues/${id}`, {
      method: 'PATCH',
      headers: { 'If-Match': String(version) },
      body: JSON.stringify(dto),
    }),

  /** 하루치 업무 요약. date 생략 시 서버 tz(기본 Asia/Seoul) 기준 오늘 */
  getDailySummary: (projectId: string, date?: string) =>
    req<DailySummary>(
      `/projects/${projectId}/activity/daily${date ? `?date=${date}` : ''}`,
    ),

  /** 활동이 있었던 날짜 목록(최신순, 날짜별 건수) */
  listActivityDays: (projectId: string) =>
    req<DailyCount[]>(`/projects/${projectId}/activity/days`),

  /** Claude가 생성해 저장한 서술형 일일 요약(저장본). 없으면 null. */
  getDailyReport: async (
    projectId: string,
    date?: string,
  ): Promise<DailyReport | null> => {
    const res = await fetch(
      `${BASE}/projects/${projectId}/activity/daily/report${date ? `?date=${date}` : ''}`,
    );
    if (!res.ok) return null;
    const text = await res.text();
    return text ? (JSON.parse(text) as DailyReport) : null;
  },

  /** 그날의 활동 스냅샷으로 Claude(CLI)를 호출해 요약을 생성/재생성한다. */
  generateDailyReport: (projectId: string, date?: string) =>
    req<DailyReport>(
      `/projects/${projectId}/activity/daily/report${date ? `?date=${date}` : ''}`,
      { method: 'POST' },
    ),

  /** 주간 이슈 추이(생성 vs 완료). 번다운·속도 차트용. */
  getActivityTrend: (projectId: string, weeks = 12, applicationId?: string) =>
    req<WeeklyActivityPoint[]>(
      `/projects/${projectId}/activity/trend?weeks=${weeks}${
        applicationId ? `&applicationId=${applicationId}` : ''
      }`,
    ),
  getActivityDailyTrend: (
    projectId: string,
    days = 7,
    applicationId?: string,
  ) =>
    req<DailyActivityPoint[]>(
      `/projects/${projectId}/activity/trend/daily?days=${days}${
        applicationId ? `&applicationId=${applicationId}` : ''
      }`,
    ),
};
