import { Injectable } from '@nestjs/common';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z, type ZodRawShape } from 'zod';
import {
  ISSUE_STATUS,
  ISSUE_PRIORITY,
  ISSUE_TYPE,
  ISSUE_LEVEL,
  WIREFRAME_FORMAT,
  DOMAIN_STATUS,
  PLAN_STATUS,
  type IssueStatus,
  type IssuePriority,
  type IssueType,
  type IssueLevel,
  type WireframeFormat,
  type DomainStatus,
  type DomainColumn,
  type DomainLifecycle,
  type PlanStatus,
} from '@issue-board/shared';
import { ProjectsService } from '../projects/projects.service';
import { ApplicationsService } from '../applications/applications.service';
import { PlansService } from '../plans/plans.service';
import { IssuesService } from '../issues/issues.service';
import { WireframesService } from '../wireframes/wireframes.service';
import { DomainsService } from '../domains/domains.service';
import { DesignsService } from '../designs/designs.service';
import { ActivityService } from '../activity/activity.service';
import type { DesignTokens, Wireframe } from '@issue-board/shared';
import { GUIDE_KINDS, readGuide, type GuideKind } from './guides';

interface ToolResult {
  content: Array<{ type: 'text'; text: string }>;
}

type LooseToolFn = (
  name: string,
  description: string,
  shape: ZodRawShape,
  handler: (args: Record<string, unknown>) => Promise<ToolResult>,
) => void;

const json = (data: unknown): ToolResult => ({
  content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
});

/**
 * 낙관적 잠금용 version 인자. 대시보드는 If-Match로 보내고, 에이전트는 이 인자로 보낸다.
 * 본문을 통째로 덮어쓰는 툴(update_issue)은 필수 — 읽은 뒤 사람이 고친 내용을 무음으로
 * 지우지 않도록. 특정 필드만 바꾸는 툴(상태 전이·링크)은 선택.
 */
const VERSION_DESC =
  '수정의 근거로 읽은 레코드의 version (조회 응답에 있다). 그사이 다른 곳에서 고쳤으면 충돌로 거부된다';
const VERSION_REQUIRED = z.number().int().positive().describe(VERSION_DESC);
const VERSION_OPTIONAL = VERSION_REQUIRED.optional().describe(
  `${VERSION_DESC}. 생략하면 잠금 없이 쓴다`,
);

/**
 * 와이어프레임 목록에서 HTML 본문을 뺀다.
 * 화면 하나가 수 KB라 전부 실으면 컨텍스트를 통째로 잡아먹는다. 에이전트가 필요한 건
 * 화면 id(screens)뿐이고, 본문은 get_wireframe으로 따로 읽는다.
 */
const omitContent = (wireframes: Wireframe[]) =>
  wireframes.map(({ content: _content, ...rest }) => rest);

/**
 * 대시보드 대화에 여는 기존 툴. 허용 목록이다 — 새 툴은 여기 적기 전까지 대화에 열리지 않는다.
 * 삭제·프로젝트 생성은 없다. list_projects·list_issues·get_project_context는 대화용 툴로 대신한다.
 */
const CHAT_TOOLS = new Set([
  'list_applications',
  'get_plan',
  'get_issue',
  'list_wireframes',
  'get_wireframe',
  'list_domains',
  'get_domain',
  'get_design',
  'get_daily_activity',
  'create_application',
  'create_plan',
  'create_wireframe',
  'create_domain',
  'create_design',
  'create_issue',
  'update_issue_status',
  'link_issue',
  'update_issue',
  'update_plan',
  'mark_plan_synced',
  'snapshot_plan',
]);

/**
 * 이슈보드를 로컬 MCP 서버로 노출한다. (docs/ARCHITECTURE.md §6)
 * 최초 생성(G3)과 다른 세션 연동(G4)이 모두 이 툴들로 이뤄진다.
 * REST 컨트롤러와 동일한 Service 계층을 공유 → 로직 중복 없음.
 */
@Injectable()
export class McpService {
  constructor(
    private readonly projects: ProjectsService,
    private readonly applications: ApplicationsService,
    private readonly plans: PlansService,
    private readonly issues: IssuesService,
    private readonly wireframes: WireframesService,
    private readonly domains: DomainsService,
    private readonly designs: DesignsService,
    private readonly activity: ActivityService,
  ) {}

  /** 요청마다 새 McpServer 인스턴스 생성 (stateless HTTP 트랜스포트) */
  createServer(): McpServer {
    const server = new McpServer({ name: 'issue-board', version: '0.0.1' });
    this.registerReadTools(server);
    this.registerWriteTools(server);
    return server;
  }

