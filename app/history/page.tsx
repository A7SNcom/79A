import { requireChatGPTUser } from '../chatgpt-auth';
import TaskApp from '../task-app';
export const dynamic='force-dynamic';
export default async function HistoryPage(){await requireChatGPTUser('/history');return <TaskApp initialHistory/>}
