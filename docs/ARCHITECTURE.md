# Issue Board — 아키텍처 설계 문서

> Claude Code 세션이 **기획 · 도메인 · 디자인 · 와이어프레임 · 이슈**를 만들어 적재하고,
> 그 산출물을 로컬 대시보드에서 보고 다루는 프로젝트 컨텍스트 허브.
>
> 이 문서는 현재 코드 기준이다. 스키마의 단일 출처는 `apps/server/prisma/schema.prisma`,
> 공유 타입은 `packages/shared/src/index.ts`, 스킬 규격은 `agent/skills/ib-shared/`다.
> 면접·소개용 요약은 [PROJECT_OVERVIEW.md](PROJECT_OVERVIEW.md).

---

## 1. 목표와 원칙

| # | 목표 | 설계에 미치는 영향 |
|---|------|--------------------|
| G1 | 산출물을 **영속화**하고 사람이 대시보드에서 다룬다 | MySQL(AWS RDS) + REST API |
| G2 | 와이어프레임은 **클릭해 볼 수 있는 lo-fi** — 편집 대상이 아니라 재생성 대상 | 화면별 HTML을 버전으로 쌓고 `iframe sandbox`로 렌더 |
| G3 | **생성 주체는 Claude**(사용자 구독) — 터미널 세션 또는 대시보드 대화 | MCP write 툴로 적재. 대시보드 대화도 로컬 `claude` CLI를 쓴다. 서버에 API 키·Agent SDK 없음 |
| G4 | **다른 세션**이 보드를 읽고 진행을 갱신한다 | 로컬 MCP 서버, `repoPath`(cwd)로 프로젝트 매칭 |
| G5 | 앱은 로컬, 데이터는 **공유 DB** | 서버·웹은 로컬 프로세스, 저장소는 RDS 한 곳 |
| G6 | **기획이 확정돼야 개발한다** | 서버가 착수 가드를 강제 (4-1) |

**핵심 결정**: 이슈보드는 CRUD 앱이 아니라 **"프로젝트 컨텍스트의 공유 허브"**다. 생성은 항상
Claude가 하고(터미널 세션 또는 대시보드 대화), 웹 화면은 시각화와 사람의 결정(확정·상태·체크·삭제)을 맡는다. 최초 생성이든
이후 갱신이든 **"Claude Code → MCP → Service → DB"** 한 경로로 통일된다.

---

## 2. 전체 구성도

```
┌───────────────────────────────────── 로컬 머신 ─────────────────────────────────────┐
│                                                                                       │
│  ┌──────────────────┐   REST /api · SSE      ┌──────────────────────────────────┐    │
│  │ React + Vite     │◀──────────────────────▶│  NestJS :4000                     │    │
│  │ 대시보드 :5173    │                        │                                   │    │
│  └────────┬─────────┘                        │  Controllers (REST)   MCP (/mcp)  │    │
│           │ GIS OAuth                         │          │                │        │    │
│           ▼                                   │          ▼                ▼        │    │
│     Google Drive                              │       Service 계층 (단일 진입점)   │    │
│     (일일 보고서)                              │   가드 · 잠금 · 롤업 · 참조 검증    │    │
│                                               │          │                         │    │
│  Claude Code 세션들 ──── MCP(HTTP) ─────────▶ │   ActivityService.record ─▶ SSE   │    │
│  · /ib-* 스킬 (생성·동기화·진척)               │          │                         │    │
│  · 개발 중인 다른 프로젝트 세션                 │   DailySummary ─ claude -p (CLI)  │    │
│                                               │          │                         │    │
│                                               │   Prisma Client                    │    │
│                                               └──────────┼────────────────────────┘    │
└──────────────────────────────────────────────────────────┼─────────────────────────────┘
                                                           │ TCP :3306
                                                           ▼
                                                  AWS RDS · MySQL 8
```

REST와 MCP는 **같은 Service 계층**을 호출한다. 착수 가드·낙관적 잠금·상태 롤업·참조 검증이
Service 한 곳에 있으므로 어느 경로로 쓰든 같은 규칙이 적용된다.

