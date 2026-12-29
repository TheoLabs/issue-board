import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';

/** claude CLI 호출 타임아웃 (기본 2분) */
const CLI_TIMEOUT_MS = Number(process.env.CLAUDE_CLI_TIMEOUT_MS ?? 120_000);
/** claude 실행 경로 (PATH에 없을 수 있어 override 허용) */
const CLI_BIN = process.env.CLAUDE_CLI_PATH ?? 'claude';
/** 지정 시 --model 로 전달 (미지정이면 CLI 기본 모델) */
const CLI_MODEL = process.env.CLAUDE_MODEL ?? '';

/**
 * claude CLI를 headless(print) 모드로 호출한다. 프롬프트는 stdin으로 주입(인자 길이 제한 회피).
 *
 * 텍스트 생성만 시킨다. 도구·MCP를 실제로 끈다(주석만으론 보장되지 않는다):
 * cwd(repoPath)엔 보통 issue-board MCP를 가리키는 .mcp.json이 있고, 프롬프트엔 기획·이슈 본문
 * (사람·에이전트가 쓴 텍스트)이 들어간다. 그 텍스트가 지시처럼 읽혀 보드를 고치거나
 * 저장소 파일을 읽지 못하도록 내장 도구는 없음(--tools ""), MCP 서버도 없음(--strict-mcp-config).
 */
export function runClaude(
  prompt: string,
  opts: {
    cwd?: string | null;
    timeoutMs?: number;
    /** 추가 인자 (출력 형식 등). 도구·MCP를 켜는 데 쓰지 마라. */
    args?: string[];
  } = {},
): Promise<{ text: string; model: string | null }> {
  const timeoutMs = opts.timeoutMs ?? CLI_TIMEOUT_MS;
  const args = [
    '-p',
    ...(opts.args ?? ['--output-format', 'text']),
    '--tools',
    '',
    '--strict-mcp-config',
  ];
  if (CLI_MODEL) args.push('--model', CLI_MODEL);

  // cwd는 실존 디렉토리일 때만(없는 repoPath면 spawn이 ENOENT). PATH는 GUI/최소 환경에서
  // ~/.local/bin 등이 빠져 `spawn claude ENOENT`가 나므로 흔한 사용자 bin 경로를 보강한다.
  const cwd = opts.cwd && existsSync(opts.cwd) ? opts.cwd : process.cwd();
  const env = { ...process.env, PATH: augmentedPath() };

  return new Promise((resolve, reject) => {
    const child = spawn(CLI_BIN, args, {
      cwd,
      env,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    const stdout: Buffer[] = [];
    let stderr = '';
    let settled = false;

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill('SIGKILL');
      reject(new Error(`claude CLI 응답 시간 초과 (${timeoutMs}ms)`));
    }, timeoutMs);

    // 조각마다 문자열로 바꾸면 경계에 걸린 한글이 깨진다. 다 모은 뒤 한 번에 푼다.
    child.stdout.on('data', (d: Buffer) => stdout.push(d));
    child.stderr.on('data', (d: Buffer) => (stderr += d.toString()));
    // 먼저 끝난 프로세스에 쓰면 EPIPE가 난다. 원인은 아래 close/error가 알린다.
    child.stdin.on('error', () => undefined);

    child.on('error', (e) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(
        new Error(
          `claude CLI 실행 실패: ${e.message}. CLAUDE_CLI_PATH로 실행 경로를 지정하세요.`,
        ),
      );
    });

    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (code === 0) {
        resolve({
          text: Buffer.concat(stdout).toString('utf8'),
          model: CLI_MODEL || null,
        });
      } else {
        reject(
          new Error(
            `claude CLI 비정상 종료 (code ${code}): ${stderr.trim() || '출력 없음'}`,
          ),
        );
      }
    });

    child.stdin.write(prompt);
    child.stdin.end();
  });
}

/** 정해진 JSON 스키마에 맞춘 응답을 받는다. */
export async function runClaudeJson<T>(
  prompt: string,
  schema: object,
  timeoutMs: number,
): Promise<T> {
  const { text } = await runClaude(prompt, {
    timeoutMs,
    args: ['--output-format', 'json', '--json-schema', JSON.stringify(schema)],
  });
  const out = JSON.parse(text) as {
    is_error?: boolean;
    result?: string;
    structured_output?: T;
  };
  if (out.is_error || !out.structured_output) {
    throw new Error(
      `claude가 결과를 돌려주지 않았습니다: ${(out.result ?? '').slice(0, 300) || '빈 응답'}`,
    );
  }
  return out.structured_output;
}

/**
 * spawn용 PATH 보강. nest(GUI/watch)로 뜬 서버 프로세스엔 ~/.local/bin 등이 빠져
 * `spawn claude ENOENT`가 나기 쉽다. claude가 흔히 설치되는 경로들을 앞에 붙인다.
 */
function augmentedPath(): string {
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
