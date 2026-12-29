import { BadRequestException } from '@nestjs/common';

/**
 * 값이 허용된 enum 중 하나인지 확인한다. undefined는 "변경 없음"이라 통과.
 *
 * MCP는 zod로 막지만 REST DTO는 shared의 인터페이스라 ValidationPipe가 검사하지 못한다.
 * 서비스에서 막아야 두 경로가 똑같이 보호된다 — 아니면 status="foo" 같은 값이 그대로
 * 저장되고, 보드·롤업·착수 가드가 모르는 상태를 만나게 된다.
 */
export function assertEnum<T extends string>(
  field: string,
  value: unknown,
  allowed: readonly T[],
): asserts value is T | undefined {
  if (value === undefined) return;
  if (!allowed.includes(value as T)) {
    throw new BadRequestException(
      `${field}=${JSON.stringify(value)} 는 허용되지 않습니다. 가능한 값: ${allowed.join(', ')}`,
    );
  }
}
