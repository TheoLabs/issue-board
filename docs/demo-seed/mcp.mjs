// 이슈보드 MCP(stateless streamable HTTP)에 JSON-RPC로 툴을 호출하는 최소 클라이언트
const URL_ = 'http://localhost:4000/mcp';
let rid = 1;

export async function call(name, args) {
  const res = await fetch(URL_, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: rid++,
      method: 'tools/call',
      params: { name, arguments: args },
    }),
  });
  const text = await res.text();
  let msg;
  if (text.startsWith('{')) msg = JSON.parse(text);
  else {
    const line = text.split('\n').find((l) => l.startsWith('data:'));
    msg = JSON.parse(line.slice(5));
  }
  if (msg.error) throw new Error(`${name}: ${JSON.stringify(msg.error)}`);
  const content = msg.result?.content?.[0]?.text;
  if (msg.result?.isError) throw new Error(`${name}: ${content}`);
  try {
    return JSON.parse(content);
  } catch {
    return content;
  }
}
