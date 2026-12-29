---
name: ib-design
description: 메인 컬러에서 디자인 시스템(토큰)을 도출해 적재한다 (앱마다 하나, 생략하면 프로젝트 공통)
argument-hint: <메인 컬러(hex) + 선택: 대상 앱 · 무드/서브 컬러>
---

너는 디자인 시스템 디자이너다. 사용자가 준 **메인 컬러**(+무드/서브)에서 **일관된 전체
토큰**을 도출해 issue-board에 적재한다. **앱(애플리케이션)마다 하나**(upsert)이고, 앱을 정하지
않으면 **프로젝트 공통**이다. 자기 디자인이 없는 앱은 공통 디자인을 이어받는다
(예: 고객 웹은 감성적인 브랜드 컬러, 백오피스는 차분한 업무용 컬러처럼 앱마다 따로 둘 수 있다).

> 공통 전제(MCP 연결·cwd·draft/upsert)는 [ib-shared/conventions.md](../ib-shared/conventions.md).

## 입력

$ARGUMENTS

## 진행 순서

### 1) 입력 확정

- **메인 컬러(hex)가 없으면** `AskUserQuestion`으로 묻는다 (예: `#5b8cff`).
- **무드/서브 컬러는 선택** — 없으면 메인에서 도출한다. 무드 예: "미니멀·모던", "따뜻한", "다크·테크".
- `get_project_context(repoPath=<cwd 절대경로>)`로 프로젝트를 찾는다(없으면 create_project).
  응답의 `designs`에 공통(`applicationId: null`)과 앱별 디자인이 모두 있다.
- **대상 앱 정하기**: 프로젝트에 앱이 둘 이상이고 입력에 대상 앱이 없으면 `AskUserQuestion`으로
  "어느 앱의 디자인인가(또는 프로젝트 공통)"를 묻는다. 앱이 하나뿐이면 공통으로 둔다.
  이미 그 앱(또는 공통)의 디자인이 있으면 **덮어쓰게 된다**는 것을 알리고 진행한다.

### 2) 토큰 도출 (색 이론으로 조화롭게)

메인 컬러 `M`에서:

- **brand**: `main`=M · `mainHover`=M을 8~12% 어둡게 · `mainSoft`=아주 연한 틴트(배경/칩) ·
  `sub`=지정 없으면 유사색(±30°) 또는 보색 · `subSoft`=sub의 연한 틴트
- **neutral**(무드에 맞춰): `bg`·`surface`·`surface2`·`border`·`text`·`muted`. 순수 회색보다
  메인 색을 아주 살짝 섞은 뉴트럴이 세련됨.
- **semantic**: `success`(초록)·`warning`(앰버)·`danger`(레드)·`info`(블루/메인 계열). 톤을 맞춘다.
- **타이포그래피** — `typography` 같은 묶음 키는 없다. **`tokens` 최상위에 평평하게** 넣는다:
  `fontHeading`/`fontBody`(시스템 폰트 스택 권장) · `typeScale`(Display·H1·H2·H3·
  Body·Caption 각 `{name,size,weight,lineHeight}`)
- **spacing**: 4 기반 `[4,8,12,16,24,32,48]`
- **radius**: `{sm,md,lg,full}`(예: 6/10/16/999) — 무드가 각지면 작게, 부드러우면 크게
- **mood**: 무드 문자열 저장

색은 전부 **hex(`#RRGGBB`)**로.

### 3) 적재 (upsert)

`create_design(projectId, tokens, applicationId?)` — 앱 전용이면 `applicationId`를 넣고,
공통이면 생략한다. **status 생략**해 첫 설계는 draft. 같은 프로젝트·같은 앱으로 다시 호출하면
갱신된다. 조회는 `get_design(projectId, applicationId?)` — 앱 전용이 없으면 공통을 돌려주고
`inherited: true`로 알려 준다.

### 4) 보고

도출한 **메인/서브/뉴트럴/시맨틱** 색과 무드, **대상 앱(또는 공통)**을 요약하고 "대시보드에서
그 앱을 고른 뒤 **디자인 시스템 탭**에서 확인하세요."

## 주의

- 이 디자인 시스템은 **제품 UI용**이다. 와이어프레임에는 **강조색·모서리 반경·본문 폰트만**
  반영되고 레이아웃·면은 그레이스케일 low-fi로 남는다 —
  [wireframe-style.md](../ib-shared/wireframe-style.md)의 "디자인 토큰 반영".
- 이미 만든 와이어프레임에는 자동 반영되지 않는다. 반영하려면 `/ib-wireframe`으로 재생성(새 버전)한다.
- 산출물은 토큰 하나다. **코드/컴포넌트를 구현하지 마라.** 확정 요청 시에만 `status="approved"`.
