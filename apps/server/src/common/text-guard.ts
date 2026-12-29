import { BadRequestException } from '@nestjs/common';

/**
 * REST로 온 필수 글자 값을 확인하고 앞뒤 공백을 뗀다. undefined는 "변경 없음"이라 통과.
 * REST DTO는 shared의 인터페이스라 ValidationPipe가 검사하지 못한다(enum-guard.ts 참고).
 */
export function requiredText<T extends string | undefined>(
  field: string,
  value: T,
  max = 191,
): T {
  if (value === undefined) return value;
  if (typeof value !== 'string' || !value.trim()) {
    throw new BadRequestException(`${field}을(를) 입력하세요.`);
  }
  if (value.trim().length > max) {
    throw new BadRequestException(`${field}은(는) ${max}자까지 쓸 수 있습니다.`);
  }
  return value.trim() as T;
}

/** 비울 수 있는 글자 값. 빈 값은 null로 저장한다. */
export function optionalText(
  value: string | null | undefined,
): string | null | undefined {
  if (value === undefined) return undefined;
  return (typeof value === 'string' && value.trim()) || null;
}
