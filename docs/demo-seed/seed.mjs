// 면접 데모용 샘플 프로젝트 "카페 스마트오더"를 MCP 경로로 적재한다.
import { call } from './mcp.mjs';

const STYLE = `<style>
:root{--wf-bg:#f4f4f5;--wf-surface:#fff;--wf-line:#d4d4d8;--wf-ink:#3f3f46;--wf-muted:#a1a1aa;--wf-fill:#e4e4e7;--wf-radius:10px;--wf-gap:12px}
*{box-sizing:border-box;margin:0;padding:0}
body{background:var(--wf-bg);color:var(--wf-ink);font-size:14px;line-height:1.5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;display:flex;justify-content:center;padding:16px}
.wf{width:100%;max-width:390px;min-height:720px;background:var(--wf-surface);border:1px solid var(--wf-line);border-radius:20px;overflow:hidden;display:flex;flex-direction:column}
.wf-wide{max-width:960px}
.wf-topbar{display:flex;align-items:center;gap:8px;padding:14px 16px;border-bottom:1px solid var(--wf-line);font-weight:600}
.wf-body{flex:1;padding:16px;display:flex;flex-direction:column;gap:var(--wf-gap)}
.wf-title{font-size:18px;font-weight:700}.wf-sub{color:var(--wf-muted);font-size:13px}
.wf-card{border:1px solid var(--wf-line);border-radius:var(--wf-radius);padding:14px}
.wf-ph{background:var(--wf-fill);border-radius:8px}
.wf-input{width:100%;border:1px solid var(--wf-line);border-radius:8px;padding:10px 12px;background:var(--wf-surface);font:inherit}
.wf-btn{border:1px solid var(--wf-line);border-radius:8px;padding:10px 14px;background:var(--wf-surface);cursor:pointer;font:inherit}
.wf-btn-primary{background:var(--wf-ink);color:#fff;border-color:var(--wf-ink)}
.wf-list{display:flex;flex-direction:column}
.wf-list-item{display:flex;align-items:center;gap:10px;padding:12px 0;border-bottom:1px solid var(--wf-line)}
.wf-avatar{flex:0 0 auto;width:44px;height:44px;border-radius:10px;background:var(--wf-fill)}
.wf-badge{font-size:11px;padding:2px 8px;border-radius:999px;background:var(--wf-fill);color:var(--wf-muted)}
.wf-tabbar{display:flex;border-top:1px solid var(--wf-line)}
.wf-tabbar button{flex:1;padding:12px;border:none;background:none;color:var(--wf-muted);cursor:pointer;font:inherit}
.wf-tabbar button.active{color:var(--wf-ink);font-weight:600}
.wf-dim{position:absolute;inset:0;background:rgb(0 0 0 / 35%);display:none;align-items:center;justify-content:center;padding:24px}
.wf-dim[open]{display:flex}
.wf-dim-bottom{align-items:flex-end;padding:0}
.wf-sheet{background:var(--wf-surface);width:100%;border-radius:16px 16px 0 0;padding:18px 16px 24px;display:flex;flex-direction:column;gap:var(--wf-gap)}
.wf-dialog{background:var(--wf-surface);border-radius:var(--wf-radius);padding:18px;width:100%;max-width:300px;display:flex;flex-direction:column;gap:12px}
.wf-dialog-actions{display:flex;gap:8px;justify-content:flex-end}
.wf-toast{position:absolute;left:50%;bottom:24px;transform:translateX(-50%);background:var(--wf-ink);color:#fff;padding:10px 14px;border-radius:999px;font-size:12px;opacity:0;transition:opacity .2s;pointer-events:none;white-space:nowrap}
.wf-toast.show{opacity:1}
.row{display:flex;gap:8px;align-items:center}.between{justify-content:space-between}
.cols{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}
.step{display:flex;gap:10px;align-items:center}.dot{width:14px;height:14px;border-radius:50%;border:2px solid var(--wf-line)}.dot.on{background:var(--wf-ink);border-color:var(--wf-ink)}
</style>`;
const SCRIPT = `<script>
function wfGo(t){const e=document.querySelector('.wf-toast');e.textContent='→ '+t+'(으)로 이동';e.classList.add('show');clearTimeout(e._t);e._t=setTimeout(()=>e.classList.remove('show'),1400)}
function wfBack(){wfGo('이전 화면')}
function wfOpen(id){document.getElementById(id).setAttribute('open','')}
function wfClose(id){document.getElementById(id).removeAttribute('open')}
</script>`;
const page = (screen, inner, wide = false) =>
  `<!doctype html><html lang="ko"><head><meta charset="utf-8">${STYLE}</head><body data-screen="${screen}"><div class="wf${wide ? ' wf-wide' : ''}" style="position:relative">${inner}<div class="wf-toast"></div></div>${SCRIPT}</body></html>`;
