import { spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { openDb } from '../lib/db.ts';
import { activeAccount } from '../lib/accounts.ts';
import { lock } from '../lib/tasks.ts';
import { DATA, ROOT } from '../lib/strategies.ts';
import { PLATFORM_IDS, type Platform } from '../lib/platforms.ts';
import { connection, project } from '../lib/platform-data.ts';
import type { PlatformJob } from '../lib/platform-jobs.ts';

const accountId=Number(process.argv[2]),job=JSON.parse(process.argv[3] || '{}') as PlatformJob;
const db=openDb(),runId=Number(process.env.EVERYONE_CONTENT_RUN_ID);
let release:(()=>void)|undefined,stopped=false;
const children=new Set<ChildProcess>();
const stop=()=>{stopped=true;for(const child of children)child.kill('SIGTERM');};
process.on('SIGTERM',stop);process.on('SIGINT',stop);
try {
  activeAccount(db,accountId);release=lock('platforms');
  const p=job.projectId ? project(db,accountId,job.projectId) : null;
  const platforms:Platform[]=job.provider ? [job.provider] : job.providers ?? (p
    ? db.prepare('SELECT provider FROM publish_platform_tasks WHERE project_id=?').all(p.id).map(r=>r.provider as Platform)
    : PLATFORM_IDS.filter(id=>connection(db,accountId,id)?.enabled));
  if(!platforms.length)throw new Error('没有可运行的平台');
  let completed=0,partial=0,failed=0;
  const runOne=async(provider:Platform)=>{
    if(stopped)return;
    const conn=connection(db,accountId,provider);
    if(!conn || !conn.enabled){console.error(provider+'：平台未连接或已停用');failed++;return;}
    const directory=join(DATA,'platforms',String(accountId),conn.connection_id);
    mkdirSync(directory,{recursive:true,mode:0o700});
    const cfg=join(directory,'config.json');
    writeFileSync(cfg,JSON.stringify({chromePort:conn.debug_port,chromeProfile:join(directory,'chrome-profile'),xHandle:conn.handle,disabled:[],site:{enabled:false}}),{mode:0o600});
    console.log(`开始 ${provider} / ${job.action}`);
    const code=await new Promise<number>(resolve=>{
      const child=spawn(process.execPath,['collector/platform-worker.ts',String(accountId),provider,job.action,job.projectId || ''],{
        cwd:ROOT,stdio:['ignore','inherit','inherit'],env:{...process.env,MAITIAN_CONFIG:cfg},
      });
      children.add(child);
      const timeout=setTimeout(()=>child.kill('SIGTERM'),job.action==='fill'?4.5*3600000:15*60000);
      child.once('error',()=>{children.delete(child);clearTimeout(timeout);resolve(1);});
      child.once('close',code=>{children.delete(child);clearTimeout(timeout);resolve(code ?? 1);});
    });
    if(code===0)completed++;else if(code===2)partial++;else failed++;
    if(runId)db.prepare('UPDATE task_runs SET progress=? WHERE id=? AND account_id=?').run(Math.round((completed+partial+failed)*100/platforms.length),runId,accountId);
  };
  const width=job.action==='fill'?2:1;
  for(let i=0;i<platforms.length&&!stopped;i+=width)await Promise.all(platforms.slice(i,i+width).map(runOne));
  const status=stopped?'interrupted':failed||partial?(completed||partial?'partial':'failed'):'done';
  if(runId)db.prepare("UPDATE task_runs SET status=?,finished_at=datetime('now') WHERE id=? AND account_id=?").run(status,runId,accountId);
  if(stopped || failed || partial)process.exitCode=1;
}catch(error){console.error(error instanceof Error?error.message:'平台任务失败');process.exitCode=1;}
finally {
  if(job.action==='fill' && job.projectId)db.prepare("UPDATE publish_platform_tasks SET status='interrupted',detail='任务已中断，请核对浏览器页面后继续',updated_at=datetime('now') WHERE project_id=? AND status='running'").run(job.projectId);
  release?.();db.close();
}
