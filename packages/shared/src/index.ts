/**
 * Issue Board — web ↔ server 공유 도메인 타입.
 * Prisma 스키마(apps/server/prisma/schema.prisma)와 형태를 맞춘다.
 */

// ─── Enums (DB에는 문자열 컬럼으로 저장 — 타입은 문자열 유니온으로 표현) ───

export const PLAN_STATUS = ['draft', 'approved', 'archived'] as const;
export type PlanStatus = (typeof PLAN_STATUS)[number];

export const ISSUE_STATUS = ['todo', 'in_progress', 'done', 'blocked'] as const;
export type IssueStatus = (typeof ISSUE_STATUS)[number];

export const ISSUE_TYPE = ['epic', 'task'] as const;
export type IssueType = (typeof ISSUE_TYPE)[number];

export const ISSUE_PRIORITY = ['low', 'medium', 'high'] as const;
export type IssuePriority = (typeof ISSUE_PRIORITY)[number];

/** 가치·노력 레벨 (우선순위 산출 입력) */
export const ISSUE_LEVEL = ['low', 'medium', 'high'] as const;
export type IssueLevel = (typeof ISSUE_LEVEL)[number];

/**
 * Value/Effort 매트릭스로 우선순위를 산출한다 (단일 기준).
 *          노력 low   med    high
 * 가치 high: high  high   medium
 * 가치 med:  high  medium low
 * 가치 low:  medium low    low
 */
export function derivePriority(
  value: IssueLevel,
  effort: IssueLevel,
): IssuePriority {
  const m: Record<IssueLevel, Record<IssueLevel, IssuePriority>> = {
    high: { low: 'high', medium: 'high', high: 'medium' },
    medium: { low: 'high', medium: 'medium', high: 'low' },
    low: { low: 'medium', medium: 'low', high: 'low' },
  };
  return m[value][effort];
}

export const WIREFRAME_FORMAT = ['html', 'excalidraw', 'mermaid', 'svg'] as const;
export type WireframeFormat = (typeof WIREFRAME_FORMAT)[number];

export const DOMAIN_STATUS = ['draft', 'approved', 'archived'] as const;
export type DomainStatus = (typeof DOMAIN_STATUS)[number];

// ─── 도메인 엔티티 ───

