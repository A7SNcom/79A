// Run after `next build`. Uses only temporary data and a local server.
import assert from 'node:assert/strict';
import { randomBytes, randomUUID, createHash, createHmac } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const dir = await mkdtemp(join(tmpdir(), 'hasa-test-'));
let server;
try {
  const data = join(dir, 'data'); await mkdir(data);
  const init = spawnSync('python3', ['scripts/init-selfhost-db.py', join(data, 'khutwa.sqlite')]);
  assert.equal(init.status, 0, init.stderr.toString());
  const socket = createServer(); await new Promise(resolve => socket.listen(0, '127.0.0.1', resolve));
  const port = socket.address().port; await new Promise(resolve => socket.close(resolve));
  const origin = `http://127.0.0.1:${port}`;
  const otpSecret = randomBytes(32).toString('hex');
  server = spawn(process.execPath, ['.next/standalone/server.js'], { env: { ...process.env, NODE_ENV:'production', HOSTNAME:'127.0.0.1', PORT:String(port), KHUTWA_ORIGIN:origin, KHUTWA_DATA_DIR:data, KHUTWA_KEY_DB_PATH:join(dir,'keys.sqlite'), KHUTWA_KEY_ENCRYPTION_KEY:randomBytes(32).toString('base64'), KHUTWA_OTP_SECRET:otpSecret }, stdio:'ignore' });
  let ready = false;
  for (let i=0; i<100; i++) { try { await fetch(origin); ready=true; break; } catch { await new Promise(resolve=>setTimeout(resolve,100)); } }
  assert.ok(ready, 'test server did not start');
  const request = (path, init={}) => fetch(origin+path, init);
  const page = await request('/'); assert.equal(page.status, 200);
  assert.equal(page.headers.get('x-content-type-options'),'nosniff');
  assert.equal(page.headers.get('x-frame-options'),'DENY');
  assert.match(page.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.equal((await request('/api/vault')).status,401);
  const guest = await request('/api/guest-session',{method:'POST',headers:{origin}});
  const cookie = guest.headers.get('set-cookie').split(';')[0];
  const other = await request('/api/guest-session',{method:'POST',headers:{origin}});
  const otherCookie = other.headers.get('set-cookie').split(';')[0];
  const marker = `private-${randomUUID()}`;
  const vault = {version:1,tasks:[{id:randomUUID(),title:marker}],details:{},activity:[],recurrenceChecks:[],journals:{},profile:{name:null},viewPositions:{today:null,week:null}};
  const envelope = {version:1,ciphertext:Buffer.from(JSON.stringify(vault)).toString('base64url')};
  const headers = {cookie,origin,'content-type':'application/json'};
  assert.equal((await request('/api/vault',{method:'PUT',headers,body:JSON.stringify({envelope,revision:0})})).status,200);
  assert.equal((await (await request('/api/vault',{headers:{cookie:otherCookie}})).json()).envelope,null);
  assert.equal((await request('/mcp',{method:'POST',headers:{cookie,origin:'https://attacker.invalid','content-type':'text/plain'},body:JSON.stringify({jsonrpc:'2.0',method:'ping',id:1})})).status,403);
  assert.equal((await request('/mcp',{method:'POST',headers:{...headers,origin:'https://attacker.invalid'},body:JSON.stringify({jsonrpc:'2.0',method:'ping',id:1})})).status,403);
  assert.equal((await request('/mcp',{method:'POST',headers,body:JSON.stringify({jsonrpc:'2.0',method:'ping',id:1})})).status,200);
  assert.equal((await request('/api/details?taskId=x',{method:'DELETE',headers:{cookie}})).status,403);
  const fileId = randomUUID(), bytes=Buffer.from(`attachment-${marker}`);
  assert.equal((await request(`/api/vault/attachments/${fileId}`,{method:'PUT',headers:{cookie,origin,'content-type':'application/octet-stream'},body:bytes})).status,200);
  assert.equal((await request(`/api/vault/attachments/${fileId}`,{headers:{cookie:otherCookie}})).status,404);
  const token=cookie.split('=')[1], guestId='guest_'+createHash('sha256').update(token).digest('hex');
  const db=new DatabaseSync(join(data,'khutwa.sqlite'));
  const row=db.prepare('SELECT object_key FROM server_encrypted_attachments WHERE owner_id=? AND id=?').get(guestId,fileId);
  const file=join(data,row.object_key), saved=file+'.saved';
  assert.ok(!(await readFile(file)).includes(bytes));
  const session=randomBytes(32).toString('hex'), userId=`test_${randomUUID()}`;
  db.prepare('INSERT INTO auth_users(user_id,email,display_name) VALUES(?,?,?)').run(userId,'test@example.invalid','Test');
  db.prepare('INSERT INTO auth_sessions(token_hash,user_id,expires_at) VALUES(?,?,?)').run(createHash('sha256').update(session).digest('hex'),userId,Date.now()+60000);
  const accountCookie=`khutwa_session=${session}; ${cookie}`;
  await rename(file,saved);
  assert.equal((await request('/api/vault',{headers:{cookie:accountCookie}})).status,500);
  assert.ok(db.prepare('SELECT 1 FROM server_encrypted_vaults WHERE user_id=?').get(guestId));
  assert.equal(db.prepare('SELECT 1 FROM server_encrypted_vaults WHERE user_id=?').get(userId),undefined);
  await rename(saved,file);
  const adopted=await request('/api/vault',{headers:{cookie:accountCookie}}); assert.equal(adopted.status,200);
  const adoptedVault=await adopted.json(); assert.equal(JSON.parse(Buffer.from(adoptedVault.envelope.ciphertext,'base64url')).tasks[0].title,marker);
  const copied=await request(`/api/vault/attachments/${fileId}`,{headers:{cookie:accountCookie}}); assert.deepEqual(Buffer.from(await copied.arrayBuffer()),bytes);
  assert.ok(db.prepare('SELECT 1 FROM server_encrypted_vaults WHERE user_id=?').get(guestId));
  assert.ok(!(await readFile(join(data,'khutwa.sqlite'))).includes(Buffer.from(marker)));
  // A locked OTP must not establish a session, even if its code is correct.
  const email='test@example.invalid', code='123456';
  const codeHash=createHmac('sha256',otpSecret).update(email+'\0'+code).digest('hex');
  const challenge=()=>db.prepare('INSERT INTO auth_challenges(email,code_hash,created_at,expires_at,attempts) VALUES(?,?,?,?,?)');
  challenge().run(email,codeHash,Date.now(),Date.now()+60000,5);
  const verify=()=>request('/verify-code',{method:'POST',redirect:'manual',headers:{origin,cookie:`khutwa_pending_email=${email}`,'content-type':'application/x-www-form-urlencoded'},body:`code=${code}`});
  let result=await verify(); assert.ok(!result.headers.get('set-cookie')?.includes('khutwa_session='));
  challenge().run(email,codeHash,Date.now(),Date.now()+60000,4);
  result=await verify(); assert.ok(result.headers.get('set-cookie')?.includes('khutwa_session='));

  // Failed verification of a migrated file must leave legacy data untouched.
  const legacyTask=randomUUID(), legacyFile=randomUUID(), legacyKey=`attachments/${randomUUID()}`;
  const legacyBytes=Buffer.from(`legacy-${marker}`);
  await writeFile(join(data,legacyKey),legacyBytes);
  db.prepare('INSERT INTO tasks(id,user_id,title,created_at) VALUES(?,?,?,?)').run(legacyTask,userId,'legacy',Date.now());
  db.prepare("INSERT INTO task_attachments(id,task_id,kind,name,object_key,size,created_at) VALUES(?,?,'file',?,?,?,?)").run(legacyFile,legacyTask,'legacy.txt',legacyKey,legacyBytes.length,Date.now());
  const otherActivity=randomUUID();
  db.prepare("INSERT INTO activity(id,owner_id,task_id,actor_id,actor_name,action,task_title,scope_ids,created_at) VALUES(?,?,?,?,?,?,?,?,?)").run(otherActivity,'another_user',randomUUID(),userId,'Test','updated','Other','[]',Date.now());
  const finalize=()=>request('/api/vault/finalize',{method:'POST',headers:{cookie:accountCookie,origin,'content-type':'application/json'},body:JSON.stringify({confirm:'I_HAVE_VERIFIED_MY_ENCRYPTED_VAULT',revision:adoptedVault.revision})});
  assert.equal((await finalize()).status,409);
  assert.deepEqual(await readFile(join(data,legacyKey)),legacyBytes);
  const upload=(body)=>request(`/api/vault/attachments/${legacyFile}`,{method:'PUT',headers:{cookie:accountCookie,origin,'content-type':'application/octet-stream'},body});
  assert.equal((await upload(Buffer.from('incorrect'))).status,200);
  assert.equal((await finalize()).status,409);
  assert.deepEqual(await readFile(join(data,legacyKey)),legacyBytes);
  assert.equal((await upload(legacyBytes)).status,200);
  assert.equal((await finalize()).status,200);
  assert.ok(db.prepare('SELECT 1 FROM activity WHERE id=?').get(otherActivity));
  assert.equal(db.prepare('SELECT 1 FROM tasks WHERE id=?').get(legacyTask),undefined);
  db.close();
  console.log('Security integration checks passed.');
} finally {
  if (server && server.exitCode === null && server.signalCode === null) {
    server.kill();
    await new Promise(resolve => server.once('exit', resolve));
  }
  await rm(dir,{recursive:true,force:true});
}
