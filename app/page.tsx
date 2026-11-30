import { getChatGPTUser } from './chatgpt-auth';
import TaskApp from './task-app';
export const dynamic = 'force-dynamic';
export default async function Home(){const user=await getChatGPTUser(); return <TaskApp isAuthenticated={Boolean(user && !user.isGuest)} accountLabel={user?.email||'زائر حصى'}/>}
