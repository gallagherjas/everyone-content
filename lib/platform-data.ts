import { randomUUID, createHash } from 'node:crypto';
import { closeSync, openSync, readdirSync, readSync, realpathSync, statSync, type Dirent } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { DatabaseSync } from 'node:sqlite';
import { InputError, activeAccount } from './accounts.ts';
import { FILE_TYPES, PLATFORMS, PLATFORM_IDS, PLATFORM_COLLECTION_POLICY, platformId, type FileKind, type Platform, type PlatformConnection } from './platforms.ts';
import { collectionDay, collectionDayStart } from './time.ts';
import { ROOT } from './strategies.ts';
import { atomic, stamp } from '../collector/core/store.ts';

export function connection(db: DatabaseSync, accountId: number, provider: Platform) {
  return db.prepare('SELECT * FROM platform_connections WHERE account_id=? AND provider=?').get(accountId, provider) as unknown as PlatformConnection | undefined;
}
export function configureConnection(db: DatabaseSync, accountId: number, provider: Platform, patch: Record<string, unknown> = {}) {
  activeAccount(db, accountId);
  const current = connection(db, accountId, provider);
  const string = (key: string, fallback: string) => {
    const value = patch[key] ?? fallback;
    if (typeof value !== 'string' || value.length > 120 || /[\r\n]/.test(value)) throw new InputError('平台帐号标识格式无效');
    return value.trim().replace(/^@/, '');
  };
  const handle = string('handle', current?.handle ?? ''), expected = string('expected_id', current?.expected_id ?? '');
  if ((provider === 'x' || provider === 'instagram') && handle && !/^[A-Za-z0-9_.]{1,30}$/.test(handle)) throw new InputError('请填写平台用户名，不含链接和 @');
  if (current?.identity_id && expected && current.identity_id !== expected) throw new InputError('平台 ID 与已绑定的历史帐号不一致，请为其他帐号新建运营空间');
  const schedule = patch.schedule ?? JSON.parse(current?.schedule ?? '{"enabled":false,"times":["10:00"]}');
  if (!schedule || typeof schedule !== 'object' || Array.isArray(schedule)) throw new InputError('定时设置无效');
  const s = schedule as { enabled?: unknown; times?: unknown };
  if (typeof s.enabled !== 'boolean' || !Array.isArray(s.times) || s.times.length < 1 || s.times.length > 4 || s.times.some(t => typeof t !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(t))) throw new InputError('请设置 1–4 个北京时间，格式 HH:mm');
  if (patch.enabled !== undefined && typeof patch.enabled !== 'boolean') throw new InputError('平台开关格式无效');
  const enabled = patch.enabled === undefined ? current?.enabled ?? 1 : Number(patch.enabled);
  let port = current?.debug_port ?? 20000;
  while (!current && db.prepare('SELECT 1 FROM platform_connections WHERE debug_port=?').get(port)) port++;
  if (port > 60000) throw new InputError('没有可用的浏览器端口');
  db.prepare(`INSERT INTO platform_connections(account_id,provider,connection_id,debug_port,enabled,handle,expected_id,schedule)
    VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(account_id,provider) DO UPDATE SET enabled=excluded.enabled,handle=excluded.handle,expected_id=excluded.expected_id,schedule=excluded.schedule`)
    .run(accountId,provider,current?.connection_id ?? randomUUID(),port,enabled,handle,expected,JSON.stringify({enabled:s.enabled,times:[...new Set(s.times)].sort()}));
  return connection(db,accountId,provider)!;
}
export function platformConnections(db: DatabaseSync, accountId: number) {
  return PLATFORM_IDS.map(id => {
    const row = connection(db,accountId,id), spec = PLATFORMS[id];
    return { id, name:spec.name, color:spec.color, capabilities:{followers:true,works:spec.listWorks,metrics:true,publish:true,schedule:true},
      enabled:row ? !!row.enabled : false, status:row?.status ?? 'missing', error:row?.error ?? null, handle:row?.handle ?? '', expected_id:row?.expected_id ?? '',
      identity_id:row?.identity_id ?? null, identity_name:row?.identity_name ?? null, checked_at:row?.checked_at ?? null,collected_at:row?.collected_at ?? null,
      schedule:JSON.parse(row?.schedule ?? '{"enabled":false,"times":["10:00"]}') };
  });
}
export function collectionBlock(db:DatabaseSync,conn:PlatformConnection,now=Date.now()):string|null {
  const last=conn.collected_at ? Date.parse(conn.collected_at.replace(' ','T')+'Z') : 0;
  if(!conn.error && last && now-last<PLATFORM_COLLECTION_POLICY.intervalMs)return '距离上次成功采集未满一小时，已有快照可继续查看';
  const count=Number(db.prepare('SELECT COUNT(*) n FROM platform_collection_attempts WHERE connection_id=? AND started_at>=?').get(conn.connection_id,collectionDayStart(now))?.n);
  return count>=PLATFORM_COLLECTION_POLICY.dailyRounds?'今日平台采集轮次已达上限，明日北京时间零点恢复':null;
}

