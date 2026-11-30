import { appConfig } from '@/lib/runtime-config';
import { env } from '@/lib/selfhost-storage';
import { getChatGPTUser } from '../../../../../chatgpt-auth';
import { reply, validId } from '../../../../../lib/collaboration';

export const dynamic = 'force-dynamic';

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getChatGPTUser();
  if (!user) return reply({ error: 'unauthorized' }, 401);
  const origin = request.headers.get('origin');
  if (origin && origin !== appConfig('ORIGIN')) return reply({ error: 'invalid' }, 403);
  const { id } = await context.params;
  const taskId = new URL(request.url).searchParams.get('taskId');
  if (!validId(taskId) || !validId(id) || !/^[0-9a-f-]{36}$/i.test(id)) return reply({ error: 'invalid' }, 400);
  try {
    const file = await env.DB!.prepare(`SELECT a.object_key,a.size FROM task_attachments a
      JOIN tasks t ON t.id=a.task_id WHERE a.id=? AND a.task_id=? AND a.kind='file'
      AND t.user_id=?`).bind(id, taskId, user.userId)
      .first<{ object_key: string; size: number }>();
    if (!file) return reply({ error: 'not_found' }, 404);
    const object = await env.BUCKET!.get(file.object_key);
    if (!object || object.size !== file.size) return reply({ error: 'not_found' }, 404);
    return new Response(object.body as BodyInit, { headers: {
      'Content-Type': 'application/octet-stream',
      'Content-Length': String(file.size),
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'Referrer-Policy': 'no-referrer',
    } });
  } catch { return reply({ error: 'failed' }, 500); }
}
