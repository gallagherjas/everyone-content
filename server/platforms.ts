import type { DatabaseSync } from 'node:sqlite';
import { InputError } from '../lib/accounts.ts';
import { platformId } from '../lib/platforms.ts';
import { connection, configureConnection, platformConnections, normalizeWork, saveWorks, ownedWorks, saveProject, publishProjects, project } from '../lib/platform-data.ts';
import { platformJobs, startPlatformJob, stopPlatformJob } from '../lib/platform-jobs.ts';

export async function platformApi(db:DatabaseSync,accountId:number,path:string,method:string|undefined,body:()=>Promise<Record<string,any>>):Promise<{data:unknown;code?:number}|null> {
  if(path==='/api/platforms' && method==='GET')return {data:{platforms:platformConnections(db,accountId),jobs:platformJobs(db,accountId)}};
  if(path==='/api/platforms/works') {
    if(method==='GET')return {data:ownedWorks(db,accountId)};
    if(method==='POST') {
      const input=await body(),id=platformId(input.provider);
      if(!id)throw new InputError('未知平台');
      const conn=connection(db,accountId,id);
      if(!conn)throw new InputError('请先保存此平台的连接设置');
      const work=normalizeWork(id,input);saveWorks(db,conn,[work]);return {data:work,code:201};
    }
  }
  const platform=path.match(/^\/api\/platforms\/([\w-]+)(?:\/(login|verify|collect))?$/);
  if(platform) {
    const id=platformId(platform[1]);if(!id)throw new InputError('未知平台',404);
    if(!platform[2] && method==='PUT') {
      if(platformJobs(db,accountId).some(r=>r.status==='running'))throw new InputError('任务进行中，请稍后修改平台设置',409);
      configureConnection(db,accountId,id,await body());return {data:platformConnections(db,accountId).find(p=>p.id===id)};
    }
    if(platform[2] && method==='POST') {
      if(!connection(db,accountId,id))configureConnection(db,accountId,id);
      return {data:startPlatformJob(db,accountId,{action:platform[2] as 'login'|'verify'|'collect',provider:id}),code:202};
    }
  }
  const stop=path.match(/^\/api\/platform-jobs\/(\d+)\/stop$/);
  if(stop && method==='POST'){stopPlatformJob(db,accountId,Number(stop[1]));return {data:{ok:true}};}
  if(path==='/api/publishing') {
    if(method==='GET')return {data:{projects:publishProjects(db,accountId),jobs:platformJobs(db,accountId)}};
    if(method==='POST')return {data:await saveProject(db,accountId,await body()),code:201};
  }
  const publish=path.match(/^\/api\/publishing\/([\w-]+)\/(fill|links|reset|cancel)$/);
  if(publish && method==='POST') {
    const p=project(db,accountId,publish[1]),input=await body(),action=publish[2];
    if(action==='cancel'){db.prepare('UPDATE publish_projects SET auto_fill=0 WHERE id=?').run(p.id);return {data:{ok:true}};}
    if(action==='reset') {
      if(input.acknowledge!==true)throw new InputError('请先确认原平台页面没有正在上传或已发布的同一作品');
      if(platformJobs(db,accountId).some(r=>r.status==='running'))throw new InputError('任务正在运行',409);
      const id=platformId(input.provider);if(!id)throw new InputError('未知平台');
      db.prepare("UPDATE publish_platform_tasks SET status='planned',detail='',updated_at=datetime('now') WHERE project_id=? AND provider=? AND status IN ('failed','interrupted')").run(p.id,id);
      return {data:{ok:true}};
    }
    const providers=input.providers;
    if(providers!==undefined && (!Array.isArray(providers)||!providers.length||providers.some(x=>typeof x!=='string'||!platformId(x))))throw new InputError('平台选择无效');
    const result=startPlatformJob(db,accountId,{action:action as 'fill'|'links',projectId:p.id,providers:providers?.map((id:string)=>platformId(id)!)});
    if(action==='fill')db.prepare('UPDATE publish_projects SET auto_fill=0 WHERE id=?').run(p.id);
    return {data:result,code:202};
  }
  return null;
}