const tabbar = (active) =>
  `<nav class="wf-tabbar">${[
    ['store-list', '홈'],
    ['cart', '장바구니'],
    ['order-status', '주문내역'],
  ]
    .map(([id, l]) => (id === active ? `<button class="active">${l}</button>` : `<button onclick="wfGo('${id}')">${l}</button>`))
    .join('')}</nav>`;

const WF = [
  {
    name: '매장 찾기',
    app: 'customer',
    html: page(
      'store-list',
      `<header class="wf-topbar">📍 강남역 근처 <span class="wf-badge" style="margin-left:auto">위치 변경</span></header>
<main class="wf-body"><input class="wf-input" placeholder="매장명·메뉴 검색"><div class="wf-ph" style="height:140px"></div>
<div class="row between"><span class="wf-title">가까운 매장</span><span class="wf-sub">거리순 ▾</span></div>
<div class="wf-list">${[
        ['브루랩 강남점', '120m · 대기 3건', '영업중'],
        ['브루랩 역삼점', '450m · 대기 0건', '영업중'],
        ['브루랩 선릉점', '1.2km', '준비중'],
      ]
        .map(([n, s, b]) => `<div class="wf-list-item" onclick="wfGo('menu')"><div class="wf-avatar"></div><div style="flex:1"><b>${n}</b><div class="wf-sub">${s}</div></div><span class="wf-badge">${b}</span></div>`)
        .join('')}</div></main>${tabbar('store-list')}`,
    ),
  },
  {
    name: '메뉴 선택',
    app: 'customer',
    html: page(
      'menu',
      `<header class="wf-topbar"><button class="wf-btn" onclick="wfBack()">←</button> 브루랩 강남점</header>
<main class="wf-body"><div class="row"><span class="wf-badge">커피</span><span class="wf-badge">논커피</span><span class="wf-badge">디저트</span></div>
<div class="wf-list">${[
        ['아메리카노', '4,500원'],
        ['카페라떼', '5,000원'],
        ['바닐라 콜드브루', '5,800원'],
        ['말차 라떼', '5,500원'],
      ]
        .map(([n, p]) => `<div class="wf-list-item" onclick="wfOpen('opt')"><div class="wf-avatar"></div><div style="flex:1"><b>${n}</b><div class="wf-sub">${p}</div></div><button class="wf-btn">담기</button></div>`)
        .join('')}</div>
<button class="wf-btn wf-btn-primary" onclick="wfGo('cart')">장바구니 보기 (2)</button></main>
<div class="wf-dim wf-dim-bottom" id="opt" onclick="if(event.target===this)wfClose('opt')"><div class="wf-sheet"><b>카페라떼 옵션</b><div class="row"><button class="wf-btn">HOT</button><button class="wf-btn wf-btn-primary">ICE</button></div><div class="row"><button class="wf-btn">샷 추가 +500</button><button class="wf-btn">오트밀크 +600</button></div><button class="wf-btn wf-btn-primary" onclick="wfClose('opt')">5,000원 담기</button></div></div>${tabbar('menu')}`,
    ),
  },
  {
    name: '장바구니·결제',
    app: 'customer',
    html: page(
      'cart',
      `<header class="wf-topbar"><button class="wf-btn" onclick="wfBack()">←</button> 장바구니</header>
<main class="wf-body"><div class="wf-card"><div class="row between"><b>카페라떼 (ICE)</b><span>5,000원</span></div><div class="wf-sub">샷 추가 · 수량 1</div></div>
<div class="wf-card"><div class="row between"><b>아메리카노</b><span>4,500원</span></div><div class="wf-sub">수량 1</div></div>
<div class="wf-card"><b>픽업 시간</b><div class="row" style="margin-top:8px"><button class="wf-btn wf-btn-primary">지금 바로</button><button class="wf-btn">10분 후</button><button class="wf-btn">20분 후</button></div></div>
<div class="wf-card"><b>결제 수단</b><div class="wf-sub">간편결제 · 카드 ****1234</div></div>
<div class="row between"><span class="wf-title">총 9,500원</span></div>
<button class="wf-btn wf-btn-primary" onclick="wfOpen('pay')">결제하기</button></main>
<div class="wf-dim" id="pay"><div class="wf-dialog"><b>9,500원을 결제할까요?</b><div class="wf-sub">결제 후 매장에 주문이 바로 전달됩니다.</div><div class="wf-dialog-actions"><button class="wf-btn" onclick="wfClose('pay')">취소</button><button class="wf-btn wf-btn-primary" onclick="wfGo('order-status')">결제</button></div></div></div>${tabbar('cart')}`,
    ),
  },
  {
    name: '주문 현황',
    app: 'customer',
    html: page(
      'order-status',
      `<header class="wf-topbar">주문 현황</header>
<main class="wf-body"><div class="wf-card" style="text-align:center"><div class="wf-sub">주문번호</div><div style="font-size:32px;font-weight:800">A-027</div><div class="wf-sub">예상 픽업 12:40 (약 6분)</div></div>
<div class="wf-card" style="display:flex;flex-direction:column;gap:10px">${[
        ['결제 완료', 1],
        ['매장 접수', 1],
        ['제조 중', 1],
        ['픽업 대기', 0],
        ['픽업 완료', 0],
      ]
        .map(([l, on]) => `<div class="step"><span class="dot${on ? ' on' : ''}"></span>${l}</div>`)
        .join('')}</div>
<button class="wf-btn" onclick="wfOpen('cancel')">주문 취소</button></main>
<div class="wf-dim" id="cancel"><div class="wf-dialog"><b>주문을 취소할 수 없어요</b><div class="wf-sub">제조가 시작된 주문은 매장에 문의해 주세요.</div><div class="wf-dialog-actions"><button class="wf-btn wf-btn-primary" onclick="wfClose('cancel')">확인</button></div></div></div>${tabbar('order-status')}`,
    ),
  },
  {
    name: '주문 접수 보드',
    app: 'owner',
    html: page(
      'order-queue',
      `<header class="wf-topbar">브루랩 강남점 · 주문 접수 <span class="wf-badge" style="margin-left:auto">🔔 알림 ON</span><button class="wf-btn" onclick="wfGo('menu-manage')">메뉴 관리</button></header>
<main class="wf-body"><div class="cols">${[
        ['신규 (2)', [['A-028', '아메리카노 x2', '수락'], ['A-029', '말차 라떼', '수락']]],
        ['제조 중 (1)', [['A-027', '카페라떼 ICE 외 1', '완료']]],
        ['픽업 대기 (1)', [['A-025', '바닐라 콜드브루', '전달']]],
      ]
        .map(
          ([h, rows]) =>
            `<div class="wf-card" style="display:flex;flex-direction:column;gap:8px"><b>${h}</b>${rows
              .map(([n, m, a]) => `<div class="wf-card"><div class="row between"><b>${n}</b><span class="wf-sub">2분 전</span></div><div class="wf-sub">${m}</div><button class="wf-btn wf-btn-primary" style="margin-top:6px;width:100%">${a}</button></div>`)
              .join('')}</div>`,
        )
        .join('')}</div></main>`,
      true,
    ),
  },
  {
    name: '메뉴 관리',
    app: 'owner',
    html: page(
      'menu-manage',
      `<header class="wf-topbar"><button class="wf-btn" onclick="wfGo('order-queue')">←</button> 메뉴 관리 <button class="wf-btn wf-btn-primary" style="margin-left:auto">+ 메뉴 추가</button></header>
<main class="wf-body"><div class="wf-list">${[
        ['아메리카노', '4,500원', '판매중'],
        ['카페라떼', '5,000원', '판매중'],
        ['바닐라 콜드브루', '5,800원', '품절'],
      ]
        .map(([n, p, s]) => `<div class="wf-list-item"><div class="wf-avatar"></div><div style="flex:1"><b>${n}</b><div class="wf-sub">${p}</div></div><span class="wf-badge">${s}</span><button class="wf-btn">품절 토글</button></div>`)
        .join('')}</div></main>`,
      true,
    ),
  },
];

