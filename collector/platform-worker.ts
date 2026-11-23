import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { openDb } from '../lib/db.ts';
import { ROOT } from '../lib/strategies.ts';
import { activeAccount } from '../lib/accounts.ts';
import { PLATFORMS, type Platform } from '../lib/platforms.ts';
import { connection, project, ownedWorks, saveWorks, saveFollowers, normalizeWork, validateBundle, collectionBlock } from '../lib/platform-data.ts';
import { verifyPlatformLogin, PlatformVerificationError } from './platform-verification.ts';

const db=openDb(),accountId=Number(process.argv[2]),provider=process.argv[3] as Platform,action=process.argv[4],projectId=process.argv[5];
activeAccount(db,accountId);
const spec=PLATFORMS[provider],conn=connection(db,accountId,provider);
if(!spec || !conn?.enabled)throw new Error('平台未连接或已停用');
const vendor=join(ROOT,'vendor/maitian');
const moduleAt=(file:string)=>import(pathToFileURL(join(vendor,file)).href);
const driver=await moduleAt('driver.mjs');
const pub=await moduleAt('publisher/lib/publish.js');
let stopping=false;
process.on('SIGTERM',()=>{stopping=true;driver.close();setTimeout(()=>process.exit(1),1000).unref();});

async function identify():Promise<{id:string;name?:string}|null> {
  const scripts:Partial<Record<Platform,string>>={
    bili:`fetch('https://api.bilibili.com/x/web-interface/nav',{credentials:'include'}).then(r=>r.json()).then(x=>x.code===0&&x.data?.isLogin?{id:String(x.data.mid),name:x.data.uname}:null)`,
    douyin:`fetch('/aweme/v1/creator/user/info/',{credentials:'include'}).then(r=>r.json()).then(x=>x.status_code===0&&x.user_profile?.secret_id?{id:x.user_profile.secret_id,name:x.user_profile.nick_name}:null)`,
    xhs:`fetch('/api/galaxy/user/info',{credentials:'include'}).then(r=>r.json()).then(x=>x.code===0&&x.data?.userId?{id:x.data.userId,name:x.data.userName}:null)`,
    x:`(()=>{const a=document.querySelector('[data-testid="AppTabBar_Profile_Link"]');const id=a?.getAttribute('href')?.split('/').filter(Boolean)[0];return id?{id,name:id}:null})()`,
    instagram:`(()=>{const a=[...document.querySelectorAll('a[href] img[alt]')].find(i=>/的头像|profile picture/i.test(i.alt)&&i.getBoundingClientRect().x<150)?.closest('a');const id=a?.getAttribute('href')?.split('/').filter(Boolean)[0];return id?{id,name:id}:null})()`,
    youtube:`(()=>{const id=location.pathname.match(/\/channel\/(UC[\w-]+)/)?.[1]||document.querySelector('a[href*="studio.youtube.com/channel/"]')?.href.match(/\/channel\/(UC[\w-]+)/)?.[1];return id?{id}:null})()`,
  };
  const script=scripts[provider];
  if(!script)return null;
  return driver.withTab(spec.login,(tab:number)=>driver.evaluate(tab,script));
}
async function verify() {
  const result=await verifyPlatformLogin(conn!,async()=>(await pub.preflight([spec.engine],{keepTabs:false}))[spec.engine] || {ok:false},identify);
  db.prepare("UPDATE platform_connections SET identity_id=COALESCE(?,identity_id),identity_name=COALESCE(?,identity_name),handle=CASE WHEN handle='' AND provider IN ('x','instagram') THEN COALESCE(?,'') ELSE handle END,status='verified',error=NULL,checked_at=datetime('now') WHERE connection_id=?").run(result.id,result.name,result.id,conn!.connection_id);
  console.log(result.id ? `登录检查通过：${result.name}${result.identified?'':'（平台 ID 由你确认）'}` : `${spec.name}登录检查通过，平台账号标识暂未读取，使用当前专用浏览器连接。`);
}
try {
  if(action==='login') {
    await driver.login(spec.login);
    db.prepare("UPDATE platform_connections SET status='waiting',error=NULL WHERE connection_id=?").run(conn.connection_id);
    console.log('专用 Chrome 已打开。完成登录后点击「检查登录」。');
  } else {
    await driver.ensure();await verify();
    if(action==='collect') {
      const blocked=collectionBlock(db,conn);
      if(blocked)throw new Error(blocked);
      db.prepare('INSERT INTO platform_collection_attempts VALUES(?,?)').run(conn.connection_id,Date.now());
      let success=0;
      const errors:string[]=[];
      try {
        const {followerCollectors}=await moduleAt('followers.mjs');
        const result=await followerCollectors[spec.engine]();
        if(!result)throw new Error('未读到粉丝数据');
        saveFollowers(db,conn,result);success++;console.log('粉丝数据已保存');
      }catch(error){const message='粉丝采集：'+(error as Error).message;errors.push(message);console.error(message);}
      if(spec.listWorks) {
        try {
          const files={bili:['account-bilibili.mjs','collectBilibiliVideos'],douyin:['account-douyin.mjs','collectDouyinVideos'],xhs:['account-xhs.mjs','collectXhsVideos']} as const;
          const [file,name]=files[provider as keyof typeof files];
          const result=await (await moduleAt(file))[name]();
          const rows=Array.isArray(result)?result:result.rows;
          const complete=Array.isArray(result)||result.complete;
          const after=await identify();
          if(!after || after.id!==(conn.identity_id || conn.expected_id || db.prepare('SELECT identity_id FROM platform_connections WHERE connection_id=?').get(conn.connection_id)?.identity_id))throw new Error('采集过程中平台帐号发生变化');
          saveWorks(db,conn,rows,complete);success++;console.log(`已保存 ${rows.length} 条作品及指标`);
          if(!complete){errors.push(result.note);console.log(result.note);}
        }catch(error){const message='作品采集：'+(error as Error).message;errors.push(message);console.error(message);}
      } else {
        const {collectors}=await moduleAt('metrics.mjs');
        for(const work of ownedWorks(db,accountId).filter(w=>w.provider===provider)) {
          if(stopping)break;
          try {
            const source=db.prepare(`SELECT p.bundle FROM publish_projects p JOIN publish_platform_tasks t ON t.project_id=p.id
              WHERE p.account_id=? AND t.provider=? AND t.url=? LIMIT 1`).get(accountId,provider,work.url);
            const copy=source?JSON.parse(String(source.bundle)).platforms[spec.engine]:{title:work.title,desc:work.title,body:work.title,shortTitle:work.title};
            const metrics=await collectors[spec.engine]({url:work.url,p:copy});
            if(!metrics || !['views','likes','comments','favorites','shares'].some(k=>metrics[k]!=null))throw new Error('未读到作品指标');
            saveWorks(db,conn,[{id:String(work.id),title:String(work.title),url:String(work.url),publishedAt:work.publishedAt as string|null,...metrics}]);success++;
          }catch(error){const message=`作品 ${work.id}：${(error as Error).message}`;errors.push(message);console.error(message);}
        }
      }
      db.prepare('UPDATE platform_connections SET collected_at=CASE WHEN ? THEN datetime(\'now\') ELSE collected_at END,error=? WHERE connection_id=?')
        .run(Number(success>0),errors.length?errors.join('\n').slice(0,2000):null,conn.connection_id);
      if(errors.length)process.exitCode=success?2:1;
    } else if(action==='fill' || action==='links') {
      const p=project(db,accountId,projectId),bundle=JSON.parse(p.bundle),data=bundle.platforms[spec.engine];
      if(!data)throw new Error('工程没有此平台的文案');
      const state=db.prepare('SELECT status FROM publish_platform_tasks WHERE project_id=? AND provider=?').get(p.id,provider)?.status;
      if(action==='fill') {
        if(state!=='planned')throw new Error('已有上传记录，请先核对页面');
        const check=await validateBundle(p.directory,{...bundle,schedule:null});
        if(check.errors.length)throw new Error(check.errors.join('\n'));
        db.prepare("UPDATE publish_platform_tasks SET status='running',updated_at=datetime('now') WHERE project_id=? AND provider=? AND status='planned'").run(p.id,provider);
        const result=await pub.run({dir:'',data:bundle},{rootPath:p.directory,platforms:[spec.engine],shouldStop:()=>stopping,onChange:(s:any)=>{
          const status=['待你发布','已填写'].includes(s.status)?'awaiting_user':['异常','上传超时','未登录','已停止'].includes(s.status)?'failed':'running';
          db.prepare('UPDATE publish_platform_tasks SET status=?,detail=?,updated_at=datetime(\'now\') WHERE project_id=? AND provider=?')
            .run(status,s.status+'\n'+s.logs.map((l:any)=>l.msg).join('\n'),p.id,provider);
        }});
        if(!['待你发布','已填写'].includes(result[spec.engine]?.status))throw new Error('发布页尚未填写完成，请核对页面和任务记录');
        console.log('已填写发布页。请在专用 Chrome 中核对并点击最终发布。');
      } else {
        const result=(await pub.collectLinks({dir:'',data:bundle},[spec.engine]))[spec.engine];
        if(!result || !/已发布|定时|公开|Public/.test(result.status))throw new Error(result?.note || result?.status || '未找到发布记录');
        const title=data.title || data.shortTitle || data.text || data.caption || data.body;
        const url=result.url || (provider==='channels' ? spec.login+'platform/post/list#ec-'+p.id : '');
        const timestamp=typeof result.time==='number'?result.time:typeof result.time==='string' && result.time ? Date.parse(/(?:Z|[+-]\d{2}:\d{2})$/.test(result.time)?result.time:result.time.replace(' ','T')+'+08:00'):NaN;
        if(url) {
          const work=normalizeWork(provider,{id:provider==='channels'?'project:'+p.id:undefined,title:String(title).slice(0,1000),url,publishedAt:/定时/.test(result.status)||!Number.isFinite(timestamp)?null:new Date(timestamp).toISOString()});
          saveWorks(db,conn,[work]);
        }
        db.prepare("UPDATE publish_platform_tasks SET status=?,url=?,detail=?,updated_at=datetime('now') WHERE project_id=? AND provider=?")
          .run(/定时/.test(result.status)?'scheduled':'published',url || null,result.status+(result.note?' · '+result.note:''),p.id,provider);
        console.log(provider==='channels'?'已同步视频号发布状态；作品通过创作后台读取指标。':url?'已关联作品链接：'+url:'已同步定时状态，发布后可再次取回链接。');
      }
    } else if(action!=='verify')throw new Error('未知平台操作');
  }
} catch(error) {
  const message=(error as Error).message;
  db.prepare('UPDATE platform_connections SET error=?,status=COALESCE(?,status) WHERE connection_id=?').run(message,error instanceof PlatformVerificationError?error.status:null,conn.connection_id);
  if(action==='fill')db.prepare("UPDATE publish_platform_tasks SET status=CASE WHEN status='running' THEN 'interrupted' ELSE status END,detail=?,updated_at=datetime('now') WHERE project_id=? AND provider=?").run(message,projectId,provider);
  console.error(message);process.exitCode=1;
}finally {driver.close();db.close();}
