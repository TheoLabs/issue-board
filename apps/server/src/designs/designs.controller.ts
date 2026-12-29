import { Controller, Get, Param, Query } from '@nestjs/common';
import { DesignsService } from './designs.service';

/** 조회. 생성/갱신은 MCP create_design(upsert)로. */
@Controller()
export class DesignsController {
  constructor(private readonly designs: DesignsService) {}

  /** 프로젝트의 모든 디자인 시스템 (공통 + 앱별) */
  @Get('projects/:projectId/designs')
  list(@Param('projectId') projectId: string) {
    return this.designs.listByProject(projectId);
  }

  /** applicationId를 주면 그 앱에 적용되는 디자인(없으면 공통), 생략하면 공통 */
  @Get('projects/:projectId/design')
  async get(
    @Param('projectId') projectId: string,
    @Query('applicationId') applicationId?: string,
  ) {
    if (!applicationId) return this.designs.getByProject(projectId);
    return (await this.designs.resolve(projectId, applicationId)).design;
  }
}
