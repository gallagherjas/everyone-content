import { spawn } from 'node:child_process';
import type { DatabaseSync } from 'node:sqlite';
import { activeAccount, InputError, listAccounts } from './accounts.ts';
import { openDb, DB_PATH } from './db.ts';
import { lock } from './tasks.ts';
import { DATA, ROOT } from './strategies.ts';
import { PLATFORM_IDS, type Platform } from './platforms.ts';
import { collectionBlock, connection, project } from './platform-data.ts';
import { collectionDay, formatTime } from './time.ts';

export type PlatformAction = 'login' | 'verify' | 'collect' | 'fill' | 'links';
export interface PlatformJob { action:PlatformAction; provider?:Platform; projectId?:string; providers?:Platform[] }
export function platformJobs(db: DatabaseSync, accountId: number) {
  const rows = db.prepare("SELECT * FROM task_runs WHERE account_id=? AND task='platform' ORDER BY id DESC LIMIT 20").all(accountId);
  for (const row of rows) if (row.status==='running' && row.pid) {
    try { process.kill(Number(row.pid),0); } catch {
      row.status='interrupted';
      db.prepare("UPDATE task_runs SET status='interrupted',finished_at=datetime('now'),log=log || ? WHERE id=?").run('\n任务进程已退出，请核对浏览器页面后继续。',row.id);
      try {
        const job=JSON.parse(String(row.log).split('\n')[0]);
        if(job.action==='fill' && typeof job.projectId==='string')db.prepare(`UPDATE publish_platform_tasks SET status='interrupted',detail='任务进程已退出，请核对浏览器页面后继续',updated_at=datetime('now')
          WHERE project_id=? AND status='running' AND project_id IN(SELECT id FROM publish_projects WHERE account_id=?)`).run(job.projectId,accountId);
      }catch{}
    }
  }
  return rows;
}
export function startPlatformJob(db:DatabaseSync, accountId:number, job:PlatformJob) {
  activeAccount(db,accountId);
  for (const a of listAccounts(db)) if (platformJobs(db,a.id).some(row=>row.status==='running')) throw new InputError('平台任务正在运行，请等待完成',409);
  try { const release=lock('platforms');release(); } catch { throw new InputError('平台资源正在使用中，请稍后重试',409); }
  if(job.provider && !connection(db,accountId,job.provider))throw new InputError('请先保存平台连接');
  if(job.action==='collect' && job.provider) {
    const blocked=collectionBlock(db,connection(db,accountId,job.provider)!);
    if(blocked)throw new InputError(blocked,429);
  }
  if(job.projectId) {
    project(db,accountId,job.projectId);
    if(job.action==='fill') {
      const todo=db.prepare("SELECT provider FROM publish_platform_tasks WHERE project_id=? AND status='planned'").all(job.projectId).map(r=>String(r.provider));
      const selected=(job.providers ?? todo as Platform[]).filter(id=>todo.includes(id));
      if(!selected.length)throw new InputError('没有待填写的平台。已有上传记录需先核对页面，避免重复上传',409);
      for(const id of selected)if(!connection(db,accountId,id)?.enabled)throw new InputError('请先连接并启用待发布的平台');
      job={...job,providers:selected};
    }
  }
  const runId=Number(db.prepare("INSERT INTO task_runs(account_id,task,log) VALUES(?,'platform',?)").run(accountId,JSON.stringify(job)+'\n').lastInsertRowid);
  const child=spawn(process.execPath,['collector/platform-run.ts',String(accountId),JSON.stringify(job)],{
    cwd:ROOT,stdio:['ignore','pipe','pipe'],env:{...process.env,EVERYONE_CONTENT_DB_PATH:DB_PATH,EVERYONE_CONTENT_DATA_DIR:DATA,EVERYONE_CONTENT_RUN_ID:String(runId),TZ:'Asia/Shanghai'},
  });
  db.prepare('UPDATE task_runs SET pid=? WHERE id=?').run(child.pid ?? null,runId);
  const append=(data:Buffer)=>{const conn=openDb();try{conn.prepare('UPDATE task_runs SET log=substr(log || ?,-60000) WHERE id=?').run(String(data),runId);}finally{conn.close();}};
  child.stdout?.on('data',append);child.stderr?.on('data',append);
  const finish=(code:number|null)=>{const conn=openDb();try{conn.prepare("UPDATE task_runs SET status=?,finished_at=datetime('now') WHERE id=? AND status='running'").run(code===0?'done':'failed',runId);}finally{conn.close();}};
  child.once('error',()=>finish(1));child.once('close',finish);
  return {started:true,run_id:runId};
}
export function stopPlatformJob(db:DatabaseSync,accountId:number,id:number) {
  const row=db.prepare("SELECT * FROM task_runs WHERE id=? AND account_id=? AND task='platform'").get(id,accountId);
  if(!row)throw new InputError('任务不存在',404);
  if(row.status==='running' && row.pid) {try{process.kill(Number(row.pid),'SIGTERM');}catch{db.prepare("UPDATE task_runs SET status='interrupted',finished_at=datetime('now') WHERE id=?").run(id);}}
}
export function schedulePlatforms(db:DatabaseSync,now=Date.now(),launch=(accountId:number,job:PlatformJob)=>startPlatformJob(db,accountId,job)) {
  if(listAccounts(db).some(a=>platformJobs(db,a.id).some(job=>job.status==='running')))return null;
  const bj=formatTime(now),day=bj.slice(0,10),time=bj.slice(11,16);
  for(const a of listAccounts(db).filter(a=>a.status==='active')) {
    const due=db.prepare('SELECT id,bundle,fill_at FROM publish_projects WHERE account_id=? AND auto_fill=1 AND fill_at<=? ORDER BY fill_at LIMIT 1').get(a.id,new Date(now).toISOString());
    if(due) {
      const bundle=JSON.parse(String(due.bundle));
      const expired=bundle.schedule && Date.parse(bundle.schedule)<=now || collectionDay(Date.parse(String(due.fill_at)))<collectionDay(now);
      if(expired) {
        db.prepare('UPDATE publish_projects SET auto_fill=0 WHERE id=?').run(due.id);
        db.prepare("UPDATE publish_platform_tasks SET detail='错过计划填写时间，请核对排期后手动填写' WHERE project_id=? AND status='planned'").run(due.id);
      } else {
        const todo=db.prepare("SELECT provider FROM publish_platform_tasks WHERE project_id=? AND status='planned'").all(due.id);
        if(todo.length && todo.every(t=>{const c=connection(db,a.id,t.provider as Platform);return c?.enabled&&c.status==='verified';})) {
          const result=launch(a.id,{action:'fill',projectId:String(due.id)});db.prepare('UPDATE publish_projects SET auto_fill=0 WHERE id=?').run(due.id);return result;
        }
      }
    }
    for(const id of PLATFORM_IDS) {
      const conn=connection(db,a.id,id);
      if(!conn?.enabled || conn.status!=='verified' || collectionBlock(db,conn,now))continue;
      const schedule=JSON.parse(conn.schedule);
      const slot=schedule.enabled && [...schedule.times].sort().filter((t:string)=>t<=time).at(-1);
      if(!slot || conn.last_slot===day+' '+slot)continue;
      const result=launch(a.id,{action:'collect',provider:id});
      db.prepare('UPDATE platform_connections SET last_slot=? WHERE connection_id=?').run(day+' '+slot,conn.connection_id);
      return result;
    }
  }
  return null;
}
