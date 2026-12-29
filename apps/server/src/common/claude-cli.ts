/** claude 실행 경로 (PATH에 없을 수 있어 override 허용) */
export const CLI_BIN = process.env.CLAUDE_CLI_PATH ?? 'claude';
/** 지정 시 --model 로 전달 (미지정이면 CLI 기본 모델) */
export const CLI_MODEL = process.env.CLAUDE_MODEL ?? '';

/**
 * GUI/최소 환경에서는 ~/.local/bin 등이 PATH에서 빠져 `spawn claude ENOENT`가 난다.
 * 흔한 사용자 bin 경로를 보강한다.
 */
export function augmentedPath(): string {
  const home = process.env.HOME ?? '';
  const extra = [
    `${home}/.local/bin`,
    `${home}/.bun/bin`,
    `${home}/.npm-global/bin`,
    '/opt/homebrew/bin',
    '/usr/local/bin',
    '/usr/bin',
  ].filter(Boolean);
  const current = (process.env.PATH ?? '').split(':').filter(Boolean);
  return [...new Set([...extra, ...current])].join(':');
}