---

## 3. 데이터 모델

| 모델 | 역할 | 핵심 필드 |
|---|---|---|
| `Project` | 프로젝트. 외부 세션 매칭의 기준 | `repoPath`(unique, cwd 절대경로) |
| `Application` | 전달 표면(고객 앱·백오피스 등) | `key`, `issuePrefix`(이슈 키 접두사), `issueSeq`(앱별 순번 카운터) |
| `Plan` | 기획서 작업본(마크다운 9섹션) | `status`(draft·approved·archived), `version`(낙관적 잠금), `needsSync`·`syncReason`(재동기화 신호) |
| `PlanVersion` | 확정본 마일스톤 스냅샷 | `version`(마일스톤 번호, `Plan.version`과 별개), `label` |
| `Domain` | 엔티티/테이블 정의 (앱 공유) | `columns`·`lifecycle`(JSON), 이름 기준 upsert |
| `Design` | 디자인 토큰 | `applicationId`(null = 프로젝트 공통), `tokens`(JSON) |
| `Wireframe` | 화면 HTML (버전 누적) | `screens`(HTML의 `data-screen` id 목록), `sequence`(IA 순서), `version` |
| `Issue` | 에픽/태스크 트리 | `type`, `status`, `value`·`effort`→`priority`, `parentId`, `planId`·`screenId`·`domainId`·`applicationId`, `key`(예: `CH-12`), `version` |
| `ActivityLog` | 모든 변경의 기록 | `entityType`, `action`, `changes`(JSON), `source`(user=웹 · agent=MCP) |
| `DailySummary` | 하루치 AI 요약 저장본 | `date`+`timezone`, `status`, `createdBy`(manual·schedule) |

**MySQL 주의점**
- `String` 기본 매핑은 `VARCHAR(191)`이다. 본문·JSON은 `@db.Text`/`@db.LongText`를 명시한다.
- `TEXT` 컬럼에는 DEFAULT를 걸 수 없다. JSON 문자열 필드(`Domain.columns`, `Design.tokens`,
  `DailySummary.content`)는 서비스가 항상 값을 채운다.
- 유니크 인덱스는 NULL을 여럿 허용한다. 그래서 "앱당 디자인 하나"(공통 = `applicationId` null)는
  DB가 아니라 서비스가 보장한다 (8장 남은 과제 참고).

**관계와 삭제**
- 프로젝트를 지우면 소속 데이터가 전부 FK Cascade로 함께 지워진다.
- 앱·도메인을 지우면 이슈의 해당 연결만 풀린다(SetNull).
- 기획을 지우면 **연결된 이슈도 함께 지워진다** (4-6).
- `screenId`는 FK가 아니라 와이어프레임 HTML의 `data-screen` 값이다. 그래서 적재할 때 실제
  `screens` 목록에 있는지 서비스가 검사한다.

---

## 4. 핵심 규칙 (Service 계층이 강제)

### 4-1. 기획 확정 가드 (착수 게이트)
이슈를 `in_progress`나 `done`으로 바꾸려면 연결된 기획이 `approved`여야 한다. **예외가 없다** —
기획이 연결되지 않았거나 찾을 수 없어도 막는다(판정 근거가 없으므로).
- 처음부터 `in_progress`·`done`으로 **생성**하는 경우에도 적용된다.
- 같은 호출에서 `planId`도 바꾸면 **바뀐 뒤의 기획**으로 판정한다.
- `get_project_context`의 `guard`가 에이전트에게 미리 신호를 준다(`unapprovedPlans`, `issuesWithoutPlan`).

### 4-2. 상위 이슈 상태 롤업
하위 상태가 바뀌거나 하위가 생기거나 없어지면, 부모부터 루트까지 거슬러 올라가며 다시 계산한다.

| 하위 상태 | 상위 |
|---|---|
| 전부 `done` | `done` |
| 전부 `todo` | 변경 없음 (되돌리지 않는다) |
| 그 밖 | `in_progress` (단, 사람이 세운 `blocked`는 풀지 않는다) |

