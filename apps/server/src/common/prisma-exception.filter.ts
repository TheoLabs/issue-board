import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Response } from 'express';

/**
 * Prisma의 "요청이 잘못된" 오류를 500 대신 알맞은 4xx로 돌려준다.
 * 서비스가 미리 막지 못한 경로(없는 프로젝트 id로 생성 등)에서도 클라이언트가 원인을 알 수 있게.
 * 그 밖의 Prisma 오류(연결 끊김 등)는 진짜 서버 오류이므로 500으로 둔다.
 */
@Catch(Prisma.PrismaClientKnownRequestError)
export class PrismaExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(PrismaExceptionFilter.name);

  catch(err: Prisma.PrismaClientKnownRequestError, host: ArgumentsHost): void {
    const res = host.switchToHttp().getResponse<Response>();
    const mapped = MAP[err.code];
    if (!mapped) {
      this.logger.error(`Prisma ${err.code}: ${err.message}`);
      res.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
        statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
        message: 'Internal server error',
      });
      return;
    }
    res.status(mapped.status).json({
      statusCode: mapped.status,
      error: mapped.error,
      message: mapped.message,
    });
  }
}

const MAP: Record<string, { status: number; error: string; message: string }> =
  {
    // FK 위반: 가리키는 대상(프로젝트·부모 등)이 없다
    P2003: {
      status: HttpStatus.BAD_REQUEST,
      error: 'Bad Request',
      message: '참조하는 대상(프로젝트·기획 등)을 찾을 수 없습니다.',
    },
    // 수정·삭제 대상이 없다
    P2025: {
      status: HttpStatus.NOT_FOUND,
      error: 'Not Found',
      message: '대상을 찾을 수 없습니다. 이미 삭제됐을 수 있습니다.',
    },
    // 유니크 위반: 같은 이름·키가 이미 있다(동시 생성 등)
    P2002: {
      status: HttpStatus.CONFLICT,
      error: 'Conflict',
      message: '같은 값을 가진 항목이 이미 있습니다. 다시 읽고 확인하세요.',
    },
  };
