import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import type {
  CreatePlanDto,
  PlanChatMessage,
  UpdatePlanDto,
  WritePlanDto,
} from '@issue-board/shared';
import { PlansService } from './plans.service';
import { PlanChatService } from './plan-chat.service';
import { PlanSyncService } from './plan-sync.service';

@Controller()
export class PlansController {
  constructor(
    private readonly plans: PlansService,
    private readonly planSync: PlanSyncService,
    private readonly planChat: PlanChatService,
  ) {}

  @Get('projects/:projectId/plans')
  listByProject(@Param('projectId') projectId: string) {
    return this.plans.listByProject(projectId);
  }

  @Post('projects/:projectId/plans')
  create(
    @Param('projectId') projectId: string,
    @Body() dto: CreatePlanDto,
  ) {
    return this.plans.create(projectId, dto);
  }

  /** 대화로 기획 만들기 — 모자란 것을 되묻는다. */
  @Post('projects/:projectId/plan-chat')
  chat(
    @Param('projectId') projectId: string,
    @Body() dto: { messages: PlanChatMessage[] },
  ) {
    return this.planChat.reply(projectId, dto.messages);
  }

  /** 지금까지의 대화를 기획서로 정리해 초안으로 저장한다. */
  @Post('projects/:projectId/plan-chat/write')
  write(@Param('projectId') projectId: string, @Body() dto: WritePlanDto) {
    return this.planChat.write(projectId, dto);
  }

  @Get('plans/:id')
  get(@Param('id') id: string) {
    return this.plans.get(id);
  }

  @Get('plans/:id/versions')
  listVersions(@Param('id') id: string) {
    return this.plans.listVersions(id);
  }

  /** 현재 작업본을 마일스톤 버전으로 저장 */
  @Post('plans/:id/snapshot')
  snapshot(@Param('id') id: string, @Body() body: { label?: string }) {
    return this.plans.createSnapshot(id, body?.label);
  }

  /** If-Match 헤더로 낙관적 잠금 */
  @Patch('plans/:id')
  update(
    @Param('id') id: string,
    @Body() dto: UpdatePlanDto,
    @Headers('if-match') ifMatch?: string,
  ) {
    const expectedVersion = ifMatch ? Number(ifMatch) : undefined;
    return this.plans.update(id, dto, expectedVersion);
  }

  /** 이 기획의 마지막 이슈 맞춤 결과. 없으면 null */
  @Get('plans/:id/sync')
  async sync(@Param('id') id: string) {
    return { sync: await this.planSync.latest(id) };
  }

  /** 이슈 맞춤을 (다시) 시작한다. 결과는 plan:changed 이벤트 뒤 위 GET으로 읽는다. */
  @Post('plans/:id/sync')
  async startSync(@Param('id') id: string) {
    await this.planSync.start(id);
  }

  /** "이슈에 영향 없음" — 이슈는 그대로 두고 재동기화 신호만 끈다. */
  @Post('plans/:id/synced')
  markSynced(@Param('id') id: string, @Headers('if-match') ifMatch: string) {
    return this.plans.markSynced(id, Number(ifMatch));
  }

  @Post('sync-changes/:id/apply')
  applyChange(@Param('id') id: string) {
    return this.planSync.apply(id);
  }

  @Post('sync-changes/:id/dismiss')
  dismissChange(@Param('id') id: string) {
    return this.planSync.dismiss(id);
  }

  @Post('sync-changes/:id/revert')
  revertChange(@Param('id') id: string) {
    return this.planSync.revert(id);
  }

  @Delete('plans/:id')
  remove(@Param('id') id: string) {
    return this.plans.remove(id);
  }
}