상위 기획이 미확정이면 롤업만 조용히 건너뛴다. 하위의 정당한 전이까지 실패시키지 않기 위해서다.
롤업 실패는 로그만 남기고 원래 쓰기는 유지한다. 상위 본문의 완료 조건 체크박스는 서버가
건드리지 않는다 — `ib-progress`가 근거를 보고 채운다.

### 4-3. 낙관적 잠금 (웹·에이전트 공통)
- `Issue`·`Plan`은 `version`을 가진다. 대시보드는 `If-Match: <version>` 헤더로, MCP는 `version` 인자로 보낸다.
- 버전 비교와 쓰기는 **조건부 update 하나**(`where: { id, version }`)로 묶는다. 그래서 읽고 쓰는
  사이에 끼어든 쓰기도 409로 거부된다.
- MCP 툴별 요구:
  - `update_issue`: **필수** (본문 덮어쓰기)
  - `update_plan`: 제목·본문을 바꿀 때 **필수**, 상태만 바꿀 때는 선택
  - 상태 전이·링크: 선택
- 충돌 메시지는 "다시 읽고, 그사이 변경을 보존하도록 병합한 뒤 재시도"를 안내한다.
  대시보드는 409를 받으면 알리고 최신본을 다시 불러온다.

### 4-4. 참조 무결성
- 이슈·기획·와이어프레임이 가리키는 `planId`·`domainId`·`applicationId`는 **존재하고 같은
  프로젝트 소속**이어야 한다(`common/project-refs.ts`). FK는 존재만 보장하고 소속은 보장하지
  않는다. 이 검사가 없으면 다른 프로젝트의 확정 기획을 연결해 4-1을 우회할 수 있다.
- 부모 이슈는 같은 프로젝트여야 하고, 순환하면 안 된다.
- enum 값(`status`·`type`·`value`·`effort`·`priority`)은 Service가 검사한다
  (`common/enum-guard.ts`). MCP는 zod로 막지만 REST DTO는 인터페이스라 ValidationPipe가 못 막는다.

### 4-5. 이슈 키
`<앱 접두사>-<앱별 순번>` (예: `CH-12`). 생성 트랜잭션 안에서 `Application.issueSeq`를
원자적으로 증가시켜 발급하므로 동시에 만들어도 겹치지 않는다. 앱을 지웠다 같은 접두사로 다시
만들어도 남아 있는 이슈의 최대 번호 다음부터 이어진다. 키는 부여 후 불변이다.
MCP·REST의 이슈 참조는 cuid와 키를 모두 받는다.

### 4-6. 기획 개정 · 되돌리기 · 삭제

| 상황 | 서버 동작 |
|---|---|
| 이슈가 달린 기획의 제목·본문 수정 | `needsSync = true` + 사유 기록. 막지는 않는다 — 신호다 |
| 확정 되돌리기 (approved → draft) | 진행 중 이슈는 **그대로**. 재확정 전까지 새 착수·완료 전이는 4-1에 막힌다 |
| `/ib-sync`가 이슈를 맞춘 뒤 | `mark_plan_synced(planId, version)`로 신호 해제. 그사이 기획이 또 바뀌었으면 충돌로 거부한다. 메타 표시라 `version`을 올리지 않는다 |
| 기획 삭제 | 한 트랜잭션에서 **연결된 이슈와 함께 삭제**. 다른 기획에 속한 하위는 남고 상위 연결만 풀린다. 남은 상위는 다시 롤업한다 |

확정 전이(draft→approved)는 `PlanVersion`에 "승인" 스냅샷을 남긴다. 확정본의 본문을 수정하면
"수정" 스냅샷을 남긴다. 초안 편집은 이력을 쌓지 않는다.

### 4-7. 디자인 상속
디자인은 앱마다 하나다. 앱 전용 디자인이 없으면 프로젝트 공통 디자인을 이어받는다
(`get_design` 응답의 `inherited: true`). 와이어프레임에는 강조색·모서리 반경·본문 폰트만 반영하고
면은 그레이스케일 lo-fi로 둔다 (`ib-shared/wireframe-style.md`의 "디자인 토큰 반영").