const PLAN_CUSTOMER = `# 카페 스마트오더 — 고객앱

## 1. 개요 / 목적
동네 카페에서 **줄 서지 않고 미리 주문·결제한 뒤 픽업**하는 모바일 주문 앱.
점심 피크(11:30~13:00) 대기시간을 줄이고, 매장은 주문 처리량을 늘린다.

## 2. 타깃 사용자 & 유스케이스
- **직장인 고객**: 회사 근처 매장에서 출근·점심 시간에 미리 주문 → 도착 즉시 픽업
- **단골 고객**: 자주 마시는 메뉴를 빠르게 재주문

## 3. 핵심 개념 (용어 사전)
| 용어 | 정의 |
|---|---|
| 매장(Store) | 주문을 받는 지점. 영업 상태(영업중/준비중)를 가진다 |
| 메뉴(Menu) | 매장이 판매하는 상품. 옵션(HOT/ICE, 샷 추가)을 가진다 |
| 주문(Order) | 고객이 결제까지 마친 장바구니. 상태 흐름을 가진다 |
| 픽업 번호 | 매장에서 호출하는 짧은 번호 (예: A-027) |

## 4. 핵심 기능 (MVP)
1. 위치 기반 **매장 찾기** (거리순·대기 건수 표시)
2. **메뉴 선택**과 옵션 담기
3. **장바구니·결제** (픽업 시간 선택, 간편결제)
4. **주문 현황** 실시간 추적 + 픽업 알림 푸시

## 5. 범위 밖 (Out of Scope)
- 배달, 멤버십 포인트, 선물하기

## 6. 비기능 요구사항
- 주문 상태 변경은 **3초 이내** 고객 화면에 반영 (SSE)
- 결제 실패 시 주문이 생성되지 않아야 한다 (멱등키)

## 7. 성공 지표
- 피크 시간 평균 대기시간 **40% 감소**
- 재주문율 30% 이상

## 8. 테스트 시나리오
- 결제 직후 매장 접수 보드에 주문이 3초 안에 뜬다
- 제조가 시작된 주문은 고객이 취소할 수 없다

## 9. 핵심 가정 / 미결 질문
- PG사는 토스페이먼츠를 가정 (미확정)
- 픽업 시간 슬롯 간격(10분)은 매장별 설정이 필요한가?
`;

