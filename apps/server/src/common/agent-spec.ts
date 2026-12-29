import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * 에이전트 스킬과 함께 쓰는 작성 규격(단일 원본)을 읽는다. 매번 새로 읽어 수정이 바로 반영된다.
 * 파일이 없으면(서버만 따로 실행) 꼭 필요한 규칙만 담은 fallback을 쓴다.
 */
export function readSpec(name: string, fallback: string): string {
  const path = [
    resolve(process.cwd(), '../../agent/skills/ib-shared', name),
    resolve(process.cwd(), 'agent/skills/ib-shared', name),
  ].find((p) => existsSync(p));
  return path ? readFileSync(path, 'utf8') : fallback;
}