---

## 5. REST API (대시보드 ↔ 서버)

웹은 Vite 프록시 `/api`를 거쳐 호출한다. **쓰기는 사람이 하는 결정만** 연다(상태·확정·체크·삭제).
생성은 MCP가 담당한다(REST의 `POST` 생성 라우트는 프로젝트·기획·이슈뿐이다).

```
# 프로젝트 · 앱
GET    /projects                          GET /projects/:id        POST /projects
GET    /projects/:id/applications         GET /applications/:id    DELETE /applications/:id

# 기획
GET    /projects/:id/plans                POST /projects/:id/plans
GET    /plans/:id                         GET  /plans/:id/versions
PATCH  /plans/:id          (If-Match)     POST /plans/:id/snapshot
DELETE /plans/:id          → { deletedIssues }

# 이슈
GET    /projects/:id/issues               POST /projects/:id/issues
GET    /issues/:id                        PATCH /issues/:id (If-Match)    DELETE /issues/:id

# 도메인 · 와이어프레임 · 디자인 (조회 + 삭제)
GET    /projects/:id/domains     GET /domains/:id      DELETE /domains/:id
GET    /projects/:id/wireframes  GET /wireframes/:id   DELETE /wireframes/:id
GET    /projects/:id/designs     GET /projects/:id/design

# 활동 · 일일 요약
GET    /projects/:id/activity/days | /trend | /trend/daily | /daily
GET    /projects/:id/activity/daily/report      POST (재)생성 — 7장

# 실시간
GET    /events/stream      (SSE)

# Claude와 대화 — 6-1
POST   /projects/:id/chat  → NDJSON 스트림(ChatEvent)
```

**접근 제한**: 인증이 없으므로 `127.0.0.1`에만 바인딩하고, 로컬이 아닌 `Host`·`Origin`은 403으로
거부한다(`common/local-only.ts`). 웹은 Vite 프록시를 거치므로 CORS는 열지 않는다.

**오류 매핑**: Prisma 오류는 전역 필터(`common/prisma-exception.filter.ts`)가 4xx로 바꾼다
(FK 위반 → 400, 대상 없음 → 404, 유니크 위반 → 409). 그 밖의 DB 오류만 500이다.

---

## 6. MCP 서버 (Claude Code 세션 ↔ 서버)

- 전송: **Streamable HTTP, stateless** (`POST /mcp`, 요청마다 새 server+transport).
  로컬 단일 사용자 전제다.
- 등록: 대상 프로젝트 루트의 `.mcp.json`.

```json
{ "mcpServers": { "issue-board": { "type": "http", "url": "http://localhost:4000/mcp" } } }
```

| 분류 | 툴 |
|---|---|
| 맥락 읽기 | `list_projects`, `get_project_context`(cwd로 매칭 + `guard`), `list_applications` |
| 기획 | `create_plan`, `get_plan`, `update_plan`, `snapshot_plan`, `mark_plan_synced` |
| 도메인 | `create_domain`(이름 upsert), `list_domains`, `get_domain`, `delete_domain` |
| 디자인 | `create_design`(프로젝트+앱 upsert), `get_design` |
| 와이어프레임 | `create_wireframe`(같은 이름이면 새 버전), `list_wireframes`(본문 제외), `get_wireframe`, `delete_wireframe` |
| 이슈 | `create_issue`, `get_issue`, `list_issues`, `update_issue`, `update_issue_status`, `link_issue`, `delete_issue` |
| 프로젝트·앱 | `create_project`, `create_application`, `delete_project`, `delete_application` |
| 활동 | `get_daily_activity` |

`get_project_context`는 와이어프레임 HTML을 빼고 `screens`만 준다. 화면 하나가 수 KB라
컨텍스트를 아끼기 위해서다. `guard`에는 착수 가드 신호(`unapprovedPlans`, `issuesWithoutPlan`)와
재동기화 신호(`plansNeedingSync`)가 함께 담긴다.

