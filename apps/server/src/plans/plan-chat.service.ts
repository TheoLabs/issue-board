import {
  BadGatewayException,
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import type {
  Plan,
  PlanChatMessage,
  PlanChatReply,
  WritePlanDto,
} from '@issue-board/shared';
import { readSpec } from '../common/agent-spec';
import { runClaudeJson } from '../common/claude-cli';
import { assertProjectRefs } from '../common/project-refs';
import { PrismaService } from '../prisma/prisma.service';
import { PlansService } from './plans.service';

const ASK_TIMEOUT_MS = 120_000;
const WRITE_TIMEOUT_MS = 300_000;
const MAX_CHARS = 100_000;

/**
 * 대화로 기획을 만든다. 사람은 아는 것을 말하고, Claude는 모자란 것만 되묻다가 규격에 맞는
 * 기획서로 정리한다. 대화는 웹이 들고 있다가 매번 통째로 보낸다 — 서버는 저장하지 않는다.
 */
@Injectable()
export class PlanChatService {
  private readonly logger = new Logger(PlanChatService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly plans: PlansService,
  ) {}

  /** 다음 질문. 더 물을 것이 없으면 ready다. */
  async reply(
    projectId: string,
    messages: PlanChatMessage[],
  ): Promise<PlanChatReply> {
    const talk = formatTalk(messages);
    const asked = messages.filter((m) => m.role === 'assistant').length;
    return this.ask<PlanChatReply>(
      [
        '너는 기획자다. 사용자가 만들고 싶은 것을 말하면, 기획서를 쓰는 데 모자란 것만 되물어라. 기획서는 나중에 따로 쓴다.',
        '',
        '- 먼저 message에 네가 이해한 내용을 한두 문장으로 짚어라. 이미 들은 것을 길게 되풀이하지 마라.',
        '- questions는 **답에 따라 만들 것이 달라지는 것만** 한 번에 최대 3개. 사용자가 말했거나 문맥으로 알 수 있는 것은 묻지 마라.',
        '- 질문은 개발을 모르는 사람도 바로 답할 수 있는 쉬운 우리말로. 기술, 데이터 구조, 기획서 양식을 묻지 마라.',
        '- options에는 고를 만한 짧은 답을 2~4개 넣는다. "모르겠다" 같은 답은 화면에 따로 있으니 넣지 마라.',
        '- 중요한 순서: 누가 쓰는지, 무엇을 할 수 있어야 하는지, 꼭 지킬 규칙, 이번에 안 할 것. 사소한 것은 묻지 않고 네가 가정한다(기획서에 가정이라고 적는다).',
        '- 쓸 만큼 알았으면 ready를 true로 하고 questions를 비운 뒤, message에 이제 기획서로 정리할 수 있다고 알려라.',
        ...(asked >= 3
          ? ['- 이미 여러 번 물었다. 정말 중요한 것이 빠지지 않았으면 ready로 마무리하라.']
          : []),
        '',
        ...(await this.background(projectId)),
        talk,
      ].join('\n'),
      REPLY_SCHEMA,
      ASK_TIMEOUT_MS,
    );
  }

  /** 지금까지의 대화로 기획서를 써서 초안으로 저장한다. */
  async write(projectId: string, dto: WritePlanDto): Promise<Plan> {
    const talk = formatTalk(dto.messages);
    // 오래 걸리는 작성을 마친 뒤에야 거절되지 않도록 먼저 확인한다.
    await assertProjectRefs(this.prisma, projectId, {
      applicationId: dto.applicationId,
    });
    const plan = await this.ask<{ title: string; content: string }>(
      [
        '너는 기획자다. 아래 대화를 바탕으로 기획서를 써라.',
        '',
        '- 사용자가 말한 것은 빠뜨리지 말고 담는다. 나중에 말한 것이 앞의 말과 다르면 나중 것을 따른다.',
        '- 사용자가 말하지 않은 것은 확정된 것처럼 쓰지 마라. 기획서에 꼭 필요하면 무난한 값을 제안하고 "(제안)"을 붙인 뒤, `## 9. 핵심 가정 / 미결 질문`에 모아 적는다.',
        '- 표는 빈 칸이나 빈 행 없이 채운다.',
        '- title은 기획의 이름이다. 짧게.',
        '- content는 `## 1. 개요 / 목적`부터 시작하는 마크다운이다. 맨 위의 `# <프로젝트명>`은 쓰지 마라(title이 따로 보인다).',
        '',
        '## 작성 규격',
        readSpec('plan-spec.md', FALLBACK_SPEC),
        '',
        ...(await this.background(projectId)),
        talk,
      ].join('\n'),
      PLAN_SCHEMA,
      WRITE_TIMEOUT_MS,
    );
    if (!plan.content.trim()) {
      throw new BadGatewayException('Claude가 빈 기획서를 돌려줬습니다. 다시 시도하세요.');
    }
    return this.plans.create(projectId, {
      title: plan.title.trim().slice(0, 500) || '새 기획',
      content: plan.content,
      applicationId: dto.applicationId ?? null,
    });
  }

  private async ask<T>(
    prompt: string,
    schema: object,
    timeoutMs: number,
  ): Promise<T> {
    try {
      return await runClaudeJson<T>(prompt, schema, timeoutMs);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.error(`기획 대화 실패: ${message}`);
      throw new BadGatewayException(message);
    }
  }

  /** 이미 정해진 것 — 다시 묻지 않고, 같은 대상을 다른 이름으로 부르지 않게 한다. */
  private async background(projectId: string): Promise<string[]> {
    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
      include: {
        plans: { select: { title: true, content: true } },
        domains: { select: { name: true, description: true } },
      },
    });
    if (!project) throw new NotFoundException(`Project ${projectId} not found`);
    return [
      '## 이 프로젝트에 이미 있는 것 (참고 자료. 용어는 여기 쓰인 이름을 따른다)',
      `프로젝트: ${project.name}${project.description ? ` — ${project.description}` : ''}`,
      ...project.plans.map((p) => {
        const terms = /^## 3\..*?(?=^## |(?![\s\S]))/ms.exec(p.content)?.[0];
        return `기획 "${p.title}"${terms ? `의 용어:\n${terms.trim()}` : ''}`;
      }),
      ...project.domains.map(
        (d) => `도메인 "${d.name}"${d.description ? ` — ${d.description}` : ''}`,
      ),
      '',
    ];
  }
}

