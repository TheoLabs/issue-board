import {
  BadRequestException,
  Body,
  Controller,
  Param,
  Post,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import type { ChatEvent, ChatRequest } from '@issue-board/shared';
import { ChatService } from './chat.service';
import { ProjectsService } from '../projects/projects.service';

const MAX_MESSAGE = 20_000;
const UUID_RE = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const ID_RE = /^[\w-]{1,64}$/;

@Controller()
export class ChatController {
  constructor(
    private readonly chat: ChatService,
    private readonly projects: ProjectsService,
  ) {}

  /** 대시보드 대화 한 턴. 응답은 한 줄에 ChatEvent 하나씩(NDJSON) 흘려보낸다. */
  @Post('projects/:projectId/chat')
  async send(
    @Param('projectId') projectId: string,
    @Body() dto: ChatRequest,
    @Res() res: Response,
  ): Promise<void> {
    const message = typeof dto?.message === 'string' ? dto.message.trim() : '';
    if (!message) throw new BadRequestException('message가 비어 있습니다.');
    if (message.length > MAX_MESSAGE) {
      throw new BadRequestException(
        `메시지가 너무 깁니다 (최대 ${MAX_MESSAGE}자).`,
      );
    }
    // sessionId는 CLI 인자로 들어가므로 형식을 엄격히 본다(옵션 주입 방지).
    if (
      dto.sessionId != null &&
      (typeof dto.sessionId !== 'string' || !UUID_RE.test(dto.sessionId))
    ) {
      throw new BadRequestException('sessionId 형식이 올바르지 않습니다.');
    }
    const context: Record<string, string> = {};
    for (const key of ['applicationId', 'planId', 'issueId'] as const) {
      const value = dto.context?.[key];
      if (typeof value === 'string' && ID_RE.test(value)) context[key] = value;
    }
    const project = await this.projects.get(projectId);

    res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.flushHeaders();

    // 사용자가 중단하거나 창을 닫으면 CLI도 멈춘다.
    const abort = new AbortController();
    res.on('close', () => abort.abort());
    const emit = (event: ChatEvent): void => {
      if (!res.writableEnded && !res.destroyed) {
        res.write(`${JSON.stringify(event)}\n`);
      }
    };
    await this.chat.run(
      project,
      { message, sessionId: dto.sessionId ?? null, context },
      emit,
      abort.signal,
    );
    res.end();
  }
}