  /**
   * 대시보드 대화용 서버. 같은 툴 구현을 쓰되 서버에서 범위를 좁힌다.
   *  - CHAT_TOOLS만 등록한다(삭제 없음)
   *  - update_plan에서 status를 뺀다 — 기획 확정은 착수 게이트라 사람이 누른다
   *  - 모든 인자의 id가 이 프로젝트 소속인지 확인한다
   */
  createChatServer(projectId: string): McpServer {
    const server = new McpServer({ name: 'issue-board-chat', version: '0.0.1' });
    const register: LooseToolFn = (name, description, shape, handler) => {
      if (!CHAT_TOOLS.has(name)) return;
      let chatShape = shape;
      let chatDescription = description;
      if (name === 'update_plan') {
        const { status: _status, ...rest } = shape;
        chatShape = rest;
        chatDescription += ' (이 대화에서는 status를 바꿀 수 없다.)';
      }
      this.tool(server, name, chatDescription, chatShape, async (args) =>
        handler(await this.scopeToProject(projectId, args)),
      );
    };
    const scoped = { tool: register } as unknown as McpServer;
    this.registerReadTools(scoped);
    this.registerWriteTools(scoped);
    this.registerChatTools(server, projectId);
    return server;
  }

  /** 인자의 참조가 이 프로젝트 것인지 확인하고, 이슈 키는 이 프로젝트 안에서 id로 푼다. */
  private async scopeToProject(
    projectId: string,
    args: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    const out = { ...args };
    if (out.projectId !== undefined) out.projectId = projectId;
    if (typeof out.issueId === 'string') {
      out.issueId = await this.issues.resolveId(out.issueId, projectId);
    }
    const found = await Promise.all([
      typeof out.issueId === 'string' && this.issues.get(out.issueId),
      typeof out.planId === 'string' && this.plans.get(out.planId),
      typeof out.domainId === 'string' && this.domains.get(out.domainId),
      typeof out.wireframeId === 'string' &&
        this.wireframes.get(out.wireframeId),
    ]);
    if (found.some((row) => row && row.projectId !== projectId)) {
      throw new Error('다른 프로젝트의 항목에는 접근할 수 없습니다.');
    }
    return out;
  }

  /** 대화 전용 툴. 본문을 빼고 돌려줘 이슈가 많은 프로젝트에서도 컨텍스트를 넘기지 않는다. */
  private registerChatTools(server: McpServer, projectId: string): void {
    this.tool(
      server,
      'get_board_overview',
      '이 프로젝트의 앱·기획·도메인·화면 목록과 이슈 상태별 개수를 본문 없이 반환한다. 대화를 시작할 때 먼저 읽어라. needsSync=true인 기획은 본문이 바뀌어 이슈가 어긋났을 수 있다.',
      {},
      async () => {
        const [project, applications, plans, issues, wireframes, domains] =
          await Promise.all([
            this.projects.get(projectId),
            this.applications.listByProject(projectId),
            this.plans.listByProject(projectId),
            this.issues.listByProject(projectId),
            this.wireframes.listByProject(projectId),
            this.domains.listByProject(projectId),
          ]);
        const issueCounts: Record<string, number> = {};
        for (const i of issues) {
          issueCounts[i.status] = (issueCounts[i.status] ?? 0) + 1;
        }
        return json({
          project,
          applications,
          plans: plans.map(({ content: _content, ...rest }) => ({
            ...rest,
            issueCount: issues.filter((i) => i.planId === rest.id).length,
          })),
          domains: domains.map(({ id, name, description, status }) => ({
            id,
            name,
            description,
            status,
          })),
          wireframes: omitContent(wireframes),
          issueCounts,
        });
      },
    );

    this.tool(
      server,
      'list_issues',
      '이 프로젝트의 이슈 목록을 본문 없이 반환한다. 조건으로 좁힐 수 있다. 본문이 필요하면 get_issue로 읽거나, 기획 하나로 좁히고 includeBody=true를 준다.',
      {
        planId: z.string().optional(),
        applicationId: z.string().optional(),
        status: z.enum(ISSUE_STATUS).optional(),
        query: z.string().optional().describe('제목·본문에 포함된 글자'),
        includeBody: z.boolean().optional(),
      },
      async (args) => {
        const q = (args.query as string | undefined)?.trim().toLowerCase();
        const issues = (await this.issues.listByProject(projectId)).filter(
          (i) =>
            (!args.planId || i.planId === args.planId) &&
            (!args.applicationId || i.applicationId === args.applicationId) &&
            (!args.status || i.status === args.status) &&
            (!q || `${i.title}\n${i.body}`.toLowerCase().includes(q)),
        );
        return json(
          args.includeBody
            ? issues
            : issues.map(({ body: _body, ...rest }) => rest),
        );
      },
    );

    this.tool(
      server,
      'get_guide',
      '이슈보드 산출물의 작성 규격을 반환한다. 해당 산출물을 만들거나 본문을 고치기 전에 읽어라. sync는 기획 개정 후 이슈를 맞추는 절차다.',
      { kind: z.enum(GUIDE_KINDS) },
      (args) =>
        Promise.resolve({
          content: [
            { type: 'text' as const, text: readGuide(args.kind as GuideKind) },
          ],
        }),
    );
  }

