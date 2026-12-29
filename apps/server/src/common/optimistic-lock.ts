import { ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

/**
 * 낙관적 잠금 충돌. REST(If-Match)와 MCP(version 인자) 모두 이 메시지를 받는다.
 * 에이전트가 읽고 스스로 복구할 수 있도록 "다시 읽고 병합한 뒤 재시도"를 명시한다.
 */
export function versionConflict(
  entity: string,
  expected?: number,
  actual?: number,
): ConflictException {
  const got = actual === undefined ? '' : `, 현재 ${actual}`;
  const versions = expected === undefined ? '' : ` (기대 ${expected}${got})`;
  return new ConflictException(
    `Version conflict: ${entity}이(가) 그사이 다른 곳(대시보드·다른 세션)에서 수정됐습니다` +
      `${versions}. 최신 내용을 다시 읽고, 그 변경을 보존하도록 병합한 뒤 ` +
      `새 version으로 다시 시도하세요. 덮어쓰지 마세요.`,
  );
}

/** 조건부 update(where: { id, version })가 대상 행을 못 찾았을 때(P2025). */
export function isRecordNotFound(err: unknown): boolean {
  return (
    err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2025'
  );
}
