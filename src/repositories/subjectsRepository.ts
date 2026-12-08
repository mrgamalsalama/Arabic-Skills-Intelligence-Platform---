import { asc, eq } from 'drizzle-orm';
import { db, withDbRetry } from '../db/index.ts';
import { subjects } from '../db/schema.ts';
import type { SubjectDto } from '../shared/types.ts';

export async function listActiveSubjects(): Promise<SubjectDto[]> {
  try {
    const rows = await withDbRetry(() =>
      db
        .select()
        .from(subjects)
        .where(eq(subjects.isActive, true))
        .orderBy(asc(subjects.sortOrder))
    );

    return rows.map((row) => ({
      id: row.id,
      code: row.code,
      nameAr: row.nameAr,
      nameEn: row.nameEn,
      description: row.description,
      sortOrder: row.sortOrder,
    }));
  } catch (error) {
    console.error('Failed to load Arabic subjects:', error);
    throw new Error('تعذّر تحميل مجالات اللغة العربية.', { cause: error });
  }
}
