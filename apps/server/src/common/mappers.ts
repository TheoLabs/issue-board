import type {
  Project as PrismaProject,
  Plan as PrismaPlan,
  PlanVersion as PrismaPlanVersion,
  Issue as PrismaIssue,
  Wireframe as PrismaWireframe,
  Domain as PrismaDomain,
  Design as PrismaDesign,
  Application as PrismaApplication,
} from '@prisma/client';
import type {
  Project,
  Plan,
  PlanVersion,
  Issue,
  Wireframe,
  Domain,
  DomainColumn,
  DomainLifecycle,
  Design,
  DesignTokens,
  Application,
  IssueStatus,
  IssueType,
  IssuePriority,
  IssueLevel,
  PlanStatus,
  WireframeFormat,
  DomainStatus,
} from '@issue-board/shared';

const iso = (d: Date): string => d.toISOString();

export function toApplication(row: PrismaApplication): Application {
  return {
    id: row.id,
    projectId: row.projectId,
    key: row.key,
    name: row.name,
    description: row.description,
    sequence: row.sequence,
    issuePrefix: row.issuePrefix,
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
  };
}

export function toDesign(row: PrismaDesign): Design {
  let tokens: DesignTokens;
  try {
    tokens = JSON.parse(row.tokens) as DesignTokens;
  } catch {
    tokens = {} as DesignTokens;
  }
  return {
    id: row.id,
    projectId: row.projectId,
    applicationId: row.applicationId ?? null,
    tokens,
    status: row.status as DomainStatus,
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
  };
}

export function toProject(row: PrismaProject): Project {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    repoPath: row.repoPath,
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
  };
}

export function toPlan(row: PrismaPlan): Plan {
  return {
    id: row.id,
    projectId: row.projectId,
    title: row.title,
    content: row.content,
    status: row.status as PlanStatus,
    version: row.version,
    applicationId: row.applicationId,
    needsSync: row.needsSync,
    syncReason: row.syncReason,
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
  };
}

export function toPlanVersion(row: PrismaPlanVersion): PlanVersion {
  return {
    id: row.id,
    planId: row.planId,
    version: row.version,
    title: row.title,
    content: row.content,
    status: row.status as PlanStatus,
    label: row.label,
    createdAt: iso(row.createdAt),
  };
}

export function toIssue(row: PrismaIssue): Issue {
  return {
    id: row.id,
    projectId: row.projectId,
    title: row.title,
    body: row.body,
    type: row.type as IssueType,
    status: row.status as IssueStatus,
    priority: row.priority as IssuePriority,
    value: row.value as IssueLevel,
    effort: row.effort as IssueLevel,
    labels: parseLabels(row.labels),
    parentId: row.parentId,
    planId: row.planId,
    screenId: row.screenId,
    domainId: row.domainId,
    applicationId: row.applicationId,
    number: row.number,
    key: row.key,
    version: row.version,
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
  };
}

export function toDomain(row: PrismaDomain): Domain {
  return {
    id: row.id,
    projectId: row.projectId,
    name: row.name,
    description: row.description,
    columns: parseColumns(row.columns),
    lifecycle: parseLifecycle(row.lifecycle),
    status: row.status as DomainStatus,
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
  };
}

export function toWireframe(row: PrismaWireframe): Wireframe {
  return {
    id: row.id,
    projectId: row.projectId,
    name: row.name,
    format: row.format as WireframeFormat,
    content: row.content,
    screens: parseScreens(row.screens),
    sequence: row.sequence,
    version: row.version,
    applicationId: row.applicationId,
    createdAt: iso(row.createdAt),
  };
}

function parseLabels(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

/** 와이어프레임의 screens(JSON 문자열)를 배열로. 깨져 있으면 빈 배열. */
export function parseScreens(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

function parseColumns(raw: string): DomainColumn[] {
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((c): DomainColumn => ({
      name: String(c?.name ?? ''),
      type: String(c?.type ?? ''),
      constraints: c?.constraints ? String(c.constraints) : undefined,
      description: c?.description ? String(c.description) : undefined,
    }));
  } catch {
    return [];
  }
}

function parseLifecycle(raw: string | null): DomainLifecycle | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    const transitions = Array.isArray(parsed?.transitions)
      ? parsed.transitions
          .map((t: unknown) => {
            const o = t as Record<string, unknown>;
            return {
              from: String(o?.from ?? ''),
              to: String(o?.to ?? ''),
              on: o?.on ? String(o.on) : undefined,
            };
          })
          .filter((t: { from: string; to: string }) => t.from && t.to)
      : [];
    if (transitions.length === 0 && !Array.isArray(parsed?.states)) return null;
    const states = Array.isArray(parsed?.states)
      ? parsed.states
          .map((s: unknown) => {
            const o = s as Record<string, unknown>;
            return {
              name: String(o?.name ?? ''),
              description: o?.description ? String(o.description) : undefined,
            };
          })
          .filter((s: { name: string }) => s.name)
      : undefined;
    return { states, transitions };
  } catch {
    return null;
  }
}
