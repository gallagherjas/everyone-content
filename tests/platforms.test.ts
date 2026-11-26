import assert from 'node:assert/strict';
import { test,after } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync,writeFileSync,mkdirSync,rmSync,realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir, homedir } from 'node:os';
import { execFileSync } from 'node:child_process';
const root=mkdtempSync(join(tmpdir(),'everyone-platforms-'));
process.env.EVERYONE_CONTENT_DATA_DIR=join(root,'runtime');
process.env.EVERYONE_CONTENT_GIT_ROOT=root;
execFileSync('git',['init','-q',root]);
after(()=>rmSync(root,{recursive:true,force:true}));
const {migrate}=await import('../db/migrate.ts');
const {createAccount}=await import('../lib/accounts.ts');
const {PLATFORM_IDS,PLATFORMS,COVERS,publishFields,publishBundle}=await import('../lib/platforms.ts');
const {configureConnection,platformConnections,connection,saveWorks,ownedWorks,saveFollowers,saveProject,publishProjects,collectionBlock,listFiles}=await import('../lib/platform-data.ts');
const {monitorOverview}=await import('../lib/monitor.ts');
const {schedulePlatforms,platformJobs}=await import('../lib/platform-jobs.ts');
const {platformApi}=await import('../server/platforms.ts');
const DAY=86400000,now=Date.UTC(2026,10,23,4);
function setup(){const db=new DatabaseSync(':memory:');migrate(db,':memory:');db.exec('PRAGMA foreign_keys=ON');const a=createAccount(db,'账号一'),b=createAccount(db,'账号二');return {db,a,b};}
function bundle(){return {name:'七平台发布',video:'成片.mp4',covers:{},platforms:{
  bilibili:{title:'视频标题',desc:'简介'},douyin:{title:'视频标题',body:'正文'},xhs:{title:'视频标题',body:'正文'},channels:{shortTitle:'这是视频号短标题',body:'正文'},youtube:{title:'视频标题',desc:'简介'},x:{text:'正文'},instagram:{caption:'正文'},
}};}
function directory(){const dir=join(root,String(Math.random()));mkdirSync(dir);writeFileSync(join(dir,'成片.mp4'),Buffer.from([0,0,0,8,102,116,121,112,0,0,0,8,109,111,111,118]));return dir;}