### 생성 계층 — 스킬 (`agent/skills`)
서버에는 에이전트 실행 코드가 없다. 프롬프트와 규격은 스킬이 관리하고, `~/.claude/skills`에
심볼릭 링크로 설치한다.

```
/ib-generate (오케스트레이터 — 단계마다 사용자 체크포인트)
  0 앱 결정 → 1 /ib-plan → 2 /ib-domain → 2.5 /ib-design → 3 /ib-wireframe → 4 /ib-issues → 5 기획 확정
유지보수: /ib-sync(기획↔산출물 차이 보고·선택 반영·신호 해제) · /ib-progress(완료 조건·상태 재조정)
회고:     /ib-daily(일일 요약 → 구글 드라이브)
```

공통 규약(cwd 매칭·draft/upsert·낙관적 잠금·완료 조건 `- [ ]`·코드 구현 금지)은
`ib-shared/conventions.md` 한 곳에 둔다.

### 6-1. 대시보드 대화

`ChatService`가 로컬 `claude` CLI를 headless로 실행하고 답변을 NDJSON으로 흘려보낸다. 권한은
**보고 있는 프로젝트의 보드뿐**이며, 프롬프트가 아니라 서버가 강제한다.

- 내장 도구(파일·셸·웹)와 사용자 설정·훅을 끄고, MCP는 `/mcp/chat/:projectId` 하나만 붙인다.
- 이 엔드포인트는 `McpService`의 툴 구현을 그대로 쓰되 **허용 목록**(`CHAT_TOOLS`)만 등록한다.
  삭제가 없고 `update_plan`에 `status`가 없다 — 기획 확정은 착수 게이트(4-1)라 사람이 누른다.
- 인자의 id가 다른 프로젝트 것이면 거부한다.
- 목록은 본문 없이 준다(`get_board_overview`, `list_issues`). 작성 규격은 `get_guide`가
  `agent/skills` 문서를 그대로 읽어 준다.
- 4장의 규칙은 같은 Service를 거치므로 똑같이 적용된다. 기획을 고치면 Claude가 어긋난 이슈를
  보여주고, 사용자가 동의한 것만 고친다.
- 대화 기록은 브라우저(localStorage)에, 이어 쓰는 세션은 이 컴퓨터의 CLI에 있다. DB에는 없다.
- 밖에서 바뀐 내용이 들어오면 달라진 문단·행만 반짝인다(`apps/web/src/shimmer.ts`).

---

## 7. 실시간 반영 · 활동 로그 · 일일 요약

**쓰기 → 기록 → 이벤트**: 모든 쓰기 서비스는 `ActivityService.record` 하나를 호출한다.
- 이 호출이 `ActivityLog`를 남기고 SSE 이벤트(`issue:changed`, `plan:changed` 등)를 보낸다.
- 기록에 실패해도 원래 쓰기는 깨뜨리지 않는다.
- 주체(`source`)는 요청 경로로 판별한다. `/mcp`면 agent, 나머지는 user다.

**대시보드 갱신**
- SSE 이벤트를 **300ms 모아** 한 번만 다시 불러온다. 보드 전체는 와이어프레임 HTML을 포함해
  수백 KB라, `/ib-generate`처럼 연속으로 쓰는 동안 같은 로드가 수십 번 겹치지 않게 하기 위해서다.
- 로드마다 순번을 매겨 **마지막 요청의 응답만** 반영한다. 프로젝트 전환이나 연속 이벤트 중에
  늦게 온 옛 응답이 화면과 `version`을 되돌리지 않게 하기 위해서다.

**일일 요약**: `DailySummaryService`가 그날의 활동과 실제 작업 항목의 현재 내용을 모아
`claude -p`(CLI, headless)로 서술형 요약을 만든다.
- 프롬프트는 stdin으로 넣는다.
- `--tools ""`, `--strict-mcp-config`로 **도구와 MCP를 끈다**. 프롬프트에 이슈 본문이 들어가고
  저장소 디렉터리(`.mcp.json` 포함)에서 실행되므로, 본문의 문장이 지시처럼 읽혀 보드를 고치지
  못하게 하기 위해서다.