const PLAN_OWNER = `# 카페 스마트오더 — 사장님 콘솔

## 1. 개요 / 목적
매장 태블릿에서 들어오는 모바일 주문을 **접수 → 제조 → 픽업 전달**까지 처리하는 웹 콘솔.

## 2. 타깃 사용자 & 유스케이스
- **매장 직원**: 피크 타임에 들어오는 주문을 칸반으로 한눈에 처리
- **점주**: 메뉴 가격·품절 상태 관리

## 3. 핵심 개념 (용어 사전)
| 용어 | 정의 |
|---|---|
| 주문 접수 | 신규 주문을 수락해 제조 대기열에 올리는 행위 |
| 품절 | 일시적으로 주문을 받지 않는 메뉴 상태 |

## 4. 핵심 기능 (MVP)
1. **주문 접수 보드** (신규/제조 중/픽업 대기 3열, 신규 주문 알림음)
2. **메뉴 관리** (가격 수정, 품절 토글)

## 5. 범위 밖 (Out of Scope)
- 매출 정산 리포트, 다점포 통합 관리

## 6. 비기능 요구사항
- 태블릿(가로 1024px) 기준 레이아웃

## 7. 성공 지표
- 주문 접수까지 평균 30초 이내

## 8. 테스트 시나리오
- 품절 처리한 메뉴는 고객앱에서 즉시 '품절'로 보인다

## 9. 핵심 가정 / 미결 질문
- 영수증 프린터 연동은 2차 범위
`;