export interface OwnedWork {
  id: string; title: string; url: string; publishedAt?: string | null;
  views?: number | null; likes?: number | null; comments?: number | null; favorites?: number | null; shares?: number | null; extra?: Record<string, unknown>;
}
const COUNTS = ['views','likes','comments','favorites','shares'] as const;
export function normalizeWork(provider: Platform, value: Record<string, unknown>): OwnedWork {
  if (typeof value.title !== 'string' || !value.title.trim() || value.title.length > 1000) throw new InputError('请填写作品标题，最多 1000 字');
  let url: URL;
  try { url = new URL(String(value.url)); } catch { throw new InputError('作品链接无效'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.port || !PLATFORMS[provider].hosts.some(h => url.hostname === h || url.hostname.endsWith('.'+h))) throw new InputError('作品链接与所选平台不一致');
  const published = value.publishedAt;
  if (published && (typeof published !== 'string' || !Number.isFinite(Date.parse(published)))) throw new InputError('作品发布时间无效');
  const nativeId=provider==='bili'?url.pathname.match(/\/(BV[\w]+)(?:\/|$)/)?.[1]
    :provider==='douyin'?url.pathname.match(/\/video\/(\d+)/)?.[1]
    :provider==='xhs'?url.pathname.match(/\/(?:explore|discovery\/item)\/([\w-]+)/)?.[1]
    :provider==='youtube'?(url.hostname==='youtu.be'?url.pathname.split('/')[1]:url.searchParams.get('v') || url.pathname.match(/\/(?:video|shorts)\/([\w-]+)/)?.[1])
    :provider==='x'?url.pathname.match(/\/status\/(\d+)/)?.[1]
    :provider==='instagram'?url.pathname.match(/\/(?:reel|p)\/([\w-]+)/)?.[1]:undefined;
  const id=nativeId || (typeof value.id==='string' && value.id.length<=200 ? value.id : '') || createHash('sha256').update(url.href).digest('hex');
  return { id, title:value.title.trim(),url:url.href,publishedAt:published ? new Date(String(published)).toISOString() : null };
}
export function saveWorks(db: DatabaseSync, conn: PlatformConnection, rows: OwnedWork[], full = false, now = Date.now()) {
  const seen = new Set<string>();
  for (const row of rows) {
    const normalized=normalizeWork(conn.provider,row as unknown as Record<string,unknown>);
    Object.assign(row,normalized);
    if (!row.id || seen.has(row.id)) throw new Error('作品列表存在空 ID 或重复 ID');
    seen.add(row.id);
    for (const key of COUNTS) if (row[key] != null && (!Number.isSafeInteger(row[key]) || row[key]! < 0)) throw new Error('作品指标格式无效');
  }
  atomic(db,()=>{
    if (full) db.prepare('UPDATE platform_works SET active=0 WHERE connection_id=?').run(conn.connection_id);
    const up = db.prepare(`INSERT INTO platform_works(account_id,connection_id,provider,work_id,title,url,published_at,extra) VALUES(?,?,?,?,?,?,?,?)
      ON CONFLICT(connection_id,work_id) DO UPDATE SET title=excluded.title,url=excluded.url,published_at=COALESCE(excluded.published_at,platform_works.published_at),extra=excluded.extra,active=1`);
    const sample = db.prepare('INSERT OR REPLACE INTO platform_work_samples VALUES(?,?,?,?,?,?,?,?)');
    for (const row of rows) {
      up.run(conn.account_id,conn.connection_id,conn.provider,row.id,row.title,row.url,row.publishedAt ?? null,JSON.stringify(row.extra ?? {}));
      if (COUNTS.some(key=>row[key]!=null)) sample.run(conn.connection_id,row.id,stamp(now),...COUNTS.map(key=>row[key] ?? null));
    }
  });
}
export function ownedWorks(db: DatabaseSync, accountId: number) {
  return db.prepare(`SELECT w.*,w.work_id id,w.published_at publishedAt,s.collected_at collectedAt,s.views,s.likes,s.comments,s.favorites,s.shares
    FROM platform_works w LEFT JOIN platform_work_samples s ON s.connection_id=w.connection_id AND s.work_id=w.work_id
      AND s.collected_at=(SELECT MAX(x.collected_at) FROM platform_work_samples x WHERE x.connection_id=w.connection_id AND x.work_id=w.work_id)
    WHERE w.account_id=? AND w.active=1 ORDER BY w.published_at DESC,w.rowid DESC`).all(accountId);
}
export function saveFollowers(db: DatabaseSync, conn: PlatformConnection, result: {total:number; todayNet?:number|null; history?: {day:string;total?:number;net?:number;gain?:number;loss?:number}[]}, now = Date.now()) {
  if (!Number.isSafeInteger(result.total) || result.total < 0) throw new Error('粉丝数据无效');
  const today = collectionDay(now), records = [...(result.history ?? [])].filter(h=>/^\d{4}-\d{2}-\d{2}$/.test(h.day) && h.day < today).sort((a,b)=>b.day.localeCompare(a.day));
  const up = db.prepare(`INSERT INTO platform_followers VALUES(?,?,?,?,?,?,?) ON CONFLICT(connection_id,day) DO UPDATE SET total=excluded.total,gain=excluded.gain,loss=excluded.loss,source=excluded.source,collected_at=excluded.collected_at WHERE excluded.source='live' OR platform_followers.source<>'live'`);
  atomic(db,()=>{
    up.run(conn.connection_id,today,result.total,null,null,'live',stamp(now));
    let running = result.todayNet == null ? null : result.total-result.todayNet;
    let expected=collectionDay(now-86400000);
    for (const h of records) {
      const total = h.total ?? (h.day===expected?running:null);
      if (total != null && Number.isSafeInteger(total) && total >= 0) up.run(conn.connection_id,h.day,total,h.gain ?? null,h.loss ?? null,'backfill',stamp(now));
      running = total != null && h.net != null ? total-h.net : null;
      expected=collectionDay(Date.parse(h.day+'T00:00:00+08:00')-86400000);
    }
  });
}

export interface PublishProject { id:string; account_id:number; directory:string; name:string; bundle:string; fill_at:string|null; auto_fill:number }
export function project(db: DatabaseSync, accountId: number, id: string) {
  const row = db.prepare('SELECT * FROM publish_projects WHERE account_id=? AND id=?').get(accountId,id) as unknown as PublishProject | undefined;
  if (!row) throw new InputError('发布工程不存在或不属于当前账号',404);
  return row;
}
export function publishProjects(db: DatabaseSync, accountId: number) {
  const works=ownedWorks(db,accountId);
  return db.prepare('SELECT * FROM publish_projects WHERE account_id=? ORDER BY created_at DESC').all(accountId).map(row=>{
    const tasks=db.prepare('SELECT * FROM publish_platform_tasks WHERE project_id=?').all(row.id).map(task=>{
      const nativeId=task.url ? normalizeWork(task.provider as Platform,{title:'作品',url:task.url}).id : null;
      const work=works.find(w=>w.provider===task.provider && (w.url===task.url || w.id===nativeId));
      const samples=work ? db.prepare('SELECT * FROM platform_work_samples WHERE connection_id=? AND work_id=? ORDER BY collected_at').all(work.connection_id,work.id) : [];
      const age=work?.publishedAt ? Date.parse(String(work.publishedAt)) : NaN;
      const milestones=[1,3,7].map(day=>{
        const target=age+day*86400000;
        const point=Number.isFinite(age)?samples.filter(s=>Math.abs(Date.parse(String(s.collected_at).replace(' ','T')+'Z')-target)<=6*3600000).sort((a,b)=>Math.abs(Date.parse(String(a.collected_at).replace(' ','T')+'Z')-target)-Math.abs(Date.parse(String(b.collected_at).replace(' ','T')+'Z')-target))[0]:null;
        return {day,views:point?.views ?? null,at:point?.collected_at ?? null};
      });
      return {...task,metrics:work ? {views:work.views,likes:work.likes,comments:work.comments,favorites:work.favorites,shares:work.shares,collected_at:work.collectedAt}:null,trend:samples.map(s=>({at:s.collected_at,views:s.views})),milestones};
    });
    return {...row,bundle:JSON.parse(String(row.bundle)),tasks};
  });
}
export async function validateBundle(directory: string, bundle: any) {
  if (!bundle || typeof bundle !== 'object' || Array.isArray(bundle) || !bundle.platforms || typeof bundle.platforms !== 'object' || Array.isArray(bundle.platforms)) throw new InputError('发布工程缺少 platforms');
  if (typeof bundle.name !== 'string' || !bundle.name.trim() || bundle.name.length > 200) throw new InputError('请填写工程名称 name');
  if (!Object.keys(bundle.platforms).length || Object.keys(bundle.platforms).some(id=>!platformId(id))) throw new InputError('工程包含未接入的平台');
  const ids=Object.keys(bundle.platforms).map(id=>platformId(id));
  if(new Set(ids).size!==ids.length)throw new InputError('同一平台不能重复登记');
  if(bundle.covers && (typeof bundle.covers!=='object'||Array.isArray(bundle.covers)))throw new InputError('covers 须为封面比例到文件路径的映射');
  for(const p of Object.values<any>(bundle.platforms)) {
    if(!p || typeof p!=='object'||Array.isArray(p))throw new InputError('平台文案格式无效');
    for(const key of ['title','shortTitle','text','caption','body','desc','skip','video'])if(p[key]!==undefined && typeof p[key]!=='string')throw new InputError(`${key} 须为文本`);
    for(const key of ['tags','topics','covers'])if(p[key]!==undefined && (!Array.isArray(p[key])||p[key].some((x:unknown)=>typeof x!=='string')))throw new InputError(`${key} 须为文本列表`);
  }
  if(bundle.schedule && (typeof bundle.schedule!=='string'||!/(?:Z|[+-]\d{2}:\d{2})$/.test(bundle.schedule)))throw new InputError('schedule 须明确时区，例如 2026-12-01T18:00:00+08:00');
  const files = [bundle.video,...Object.values(bundle.covers ?? {}),...Object.values<any>(bundle.platforms).map(p=>p.video).filter(Boolean)];
  const root = realpathSync(directory);
  for (const file of files) {
    if (typeof file !== 'string' || !file || isAbsolute(file)) throw new InputError('成片和封面须使用工程内的相对路径');
    let target: string;
    try { target=realpathSync(resolve(root,file)); } catch { throw new InputError(`找不到素材：${file}`); }
    const rel=relative(root,target);
    if (!rel || rel==='..' || rel.startsWith('../') || rel.startsWith('..\\') || isAbsolute(rel) || !statSync(target).isFile()) throw new InputError('素材必须位于发布工程目录内');
  }
  for(const file of new Set([bundle.video,...Object.values<any>(bundle.platforms).map(p=>p.video).filter(Boolean)]))checkFaststart(resolve(root,String(file)));
  const mod=await import(pathToFileURL(join(ROOT,'vendor/maitian/publisher/lib/bundle.js')).href);
  return mod.validate({...bundle,platforms:Object.fromEntries(Object.entries(bundle.platforms).map(([id,p])=>[PLATFORMS[platformId(id)!].engine,p]))}) as {errors:string[];warnings:string[]};
}
const filePattern=(kind:FileKind)=>new RegExp(`\\.(?:${FILE_TYPES[kind].join('|')})$`,'i');
// 只读取 MP4 顶层 atom 的头部，大视频不会进入 JS 内存。
function checkFaststart(file:string) {
  if(!filePattern('video').test(file))throw new InputError('成片须为 MP4、MOV 或 M4V');
  const fd=openSync(file,'r'),size=statSync(file).size,header=Buffer.alloc(16);
  try {
    for(let at=0,atoms=0;at+8<=size && atoms<1000;atoms++) {
      if(readSync(fd,header,0,8,at)!==8)break;
      const type=header.toString('ascii',4,8);
      let bytes=header.readUInt32BE(0);
      if(bytes===1){if(readSync(fd,header,8,8,at+8)!==8)break;bytes=Number(header.readBigUInt64BE(8));}
      if(bytes===0)bytes=size-at;
      if(!Number.isSafeInteger(bytes)||bytes<8||at+bytes>size)break;
      if(type==='moov')return;
      if(type==='mdat')throw new InputError('成片的 moov 位于视频数据之后，请先用 ffmpeg -c copy -movflags +faststart 整理成片');
      at+=bytes;
    }
    throw new InputError('无法识别成片的 MP4/MOV 文件头');
  }finally{closeSync(fd);}
}
// 供发布登记表单浏览本机目录。kind 省略时只列子目录；path 省略时从用户主目录开始。文件路径相对于 root，省略 root 时相对于当前目录。
export function listFiles(query: URLSearchParams) {
  const kind=query.get('kind') ?? 'directory';
  if(kind!=='directory' && !Object.hasOwn(FILE_TYPES,kind))throw new InputError('文件类型无效');
  const target=query.get('path') || homedir(),base=query.get('root');
  if(![target,base].every(p=>!p || isAbsolute(p)))throw new InputError('请填写绝对路径');
  let dir:string,root:string|null;
  try {
    dir=realpathSync(target);root=base ? realpathSync(base) : null;
    if(!statSync(dir).isDirectory() || (root && !statSync(root).isDirectory()))throw Error();
  } catch { throw new InputError('目录不存在或无法访问'); }
  const within=relative(root ?? dir,dir);
  if(within.startsWith('..') || isAbsolute(within))throw new InputError('只能浏览工程目录内的文件');
  let entries: Dirent[];
  try { entries=readdirSync(dir,{withFileTypes:true}).filter(e=>!e.name.startsWith('.')); } catch { throw new InputError('无法读取该目录，请检查访问权限'); }
  const info=(e: Dirent) => { try { return statSync(join(dir,e.name)); } catch { return null; } };
  // 符号链接要读取指向的目标才能区分目录和文件；其余条目沿用 readdir 给出的类型
  const isDirectory=(e: Dirent) => e.isDirectory() || (e.isSymbolicLink() && !!info(e)?.isDirectory());
  const order=new Intl.Collator('zh-Hans-CN',{numeric:true}),pattern=kind==='directory' ? null : filePattern(kind as FileKind);
  const byName=(a: Dirent,b: Dirent) => order.compare(a.name,b.name);
  return {
    path:dir,parent:dir===root || dirname(dir)===dir ? null : dirname(dir),
    directories:entries.filter(isDirectory).sort(byName).map(e=>({name:e.name,path:join(dir,e.name)})),
    files:(pattern ? entries.filter(e => !isDirectory(e) && pattern.test(e.name)).sort(byName).slice(0,500) : [])
      .flatMap(e => { const s=info(e);return s?.isFile() ? [{name:e.name,path:relative(root ?? dir,join(dir,e.name)),size:s.size,mtime:s.mtimeMs}] : []; }),
  };
}
export async function saveProject(db: DatabaseSync, accountId: number, input: Record<string,any>) {
  activeAccount(db,accountId);
  if (typeof input.directory!=='string' || !isAbsolute(input.directory)) throw new InputError('请填写发布工程的绝对路径');
  let dir: string;
  try { dir=realpathSync(input.directory); if(!statSync(dir).isDirectory())throw Error(); } catch { throw new InputError('发布工程目录不存在'); }
  const bundle={version:1,...input.bundle};
  const check=await validateBundle(dir,bundle);
  if(check.errors.length)throw new InputError(check.errors.join('\n'));
  const existing=db.prepare('SELECT * FROM publish_projects WHERE account_id=? AND directory=?').get(accountId,dir);
  if(existing && db.prepare("SELECT 1 FROM publish_platform_tasks WHERE project_id=? AND status NOT IN ('planned','failed','skipped')").get(existing.id))throw new InputError('工程已有上传记录。请先核对发布页面，已有工程不可覆盖',409);
  const id=existing ? String(existing.id) : randomUUID();
  const normalized={...bundle,id,platforms:Object.fromEntries(Object.entries(bundle.platforms).map(([key,p])=>[PLATFORMS[platformId(key)!].engine,p]))};
  let fillAt: string|null=null;
  if(input.fill_at){if(typeof input.fill_at!=='string'||!Number.isFinite(Date.parse(input.fill_at))||Date.parse(input.fill_at)<Date.now())throw new InputError('开始填写时间必须是未来时间');fillAt=new Date(input.fill_at).toISOString();}
  if(input.auto_fill && !fillAt)throw new InputError('自动填写需要设置开始时间');
  if(fillAt && bundle.schedule && Date.parse(fillAt)>=Date.parse(bundle.schedule))throw new InputError('开始填写时间须早于平台发布时间');
  atomic(db,()=>{
    db.prepare(`INSERT INTO publish_projects(id,account_id,directory,name,bundle,fill_at,auto_fill) VALUES(?,?,?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET name=excluded.name,bundle=excluded.bundle,fill_at=excluded.fill_at,auto_fill=excluded.auto_fill`)
      .run(id,accountId,dir,bundle.name,JSON.stringify(normalized),fillAt,Number(!!input.auto_fill));
    db.prepare('DELETE FROM publish_platform_tasks WHERE project_id=?').run(id);
    for(const [engine,p] of Object.entries<any>(normalized.platforms))db.prepare('INSERT INTO publish_platform_tasks(project_id,provider,status,detail) VALUES(?,?,?,?)')
      .run(id,platformId(engine)!,p.skip?'skipped':'planned',p.skip||'');
  });
  return {id,warnings:check.warnings};
}