  /**
   * server.tool()을 얇게 감싸는 헬퍼.
   * shape를 제네릭 ZodRawShape로 넓혀 SDK의 per-shape 깊은 타입 추론(TS2589)을 차단한다.
   * 런타임 zod 검증은 그대로 유지되고, 핸들러 인자는 각 툴에서 명시적으로 좁힌다.
   */
  private tool(
    server: McpServer,
    name: string,
    description: string,
    shape: ZodRawShape,
    handler: (args: Record<string, unknown>) => Promise<ToolResult>,
  ): void {
    // SDK의 제네릭 오버로드를 우회 (TS2589 차단). 런타임 동작은 동일.
    (server.tool as unknown as LooseToolFn)(name, description, shape, handler);
  }

  private registerReadTools(server: McpServer): void {
    this.tool(server, 'list_projects', '이슈보드의 전체 프로젝트 목록을 반환한다.', {}, async () =>
      json(await this.projects.list()),
    );

    this.tool(
      server,
      'list_applications',
      '프로젝트의 애플리케이션(전달 표면) 목록을 반환한다. 한 프로젝트가 추노앱·백오피스처럼 여러 앱으로 나뉠 때 각 앱의 id·key·name·순서를 준다.',
      { projectId: z.string() },
      async (args) =>
        json(await this.applications.listByProject(args.projectId as string)),
    );

    this.tool(
      server,
      'get_project_context',
      '로컬 경로(cwd)로 프로젝트를 매칭해 애플리케이션·기획·이슈·와이어프레임 요약을 반환한다. 다른 세션에서 프로젝트를 이어받을 때 사용. 한 프로젝트에 여러 앱(전달 표면)이 있으면 applications로 구분되며, 기획·이슈·와이어프레임의 applicationId가 소속 앱을 가리킨다(도메인은 앱 공유). 응답의 guard는 기획 확정 가드 신호다 — approved가 아닌 기획의 이슈는 착수(코드 작성)하면 안 된다.',
      { repoPath: z.string().describe('프로젝트 로컬 절대 경로 (cwd)') },
      async (args) => {
        const repoPath = args.repoPath as string;
        const project = await this.projects.findByRepoPath(repoPath);
        if (!project) {
          return json({
            matched: false,
            message: `repoPath=${repoPath} 로 등록된 프로젝트가 없습니다. create_project로 먼저 등록하세요.`,
          });
        }
        const [applications, plans, issues, wireframes, domains, designs] =
          await Promise.all([
            this.applications.listByProject(project.id),
            this.plans.listByProject(project.id),
            this.issues.listByProject(project.id),
            this.wireframes.listByProject(project.id),
            this.domains.listByProject(project.id),
            this.designs.listByProject(project.id),
          ]);
        const design =
          designs.find((d) => d.applicationId === null) ??
          (designs.length === 1 ? designs[0] : null);
        // 기획 확정 가드 신호: 승인되지 않은 기획의 이슈는 착수(코드 작성) 금지.
        const approvedPlans = plans.filter((p) => p.status === 'approved');
        const unapprovedPlans = plans.filter((p) => p.status !== 'approved');
        // 기획 미연결 이슈도 착수할 수 없다 — 확정 여부를 판정할 근거가 없기 때문.
        const issuesWithoutPlan = issues.filter((i) => !i.planId);
        const guard = {
          codeReady: approvedPlans.length > 0,
          rule: '다음 두 경우의 이슈는 착수(코드 작성)하지 마라 — ① unapprovedPlans에 속한(planId가 일치하는) 이슈, ② issuesWithoutPlan(기획이 아예 연결되지 않은 이슈). 둘 다 update_issue_status(in_progress/done)를 서버가 거부한다. ②는 link_issue로 기획을 연결하면 풀린다. 확정이나 연결이 필요하면 사용자에게 알려라.',
          approvedPlanIds: approvedPlans.map((p) => p.id),
          unapprovedPlans: unapprovedPlans.map((p) => ({
            id: p.id,
            title: p.title,
            status: p.status,
          })),
          issuesWithoutPlan: issuesWithoutPlan.map((i) => i.key ?? i.id),
          // 재동기화 신호: 이슈가 달린 기획의 본문이 바뀌었다. 착수를 막지는 않지만,
          // 이 기획의 이슈를 새로 착수하기 전에 /ib-sync로 이슈를 기획에 맞추라는 뜻이다.
          plansNeedingSync: plans
            .filter((p) => p.needsSync)
            .map((p) => ({
              id: p.id,
              title: p.title,
              version: p.version,
              reason: p.syncReason,
            })),
          syncRule:
            'plansNeedingSync의 기획은 본문이 바뀌어 연결된 이슈가 어긋났을 수 있다. 그 기획의 이슈를 새로 착수하기 전에 사용자에게 /ib-sync 실행을 권하라. 이미 진행 중인 이슈는 그대로 둔다.',
        };
        return json({
          matched: true,
          project,
          applications,
          plans,
          issues,
          // HTML 본문은 뺀다 (화면 하나가 수 KB라 컨텍스트를 통째로 잡아먹는다).
          // 이슈 연동에 필요한 건 screens뿐이고, 본문은 get_wireframe으로 따로 읽는다.
          wireframes: omitContent(wireframes),
          domains,
          // design: 프로젝트 공통 디자인(하위 호환). designs: 공통 + 앱별 전체 —
          // 앱 화면을 만들 땐 applicationId가 그 앱인 것을, 없으면 공통(applicationId null)을 쓴다.
          design,
          designs,
          guard,
        });
      },
    );

    this.tool(
      server,
      'get_plan',
      '특정 기획서 본문을 반환한다.',
      { planId: z.string() },
      async (args) => json(await this.plans.get(args.planId as string)),
    );

    this.tool(
      server,
      'list_issues',
      '프로젝트의 이슈 목록을 반환한다.',
      { projectId: z.string() },
      async (args) =>
        json(await this.issues.listByProject(args.projectId as string)),
    );

    this.tool(
      server,
      'get_issue',
      '특정 이슈 하나를 반환한다 (본문·상태·연동 정보 포함). 응답에는 사람이 읽는 키(key, 예: CH-12)가 포함된다.',
      {
        issueId: z
          .string()
          .describe('이슈 id(cuid) 또는 사람 키(예: CH-12) 둘 다 가능'),
      },
      async (args) => json(await this.issues.get(args.issueId as string)),
    );

    this.tool(
      server,
      'list_wireframes',
      '프로젝트의 와이어프레임 목록을 반환한다 (IA 순서/버전/screens 포함, 조회 전용). 응답에는 HTML 본문(content)이 빠져 있다 — screens가 그 화면의 data-screen id 목록이고, 이슈의 screenId로 그대로 쓰면 된다. 본문이 필요하면 get_wireframe.',
      { projectId: z.string() },
      async (args) =>
        json(
          omitContent(
            await this.wireframes.listByProject(args.projectId as string),
          ),
        ),
    );

    this.tool(
      server,
      'get_wireframe',
      '특정 와이어프레임을 반환한다 (조회 전용).',
      { wireframeId: z.string() },
      async (args) =>
        json(await this.wireframes.get(args.wireframeId as string)),
    );

    this.tool(
      server,
      'list_domains',
      '프로젝트의 도메인(엔티티) 목록을 반환한다 (컬럼·생명주기 포함).',
      { projectId: z.string() },
      async (args) =>
        json(await this.domains.listByProject(args.projectId as string)),
    );

    this.tool(
      server,
      'get_domain',
      '특정 도메인 하나를 반환한다 (컬럼·제약·상태 흐름 포함).',
      { domainId: z.string() },
      async (args) => json(await this.domains.get(args.domainId as string)),
    );

    this.tool(
      server,
      'get_daily_activity',
      '프로젝트의 하루치 활동(변경 이력)을 요약해 반환한다. 일일 업무 요약(ib-daily) 생성의 원천 데이터. date 생략 시 timezone 기준 오늘. 응답은 total·byEntity·byAction·bySource 집계와 activities(최신순: entityType/action/title/changes/source/createdAt)를 포함한다.',
      {
        projectId: z.string(),
        date: z
          .string()
          .optional()
          .describe('대상 날짜 YYYY-MM-DD (생략 시 timezone 기준 오늘)'),
        timezone: z
          .string()
          .optional()
          .describe('IANA 타임존 (기본 Asia/Seoul)'),
      },
      async (args) =>
        json(
          await this.activity.daily(
            args.projectId as string,
            args.date as string | undefined,
            args.timezone as string | undefined,
          ),
        ),
    );

    this.tool(
      server,
      'delete_wireframe',
      '특정 와이어프레임(버전)을 삭제한다. 되돌릴 수 없으므로 사용자가 명시적으로 요청할 때만 사용하라. 생성/재생성 과정에서 자동으로 호출하지 마라.',
      { wireframeId: z.string() },
      async (args) => {
        await this.wireframes.remove(args.wireframeId as string);
        return json({ deleted: args.wireframeId as string });
      },
    );
  }