const DOMAINS = [
  {
    name: 'User',
    description: '앱 회원(고객)',
    columns: [
      { name: 'id', type: 'bigint', constraints: 'PK' },
      { name: 'phone', type: 'varchar(20)', constraints: 'UQ, NN', description: '휴대폰 번호(로그인 ID)' },
      { name: 'nickname', type: 'varchar(30)', constraints: 'NN' },
      { name: 'createdAt', type: 'datetime', constraints: 'NN' },
    ],
  },
  {
    name: 'Store',
    description: '매장(지점)',
    columns: [
      { name: 'id', type: 'bigint', constraints: 'PK' },
      { name: 'name', type: 'varchar(50)', constraints: 'NN' },
      { name: 'lat', type: 'decimal(9,6)', constraints: 'NN' },
      { name: 'lng', type: 'decimal(9,6)', constraints: 'NN' },
      { name: 'isOpen', type: 'boolean', constraints: 'NN', description: '영업 여부' },
    ],
  },
  {
    name: 'Menu',
    description: '매장별 판매 메뉴',
    columns: [
      { name: 'id', type: 'bigint', constraints: 'PK' },
      { name: 'storeId', type: 'bigint', constraints: 'FK→Store, NN' },
      { name: 'name', type: 'varchar(50)', constraints: 'NN' },
      { name: 'price', type: 'int', constraints: 'NN', description: '원 단위' },
      { name: 'soldOut', type: 'boolean', constraints: 'NN' },
      { name: 'options', type: 'json', description: 'HOT/ICE, 샷 추가 등' },
    ],
  },
  {
    name: 'Order',
    description: '고객 주문. 결제 완료 시 생성되어 픽업 완료까지 상태가 흐른다',
    columns: [
      { name: 'id', type: 'bigint', constraints: 'PK' },
      { name: 'userId', type: 'bigint', constraints: 'FK→User, NN' },
      { name: 'storeId', type: 'bigint', constraints: 'FK→Store, NN' },
      { name: 'pickupNo', type: 'varchar(8)', constraints: 'NN', description: '예: A-027' },
      { name: 'status', type: 'enum', constraints: 'NN', description: 'PAID/ACCEPTED/BREWING/READY/PICKED_UP/CANCELED' },
      { name: 'totalPrice', type: 'int', constraints: 'NN' },
      { name: 'pickupAt', type: 'datetime', description: '희망 픽업 시각' },
      { name: 'idempotencyKey', type: 'varchar(64)', constraints: 'UQ', description: '결제 중복 방지' },
    ],
    lifecycle: {
      states: [
        { name: 'PAID', description: '결제 완료' },
        { name: 'ACCEPTED', description: '매장 접수' },
        { name: 'BREWING', description: '제조 중' },
        { name: 'READY', description: '픽업 대기' },
        { name: 'PICKED_UP', description: '픽업 완료' },
        { name: 'CANCELED', description: '취소' },
      ],
      transitions: [
        { from: '[*]', to: 'PAID', on: '결제 승인' },
        { from: 'PAID', to: 'ACCEPTED', on: '매장 수락' },
        { from: 'PAID', to: 'CANCELED', on: '고객/매장 취소' },
        { from: 'ACCEPTED', to: 'BREWING', on: '제조 시작' },
        { from: 'BREWING', to: 'READY', on: '제조 완료' },
        { from: 'READY', to: 'PICKED_UP', on: '픽업 확인' },
        { from: 'PICKED_UP', to: '[*]' },
        { from: 'CANCELED', to: '[*]' },
      ],
    },
  },
  {
    name: 'OrderItem',
    description: '주문에 담긴 메뉴 한 줄',
    columns: [
      { name: 'id', type: 'bigint', constraints: 'PK' },
      { name: 'orderId', type: 'bigint', constraints: 'FK→Order, NN' },
      { name: 'menuId', type: 'bigint', constraints: 'FK→Menu, NN' },
      { name: 'qty', type: 'int', constraints: 'NN' },
      { name: 'optionSnapshot', type: 'json', description: '주문 시점 옵션·가격 스냅샷' },
    ],
  },
  {
    name: 'Payment',
    description: 'PG 결제 기록',
    columns: [
      { name: 'id', type: 'bigint', constraints: 'PK' },
      { name: 'orderId', type: 'bigint', constraints: 'FK→Order, UQ' },
      { name: 'pgTxId', type: 'varchar(64)', constraints: 'UQ, NN' },
      { name: 'amount', type: 'int', constraints: 'NN' },
      { name: 'status', type: 'enum', constraints: 'NN', description: 'APPROVED/REFUNDED/FAILED' },
    ],
  },
];