/** 웹이 보낸 대화를 확인하고 글로 편다. */
function formatTalk(messages: PlanChatMessage[]): string {
  const valid =
    Array.isArray(messages) &&
    messages.every(
      (m) =>
        (m?.role === 'user' || m?.role === 'assistant') &&
        typeof m.text === 'string',
    );
  if (!valid || !messages.some((m) => m.role === 'user' && m.text.trim())) {
    throw new BadRequestException('만들고 싶은 것을 먼저 적어 주세요.');
  }
  const talk = messages
    .map((m) => {
      const questions = (m.questions ?? []).map((q) => `- ${q.text}`);
      return [
        m.role === 'user' ? '[사용자]' : '[기획자]',
        m.text,
        ...questions,
      ].join('\n');
    })
    .join('\n\n');
  if (talk.length > MAX_CHARS) {
    throw new BadRequestException(
      `대화가 너무 깁니다. ${MAX_CHARS.toLocaleString()}자까지 보낼 수 있습니다.`,
    );
  }
  return `## 대화\n${talk}`;
}

const REPLY_SCHEMA = {
  type: 'object',
  properties: {
    message: { type: 'string' },
    questions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          text: { type: 'string' },
          options: { type: 'array', items: { type: 'string' } },
        },
        required: ['text', 'options'],
        additionalProperties: false,
      },
    },
    ready: { type: 'boolean' },
  },
  required: ['message', 'questions', 'ready'],
  additionalProperties: false,
};

const PLAN_SCHEMA = {
  type: 'object',
  properties: { title: { type: 'string' }, content: { type: 'string' } },
  required: ['title', 'content'],
  additionalProperties: false,
};

const FALLBACK_SPEC = [
  '섹션을 이 순서·번호로 쓴다: `## 1. 개요 / 목적`, `## 2. 타깃 사용자 & 유스케이스`,',
  '`## 3. 핵심 개념 (용어 사전)`, `## 4. 핵심 기능 (MVP)`, `## 5. 범위 밖 (Out of Scope)`,',
  '`## 6. 비기능 요구사항`, `## 7. 성공 지표`, `## 8. 테스트 시나리오`, `## 9. 핵심 가정 / 미결 질문`.',
  '2·3·4·6·7·8은 표로, 1·5·9의 핵심은 이모지와 굵은 라벨로 시작하는 블록쿼트로 쓴다.',
  '4의 첫 열은 우선순위(높음/보통/낮음)다. 구현 기술은 쓰지 않는다.',
].join('\n');