- 수동: `POST /projects/:id/activity/daily/report`.
- 자동: `DAILY_SUMMARY_ENABLED=1`이면 `DAILY_SUMMARY_CRON`(기본 매일 19:00 Asia/Seoul)에 실행한다.
- 구글 드라이브 업로드는 브라우저가 직접 한다(GIS 토큰, `drive.file` 스코프, 서버 비밀값 없음).

---

## 8. 남은 과제

| 항목 | 내용 |
|---|---|
| 디자인 동시 upsert | "앱당 하나"를 서비스가 조회→생성으로 보장한다. 두 세션이 동시에 저장하면 중복 행이 생길 수 있다. NOT NULL 범위 키 + 유니크 인덱스로 옮기려면 마이그레이션이 필요하다 |
| 인증 | 로컬 단일 사용자 전제라 REST·MCP 모두 무인증이다 |
| 입력 검증 | enum·참조는 Service가 막지만, 날짜·타임존 같은 쿼리 값은 형식 검사가 없다(잘못된 `tz`면 500) |
| 마이그레이션 | 개발 워처(`scripts/prisma-sync.mjs`)가 스키마 변경을 **공유 RDS에 즉시** 적용한다. 여럿이 쓰는 DB면 `pnpm dev:server` + 의도적 `db:migrate`가 안전하다 |

---

## 9. 기술 스택

| 계층 | 선택 | 이유 |
|------|------|------|
| 프론트 | React + Vite + TS (SWC) | 대시보드 :5173, `/api` 프록시 |
| 백엔드 | NestJS (:4000) | REST · SSE · MCP를 한 프로세스에 |
| DB | MySQL(AWS RDS) + Prisma | 여러 머신·세션이 같은 보드를 공유(G5) |
| 실시간 | SSE | 단방향이면 충분, WS보다 단순 |
| 에이전트 연동 | MCP (Streamable HTTP) | 생성(G3)과 다른 세션 연동(G4)을 같은 툴로 |
| 와이어프레임 | 화면별 HTML + `iframe sandbox="allow-scripts"` | lo-fi 인터랙션, 외부 리소스 금지 |
| 요약 생성 | Claude Code CLI (`claude -p`) | 사용자 구독 사용, API 키 불필요 |

---

## 10. 디렉터리 구조

```
issue-board/
├── agent/
│   ├── skills/              # ib-* 스킬 (원본) + ib-shared(공유 규격)
│   └── CLAUDE.snippet.md
├── docs/                    # ARCHITECTURE.md · PROJECT_OVERVIEW.md · 데모 스크린샷·시드
├── packages/shared/         # web ↔ server 공유 타입·상수 (Plan, Issue, DesignTokens, enum …)
└── apps/
    ├── server/              # NestJS :4000
    │   ├── prisma/          # schema.prisma · migrations
    │   ├── scripts/         # prisma-sync.mjs (스키마 워처)
    │   └── src/
    │       ├── projects/ applications/ plans/ issues/
    │       ├── domains/ designs/ wireframes/   # 도메인별 controller + service
    │       ├── activity/    # 활동 로그 · 추세 · 일일 요약(CLI · cron)
    │       ├── events/      # SSE 이벤트 버스
    │       ├── mcp/         # MCP 서버 (/mcp)
    │       └── common/      # mappers · issue-key · optimistic-lock · project-refs
    │                        # enum-guard · prisma-exception.filter · request-context
    └── web/                 # React + Vite
        └── src/
            ├── api/         # client(ApiError) · useBoardEvents(SSE) · drive · dailyReport
            └── components/  # IssueBoard · IssueTable · IssueDrawer · PlanPanel · DomainView · Erd
                             # Lifecycle · WireframeViewer · DesignSystem · Overview · Analytics
                             # DailyActivity · DailyReport
```