test('七平台能力由注册表提供，连接和浏览器端口按运营账号隔离',()=>{
  const {db,a,b}=setup();try{
    assert.equal(platformConnections(db,a.id).length,7);
    for(const id of PLATFORM_IDS){const c=configureConnection(db,a.id,id),d=configureConnection(db,b.id,id);assert.notEqual(c.connection_id,d.connection_id);assert.notEqual(c.debug_port,d.debug_port);}
    assert.equal(new Set(db.prepare('SELECT debug_port FROM platform_connections').all().map(r=>r.debug_port)).size,14);
    assert.deepEqual(platformConnections(db,a.id).filter(p=>p.capabilities.works).map(p=>p.id).sort(),['bili','douyin','xhs']);
    assert.throws(()=>configureConnection(db,a.id,'x',{handle:'https://x.com/example'}),/用户名/);
    const c=connection(db,a.id,'bili')!;db.prepare('UPDATE platform_connections SET identity_id=? WHERE connection_id=?').run('123',c.connection_id);
    assert.throws(()=>configureConnection(db,a.id,'bili',{expected_id:'456'}),/历史帐号/);
  }finally{db.close();}
});
test('作品快照保留未知值、跨账号隔离，完整列表失败不破坏上次成功结果',()=>{
  const {db,a,b}=setup();try{
    const c=configureConnection(db,a.id,'douyin'),d=configureConnection(db,b.id,'douyin');
    saveWorks(db,c,[{id:'1',title:'甲',url:'https://www.douyin.com/video/1',views:20}],true,now);
    saveWorks(db,d,[{id:'1',title:'乙',url:'https://www.douyin.com/video/1',views:90,likes:2}],true,now);
    assert.equal(ownedWorks(db,a.id)[0].views,20);assert.equal(ownedWorks(db,a.id)[0].likes,null);
    assert.equal(ownedWorks(db,b.id)[0].views,90);
    assert.throws(()=>saveWorks(db,c,[{id:'2',title:'坏数据',url:'https://www.douyin.com/video/2',views:-1}],true,now+1000),/指标/);
    assert.equal(ownedWorks(db,a.id)[0].views,20);
    saveWorks(db,c,[{id:'1',title:'甲',url:'https://www.douyin.com/video/1',views:30}],true,now+DAY);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM platform_work_samples WHERE connection_id=?').get(c.connection_id)?.n,2);
    assert.throws(()=>saveWorks(db,c,[{id:'3',title:'错误链接',url:'https://example.com/3'}]),/平台不一致/);
    db.prepare('DELETE FROM accounts WHERE id=?').run(a.id);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM platform_work_samples WHERE connection_id=?').get(c.connection_id)?.n,0);
    assert.equal(ownedWorks(db,b.id).length,1);
  }finally{db.close();}
});
test('粉丝历史补齐不覆盖实测；缺日期和过期数据不伪造今日或七天增长',()=>{
  const {db,a}=setup();try{
    const c=configureConnection(db,a.id,'youtube');
    saveFollowers(db,c,{total:100},now-2*DAY);
    saveFollowers(db,c,{total:120,history:[{day:'2026-11-21',total:999}]},now);
    assert.equal(db.prepare("SELECT total FROM platform_followers WHERE connection_id=? AND day='2026-11-21'").get(c.connection_id)?.total,100);
    let p=monitorOverview(db,a.id,now).platforms.youtube;
    assert.equal(p.deltaToday,null);assert.equal(p.delta7d,null);
    saveFollowers(db,c,{total:110},now-DAY);
    p=monitorOverview(db,a.id,now).platforms.youtube;assert.equal(p.deltaToday,10);
    p=monitorOverview(db,a.id,now+DAY).platforms.youtube;assert.equal(p.deltaToday,null);assert.equal(p.stale,true);
    saveFollowers(db,c,{total:80},now-7*DAY);assert.equal(monitorOverview(db,a.id,now).platforms.youtube.delta7d,40);
    const d=configureConnection(db,a.id,'x');
    saveFollowers(db,d,{total:100,todayNet:5,history:[{day:'2026-11-20',net:2}]},now);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM platform_followers WHERE connection_id=?').get(d.connection_id)?.n,1);
  }finally{db.close();}
});
test('平台采集按成功时间和北京时间自然日限制频率',()=>{
  const {db,a}=setup();try{
    const c=configureConnection(db,a.id,'x');
    c.collected_at=new Date(now).toISOString().slice(0,19).replace('T',' ');
    assert.match(collectionBlock(db,c,now+1000)!,/一小时/);
    c.error='作品采集失败';assert.equal(collectionBlock(db,c,now+1000),null);c.error=null;
    c.collected_at=null;
    for(let i=0;i<10;i++)db.prepare('INSERT INTO platform_collection_attempts VALUES(?,?)').run(c.connection_id,now+i);
    assert.match(collectionBlock(db,c,now+100)!,/今日/);
    assert.equal(collectionBlock(db,c,now+DAY),null);
  }finally{db.close();}
});
test('七平台发布工程校验路径和文案，隔离归属并阻止覆盖已有上传',async()=>{
  const {db,a,b}=setup();try{
    const dir=directory(),draft=bundle();
    const saved=await saveProject(db,a.id,{directory:dir,bundle:draft});
    assert.equal(publishProjects(db,a.id)[0].tasks.length,7);assert.equal(publishProjects(db,b.id).length,0);
    const blocked={...draft,video:'../outside.mp4'};writeFileSync(join(root,'outside.mp4'),'outside');
    await assert.rejects(()=>saveProject(db,b.id,{directory:dir,bundle:blocked}),/目录内/);
    await assert.rejects(()=>saveProject(db,b.id,{directory:dir,bundle:{...draft,platforms:{youtube:{title:42,desc:''}}}}),/文本/);
    db.prepare("UPDATE publish_platform_tasks SET status='awaiting_user' WHERE project_id=? AND provider='bili'").run(saved.id);
    await assert.rejects(()=>saveProject(db,a.id,{directory:dir,bundle:draft}),/上传记录/);
    const result=await platformApi(db,b.id,`/api/publishing/${saved.id}/reset`,'POST',async()=>({provider:'bili',acknowledge:true})).catch(e=>e);
    assert.equal(result.status,404);
    assert.equal(db.prepare("SELECT status FROM publish_platform_tasks WHERE project_id=? AND provider='bili'").get(saved.id)?.status,'awaiting_user');
    const bad=directory();writeFileSync(join(bad,'成片.mp4'),Buffer.from([0,0,0,8,109,100,97,116,0,0,0,8,109,111,111,118]));
    await assert.rejects(()=>saveProject(db,b.id,{directory:bad,bundle:draft}),/faststart/);
  }finally{db.close();}
});
test('登记表单按平台生成文案快照，字段与封面比例和上游规格一致',async()=>{
  const {PLATFORMS:SPECS}=await import('../vendor/maitian/publisher/lib/bundle.js');
  for(const id of PLATFORM_IDS){const {title,body,tags}=publishFields(id);
    for(const f of [title,body].filter(Boolean))assert.ok(SPECS[PLATFORMS[id].engine].fields[f.key],`${id}.${f.key}`);
    assert.equal(!!tags,!!(SPECS[PLATFORMS[id].engine].tags || SPECS[PLATFORMS[id].engine].topics),`${id} 标签能力`);
    for(const ratio of PLATFORMS[id].publish.covers)assert.ok(ratio in COVERS);}
  assert.deepEqual(publishBundle({video:'成片.mp4',covers:{'4x3':'封面/4x3.png','16x9':''},platforms:['bili','xhs','channels','x','instagram'],
    copy:{title:'标题',body:'正文',tags:['a','b']},overrides:{xhs:{title:'小红书标题',tags:['c']}}}),{
    name:'标题',video:'成片.mp4',covers:{'4x3':'封面/4x3.png'},
    platforms:{bilibili:{title:'标题',desc:'正文',tags:['a','b'],covers:['4x3']},xhs:{title:'小红书标题',body:'正文',topics:['c']},
      channels:{shortTitle:'标题',body:'正文',topics:['a','b'],covers:['4x3']},x:{text:'正文'},instagram:{caption:'正文',covers:['4x3']}}});
  assert.deepEqual(publishBundle({video:'成片.mp4',covers:{},platforms:['x'],copy:{title:'',body:'正文',tags:[]},schedule:'2026-12-01T10:00:00.000Z'}),
    {name:'成片',video:'成片.mp4',schedule:'2026-12-01T10:00:00.000Z',platforms:{x:{text:'正文'}}});
});
test('目录浏览按类型列出工程目录内的文件',()=>{
  const dir=join(root,'浏览');mkdirSync(join(dir,'封面'),{recursive:true});mkdirSync(join(dir,'空目录'));
  for(const f of ['成片.mp4','字幕.srt','.隐藏.mp4','封面/4x3.png','封面/封面.webp'])writeFileSync(join(dir,f),'');
  const list=(query:Record<string,string>)=>listFiles(new URLSearchParams(query));
  const top=list({path:dir});
  assert.equal(top.path,realpathSync(dir));assert.equal(top.parent,dirname(top.path));assert.deepEqual(top.directories.map(d=>d.name).sort(),['封面','空目录']);assert.deepEqual(top.files,[]);
  assert.deepEqual(list({path:dir,kind:'video'}).files.map(f=>f.name),['成片.mp4']);
  assert.deepEqual(list({path:join(dir,'封面'),kind:'image',root:dir}).files.map(f=>f.path),[join('封面','4x3.png')]);
  assert.equal(list({path:join(dir,'空目录'),kind:'video'}).parent,top.path);
  assert.throws(()=>list({path:root,kind:'video',root:dir}),/工程目录内/);
  assert.throws(()=>list({path:dir,kind:'audio'}),/文件类型无效/);
  assert.throws(()=>list({path:join(dir,'不存在')}),/目录不存在/);
  assert.equal(list({}).path,realpathSync(homedir()));
});
test('定时采集只消费成功派发的时点，忙碌和未验证连接保留待办',()=>{
  const {db,a}=setup();try{
    configureConnection(db,a.id,'youtube',{schedule:{enabled:true,times:['10:00']}});
    const calls:any[]=[];const start=(id:number,job:unknown)=>{calls.push({id,job});return {started:true,run_id:1};};
    assert.equal(schedulePlatforms(db,now,start),null);
    db.prepare("UPDATE platform_connections SET status='verified' WHERE account_id=?").run(a.id);
    assert.throws(()=>schedulePlatforms(db,now,()=>{throw new Error('busy');}),/busy/);
    assert.equal(connection(db,a.id,'youtube')?.last_slot,null);
    schedulePlatforms(db,now,start);assert.equal(calls.length,1);assert.equal(schedulePlatforms(db,now,start),null);
  }finally{db.close();}
});
test('发布排期派发一次；进程异常退出后恢复为待核对状态，不自动重传',async()=>{
  const {db,a}=setup();try{
    for(const id of PLATFORM_IDS)configureConnection(db,a.id,id);
    db.prepare("UPDATE platform_connections SET status='verified'").run();
    const clock=Date.now()+4*3600000,draft={...bundle(),schedule:new Date(clock+4*3600000).toISOString()};
    const saved=await saveProject(db,a.id,{directory:directory(),bundle:draft,auto_fill:true,fill_at:new Date(clock-60000).toISOString()});
    const calls:any[]=[];
    schedulePlatforms(db,clock,(id,job)=>{calls.push({id,job});return {started:true,run_id:10};});
    assert.equal(calls.length,1);assert.equal(calls[0].job.action,'fill');
    assert.equal(schedulePlatforms(db,clock,()=>assert.fail('同一工程不能再次派发')),null);
    db.prepare("UPDATE publish_platform_tasks SET status='running' WHERE project_id=?").run(saved.id);
    db.prepare("INSERT INTO task_runs(account_id,task,pid,log) VALUES(?,'platform',?,?)").run(a.id,2147483647,JSON.stringify({action:'fill',projectId:saved.id})+'\n');
    assert.equal(platformJobs(db,a.id)[0].status,'interrupted');
    assert.ok(db.prepare('SELECT status FROM publish_platform_tasks WHERE project_id=?').all(saved.id).every(r=>r.status==='interrupted'));
  }finally{db.close();}
});
test('公开适配器可离线加载，Chrome 端口归属不符时拒绝连接',async()=>{
  const original=(globalThis as any).chrome;
  (globalThis as any).chrome={debugger:{onDetach:{addListener(){}}}};
  try{
    const publisher=await import('../vendor/maitian/publisher/lib/publish.js');
    assert.deepEqual(Object.keys(publisher.ADAPTERS).sort(),PLATFORM_IDS.map(id=>PLATFORMS[id].engine).sort());
  }finally{if(original===undefined)delete (globalThis as any).chrome;else (globalThis as any).chrome=original;}
  const profile=join(root,'browser-profile');mkdirSync(profile);
  const config=join(root,'browser-config.json');writeFileSync(config,JSON.stringify({chromeProfile:profile,chromePort:28001}));
  process.env.MAITIAN_CONFIG=config;
  const previous=globalThis.fetch;
  globalThis.fetch=async()=>new Response(JSON.stringify({webSocketDebuggerUrl:'ws://127.0.0.1:28001/devtools/browser/test'}),{headers:{'content-type':'application/json'}});
  try{
    const shim=await import('../vendor/maitian/chrome-shim.mjs');
    await assert.rejects(()=>shim.launchChrome(),/其他浏览器占用/);
    writeFileSync(join(profile,'everyone-content-cdp.json'),JSON.stringify({endpoint:'ws://127.0.0.1:28001/devtools/browser/test'}));
    await shim.launchChrome();
    shim.closeConnection();
  }finally{globalThis.fetch=previous;delete process.env.MAITIAN_CONFIG;}
});
