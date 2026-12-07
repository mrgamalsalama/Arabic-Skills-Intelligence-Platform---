import { useCallback, useEffect, useState } from 'react';
import { GraduationCap, Plus, UserCheck } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { apiClient } from '../../lib/apiClient.ts';
import { hasPermission } from '../../shared/rbac.ts';
import type { ClassroomDto, OrgMemberDto } from '../../shared/types.ts';

export function ClassroomsView() {
  const { activeOrgId, activeOrgName, activeRole } = useAuth();
  const [classrooms, setClassrooms] = useState<ClassroomDto[]>([]);
  const [members, setMembers] = useState<OrgMemberDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Create classroom form
  const [name, setName] = useState('');
  const [gradeLevel, setGradeLevel] = useState(4);
  const [academicYear, setAcademicYear] = useState('1447-1448');
  const [teacherId, setTeacherId] = useState<string>('');
  const [creating, setCreating] = useState(false);

  // Enroll student state
  const [selectedClassroomId, setSelectedClassroomId] = useState<number | null>(null);
  const [selectedStudentId, setSelectedStudentId] = useState<string>('');
  const [enrolling, setEnrolling] = useState(false);

  const canManageClassrooms = hasPermission(activeRole, 'org:manage_classrooms');

  const loadData = useCallback(async () => {
    if (!activeOrgId) return;
    setLoading(true);
    setError(null);
    try {
      const classRes = await apiClient.listClassrooms(activeOrgId);
      setClassrooms(classRes.classrooms);
      if (canManageClassrooms) {
        const memRes = await apiClient.listMembers(activeOrgId);
        setMembers(memRes.members);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تحميل الفصول الدراسية.');
    } finally {
      setLoading(false);
    }
  }, [activeOrgId, canManageClassrooms]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const teachersList = members.filter((m) => m.role === 'teacher' && m.teacherId);
  const studentsList = members.filter((m) => m.role === 'student' && m.studentId);

  const handleCreateClassroom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrgId) return;
    setCreating(true);
    setFeedback(null);
    try {
      await apiClient.createClassroom(activeOrgId, {
        name,
        gradeLevel,
        academicYear,
        teacherId: teacherId ? Number(teacherId) : null,
      });
      setName('');
      setTeacherId('');
      await loadData();
      setFeedback({ type: 'success', text: 'تم إنشاء الفصل الدراسي بنجاح.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'تعذّر إنشاء الفصل.',
      });
    } finally {
      setCreating(false);
    }
  };

  const handleEnroll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrgId || !selectedClassroomId || !selectedStudentId) return;
    setEnrolling(true);
    setFeedback(null);
    try {
      await apiClient.enrollStudent(activeOrgId, selectedClassroomId, Number(selectedStudentId));
      setSelectedStudentId('');
      await loadData();
      setFeedback({ type: 'success', text: 'تم تسكين الطالب في الفصل بنجاح.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'تعذّر تسكين الطالب.',
      });
    } finally {
      setEnrolling(false);
    }
  };

  if (!activeOrgId) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 text-sm text-slate-600">
        يرجى إنشاء مؤسسة أو اختيارها أولًا لإدارة الفصول الدراسية.
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div className="pb-6 border-b border-slate-200">
        <p className="text-xs font-medium text-[#0F5C5C] mb-1">{activeOrgName}</p>
        <h1 className="font-display text-2xl font-bold text-slate-900">
          الفصول الدراسية وتوزيع الطلاب
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          {activeRole === 'teacher'
            ? 'تعرض هذه الصفحة الفصول المسندة إليك فقط وفق مبدأ أقل صلاحية.'
            : 'إنشاء الفصول، إسناد المعلمين، وتسكين الطلاب مع التحقق من انتمائهم لنفس المؤسسة على الخادم.'}
        </p>
      </div>

      {feedback && (
        <div
          role="status"
          className={`p-4 rounded-xl border text-sm ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-amber-50 border-amber-200 text-amber-900'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {canManageClassrooms && (
        <div className="grid lg:grid-cols-12 gap-6">
          <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6">
            <div className="flex items-center gap-2 mb-4">
              <Plus className="w-4 h-4 text-[#0F5C5C]" />
              <h2 className="font-display text-base font-semibold text-slate-900">
                إنشاء فصل دراسي جديد
              </h2>
            </div>

            <form onSubmit={handleCreateClassroom} className="grid sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="cls-name" className="block text-xs font-medium text-slate-700 mb-1.5">
                  اسم الفصل
                </label>
                <input
                  id="cls-name"
                  type="text"
                  required
                  minLength={2}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="مثال: الرابع الابتدائي — أ"
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                />
              </div>

              <div>
                <label htmlFor="cls-grade" className="block text-xs font-medium text-slate-700 mb-1.5">
                  الصف الدراسي
                </label>
                <select
                  id="cls-grade"
                  value={gradeLevel}
                  onChange={(e) => setGradeLevel(Number(e.target.value))}
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  {Array.from({ length: 12 }, (_, i) => i + 1).map((g) => (
                    <option key={g} value={g}>
                      الصف {g}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="cls-year" className="block text-xs font-medium text-slate-700 mb-1.5">
                  العام الدراسي
                </label>
                <input
                  id="cls-year"
                  type="text"
                  required
                  value={academicYear}
                  onChange={(e) => setAcademicYear(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg bg-white tabular-nums"
                />
              </div>

              <div>
                <label htmlFor="cls-teacher" className="block text-xs font-medium text-slate-700 mb-1.5">
                  معلم اللغة العربية (اختياري)
                </label>
                <select
                  id="cls-teacher"
                  value={teacherId}
                  onChange={(e) => setTeacherId(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">— غير مسند بعد —</option>
                  {teachersList.map((t) => (
                    <option key={t.teacherId} value={t.teacherId!}>
                      {t.fullName}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-2 flex justify-end pt-1">
                <button
                  type="submit"
                  disabled={creating}
                  className="px-5 py-2 text-sm font-medium text-white bg-[#0F5C5C] hover:bg-[#0B4747] disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
                >
                  {creating ? 'جاري الإنشاء...' : 'إنشاء الفصل'}
                </button>
              </div>
            </form>
          </section>

          <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6">
            <div className="flex items-center gap-2 mb-4">
              <UserCheck className="w-4 h-4 text-[#0369A1]" />
              <h2 className="font-display text-base font-semibold text-slate-900">
                تسكين طالب في فصل
              </h2>
            </div>

            <form onSubmit={handleEnroll} className="space-y-4">
              <div>
                <label htmlFor="enr-cls" className="block text-xs font-medium text-slate-700 mb-1.5">
                  اختر الفصل
                </label>
                <select
                  id="enr-cls"
                  required
                  value={selectedClassroomId ?? ''}
                  onChange={(e) =>
                    setSelectedClassroomId(e.target.value ? Number(e.target.value) : null)
                  }
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">— اختر الفصل —</option>
                  {classrooms.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} (الصف {c.gradeLevel})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="enr-std" className="block text-xs font-medium text-slate-700 mb-1.5">
                  اختر الطالب
                </label>
                <select
                  id="enr-std"
                  required
                  value={selectedStudentId}
                  onChange={(e) => setSelectedStudentId(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">— اختر الطالب —</option>
                  {studentsList.map((s) => (
                    <option key={s.studentId} value={s.studentId!}>
                      {s.fullName} (الصف {s.gradeLevel ?? '—'})
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="submit"
                disabled={enrolling || classrooms.length === 0 || studentsList.length === 0}
                className="w-full px-4 py-2 text-sm font-medium text-white bg-[#0369A1] hover:bg-[#075985] disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
              >
                {enrolling ? 'جاري التسكين...' : 'تأكيد التسكين'}
              </button>
              {studentsList.length === 0 && (
                <p className="text-xs text-slate-500">
                  أضف طلابًا من صفحة "إدارة الأعضاء" أولًا ليظهروا هنا.
                </p>
              )}
            </form>
          </section>
        </div>
      )}

      {/* Classrooms List */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center gap-2">
          <GraduationCap className="w-4 h-4 text-[#0F5C5C]" />
          <h2 className="font-display text-base font-semibold text-slate-900">
            الفصول المسجلة ({classrooms.length})
          </h2>
        </div>

        {error ? (
          <div className="p-6 text-sm text-amber-900 bg-amber-50">{error}</div>
        ) : loading ? (
          <div className="p-8 text-center text-sm text-slate-500">جاري تحميل الفصول...</div>
        ) : classrooms.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            لا توجد فصول دراسية مسجلة في هذه المؤسسة حتى الآن.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-right">
              <thead className="bg-[#F7F9FA] text-slate-600 text-xs border-b border-slate-200">
                <tr>
                  <th className="px-6 py-3 font-medium">اسم الفصل</th>
                  <th className="px-6 py-3 font-medium">الصف</th>
                  <th className="px-6 py-3 font-medium">المعلم المسؤول</th>
                  <th className="px-6 py-3 font-medium">عدد الطلاب</th>
                  <th className="px-6 py-3 font-medium">العام الدراسي</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {classrooms.map((cls) => (
                  <tr key={cls.id} className="hover:bg-slate-50/70">
                    <td className="px-6 py-3.5 font-medium text-slate-900">{cls.name}</td>
                    <td className="px-6 py-3.5 text-slate-600 tabular-nums">الصف {cls.gradeLevel}</td>
                    <td className="px-6 py-3.5 text-slate-600">
                      {cls.teacherName ?? 'غير مسند بعد'}
                    </td>
                    <td className="px-6 py-3.5 font-mono text-slate-900 tabular-nums">
                      {cls.studentCount}
                    </td>
                    <td className="px-6 py-3.5 font-mono text-xs text-slate-500 tabular-nums">
                      {cls.academicYear}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
