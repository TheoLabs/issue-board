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
import type { UpdateDomainDto, UpsertDomainDto } from '@issue-board/shared';
import { DomainsService } from './domains.service';

/** 대시보드용. MCP는 create_domain(이름 기준 upsert)을 쓴다. */
@Controller()
export class DomainsController {
  constructor(private readonly domains: DomainsService) {}

  @Get('projects/:projectId/domains')
  listByProject(@Param('projectId') projectId: string) {
    return this.domains.listByProject(projectId);
  }

  @Get('domains/:id')
  get(@Param('id') id: string) {
    return this.domains.get(id);
  }

  @Delete('domains/:id')
  remove(@Param('id') id: string) {
    return this.domains.remove(id);
  }

  @Post('projects/:projectId/domains')
  create(@Param('projectId') projectId: string, @Body() dto: UpsertDomainDto) {
    return this.domains.create(projectId, dto);
  }

  /** If-Match에는 근거로 읽은 updatedAt을 보낸다(도메인에는 version이 없다). */
  @Patch('domains/:id')
  update(
    @Param('id') id: string,
    @Body() dto: UpdateDomainDto,
    @Headers('if-match') ifMatch?: string,
  ) {
    return this.domains.update(id, dto, ifMatch);
  }
}
