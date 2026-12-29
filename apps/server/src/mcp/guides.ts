import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/** 대화 전용 get_guide가 돌려주는 작성 규격. 스킬 문서(단일 원본)를 그대로 읽는다. */
const GUIDE_FILES = {
  plan: ['ib-shared/plan-spec.md'],
  domain: ['ib-domain/SKILL.md'],
  design: ['ib-design/SKILL.md'],
  wireframe: ['ib-shared/wireframe-style.md'],
  issue: ['ib-shared/issue-spec.md', 'ib-shared/conventions.md'],
  sync: ['ib-sync/SKILL.md', 'ib-shared/issue-spec.md'],
} as const;

export type GuideKind = keyof typeof GUIDE_FILES;
export const GUIDE_KINDS = Object.keys(GUIDE_FILES) as [
  GuideKind,
  ...GuideKind[],
];

const NOTE = `[대화 환경에서 읽는 법] 이 문서는 터미널 스킬용이다. 여기서는 다음처럼 바꿔 읽어라.
- get_project_context → get_board_overview. repoPath는 필요 없다.
- AskUserQuestion → 대화로 묻고 답을 기다린다.
- /ib-* 스킬 실행, 파일 읽기, 삭제, 기획 확정은 할 수 없다. 다른 문서가 필요하면 get_guide로 읽는다.`;

export function readGuide(kind: GuideKind): string {
  const root = [
    resolve(process.cwd(), '../../agent/skills'),
    resolve(process.cwd(), 'agent/skills'),
    resolve(__dirname, '../../../../../agent/skills'),
  ].find((p) => existsSync(p));
  if (!root) throw new Error('작성 규격 문서(agent/skills)를 찾을 수 없습니다.');
  return [
    NOTE,
    ...GUIDE_FILES[kind].map((f) => readFileSync(resolve(root, f), 'utf8')),
  ].join('\n\n---\n\n');
}
