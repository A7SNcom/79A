import { env } from '@/lib/selfhost-storage';
import { getChatGPTUser } from '../../../chatgpt-auth';
import { reply } from '../../../lib/collaboration';

export const dynamic = 'force-dynamic';

export async function GET() {
  const user = await getChatGPTUser();
  if (!user) return reply({ error: 'unauthorized' }, 401);
  try {
    await env.DB!.prepare(`CREATE TABLE IF NOT EXISTS daily_journals (
      user_id TEXT NOT NULL, journal_date TEXT NOT NULL, content TEXT NOT NULL DEFAULT '', updated_at INTEGER NOT NULL,
      PRIMARY KEY(user_id,journal_date)
    )`).run();
    const uid = user.userId;
    const [tasks, details, attachments, activity, recurrenceChecks, journals, ordering, profile] = await Promise.all([
      env.DB!.prepare(`SELECT id,parent_id AS parentId,title,done,created_at AS createdAt,deleted_at AS deletedAt,
        start_date AS startDate,due_date AS dueDate,color,daily AS isDaily,weekly AS isWeekly,daily_since AS repeatSince,
        daily_anchor AS dailyAnchor,weekly_anchor AS weeklyAnchor,is_note AS isNote FROM tasks WHERE user_id=? ORDER BY created_at,id`).bind(uid).all(),
      env.DB!.prepare(`SELECT d.task_id AS taskId,d.description FROM task_details d JOIN tasks t ON t.id=d.task_id WHERE t.user_id=?`).bind(uid).all(),
      env.DB!.prepare(`SELECT a.id,a.task_id AS taskId,a.kind,a.name,a.url,a.mime,a.size,a.width,a.height,a.created_at AS createdAt
        FROM task_attachments a JOIN tasks t ON t.id=a.task_id WHERE t.user_id=? ORDER BY a.created_at,a.id`).bind(uid).all(),
      env.DB!.prepare(`SELECT id,task_id AS taskId,actor_name AS actorName,action,task_title AS taskTitle,
        before_value AS beforeValue,after_value AS afterValue,created_at AS createdAt FROM activity WHERE owner_id=? OR actor_id=? ORDER BY created_at,id`).bind(uid,uid).all(),
      env.DB!.prepare(`SELECT r.task_id AS taskId,r.kind,r.occurrence_date AS date,r.done,r.updated_at AS updatedAt
        FROM recurrence_checks r JOIN tasks t ON t.id=r.task_id WHERE t.user_id=?`).bind(uid).all(),
      env.DB!.prepare('SELECT journal_date AS date,content,updated_at AS updatedAt FROM daily_journals WHERE user_id=? ORDER BY journal_date').bind(uid).all(),
      env.DB!.prepare('SELECT task_id AS taskId,position FROM task_order WHERE user_id=?').bind(uid).all(),
      env.DB!.prepare('SELECT name FROM profiles WHERE user_id=?').bind(uid).first(),
    ]);
    return reply({ version: 1, tasks: tasks.results, details: details.results, attachments: attachments.results,
      activity: activity.results, recurrenceChecks: recurrenceChecks.results, journals: journals.results,
      order: ordering.results, profile: profile ?? null });
  } catch { return reply({ error: 'export_failed' }, 500); }
}
