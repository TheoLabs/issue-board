import type { NextFunction, Request, Response } from 'express';

const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]']);

/** URL의 호스트가 이 컴퓨터를 가리키는지. 해석할 수 없으면(Origin: null 등) 거부한다. */
function isLocalUrl(url: string): boolean {
  try {
    return LOCAL_HOSTNAMES.has(new URL(url).hostname);
  } catch {
    return false;
  }
}

/**
 * 이 서버는 인증이 없는 로컬 단일 사용자용이다. 127.0.0.1 바인딩은 다른 기기를 막지만,
 * 사용자의 브라우저가 연 외부 웹사이트는 막지 못하므로 요청 헤더로 한 번 더 거른다.
 *  - Host: DNS 리바인딩(외부 도메인을 127.0.0.1로 돌려 같은 출처인 척하기) 차단
 *  - Origin: 외부 사이트가 보내는 요청 차단. CORS를 꺼도 응답만 못 읽을 뿐,
 *    본문 없는 POST 같은 단순 요청은 서버에서 그대로 실행되기 때문이다.
 * MCP 클라이언트·curl은 Origin을 보내지 않으므로 그대로 통과한다.
 */
export function localOnly(req: Request, res: Response, next: NextFunction): void {
  const { host, origin } = req.headers;
  if (
    !host ||
    !isLocalUrl(`http://${host}`) ||
    (origin !== undefined && !isLocalUrl(origin))
  ) {
    res.status(403).json({
      statusCode: 403,
      error: 'Forbidden',
      message: '이 서버는 로컬(localhost)에서만 접근할 수 있습니다.',
    });
    return;
  }
  next();
}
