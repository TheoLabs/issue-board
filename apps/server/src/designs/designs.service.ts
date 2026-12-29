import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Design, UpsertDesignDto } from '@issue-board/shared';
import { PrismaService } from '../prisma/prisma.service';
import { ActivityService } from '../activity/activity.service';
import { toDesign } from '../common/mappers';

/**
 * 디자인 시스템 — 앱마다 하나. (projectId, applicationId) 기준 upsert.
 * applicationId가 null이면 프로젝트 공통 디자인이고, 자기 디자인이 없는 앱은 공통 디자인을 이어받는다.
 * ib-design이 메인 컬러에서 도출한 전체 토큰을 저장한다.
 */
@Injectable()
export class DesignsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly activity: ActivityService,
  ) {}

  /** 프로젝트의 모든 디자인 시스템 (공통 먼저, 그다음 앱) */
  async listByProject(projectId: string): Promise<Design[]> {
    const rows = await this.prisma.design.findMany({
      where: { projectId },
      orderBy: [{ createdAt: 'asc' }],
    });
    return rows
      .map(toDesign)
      .sort(
        (a, b) =>
          Number(a.applicationId !== null) - Number(b.applicationId !== null),
      );
  }

  /** 프로젝트 공통 디자인. 없으면 앱이 하나뿐인 경우 그 앱의 디자인 (하위 호환) */
  async getByProject(projectId: string): Promise<Design | null> {
    const all = await this.listByProject(projectId);
    return all.find((d) => d.applicationId === null) ?? (all.length === 1 ? all[0] : null);
  }

  /**
   * 앱에 적용되는 디자인 — 앱 자신의 것, 없으면 프로젝트 공통. applicationId를 생략하면 공통.
   * inherited는 공통 디자인을 이어받았는지.
   */
  async resolve(
    projectId: string,
    applicationId?: string | null,
  ): Promise<{ design: Design | null; inherited: boolean }> {
    const all = await this.listByProject(projectId);
    const shared = all.find((d) => d.applicationId === null) ?? null;
    if (!applicationId) return { design: shared, inherited: false };
    await this.assertApplication(projectId, applicationId);
    const own = all.find((d) => d.applicationId === applicationId);
    if (own) return { design: own, inherited: false };
    return { design: shared, inherited: shared !== null };
  }

  async get(id: string): Promise<Design> {
    const row = await this.prisma.design.findUnique({ where: { id } });
    if (!row) throw new NotFoundException(`Design ${id} not found`);
    return toDesign(row);
  }

  async upsert(projectId: string, dto: UpsertDesignDto): Promise<Design> {
    const applicationId = dto.applicationId ?? null;
    const appName = applicationId
      ? await this.assertApplication(projectId, applicationId)
      : null;
    const existing = await this.prisma.design.findFirst({
      where: { projectId, applicationId },
      select: { id: true },
    });
    const tokens = JSON.stringify(dto.tokens ?? {});
    const row = existing
      ? await this.prisma.design.update({
          where: { id: existing.id },
          data: { tokens, ...(dto.status ? { status: dto.status } : {}) },
        })
      : await this.prisma.design.create({
          data: { projectId, applicationId, tokens, status: dto.status ?? 'draft' },
        });
    const design = toDesign(row);
    await this.activity.record({
      projectId,
      entityType: 'design',
      entityId: design.id,
      action: existing ? 'updated' : 'created',
      title: appName ? `디자인 시스템 · ${appName}` : '디자인 시스템',
    });
    return design;
  }

  async remove(projectId: string, applicationId?: string | null): Promise<void> {
    const row = await this.prisma.design.findFirst({
      where: { projectId, applicationId: applicationId ?? null },
    });
    if (!row) return;
    await this.prisma.design.delete({ where: { id: row.id } });
    await this.activity.record({
      projectId,
      entityType: 'design',
      entityId: row.id,
      action: 'deleted',
      title: '디자인 시스템',
    });
  }

  /** 앱이 이 프로젝트 소속인지 확인하고 이름을 돌려준다 */
  private async assertApplication(projectId: string, applicationId: string) {
    const app = await this.prisma.application.findUnique({
      where: { id: applicationId },
      select: { projectId: true, name: true },
    });
    if (!app || app.projectId !== projectId) {
      throw new BadRequestException(
        `applicationId ${applicationId} 는 이 프로젝트의 애플리케이션이 아닙니다.`,
      );
    }
    return app.name;
  }
}
