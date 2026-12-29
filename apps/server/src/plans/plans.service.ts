import {
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import type {
  CreatePlanDto,
  Plan,
  PlanVersion,
  UpdatePlanDto,
} from '@issue-board/shared';
import type { Plan as PrismaPlan } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  ActivityService,
  DEFAULT_TZ,
  todayInTz,
} from '../activity/activity.service';
import { IssuesService } from '../issues/issues.service';
import { PlanSyncService } from './plan-sync.service';
import { toPlan, toPlanVersion } from '../common/mappers';
import { isRecordNotFound, versionConflict } from '../common/optimistic-lock';
import { assertProjectRefs } from '../common/project-refs';
import { assertEnum } from '../common/enum-guard';
import { requiredText } from '../common/text-guard';
import { currentSource } from '../common/request-context';
import { PLAN_STATUS } from '@issue-board/shared';

@Injectable()
export class PlansService {
  private readonly logger = new Logger(PlansService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly activity: ActivityService,
    private readonly issues: IssuesService,
    private readonly planSync: PlanSyncService,
  ) {}

  async listByProject(projectId: string): Promise<Plan[]> {
    const rows = await this.prisma.plan.findMany({
      where: { projectId },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map(toPlan);
  }

  async get(id: string): Promise<Plan> {
    const row = await this.prisma.plan.findUnique({ where: { id } });
    if (!row) throw new NotFoundException(`Plan ${id} not found`);
    return toPlan(row);
  }

  /** 기획 변경 이력 (버전 내림차순, 최신 먼저) */
  async listVersions(planId: string): Promise<PlanVersion[]> {
    const rows = await this.prisma.planVersion.findMany({
      where: { planId },
      orderBy: { version: 'desc' },
    });
    return rows.map(toPlanVersion);
  }

  /** 신규 기획. 초안 작업본으로 시작하며 마일스톤 스냅샷은 만들지 않는다. */
  async create(projectId: string, dto: CreatePlanDto): Promise<Plan> {
    requiredText('기획 제목', dto.title, 500);
    assertEnum('status', dto.status, PLAN_STATUS);
    await assertProjectRefs(this.prisma, projectId, {
      applicationId: dto.applicationId,
    });
    const row = await this.prisma.plan.create({
      data: {
        projectId,
        title: dto.title,
        content: dto.content,
        status: dto.status ?? 'draft',
        applicationId: dto.applicationId ?? null,
      },
    });
    const plan = toPlan(row);
    await this.activity.record({
      projectId,
      entityType: 'plan',
      entityId: plan.id,
      action: 'created',
      title: plan.title,
    });
    return plan;
  }

  /**
   * 작업본 덮어쓰기. 이력(버전)은 **승인된 기획에만** 남긴다:
   * - draft 편집: 스냅샷 없음 (초안은 자유롭게 다듬는다 — 버전이 쌓이지 않음)
   * - draft→approved 전이: 승인 시점을 마일스톤 스냅샷("승인")
   * - 이미 approved인 기획의 제목/본문 변경: 변경 결과를 이력으로 스냅샷("수정")
   * (Plan.version은 낙관적 잠금용 카운터로만 증가; 마일스톤 번호와 무관)
   */
  async update(
    id: string,
    dto: UpdatePlanDto,
    expectedVersion?: number,
  ): Promise<Plan> {
    requiredText('기획 제목', dto.title, 500);
    assertEnum('status', dto.status, PLAN_STATUS);
    const current = await this.prisma.plan.findUnique({ where: { id } });
    if (!current) throw new NotFoundException(`Plan ${id} not found`);
    if (dto.applicationId !== current.applicationId) {
      await assertProjectRefs(this.prisma, current.projectId, {
        applicationId: dto.applicationId,
      });
    }
    // 빠른 실패용 사전 확인. 진짜 보장은 아래 조건부 update(where에 version)가 한다.
    if (expectedVersion !== undefined && current.version !== expectedVersion) {
      throw versionConflict(
        `기획 "${current.title}"`,
        expectedVersion,
        current.version,
      );
    }
    const contentChanged =
      (dto.title !== undefined && dto.title !== current.title) ||
      (dto.content !== undefined && dto.content !== current.content);
    // 이슈는 기획에서 파생된다. 이슈가 달린 기획의 제목·본문이 바뀌면 이슈가 어긋났을 수
    // 있으므로 재동기화 신호를 켠다(확정을 되돌린 뒤 다시 고치는 경우 포함). 상태만 바꾸는
    // 것(확정·되돌리기)은 내용이 그대로라 켜지 않는다. 진행 중 이슈는 건드리지 않는다.
    const linkedIssues = contentChanged
      ? await this.prisma.issue.count({ where: { planId: id } })
      : 0;
    const sync =
      linkedIssues > 0
        ? {
            needsSync: true,
            syncReason:
              `${current.status === 'approved' ? '확정본' : '초안'} 수정 ` +
              `(${todayInTz(DEFAULT_TZ)}) — 연결된 이슈 ${linkedIssues}개가 기획과 어긋났을 수 있습니다`,
            // 신호가 이미 켜져 있으면 그대로 둔다 — 이슈는 아직 그때의 기획에 맞춰져 있다.
            ...(current.needsSync
              ? {}
              : {
                  syncBase: JSON.stringify({
                    title: current.title,
                    content: current.content,
                    at: new Date().toISOString(),
                  }),
                }),
          }
        : {};
    const row = await this.prisma.plan
      .update({
        where:
          expectedVersion !== undefined
            ? { id, version: expectedVersion }
            : { id },
        data: {
          title: dto.title,
          content: dto.content,
          status: dto.status,
          applicationId: dto.applicationId,
          ...sync,
          version: { increment: 1 },
        },
      })
      .catch((err: unknown) => {
        if (expectedVersion !== undefined && isRecordNotFound(err)) {
          throw versionConflict(`기획 "${current.title}"`, expectedVersion);
        }
        throw err;
      });

    const byUser = currentSource() === 'user';
    const becameApproved =
      dto.status === 'approved' && current.status !== 'approved';
    // 초안 편집은 이력을 남기지 않는다. 승인 전이·승인본 변경만 스냅샷.
    if (becameApproved) {
      await this.snapshot(row, '승인');
    } else if (current.status === 'approved' && contentChanged) {
      await this.snapshot(row, byUser ? '직접 수정' : '수정');
    }

    const plan = toPlan(row);
    const statusChanged = current.status !== row.status;
    await this.activity.record({
      projectId: plan.projectId,
      entityType: 'plan',
      entityId: plan.id,
      action: statusChanged ? 'status_changed' : 'updated',
      title: plan.title,
      changes: statusChanged
        ? { status: { from: current.status, to: row.status } }
        : null,
    });
    // 사람이 확정본을 저장하거나, 고친 초안을 확정하면 이슈를 맞춘다. 에이전트의 수정은 그
    // 세션이 /ib-sync로 이어서 맞추므로 여기서 겹쳐 돌리지 않는다.
    if (
      byUser &&
      row.status === 'approved' &&
      row.needsSync &&
      (contentChanged || becameApproved)
    ) {
      // 저장은 이미 끝났다. 시작에 실패해도 저장을 실패로 알리지 않는다(신호는 켜져 있다).
      await this.planSync
        .start(id)
        .catch((err) => this.logger.error(`이슈 맞춤 시작 실패: ${String(err)}`));
    }
    return plan;
  }

  /** 명시적 마일스톤 스냅샷 (현재 작업본을 새 버전으로 고정). 승인된 기획만 대상. */
  async createSnapshot(planId: string, label?: string): Promise<Plan> {
    const row = await this.prisma.plan.findUnique({ where: { id: planId } });
    if (!row) throw new NotFoundException(`Plan ${planId} not found`);
    // 초안(draft)은 이력을 남기지 않는다 — 승인된 기획만 버저닝한다.
    if (row.status !== 'approved') {
      throw new ForbiddenException(
        `초안(현재: ${row.status}) 기획은 스냅샷하지 않습니다. 기획을 확정(approved)한 뒤 이력을 남기세요.`,
      );
    }
    await this.snapshot(row, label);
    await this.activity.record({
      projectId: row.projectId,
      entityType: 'plan',
      entityId: planId,
      action: 'snapshot',
      title: row.title,
      changes: label ? { label: { from: null, to: label } } : null,
    });
    return toPlan(row);
  }

  /**
   * 이슈 재동기화를 마쳤다고 표시한다(/ib-sync의 마지막 단계).
   * version은 **동기화의 근거로 읽은 기획의 version**이다. 그사이 기획이 또 바뀌었으면
   * 새 변경은 아직 이슈에 반영되지 않았으므로 끄지 않고 충돌로 거부한다.
   * 메타 표시일 뿐이라 version은 올리지 않는다(대시보드가 쥔 version을 낡게 만들지 않도록).
   */
  async markSynced(id: string, expectedVersion: number): Promise<Plan> {
    const current = await this.prisma.plan.findUnique({ where: { id } });
    if (!current) throw new NotFoundException(`Plan ${id} not found`);
    const { count } = await this.prisma.plan.updateMany({
      where: { id, version: expectedVersion },
      data: { needsSync: false, syncReason: null, syncBase: null },
    });
    if (count === 0) {
      throw versionConflict(
        `기획 "${current.title}"`,
        expectedVersion,
        current.version,
      );
    }
    // 이미 맞췄으니 진행 중이던 판정과 확인을 기다리던 제안은 더 볼 필요가 없다.
    await this.planSync.close(id);
    const row = await this.prisma.plan.findUniqueOrThrow({ where: { id } });
    if (current.needsSync) {
      await this.activity.record({
        projectId: row.projectId,
        entityType: 'plan',
        entityId: id,
        action: 'synced',
        title: row.title,
      });
    }
    return toPlan(row);
  }

  /**
   * 기획을 삭제한다. **연결된 이슈도 함께 삭제한다** — 이슈는 기획에서 파생되며, 기획이 없으면
   * 착수 가드에 막혀 영영 진행할 수 없는 고아가 된다. 지운 이슈 수를 돌려준다.
   * 지운 이슈의 하위 중 다른 기획에 속한 것은 남고 상위 연결만 풀린다(FK SetNull).
   */
  async remove(id: string): Promise<{ deletedIssues: number }> {
    const row = await this.prisma.plan.findUnique({ where: { id } });
    if (!row) throw new NotFoundException(`Plan ${id} not found`);
    const removed = await this.prisma.$transaction(async (tx) => {
      const issues = await tx.issue.findMany({
        where: { planId: id },
        select: { id: true, title: true, parentId: true },
      });
      await tx.issue.deleteMany({ where: { planId: id } });
      await tx.plan.delete({ where: { id } });
      return issues;
    });
    await this.activity.record({
      projectId: row.projectId,
      entityType: 'plan',
      entityId: id,
      action: 'deleted',
      title: row.title,
      changes: removed.length
        ? { deletedIssues: { from: String(removed.length), to: null } }
        : null,
    });
    for (const issue of removed) {
      await this.activity.record({
        projectId: row.projectId,
        entityType: 'issue',
        entityId: issue.id,
        action: 'deleted',
        title: issue.title,
      });
    }
    // 남은 상위 이슈(다른 기획 소속)는 하위가 줄었으니 상태를 다시 산출한다.
    const removedIds = new Set(removed.map((i) => i.id));
    const survivingParents = [
      ...new Set(
        removed
          .map((i) => i.parentId)
          .filter((p): p is string => !!p && !removedIds.has(p)),
      ),
    ];
    await this.issues.recomputeAncestors(survivingParents);
    return { deletedIssues: removed.length };
  }

  /** 현재 작업본을 다음 마일스톤 번호로 스냅샷 */
  private async snapshot(plan: PrismaPlan, label?: string): Promise<void> {
    const latest = await this.prisma.planVersion.findFirst({
      where: { planId: plan.id },
      orderBy: { version: 'desc' },
      select: { version: true },
    });
    const version = (latest?.version ?? 0) + 1;
    await this.prisma.planVersion.create({
      data: {
        planId: plan.id,
        version,
        title: plan.title,
        content: plan.content,
        status: plan.status,
        label: label ?? null,
      },
    });
  }
}
