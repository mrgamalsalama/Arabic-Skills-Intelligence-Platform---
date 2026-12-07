import { desc, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { auditLogs, users } from '../db/schema.ts';
import type { AuditLogDto } from '../shared/types.ts';

export async function recordAuditLog(params: {
  organizationId?: number | null;
  actorUserId?: number | null;
  actorRole: string;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  metadataJson?: Record<string, unknown>;
  ipAddress?: string | null;
}): Promise<void> {
  try {
    await db.insert(auditLogs).values({
      organizationId: params.organizationId ?? null,
      actorUserId: params.actorUserId ?? null,
      actorRole: params.actorRole,
      action: params.action,
      resourceType: params.resourceType,
      resourceId: params.resourceId ?? null,
      metadataJson: params.metadataJson ?? {},
      ipAddress: params.ipAddress ?? null,
    });
  } catch (error) {
    console.error('Failed to record audit log:', error);
  }
}

export async function listAuditLogsForOrg(
  organizationId: number,
  limit = 25
): Promise<AuditLogDto[]> {
  try {
    const rows = await db
      .select({
        log: auditLogs,
        actorName: users.fullName,
      })
      .from(auditLogs)
      .leftJoin(users, eq(auditLogs.actorUserId, users.id))
      .where(eq(auditLogs.organizationId, organizationId))
      .orderBy(desc(auditLogs.createdAt))
      .limit(limit);

    return rows.map(({ log, actorName }) => ({
      id: log.id,
      organizationId: log.organizationId,
      actorUserId: log.actorUserId,
      actorName: actorName ?? 'النظام',
      actorRole: log.actorRole,
      action: log.action,
      resourceType: log.resourceType,
      resourceId: log.resourceId,
      metadataJson: log.metadataJson ?? {},
      createdAt: log.createdAt.toISOString(),
    }));
  } catch (error) {
    console.error('Failed to fetch audit logs:', error);
    throw new Error('تعذّر تحميل سجل الأحداث.', { cause: error });
  }
}