const task = (summary, works, criteria) =>
  `${summary}\n\n## 작업 내용\n${works.map((w) => `- ${w}`).join('\n')}\n\n## 완료 조건\n${criteria
    .map(([done, c]) => `- [${done ? 'x' : ' '}] ${c}`)
    .join('\n')}`;
const epic = (summary, scope, criteria) =>
  `${summary}\n\n## 범위\n${scope.map((w) => `- ${w}`).join('\n')}\n\n## 완료 조건\n${criteria
    .map(([done, c]) => `- [${done ? 'x' : ' '}] ${c}`)
    .join('\n')}`;

async function main() {
  const project = await call('create_project', {
    name: '카페 스마트오더',
    description: '줄 서지 않고 미리 주문·결제하고 픽업하는 카페 모바일 오더 서비스 (면접 데모용 샘플)',
    repoPath: '/Users/demo/cafe-smart-order',
  });
  const pid = project.id;
  console.log('project', pid);

  const cust = await call('create_application', { projectId: pid, key: 'customer-app', name: '고객앱', issuePrefix: 'CO', sequence: 0, description: '고객용 모바일 주문 앱' });
  const owner = await call('create_application', { projectId: pid, key: 'owner-console', name: '사장님 콘솔', issuePrefix: 'OW', sequence: 1, description: '매장 태블릿용 주문 접수 웹' });

  const planC = await call('create_plan', { projectId: pid, title: '카페 스마트오더 — 고객앱', content: PLAN_CUSTOMER, applicationId: cust.id });
  const planO = await call('create_plan', { projectId: pid, title: '카페 스마트오더 — 사장님 콘솔', content: PLAN_OWNER, applicationId: owner.id });
  await call('update_plan', { planId: planC.id, status: 'approved' });
  await call('update_plan', { planId: planO.id, status: 'approved' });
  await call('snapshot_plan', { planId: planC.id, label: 'MVP 범위 확정' });

  const dom = {};
  for (const d of DOMAINS) {
    const r = await call('create_domain', { projectId: pid, ...d, status: d.name === 'Payment' ? undefined : 'approved' });
    dom[d.name] = r.id;
  }

  let seq = 0;
  for (const w of WF) {
    await call('create_wireframe', { projectId: pid, name: w.name, content: w.html, sequence: seq++, applicationId: w.app === 'customer' ? cust.id : owner.id });
  }

  await call('create_design', {
    projectId: pid,
    status: 'approved',
    tokens: {
      brand: { main: '#6B4226', mainHover: '#57351E', mainSoft: '#F3EAE3', sub: '#2F7A5B', subSoft: '#E3F1EA' },
      neutral: { bg: '#FAF8F6', surface: '#FFFFFF', surface2: '#F4F0EC', border: '#E4DDD6', text: '#2A211B', muted: '#8A7F77' },
      semantic: { success: '#2F7A5B', warning: '#C98A1B', danger: '#C2410C', info: '#2563EB' },
      fontHeading: 'Pretendard',
      fontBody: 'Pretendard',
      typeScale: [
        { name: 'display', size: 32, weight: 800, lineHeight: 1.2 },
        { name: 'h1', size: 24, weight: 700, lineHeight: 1.3 },
        { name: 'h2', size: 18, weight: 700, lineHeight: 1.4 },
        { name: 'body', size: 14, weight: 400, lineHeight: 1.5 },
        { name: 'caption', size: 12, weight: 500, lineHeight: 1.4 },
      ],
      spacing: [4, 8, 12, 16, 24, 32, 48],
      radius: { sm: 6, md: 10, lg: 16, full: 999 },
      mood: '따뜻한 원두 브라운 + 신선한 그린 포인트, 편안하고 신뢰감 있는 톤',
    },
  });

  // ---- 이슈: [key, spec, status]
  const C = { planId: planC.id, applicationId: cust.id };
  const O = { planId: planO.id, applicationId: owner.id };
  const issues = [];
  const mk = async (spec, status) => {
    const r = await call('create_issue', { projectId: pid, ...spec });
    issues.push({ id: r.id, key: r.key, status });
    return r;
  };

  const e1 = await mk({ ...C, type: 'epic', title: '[Store] 매장 탐색', value: 'high', effort: 'medium', body: epic('고객이 주변 매장을 찾고 메뉴까지 진입한다.', ['위치 기반 매장 목록', '매장 메뉴 조회'], [[1, '현재 위치 기준 거리순 매장 목록이 보인다'], [1, '매장을 누르면 메뉴 화면으로 이동한다']]) }, 'done');
  await mk({ ...C, parentId: e1.id, labels: ['back'], domainId: dom.Store, value: 'high', effort: 'medium', title: '[Store] 주변 매장 조회 API', body: task('위경도 기준 반경 내 매장을 거리순으로 반환한다.', ['GET /stores?lat&lng&radius', '대기 주문 건수 집계 포함'], [[1, '응답: {id,name,distanceM,waitingCount,isOpen}[]'], [1, '반경 3km 밖 매장은 제외된다']]) }, 'done');
  await mk({ ...C, parentId: e1.id, labels: ['front'], screenId: 'store-list', value: 'high', effort: 'low', title: '[Store] 매장 찾기 화면', body: task('매장 목록·지도 영역·검색창을 구현한다.', ['위치 권한 요청', '거리순 리스트 렌더'], [[1, '영업 상태 뱃지가 표시된다'], [1, '위치 권한 거부 시 기본 지역으로 보여준다']]) }, 'done');
  await mk({ ...C, parentId: e1.id, labels: ['back'], domainId: dom.Menu, value: 'high', effort: 'low', title: '[Menu] 매장 메뉴 조회 API', body: task('카테고리별 메뉴와 옵션을 반환한다.', ['GET /stores/:id/menus'], [[1, '품절 메뉴는 soldOut=true로 내려간다']]) }, 'done');
  await mk({ ...C, parentId: e1.id, labels: ['front'], screenId: 'menu', value: 'high', effort: 'medium', title: '[Menu] 메뉴 선택·옵션 바텀시트', body: task('메뉴를 고르고 옵션을 선택해 장바구니에 담는다.', ['카테고리 탭', '옵션 바텀시트'], [[1, 'HOT/ICE·추가 옵션 가격이 합산된다'], [0, '품절 메뉴는 담기 버튼이 비활성화된다']]) }, 'in_progress');

  const e2 = await mk({ ...C, type: 'epic', title: '[Order] 주문·결제', value: 'high', effort: 'high', body: epic('장바구니에서 픽업 시간을 고르고 결제해 주문을 만든다.', ['장바구니', 'PG 결제 연동', '주문 생성'], [[0, '결제 성공 시 주문이 PAID로 생성된다'], [0, '결제 실패 시 주문이 생성되지 않는다']]) }, 'in_progress');
  await mk({ ...C, parentId: e2.id, labels: ['back'], domainId: dom.Order, value: 'high', effort: 'high', title: '[Order] 주문 생성 API (멱등키)', body: task('결제 승인과 주문 생성을 한 트랜잭션으로 처리한다.', ['POST /orders', 'Idempotency-Key 헤더 처리', '픽업 번호 발급'], [[1, '같은 멱등키 재요청 시 같은 주문을 반환한다'], [1, '응답: {orderId,pickupNo,status}'], [0, '동시 요청 부하 테스트 통과']]) }, 'in_progress');
  await mk({ ...C, parentId: e2.id, labels: ['back'], domainId: dom.Payment, value: 'high', effort: 'high', title: '[Payment] PG 결제 승인 연동', body: task('PG 결제창 결과를 서버에서 승인·검증한다.', ['승인 API 호출', '금액 위변조 검증'], [[0, '요청 금액과 주문 금액이 다르면 승인하지 않는다'], [0, '승인 실패 시 FAILED 기록']]) }, 'todo');
  await mk({ ...C, parentId: e2.id, labels: ['front'], screenId: 'cart', value: 'high', effort: 'medium', title: '[Order] 장바구니·결제 화면', body: task('담은 메뉴·픽업 시간·결제 수단을 확인하고 결제한다.', ['수량 변경', '픽업 시간 선택', '결제 확인 다이얼로그'], [[1, '총액이 옵션 포함으로 계산된다'], [0, '결제 완료 후 주문 현황으로 이동한다']]) }, 'in_progress');

  const e3 = await mk({ ...C, type: 'epic', title: '[Tracking] 주문 현황 실시간 추적', value: 'high', effort: 'medium', body: epic('고객이 주문 진행 상태를 실시간으로 확인하고 픽업 알림을 받는다.', ['상태 스트림', '주문 현황 화면', '픽업 푸시'], [[0, '상태 변경이 3초 안에 반영된다']]) }, 'todo');
  await mk({ ...C, parentId: e3.id, labels: ['back'], domainId: dom.Order, value: 'high', effort: 'medium', title: '[Tracking] 주문 상태 SSE 스트림', body: task('주문 상태 변경을 고객에게 SSE로 푸시한다.', ['GET /orders/:id/stream'], [[0, '연결이 끊겨도 재연결 시 최신 상태를 받는다']]) }, 'todo');
  await mk({ ...C, parentId: e3.id, labels: ['front'], screenId: 'order-status', value: 'high', effort: 'low', title: '[Tracking] 주문 현황 화면', body: task('픽업 번호와 단계별 진행 상태를 보여준다.', ['단계 인디케이터', '취소 불가 안내'], [[0, 'BREWING 이후에는 취소 버튼이 안내 다이얼로그로 바뀐다']]) }, 'todo');
  await mk({ ...C, parentId: e3.id, labels: ['back'], value: 'medium', effort: 'medium', title: '[Tracking] 픽업 준비 푸시 알림', body: task('READY 전이 시 고객에게 푸시를 보낸다.', ['FCM 연동'], [[0, 'READY 전이 1회당 푸시 1회만 발송']]) }, 'blocked');

  const e4 = await mk({ ...O, type: 'epic', title: '[Console] 주문 접수 관리', value: 'high', effort: 'medium', body: epic('매장이 주문을 접수·제조·전달까지 처리한다.', ['주문 접수 보드', '메뉴 품절 관리'], [[0, '신규 주문이 알림음과 함께 보드에 뜬다']]) }, 'in_progress');
  await mk({ ...O, parentId: e4.id, labels: ['back'], domainId: dom.Order, value: 'high', effort: 'medium', title: '[Console] 주문 상태 전이 API', body: task('매장이 주문 상태를 다음 단계로 넘긴다.', ['PATCH /orders/:id/status', '허용되지 않은 전이 거부'], [[1, 'PAID→ACCEPTED→BREWING→READY→PICKED_UP만 허용'], [1, '잘못된 전이는 409']]) }, 'done');
  await mk({ ...O, parentId: e4.id, labels: ['front'], screenId: 'order-queue', value: 'high', effort: 'medium', title: '[Console] 주문 접수 보드 화면', body: task('신규/제조 중/픽업 대기 3열 칸반을 구현한다.', ['실시간 구독', '알림음'], [[1, '카드 버튼으로 다음 상태로 넘긴다'], [0, '신규 주문 도착 시 알림음이 울린다']]) }, 'in_progress');
  await mk({ ...O, parentId: e4.id, labels: ['back'], domainId: dom.Menu, value: 'medium', effort: 'low', title: '[Console] 메뉴 품절 토글 API', body: task('메뉴의 soldOut 값을 변경한다.', ['PATCH /menus/:id'], [[1, '변경 즉시 고객앱 메뉴 조회에 반영된다']]) }, 'done');
  await mk({ ...O, parentId: e4.id, labels: ['front'], screenId: 'menu-manage', value: 'medium', effort: 'low', title: '[Console] 메뉴 관리 화면', body: task('메뉴 목록에서 가격 수정·품절 토글을 한다.', ['인라인 가격 수정'], [[0, '품절 토글 후 뱃지가 즉시 바뀐다']]) }, 'todo');
  await mk({ ...O, labels: ['qa'], value: 'medium', effort: 'medium', title: '[QA] 피크타임 주문 부하 테스트', body: task('점심 피크 시나리오로 주문 생성·접수 흐름을 부하 테스트한다.', ['k6 시나리오 작성'], [[0, '분당 300건에서 p95 < 500ms']]) }, 'todo');

  for (const i of issues) {
    if (i.status === 'todo') continue;
    if (i.status === 'done') {
      await call('update_issue_status', { issueId: i.id, status: 'in_progress' });
      await call('update_issue_status', { issueId: i.id, status: 'done' });
    } else {
      await call('update_issue_status', { issueId: i.id, status: i.status });
    }
  }
  console.log(JSON.stringify({ pid, issues }, null, 1));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
