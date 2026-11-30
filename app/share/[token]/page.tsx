import { requireChatGPTUser } from '../../chatgpt-auth';
import TaskApp from '../../task-app';
export const dynamic='force-dynamic';
export default async function SharedPage({params}:{params:Promise<{token:string}>}){const {token}=await params;await requireChatGPTUser(`/share/${encodeURIComponent(token)}`);return <TaskApp invitationToken={token}/>}