export interface Project {
  id: string;
  name: string;
  description: string | null;
  /** 외부 Claude 세션이 cwd로 프로젝트를 매칭하기 위한 로컬 경로 */
  repoPath: string | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * 한 프로젝트 안의 개별 애플리케이션(전달 표면). 예: 추노앱, 백오피스.
 * 기획·와이어프레임·이슈를 앱 단위로 묶는다. 도메인(데이터 모델)은 앱들이 공유한다.
 */
export interface Application {
  id: string;
  projectId: string;
  /** 안정적 식별 키 (kebab-case, 예: chuno-app, backoffice). 프로젝트 내 유일 */
  key: string;
  name: string;
  description: string | null;
  /** 앱 스위처 표시 순서. 낮을수록 앞 */
  sequence: number;
  /** 이슈 키 접두사 (대문자, 예: CH). 프로젝트 내 유일. 이슈 키 = `${issuePrefix}-${number}` */
  issuePrefix: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Plan {
  id: string;
  projectId: string;
  title: string;
  /** 마크다운 기획서 본문 (사용자 편집 가능) */
  content: string;
  status: PlanStatus;
  /** 낙관적 잠금용 버전 */
  version: number;
  /** 소속 애플리케이션. 미분류는 null */
  applicationId: string | null;
  /**
   * 이슈 재동기화 필요 신호. 연결된 이슈가 있는 기획의 제목·본문이 바뀌면 켜지고,
   * /ib-sync가 이슈를 맞춘 뒤 끈다(mark_plan_synced). 막는 장치가 아니라 신호다.
   */
  needsSync: boolean;
  /** 왜 재동기화가 필요한지 (켜졌을 때만) */
  syncReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export type PlanSyncStatus = 'running' | 'done' | 'error' | 'superseded';
export type IssueSyncState =
  | 'proposed'
  | 'applied'
  | 'dismissed'
  | 'reverted'
  | 'superseded';

/** 동기화가 이슈 하나에 한(proposed면 제안한) 변경 */
export interface IssueSyncChange {
  id: string;
  kind: 'update' | 'create' | 'delete';
  state: IssueSyncState;
  /** 기획의 무엇이 바뀌어 이 변경이 필요한지 */
  reason: string;
  issueId: string | null;
  issueKey: string | null;
  before: { title: string; body: string } | null;
  after: { title: string; body: string } | null;
}

/** 기획을 저장했을 때 Claude가 변경의 뜻을 판정하고 이슈를 맞춘 작업 한 번 */
export interface PlanSync {
  id: string;
  planId: string;
  status: PlanSyncStatus;
  /** none=오타·표현, business=요구사항이 바뀜 */
  verdict: 'none' | 'business' | null;
  summary: string | null;
  error: string | null;
  changes: IssueSyncChange[];
  createdAt: string;
}

/** 기획 마일스톤 스냅샷 (승인/명시적 저장 시에만 생성) */
export interface PlanVersion {
  id: string;
  planId: string;
  version: number;
  title: string;
  content: string;
  status: PlanStatus;
  /** 스냅샷 사유/이름 (예: "승인", "MVP 범위 확정") */
  label: string | null;
  createdAt: string;
}

export interface Issue {
  id: string;
  projectId: string;
  title: string;
  body: string;
  /** 에픽(상위) vs 태스크(하위) */
  type: IssueType;
  status: IssueStatus;
  /** value/effort에서 산출됨 */
  priority: IssuePriority;
  /** 가치 (우선순위 산출 입력) */
  value: IssueLevel;
  /** 노력 (우선순위 산출 입력) */
  effort: IssueLevel;
  labels: string[];
  parentId: string | null;
  /** 파생된 기획 (연동) */
  planId: string | null;
  /** 관련 와이어프레임 화면 — 클릭스루 프로토타입의 data-screen id (연동) */
  screenId: string | null;
  /** 관련 도메인 (연동) */
  domainId: string | null;
  /** 소속 애플리케이션. 소프트 필수 — 생성 시 서버가 앱(지정 또는 기본 앱)을 배정한다 */
  applicationId: string | null;
  /** 앱 내 순번 (1부터). 앱 배정 시 채번 */
  number: number | null;
  /** 사람이 읽는 이슈 키 (예: CH-12). 앱 issuePrefix + number. 부여 후 불변 */
  key: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

/** 도메인(엔티티/테이블) 정의의 한 컬럼 */
export interface DomainColumn {
  name: string;
  type: string;
  /** PK, FK→User, NN, UQ 등 제약 표기 (자유 문자열) */
  constraints?: string;
  description?: string;
}

/** 생명주기 상태 (엔티티가 가질 수 있는 한 상태) */
export interface DomainState {
  /** 상태명 (예: `pending`, `active`, `closed`). 초기/종료는 transitions의 `[*]`로 표기 */
  name: string;
  description?: string;
}

/** 상태 전이 (from → to, 트리거 이벤트 on) */
export interface DomainTransition {
  /** 출발 상태명. 초기 상태로부터의 진입은 `[*]` */
  from: string;
  /** 도착 상태명. 종료 상태로의 이탈은 `[*]` */
  to: string;
  /** 전이를 유발하는 이벤트/액션 라벨 (예: `승인`, `pay()`) */
  on?: string;
}

/** 엔티티의 상태 생명주기. 대시보드가 mermaid stateDiagram으로 렌더한다 */
export interface DomainLifecycle {
  /** 상태 목록 (설명/순서 보존용, 선택). 생략 시 transitions에서 도출 */
  states?: DomainState[];
  transitions: DomainTransition[];
}

/** 도메인 = 엔티티/테이블 정의. 이름 기준 편집형(upsert). 첫 설계는 draft */
export interface Domain {
  id: string;
  projectId: string;
  name: string;
  description: string | null;
  columns: DomainColumn[];
  /** 상태 흐름(생명주기). 상태를 갖는 엔티티만. 없으면 null */
  lifecycle: DomainLifecycle | null;
  status: DomainStatus;
  createdAt: string;
  updatedAt: string;
}

// ─── 디자인 시스템 ───

/** 브랜드 색 (메인/서브 + 변형) */
export interface DesignBrand {
  main: string;
  mainHover: string;
  mainSoft: string;
  sub: string;
  subSoft: string;
}

/** 뉴트럴(그레이) 스케일 */
export interface DesignNeutral {
  bg: string;
  surface: string;
  surface2: string;
  border: string;
  text: string;
  muted: string;
}

/** 시맨틱 색 */
export interface DesignSemantic {
  success: string;
  warning: string;
  danger: string;
  info: string;
}

/** 타입 스케일 한 단계 */
export interface DesignTypeStep {
  name: string;
  size: number;
  weight: number;
  lineHeight: number;
}

/** 디자인 토큰 전체 */
export interface DesignTokens {
  brand: DesignBrand;
  neutral: DesignNeutral;
  semantic: DesignSemantic;
  fontHeading: string;
  fontBody: string;
  typeScale: DesignTypeStep[];
  spacing: number[];
  radius: { sm: number; md: number; lg: number; full: number };
  /** 무드/톤 가이드 (예: "미니멀·모던") */
  mood?: string;
}

/**
 * 디자인 시스템 — 앱마다 하나 (upsert). applicationId가 null이면 프로젝트 공통이고,
 * 자기 디자인이 없는 앱은 공통 디자인을 이어받는다.
 */
export interface Design {
  id: string;
  projectId: string;
  /** 소속 애플리케이션. null = 프로젝트 공통 */
  applicationId: string | null;
  tokens: DesignTokens;
  status: DomainStatus;
  createdAt: string;
  updatedAt: string;
}

export interface UpsertDesignDto {
  /** 생략(또는 null)하면 프로젝트 공통 디자인 */
  applicationId?: string | null;
  tokens: DesignTokens;
  status?: DomainStatus;
}

/** 조회 전용 아티팩트 (편집·상호작용 제외). 같은 name의 재생성은 version으로 이력 보존 */
export interface Wireframe {
  id: string;
  projectId: string;
  name: string;
  format: WireframeFormat;
  content: string;
  /** content에서 뽑아낸 data-screen id 목록. 이슈 screenId 연동의 대상이다 */
  screens: string[];
  /** IA(정보구조) 순서. 대시보드 왼쪽 네비가 오름차순 정렬한다. 낮을수록 위 */
  sequence: number;
  version: number;
  /** 소속 애플리케이션. 미분류는 null */
  applicationId: string | null;
  createdAt: string;
}

// ─── Create / Update DTO ───

export interface CreateProjectDto {
  name: string;
  description?: string;
  repoPath?: string;
}

export interface UpdateProjectDto {
  name?: string;
  description?: string | null;
  repoPath?: string | null;
}

/** 대시보드에서 앱 추가·수정. key는 서버가 정한다(에이전트용 식별자라 사람이 몰라도 된다). */
export interface CreateApplicationDto {
  name: string;
  description?: string | null;
  issuePrefix?: string;
}
export type UpdateApplicationDto = Partial<CreateApplicationDto>;

/** 애플리케이션 생성/갱신 (프로젝트 내 key 기준 upsert) */
export interface UpsertApplicationDto {
  key: string;
  name: string;
  description?: string;
  sequence?: number;
  /** 이슈 키 접두사 (대문자 2~4자, 프로젝트 내 유일). 생략 시 서버가 이름에서 도출 */
  issuePrefix?: string;
}

export interface CreatePlanDto {
  title: string;
  content: string;
  status?: PlanStatus;
  applicationId?: string | null;
}

/** 대화로 기획 만들기 — 되묻는 질문. options는 눌러서 고르는 답 */
export interface PlanChatQuestion {
  text: string;
  options: string[];
}
export interface PlanChatMessage {
  role: 'user' | 'assistant';
  text: string;
  questions?: PlanChatQuestion[];
}
export interface PlanChatReply {
  message: string;
  questions: PlanChatQuestion[];
  /** 기획서를 쓸 만큼 알았다 */
  ready: boolean;
}
export interface WritePlanDto {
  messages: PlanChatMessage[];
  applicationId?: string | null;
}

export interface UpdatePlanDto {
  title?: string;
  content?: string;
  status?: PlanStatus;
  applicationId?: string | null;
}

export interface CreateIssueDto {
  title: string;
  body: string;
  type?: IssueType;
  status?: IssueStatus;
  priority?: IssuePriority;
  value?: IssueLevel;
  effort?: IssueLevel;
  labels?: string[];
  parentId?: string | null;
  planId?: string | null;
  screenId?: string | null;
  domainId?: string | null;
  applicationId?: string | null;
}

export interface UpdateIssueDto {
  title?: string;
  body?: string;
  type?: IssueType;
  status?: IssueStatus;
  priority?: IssuePriority;
  value?: IssueLevel;
  effort?: IssueLevel;
  labels?: string[];
  parentId?: string | null;
  planId?: string | null;
  screenId?: string | null;
  domainId?: string | null;
  applicationId?: string | null;
}

export interface CreateWireframeDto {
  name: string;
  format?: WireframeFormat;
  content: string;
  /** IA 순서(낮을수록 위). 생략 시 같은 name의 기존 순서를 잇고, 없으면 맨 뒤 */
  sequence?: number;
  applicationId?: string | null;
}

/** 도메인 upsert (프로젝트 내 name 기준). 재호출 시 갱신 */
export interface UpsertDomainDto {
  name: string;
  description?: string;
  columns: DomainColumn[];
  /** 상태 흐름(생명주기). 상태를 갖는 엔티티만 */
  lifecycle?: DomainLifecycle | null;
  status?: DomainStatus;
}

/** 대시보드에서 도메인 수정. 주지 않은 필드는 유지된다. */
export interface UpdateDomainDto {
  name?: string;
  description?: string | null;
  columns?: DomainColumn[];
  status?: DomainStatus;
}

// ─── 활동 로그 / 일일 요약 ───

/** 활동이 일어난 엔티티 종류 */
export const ACTIVITY_ENTITY = [
  'project',
  'plan',
  'issue',
  'domain',
  'wireframe',
  'design',
] as const;
export type ActivityEntity = (typeof ACTIVITY_ENTITY)[number];

/** 활동의 성격 */
export const ACTIVITY_ACTION = [
  'created',
  'updated',
  'status_changed',
  'snapshot',
  'linked',
  'deleted',
  'synced',
] as const;
export type ActivityAction = (typeof ACTIVITY_ACTION)[number];

/** 활동 주체: user=웹 대시보드, agent=MCP(Claude/스킬) */
export const ACTIVITY_SOURCE = ['user', 'agent'] as const;
export type ActivitySource = (typeof ACTIVITY_SOURCE)[number];

/** 한 필드의 변경 (before → after) */
export interface FieldChange {
  from: string | null;
  to: string | null;
}

/** 이슈보드에서 일어난 하나의 변경 기록 (감사/일일요약의 원자 단위) */
export interface Activity {
  id: string;
  projectId: string;
  entityType: ActivityEntity;
  entityId: string;
  action: ActivityAction;
  /** 사람이 읽을 대상 이름/제목 (예: 이슈 제목, 도메인 이름) */
  title: string;
  /** 무엇이 어떻게 바뀌었나. { status: { from, to } } 형태. 없으면 null */
  changes: Record<string, FieldChange> | null;
  source: ActivitySource;
  createdAt: string;
}

/** 하루치 업무 요약 (특정 프로젝트·특정 날짜) */
export interface DailySummary {
  projectId: string;
  /** 요청 타임존 기준 대상 날짜 (YYYY-MM-DD) */
  date: string;
  timezone: string;
  /** 집계 구간 (UTC ISO) */
  from: string;
  to: string;
  total: number;
  byEntity: Record<ActivityEntity, number>;
  byAction: Record<ActivityAction, number>;
  bySource: Record<ActivitySource, number>;
  /** 최신순 활동 목록 */
  activities: Activity[];
}

/** 일일 요약 생성 상태 */
export const DAILY_REPORT_STATUS = ['pending', 'ready', 'error'] as const;
export type DailyReportStatus = (typeof DAILY_REPORT_STATUS)[number];

/**
 * Claude(CLI)가 그날의 활동 스냅샷을 읽어 서술한 일일 업무 요약(저장본).
 * 규칙 기반 렌더(renderDailyReport)와 달리 LLM이 "무슨 작업이 이뤄졌는지"를 서술한다.
 */
export interface DailyReport {
  projectId: string;
  /** 대상 날짜 (요청 타임존 기준 YYYY-MM-DD) */
  date: string;
  timezone: string;
  /** 서술형 마크다운 본문 (status=ready일 때만 유효) */
  content: string;
  /** 사용 모델 (CLI 기본값이면 null일 수 있음) */
  model: string | null;
  status: DailyReportStatus;
  /** status=error일 때 원인 */
  error: string | null;
  /** 요약 시점 활동 건수 */
  activityCount: number;
  /** manual(버튼) | schedule(cron) */
  createdBy: string;
  /** 생성/갱신 시각 (UTC ISO) */
  updatedAt: string;
}

/** 활동이 있었던 하루 (날짜 목록용). 최신 날짜가 먼저. */
export interface DailyCount {
  /** 타임존 기준 날짜 (YYYY-MM-DD) */
  date: string;
  /** 그날 활동 건수 */
  total: number;
}

/** 주간 이슈 추이 한 점 (번다운·속도 차트용). 오름차순. */
export interface WeeklyActivityPoint {
  /** 그 주의 시작일(월요일, YYYY-MM-DD, tz 기준) */
  weekStart: string;
  /** 그 주에 생성된 이슈 수 */
  created: number;
  /** 그 주에 done으로 전이된 이슈 수 */
  done: number;
}

/** 일별 이슈 추이 (생성 vs 완료). 대시보드 "작업 현황" 차트용. */
export interface DailyActivityPoint {
  /** 날짜 (tz 기준 YYYY-MM-DD) */
  date: string;
  /** 그 날 생성된 이슈 수 */
  created: number;
  /** 그 날 done으로 전이된 이슈 수 */
  done: number;
}

// ─── SSE 이벤트 ───

export type BoardEventType =
  | 'project:updated'
  | 'plan:changed'
  | 'issue:changed'
  | 'wireframe:changed'
  | 'domain:changed'
  | 'design:changed'
  | 'application:changed';

export interface BoardEvent {
  type: BoardEventType;
  projectId: string;
  /** 변경 대상 엔티티 id (있는 경우) */
  entityId?: string;
}
