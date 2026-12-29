import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DOMAIN_STATUS } from '@issue-board/shared';
import type {
  Domain,
  DomainColumn,
  UpdateDomainDto,
  UpsertDomainDto,
} from '@issue-board/shared';
import { PrismaService } from '../prisma/prisma.service';
import { ActivityService } from '../activity/activity.service';
import { toDomain } from '../common/mappers';
import { assertEnum } from '../common/enum-guard';
import { versionConflict } from '../common/optimistic-lock';
import { optionalText, requiredText } from '../common/text-guard';

/**
 * 도메인(엔티티/테이블 정의). 편집형 upsert — 프로젝트 내 name 기준으로
 * 재호출 시 갱신한다. 첫 생성은 status="draft"(초안).
 */
@Injectable()
export class DomainsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly activity: ActivityService,
  ) {}

  async listByProject(projectId: string): Promise<Domain[]> {
    const rows = await this.prisma.domain.findMany({
      where: { projectId },
      orderBy: { name: 'asc' },
    });
    return rows.map(toDomain);
  }

  async get(id: string): Promise<Domain> {
    const row = await this.prisma.domain.findUnique({ where: { id } });
    if (!row) throw new NotFoundException(`Domain ${id} not found`);
    return toDomain(row);
  }

  /** name 기준 upsert. 기존 있으면 갱신(status는 명시된 경우만 변경). */
  async upsert(projectId: string, dto: UpsertDomainDto): Promise<Domain> {
    const existing = await this.prisma.domain.findUnique({
      where: { projectId_name: { projectId, name: dto.name } },
      select: { id: true },
    });
    const columns = JSON.stringify(dto.columns ?? []);
    // lifecycle: 미지정(undefined)이면 갱신 시 기존값 유지, 명시적 null이면 제거.
    const lifecycle =
      dto.lifecycle === undefined
        ? undefined
        : dto.lifecycle === null
          ? null
          : JSON.stringify(dto.lifecycle);
    const row = await this.prisma.domain.upsert({
      where: { projectId_name: { projectId, name: dto.name } },
      create: {
        projectId,
        name: dto.name,
        description: dto.description ?? null,
        columns,
        lifecycle: lifecycle ?? null,
        status: dto.status ?? 'draft',
      },
      update: {
        description: dto.description ?? null,
        columns,
        ...(lifecycle !== undefined ? { lifecycle } : {}),
        ...(dto.status ? { status: dto.status } : {}),
      },
    });
    const domain = toDomain(row);
    await this.activity.record({
      projectId,
      entityType: 'domain',
      entityId: domain.id,
      action: existing ? 'updated' : 'created',
      title: domain.name,
    });
    return domain;
  }

  /** 대시보드에서 추가. upsert와 달리 같은 이름이 있으면 덮어쓰지 않고 거부한다. */
  async create(projectId: string, dto: UpsertDomainDto): Promise<Domain> {
    assertEnum('status', dto.status, DOMAIN_STATUS);
    const name = requiredText('도메인 이름', dto.name ?? '');
    await this.assertNameFree(projectId, name);
    return this.upsert(projectId, {
      ...dto,
      name,
      columns: cleanColumns(dto.columns ?? []),
    });
  }

  /** 대시보드에서 수정. expected는 근거로 읽은 updatedAt — 그사이 바뀌었으면 충돌로 거부한다. */
  async update(
    id: string,
    dto: UpdateDomainDto,
    expected?: string,
  ): Promise<Domain> {
    assertEnum('status', dto.status, DOMAIN_STATUS);
    const current = await this.prisma.domain.findUnique({ where: { id } });
    if (!current) throw new NotFoundException(`Domain ${id} not found`);
    const name = requiredText('도메인 이름', dto.name);
    if (name && name !== current.name) {
      await this.assertNameFree(current.projectId, name, id);
    }
    const at = expected ? new Date(expected) : current.updatedAt;
    if (Number.isNaN(at.getTime())) {
      throw new BadRequestException('If-Match 형식이 올바르지 않습니다.');
    }
    const { count } = await this.prisma.domain.updateMany({
      where: { id, updatedAt: at },
      data: {
        name,
        description: optionalText(dto.description),
        columns: dto.columns && JSON.stringify(cleanColumns(dto.columns)),
        status: dto.status,
      },
    });
    if (count === 0) throw versionConflict(`도메인 "${current.name}"`);
    const row = await this.prisma.domain.findUniqueOrThrow({ where: { id } });
    await this.activity.record({
      projectId: row.projectId,
      entityType: 'domain',
      entityId: id,
      action: 'updated',
      title: row.name,
    });
    return toDomain(row);
  }

  private async assertNameFree(
    projectId: string,
    name: string,
    exceptId?: string,
  ): Promise<void> {
    const other = await this.prisma.domain.findUnique({
      where: { projectId_name: { projectId, name } },
      select: { id: true },
    });
    if (other && other.id !== exceptId) {
      throw new BadRequestException(`"${name}" 도메인이 이미 있습니다.`);
    }
  }

  async remove(id: string): Promise<void> {
    const row = await this.prisma.domain.findUnique({ where: { id } });
    if (!row) throw new NotFoundException(`Domain ${id} not found`);
    await this.prisma.domain.delete({ where: { id } });
    await this.activity.record({
      projectId: row.projectId,
      entityType: 'domain',
      entityId: id,
      action: 'deleted',
      title: row.name,
    });
  }
}

function cleanColumns(columns: DomainColumn[]): DomainColumn[] {
  if (!Array.isArray(columns)) {
    throw new BadRequestException('columns는 배열이어야 합니다.');
  }
  return columns.map((c) => ({
    name: requiredText('컬럼 이름', String(c?.name ?? '')),
    type: String(c.type ?? '').trim(),
    constraints: optionalText(c.constraints) ?? undefined,
    description: optionalText(c.description) ?? undefined,
  }));
}