  private registerWriteTools(server: McpServer): void {
    this.tool(
      server,
      'create_project',
      '새 프로젝트를 등록한다. repoPath를 함께 주면 이후 다른 세션이 cwd로 매칭할 수 있다.',
      {
        name: z.string(),
        description: z.string().optional(),
        repoPath: z.string().optional().describe('프로젝트 로컬 절대 경로'),
      },
      async (args) =>
        json(
          await this.projects.create({
            name: args.name as string,
            description: args.description as string | undefined,
            repoPath: args.repoPath as string | undefined,
          }),
        ),
    );

    this.tool(
      server,
      'create_application',
      '프로젝트 안에 애플리케이션(전달 표면)을 만든다. key 기준 upsert — 같은 key로 다시 호출하면 갱신. 한 프로젝트에 여러 앱(예: 추노앱=chuno-app, 백오피스=backoffice)이 있을 때 기획·와이어프레임·이슈를 이 앱으로 묶는다. 반환된 id를 create_plan/create_wireframe/create_issue의 applicationId로 넘겨라. 도메인(데이터 모델)은 앱이 공유하므로 앱에 묶지 않는다.',
      {
        projectId: z.string(),
        key: z
          .string()
          .describe('안정적 식별 키 (kebab-case, 예: chuno-app, backoffice)'),
        name: z.string().describe('표시 이름 (예: 추노앱, 백오피스)'),
        description: z.string().optional(),
        sequence: z
          .number()
          .int()
          .optional()
          .describe('앱 스위처 표시 순서(낮을수록 앞). 생략 시 맨 뒤.'),
        issuePrefix: z
          .string()
          .optional()
          .describe(
            '이슈 키 접두사 (대문자 2~4자, 예: CH). 프로젝트 내 유일. 이 앱의 이슈는 "<접두사>-<번호>"(예: CH-12) 키를 받는다. 새 앱이면 사용자에게 어떤 접두사를 쓸지 물어서 넘겨라. 생략 시 이름에서 도출.',
          ),
      },
      async (args) =>
        json(
          await this.applications.upsert(args.projectId as string, {
            key: args.key as string,
            name: args.name as string,
            description: args.description as string | undefined,
            sequence: args.sequence as number | undefined,
            issuePrefix: args.issuePrefix as string | undefined,
          }),
        ),
    );

    this.tool(
      server,
      'delete_project',
      '프로젝트를 삭제한다. 소속 애플리케이션·기획·이슈·도메인·와이어프레임·디자인·활동로그가 모두 함께 삭제되며 되돌릴 수 없다. 반드시 사용자가 명시적으로 요청할 때만 사용하라. 생성/재생성 과정에서 자동으로 호출하지 마라.',
      { projectId: z.string() },
      async (args) => {
        await this.projects.remove(args.projectId as string);
        return json({ deleted: args.projectId as string });
      },
    );

    this.tool(
      server,
      'delete_application',
      '애플리케이션(전달 표면)을 삭제한다. 되돌릴 수 없다. 소속 기획·와이어프레임·이슈는 삭제되지 않고 앱 연결만 해제(applicationId=null)된다. 반드시 사용자가 명시적으로 요청할 때만 사용하라. 생성/재생성 과정에서 자동으로 호출하지 마라.',
      { applicationId: z.string() },
      async (args) => {
        await this.applications.remove(args.applicationId as string);
        return json({ deleted: args.applicationId as string });
      },
    );

    this.tool(
      server,
      'create_plan',
      '기획서(마크다운)를 프로젝트에 적재한다. 프로젝트에 여러 앱이 있으면 applicationId로 소속 앱을 지정한다.',
      {
        projectId: z.string(),
        title: z.string(),
        content: z.string().describe('마크다운 기획서 본문'),
        applicationId: z
          .string()
          .optional()
          .describe('소속 애플리케이션 id (create_application 반환값). 단일 앱이면 생략 가능.'),
      },
      async (args) =>
        json(
          await this.plans.create(args.projectId as string, {
            title: args.title as string,
            content: args.content as string,
            applicationId: args.applicationId as string | undefined,
          }),
        ),
    );

    this.tool(
      server,
      'create_wireframe',
      'HTML 와이어프레임을 적재한다 (조회 전용 아티팩트). sequence로 IA(정보구조) 순서를 지정하면 대시보드 왼쪽 네비가 그 순서로 정렬한다.',
      {
        projectId: z.string(),
        name: z.string(),
        content: z.string().describe('와이어프레임 원본 (기본 HTML)'),
        format: z.enum(WIREFRAME_FORMAT).optional(),
        sequence: z
          .number()
          .int()
          .optional()
          .describe(
            'IA 순서(낮을수록 위, 0부터). 생략 시 같은 name의 기존 순서를 잇고, 신규면 맨 뒤.',
          ),
        applicationId: z
          .string()
          .optional()
          .describe(
            '소속 애플리케이션 id. 여러 앱이 있으면 화면이 어느 앱인지 지정한다. 같은 name 재생성 시 생략하면 이전 앱을 상속.',
          ),
      },
      async (args) =>
        json(
          await this.wireframes.create(args.projectId as string, {
            name: args.name as string,
            content: args.content as string,
            format: args.format as WireframeFormat | undefined,
            sequence: args.sequence as number | undefined,
            applicationId: args.applicationId as string | undefined,
          }),
        ),
    );

    this.tool(
      server,
      'create_domain',
      '도메인(엔티티/테이블) 정의를 적재한다. 이름 기준 upsert — 같은 이름으로 다시 호출하면 갱신된다. 첫 설계는 status를 생략해 draft(초안)로 둔다. columns는 {name,type,constraints?,description?} 배열. status(state) 컬럼이 있는 엔티티는 lifecycle에 상태 전이(from→to, on=이벤트)를 넣으면 대시보드가 상태 흐름도(mermaid)를 그린다.',
      {
        projectId: z.string(),
        name: z.string(),
        description: z.string().optional(),
        columns: z
          .array(
            z.object({
              name: z.string(),
              type: z.string(),
              constraints: z
                .string()
                .optional()
                .describe('PK, FK→User, NN, UQ 등'),
              description: z.string().optional(),
            }),
          )
          .describe('컬럼 정의 배열'),
        lifecycle: z
          .object({
            states: z
              .array(
                z.object({
                  name: z.string(),
                  description: z.string().optional(),
                }),
              )
              .optional()
              .describe('상태 목록(설명/순서 보존용, 선택)'),
            transitions: z
              .array(
                z.object({
                  from: z
                    .string()
                    .describe('출발 상태명. 초기 진입은 "[*]"'),
                  to: z.string().describe('도착 상태명. 종료는 "[*]"'),
                  on: z
                    .string()
                    .optional()
                    .describe('전이를 유발하는 이벤트/액션 라벨'),
                }),
              )
              .describe('상태 전이 목록'),
          })
          .nullish()
          .describe(
            '상태 생명주기. 상태(status/state)를 갖는 엔티티만. 대시보드가 mermaid stateDiagram으로 렌더한다. 재호출 시 미지정이면 기존 유지, null이면 제거.',
          ),
        status: z.enum(DOMAIN_STATUS).optional().describe('생략 시 draft(초안)'),
      },
      async (args) =>
        json(
          await this.domains.upsert(args.projectId as string, {
            name: args.name as string,
            description: args.description as string | undefined,
            columns: args.columns as DomainColumn[],
            lifecycle: args.lifecycle as DomainLifecycle | null | undefined,
            status: args.status as DomainStatus | undefined,
          }),
        ),
    );

    this.tool(
      server,
      'delete_domain',
      '특정 도메인을 삭제한다. 되돌릴 수 없으므로 사용자가 명시적으로 요청할 때만 사용하라.',
      { domainId: z.string() },
      async (args) => {
        await this.domains.remove(args.domainId as string);
        return json({ deleted: args.domainId as string });
      },
    );

    this.tool(
      server,
      'create_design',
      '디자인 시스템을 적재한다(앱마다 하나, upsert). applicationId를 주면 그 앱 전용, 생략하면 프로젝트 공통(자기 디자인이 없는 앱이 이어받음). 메인 컬러에서 도출한 전체 토큰(brand/neutral/semantic/타이포/간격/라운드)을 넣는다. 색은 hex(#RRGGBB). 첫 설계는 status 생략해 draft.',
      {
        projectId: z.string(),
        applicationId: z
          .string()
          .optional()
          .describe('이 디자인이 속한 앱 id. 생략하면 프로젝트 공통'),
        tokens: z.object({
          brand: z.object({
            main: z.string(),
            mainHover: z.string(),
            mainSoft: z.string(),
            sub: z.string(),
            subSoft: z.string(),
          }),
          neutral: z.object({
            bg: z.string(),
            surface: z.string(),
            surface2: z.string(),
            border: z.string(),
            text: z.string(),
            muted: z.string(),
          }),
          semantic: z.object({
            success: z.string(),
            warning: z.string(),
            danger: z.string(),
            info: z.string(),
          }),
          fontHeading: z.string(),
          fontBody: z.string(),
          typeScale: z.array(
            z.object({
              name: z.string(),
              size: z.number(),
              weight: z.number(),
              lineHeight: z.number(),
            }),
          ),
          spacing: z.array(z.number()),
          radius: z.object({
            sm: z.number(),
            md: z.number(),
            lg: z.number(),
            full: z.number(),
          }),
          mood: z.string().optional(),
        }),
        status: z.enum(DOMAIN_STATUS).optional(),
      },
      async (args) =>
        json(
          await this.designs.upsert(args.projectId as string, {
            applicationId: (args.applicationId as string | undefined) ?? null,
            tokens: args.tokens as DesignTokens,
            status: args.status as DomainStatus | undefined,
          }),
        ),
    );

    this.tool(
      server,
      'get_design',
      '디자인 시스템(토큰)을 반환한다. applicationId를 주면 그 앱에 적용되는 디자인(앱 전용, 없으면 공통을 이어받고 inherited=true), 생략하면 프로젝트 공통. 없으면 design=null.',
      {
        projectId: z.string(),
        applicationId: z.string().optional().describe('앱 id (생략하면 공통)'),
      },
      async (args) =>
        json(
          await this.designs.resolve(
            args.projectId as string,
            args.applicationId as string | undefined,
          ),
        ),
    );

    this.tool(
      server,
      'create_issue',
      '이슈를 등록한다. type으로 에픽(상위)/태스크(하위)를 명시한다(에픽=type "epic", 하위 작업=type "task", 기본 task). parentId로 이슈 트리를 구성한다. planId로 파생 기획을, screenId로 관련 와이어프레임 화면(data-screen id)을, domainId로 관련 도메인을 연동한다.',
      {
        projectId: z.string(),
        title: z.string(),
        body: z.string(),
        type: z.enum(ISSUE_TYPE).optional().describe('epic 또는 task (기본 task)'),
        value: z
          .enum(ISSUE_LEVEL)
          .optional()
          .describe('가치 low/medium/high — 우선순위는 value/effort로 산출됨'),
        effort: z
          .enum(ISSUE_LEVEL)
          .optional()
          .describe('노력 low/medium/high'),
        priority: z.enum(ISSUE_PRIORITY).optional(),
        labels: z.array(z.string()).optional(),
        parentId: z
          .string()
          .optional()
          .describe('부모 에픽의 id(cuid) 또는 사람 키(예: CH-1)'),
        planId: z
          .string()
          .optional()
          .describe(
            '파생된 기획의 id. 기획 확정 가드가 예외 없이 적용되므로 사실상 필수 — 연결하지 않으면 이 이슈는 in_progress/done으로 전이할 수 없다.',
          ),
        screenId: z
          .string()
          .optional()
          .describe(
            '관련 화면 — 와이어프레임의 data-screen 값. 쓸 수 있는 값은 list_wireframes/get_project_context 응답의 screens 목록뿐이며, 없는 id를 주면 거부된다.',
          ),
        domainId: z.string().optional().describe('관련 도메인의 id'),
        applicationId: z
          .string()
          .optional()
          .describe('소속 애플리케이션 id. 보통 연동한 기획(planId)의 앱과 같다.'),
      },
      async (args) =>
        json(
          await this.issues.create(args.projectId as string, {
            title: args.title as string,
            body: args.body as string,
            type: args.type as IssueType | undefined,
            value: args.value as IssueLevel | undefined,
            effort: args.effort as IssueLevel | undefined,
            priority: args.priority as IssuePriority | undefined,
            labels: args.labels as string[] | undefined,
            parentId: args.parentId as string | undefined,
            planId: args.planId as string | undefined,
            screenId: args.screenId as string | undefined,
            domainId: args.domainId as string | undefined,
            applicationId: args.applicationId as string | undefined,
          }),
        ),
    );

    this.tool(
      server,
      'update_issue_status',
      '이슈 상태를 전이한다 (todo→in_progress→done 등). 코딩 진행에 따라 호출. ⚠️ 기획 확정 가드(예외 없음): 이슈의 기획이 approved가 아니거나 기획이 아예 연결돼 있지 않으면 in_progress/done 전이가 거부된다 — 확정된 기획의 이슈만 착수(코드 작성)할 수 있다.',
      {
        issueId: z
          .string()
          .describe('이슈 id(cuid) 또는 사람 키(예: CH-12) 둘 다 가능'),
        status: z.enum(ISSUE_STATUS),
        version: VERSION_OPTIONAL,
      },
      // 기획 확정 가드는 issues.update가 전 경로 공통으로 강제한다.
      async (args) =>
        json(
          await this.issues.update(
            args.issueId as string,
            { status: args.status as IssueStatus },
            args.version as number | undefined,
          ),
        ),
    );

    this.tool(
      server,
      'link_issue',
      '기존 이슈에 파생 기획(planId)·관련 화면(screenId)·관련 도메인(domainId)을 연동한다. 링크를 소급 보강할 때 사용. 주지 않은 필드는 그대로 유지된다.',
      {
        issueId: z.string(),
        planId: z.string().optional().describe('파생된 기획의 id'),
        screenId: z
          .string()
          .optional()
          .describe('관련 화면 — 프로토타입의 data-screen 값'),
        domainId: z.string().optional().describe('관련 도메인의 id'),
        version: VERSION_OPTIONAL,
      },
      async (args) =>
        json(
          await this.issues.update(
            args.issueId as string,
            {
              planId: args.planId as string | undefined,
              screenId: args.screenId as string | undefined,
              domainId: args.domainId as string | undefined,
            },
            args.version as number | undefined,
          ),
        ),
    );

    this.tool(
      server,
      'update_issue',
      '이슈의 제목·본문·타입(epic/task)·가치(value)·노력(effort)·라벨·부모를 수정한다. value/effort를 바꾸면 우선순위가 자동 재산출된다. (상태 변경은 update_issue_status, 연동은 link_issue.) 주지 않은 필드는 유지된다. ⚠️ 낙관적 잠금: 수정의 근거로 읽은 이슈의 version을 반드시 넘긴다(get_issue/get_project_context/list_issues 응답의 version). 그사이 대시보드나 다른 세션이 고쳤으면 충돌로 거부된다 — 그때는 다시 읽고 그 변경을 보존하도록 병합한 뒤 새 version으로 재시도하라.',
      {
        issueId: z.string(),
        version: VERSION_REQUIRED,
        title: z.string().optional(),
        body: z.string().optional(),
        type: z.enum(ISSUE_TYPE).optional().describe('epic 또는 task'),
        value: z.enum(ISSUE_LEVEL).optional().describe('가치 low/medium/high'),
        effort: z.enum(ISSUE_LEVEL).optional().describe('노력 low/medium/high'),
        priority: z.enum(ISSUE_PRIORITY).optional(),
        labels: z.array(z.string()).optional(),
        parentId: z.string().optional(),
      },
      async (args) =>
        json(
          await this.issues.update(
            args.issueId as string,
            {
              title: args.title as string | undefined,
              body: args.body as string | undefined,
              type: args.type as IssueType | undefined,
              value: args.value as IssueLevel | undefined,
              effort: args.effort as IssueLevel | undefined,
              priority: args.priority as IssuePriority | undefined,
              labels: args.labels as string[] | undefined,
              parentId: args.parentId as string | undefined,
            },
            args.version as number,
          ),
        ),
    );

    this.tool(
      server,
      'delete_issue',
      '이슈를 삭제한다. 되돌릴 수 없으므로 사용자가 명시적으로 요청할 때만 사용하라. 생성/진행 과정에서 자동으로 호출하지 마라.',
      { issueId: z.string() },
      async (args) => {
        await this.issues.remove(args.issueId as string);
        return json({ deleted: args.issueId as string });
      },
    );

    this.tool(
      server,
      'update_plan',
      '기존 기획서 작업본을 수정한다(덮어쓰기). 초안 편집은 버전을 쌓지 않아 잦은 수정에 효율적이다. status를 "approved"로 바꾸면 그 시점이 자동으로 마일스톤 버전이 된다. 기획 개정은 create_plan(새 기획)이 아니라 이 툴을 써라. 주지 않은 필드는 유지된다. ⚠️ 낙관적 잠금: title/content를 바꿀 때는 수정의 근거로 읽은 기획의 version이 필수다(get_plan/get_project_context 응답). 그사이 다른 곳에서 고쳤으면 충돌로 거부된다 — 다시 읽고 병합한 뒤 재시도하라. status만 바꿀 때는 생략할 수 있다. 연결된 이슈가 있는 기획의 title/content를 바꾸면 응답의 needsSync가 true가 된다 — 그때는 사용자에게 /ib-sync로 이슈를 다시 맞추자고 안내하라(진행 중 이슈는 그대로 둔다).',
      {
        planId: z.string(),
        title: z.string().optional(),
        content: z.string().optional().describe('마크다운 기획서 본문(전체 교체)'),
        status: z.enum(PLAN_STATUS).optional(),
        version: VERSION_OPTIONAL.describe(
          '수정의 근거로 읽은 기획의 version. title/content를 바꿀 때는 필수',
        ),
      },
      async (args) => {
        const version = args.version as number | undefined;
        // 본문 덮어쓰기는 반드시 잠금을 건다 — 대시보드 편집을 무음으로 지우지 않도록.
        if (
          version === undefined &&
          (args.title !== undefined || args.content !== undefined)
        ) {
          throw new Error(
            'update_plan으로 title/content를 바꿀 때는 version이 필수입니다. ' +
              'get_plan으로 최신 기획을 읽고 그 version을 넘기세요.',
          );
        }
        return json(
          await this.plans.update(
            args.planId as string,
            {
              title: args.title as string | undefined,
              content: args.content as string | undefined,
              status: args.status as PlanStatus | undefined,
            },
            version,
          ),
        );
      },
    );

    this.tool(
      server,
      'mark_plan_synced',
      '기획의 재동기화 신호(needsSync)를 끈다. /ib-sync가 그 기획의 이슈·도메인·화면을 기획에 맞춘 뒤(사용자가 고른 반영까지 끝낸 뒤) 마지막에 호출한다. version은 동기화의 근거로 읽은 기획의 version이다 — 그사이 기획이 또 바뀌었으면 새 변경이 반영되지 않았으므로 충돌로 거부된다(다시 점검하라).',
      {
        planId: z.string(),
        version: VERSION_REQUIRED,
      },
      async (args) =>
        json(
          await this.plans.markSynced(
            args.planId as string,
            args.version as number,
          ),
        ),
    );

    this.tool(
      server,
      'snapshot_plan',
      '현재 기획 작업본을 마일스톤 버전으로 고정한다(이력에 새 버전 추가). **승인된(approved) 기획만 대상** — 초안(draft)은 이력을 남기지 않는다(확정 후 사용). 승인본의 의미 있는 시점(범위 확정 등)에만 사용하라.',
      {
        planId: z.string(),
        label: z
          .string()
          .optional()
          .describe('버전 이름/사유 (예: "MVP 범위 확정")'),
      },
      async (args) =>
        json(
          await this.plans.createSnapshot(
            args.planId as string,
            args.label as string | undefined,
          ),
        ),
    );
  }
}
