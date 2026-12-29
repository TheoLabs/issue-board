import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import type { CreateApplicationDto, UpdateApplicationDto } from '@issue-board/shared';
import { ApplicationsService } from './applications.service';

/** 대시보드용. MCP는 create_application(key 기준 upsert)을 쓴다. */
@Controller()
export class ApplicationsController {
  constructor(private readonly applications: ApplicationsService) {}

  @Get('projects/:projectId/applications')
  listByProject(@Param('projectId') projectId: string) {
    return this.applications.listByProject(projectId);
  }

  @Get('applications/:id')
  get(@Param('id') id: string) {
    return this.applications.get(id);
  }

  @Delete('applications/:id')
  remove(@Param('id') id: string) {
    return this.applications.remove(id);
  }

  @Post('projects/:projectId/applications')
  create(
    @Param('projectId') projectId: string,
    @Body() dto: CreateApplicationDto,
  ) {
    return this.applications.create(projectId, dto);
  }

  @Patch('applications/:id')
  update(@Param('id') id: string, @Body() dto: UpdateApplicationDto) {
    return this.applications.update(id, dto);
  }
}
