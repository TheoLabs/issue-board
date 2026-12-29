import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { PrismaService } from '../prisma/prisma.service';

/** 레코드가 다른 레코드를 가리키는 참조들. undefined·null은 검사하지 않는다(변경 없음·연결 해제). */
export interface ProjectRefs {
  planId?: string | null;
  domainId?: string | null;
  applicationId?: string | null;
}

/**
 * 참조가 실제로 있고 **같은 프로젝트** 소속인지 확인한다.
 *
 * FK는 존재만 보장하고 소속은 보장하지 않는다. 검사 없이 두면
 *  - 다른 프로젝트의 확정(approved) 기획을 연결해 기획 확정 가드를 우회할 수 있고,
 *  - 다른 프로젝트 앱의 이슈 순번·접두사를 소비하며,
 *  - 없는 id는 FK 오류로 500이 된다(에이전트가 원인을 알 수 없다).
 */
export async function assertProjectRefs(
  prisma: PrismaService,
  projectId: string,
  refs: ProjectRefs,
): Promise<void> {
  const checks: Array<Promise<{ projectId: string } | null>> = [];
  const labels: string[] = [];
  const push = (
    label: string,
    id: string | null | undefined,
    find: (id: string) => Promise<{ projectId: string } | null>,
  ) => {
    if (!id) return;
    labels.push(`${label} ${id}`);
    checks.push(find(id));
  };
  const select = { projectId: true } as const;
  push('기획', refs.planId, (id) =>
    prisma.plan.findUnique({ where: { id }, select }),
  );
  push('도메인', refs.domainId, (id) =>
    prisma.domain.findUnique({ where: { id }, select }),
  );
  push('애플리케이션', refs.applicationId, (id) =>
    prisma.application.findUnique({ where: { id }, select }),
  );

  const rows = await Promise.all(checks);
  rows.forEach((row, i) => {
    if (!row) {
      throw new NotFoundException(`${labels[i]}을(를) 찾을 수 없습니다.`);
    }
    if (row.projectId !== projectId) {
      throw new BadRequestException(
        `${labels[i]}은(는) 다른 프로젝트 소속입니다. 같은 프로젝트의 것만 연결할 수 있습니다.`,
      );
    }
  });
}
