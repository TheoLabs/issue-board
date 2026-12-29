import './load-env'; // 다른 어떤 import보다 먼저 — .env를 process.env로 로드
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { ValidationPipe, Logger } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Request, Response, NextFunction } from 'express';
import { AppModule } from './app.module';
import { requestContext } from './common/request-context';
import { localOnly } from './common/local-only';
import { PrismaExceptionFilter } from './common/prisma-exception.filter';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  // 기본 100KB는 긴 기획서·와이어프레임 HTML에 모자란다(한글은 글자당 3바이트).
  app.useBodyParser('json', { limit: '2mb' });

  // 인증이 없으므로 로컬 요청만 받는다. 프론트는 Vite 프록시(/api)를 거치므로 CORS는 열지 않는다.
  app.use(localOnly);

  // 활동 로그 주체 판별: /mcp 는 Claude(agent), 그 외 REST 는 웹 사용자(user).
  app.use((req: Request, _res: Response, next: NextFunction) => {
    const source = req.path.startsWith('/mcp') ? 'agent' : 'user';
    requestContext.run({ source }, () => next());
  });

  app.useGlobalFilters(new PrismaExceptionFilter());

  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, transform: true }),
  );

  const port = Number(process.env.PORT ?? 4000);
  await app.listen(port, '127.0.0.1');
  Logger.log(`Issue Board server → http://localhost:${port}`, 'Bootstrap');
  Logger.log(`MCP endpoint      → http://localhost:${port}/mcp`, 'Bootstrap');
}

void bootstrap();
