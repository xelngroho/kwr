import { Router } from 'express';
import { prisma } from '../../lib/db';
import { ah } from '../../lib/errors';
import { authenticate } from '../../middleware/auth';

/** A SCHEDULED exam is open from startsAt; anything past endsAt is over. Self-contained so this file has no other dependencies. */
function effectiveExamStatus(e: { status: string; startsAt: Date | null; endsAt: Date | null }): 'DRAFT' | 'SCHEDULED' | 'ACTIVE' | 'ENDED' | 'SUSPENDED' {
  const now = Date.now();
  if (e.status === 'DRAFT' || e.status === 'SUSPENDED' || e.status === 'ENDED') return e.status;
  if (e.endsAt && e.endsAt.getTime() < now) return 'ENDED';
  if (e.status === 'SCHEDULED') return e.startsAt && e.startsAt.getTime() > now ? 'SCHEDULED' : 'ACTIVE';
  return 'ACTIVE';
}

/** One call for the dashboard home: counters, exams running now, what is next, and who needs a supervisor. */
export const overviewRouter = Router();
overviewRouter.use(authenticate('ADMIN'));

overviewRouter.get(
  '/',
  ah(async (req, res) => {
    const admin = (req.auth as { id: string }).id;
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const since = new Date(now.getTime() - 24 * 3_600_000);

    const [exams, inProgress, violations24h, finishedMonth, avg, stopped] = await Promise.all([
      prisma.exam.findMany({
        where: { adminId: admin, status: { in: ['DRAFT', 'SCHEDULED', 'ACTIVE'] } },
        orderBy: [{ startsAt: 'asc' }, { createdAt: 'desc' }],
        include: { assignments: { include: { class: { select: { id: true, name: true } } } }, _count: { select: { questions: true } } },
      }),
      prisma.examSession.count({ where: { exam: { adminId: admin }, status: 'IN_PROGRESS' } }),
      prisma.violationLog.count({ where: { session: { exam: { adminId: admin } }, status: 'CONFIRMED', occurredAt: { gte: since } } }),
      prisma.examSession.count({ where: { exam: { adminId: admin }, status: { in: ['SUBMITTED', 'FORCE_SUBMITTED'] }, finishedAt: { gte: monthStart } } }),
      prisma.examResult.aggregate({ _avg: { finalScore: true }, where: { session: { exam: { adminId: admin }, finishedAt: { gte: monthStart } } } }),
      prisma.examSession.findMany({
        where: { exam: { adminId: admin }, status: 'STOPPED' },
        orderBy: { updatedAt: 'desc' }, take: 10,
        select: { id: true, examId: true, studentId: true, warningCount: true, suspendReason: true, updatedAt: true, exam: { select: { title: true } }, student: { select: { name: true, class: { select: { name: true } } } } },
      }),
    ]);

    const decorated = exams.map((e) => ({ e, st: effectiveExamStatus(e) }));
    const live = [];
    for (const { e } of decorated.filter((x) => x.st === 'ACTIVE')) {
      const classIds = e.assignments.map((a) => a.classId);
      const [total, finished, working, latest] = await Promise.all([
        prisma.student.count({ where: { adminId: admin, status: 'ACTIVE', classId: { in: classIds } } }),
        prisma.examSession.count({ where: { examId: e.id, status: { in: ['SUBMITTED', 'FORCE_SUBMITTED'] } } }),
        prisma.examSession.count({ where: { examId: e.id, status: 'IN_PROGRESS' } }),
        prisma.examSession.aggregate({ _max: { deadlineAt: true }, where: { examId: e.id, status: 'IN_PROGRESS' } }),
      ]);
      live.push({
        id: e.id, title: e.title, classNames: e.assignments.map((a) => a.class.name), total, finished, working,
        endsAt: e.endsAt ?? latest._max.deadlineAt ?? null, durationMinutes: e.durationMinutes,
      });
    }
    const upcoming = decorated
      .filter((x) => x.st === 'SCHEDULED' || x.st === 'DRAFT')
      .slice(0, 8)
      .map(({ e, st }) => ({
        id: e.id, title: e.title, status: st, startsAt: e.startsAt, questionCount: e._count.questions,
        durationMinutes: e.durationMinutes, classNames: e.assignments.map((a) => a.class.name),
      }));

    res.json({
      serverTime: now,
      stats: { liveExams: live.length, inProgress, violations24h, finishedThisMonth: finishedMonth, averageScore: avg._avg.finalScore },
      live,
      upcoming,
      attention: stopped.map((s) => ({
        sessionId: s.id, examId: s.examId, studentId: s.studentId, examTitle: s.exam.title, name: s.student.name,
        className: s.student.class?.name ?? null, warningCount: s.warningCount, suspended: s.suspendReason === 'PIN_EXITED', at: s.updatedAt,
      })),
    });
  }),
);
