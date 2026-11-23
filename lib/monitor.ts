import type { DatabaseSync } from 'node:sqlite';
import { COLLECTION_DAY_MS, collectionDay } from './time.ts';
import { connectionStatus } from '../collector/core/availability.ts';
import { PLATFORM_IDS, PLATFORMS } from './platforms.ts';
import { connection } from './platform-data.ts';

interface SnapshotPoint { at: string; fans: number | null; likes: number | null; works: number | null; views: number | null }

// 趋势按同一快照版本取最后一次成功结果。
export function monitorOverview(db: DatabaseSync, accountId: number, now = Date.now()) {
  const today = collectionDay(now), weekAgo = collectionDay(now - 7 * COLLECTION_DAY_MS);
  const platforms: Record<string, any> = {};
  for (const provider of PLATFORM_IDS) {
    const browser = connection(db,accountId,provider);
    const state = browser ? {configured:true,paused:!browser.enabled,status:browser.status,error:browser.error} : connectionStatus(db,accountId,provider);
    const rows = db.prepare(`SELECT r.version,r.at_ms,o.metrics FROM collection_observations o
      JOIN collection_runs r ON r.id=o.run_id JOIN collection_run_accounts x ON x.run_id=r.id
      WHERE x.account_id=? AND r.provider=? AND o.kind='account' AND r.status='ok'
      ORDER BY r.at_ms DESC,r.id DESC LIMIT 300`).all(accountId, provider) as any[];
    const byDay = new Map<string, SnapshotPoint>();
    for (const row of rows) {
      const day = /^\d{4}-\d{2}-\d{2}$/.test(row.version ?? '') ? row.version : collectionDay(Number(row.at_ms));
      if (!byDay.has(day)) byDay.set(day, { at: day, ...JSON.parse(row.metrics) });
    }
    if (browser) {
      byDay.clear();
      const followers=db.prepare('SELECT day,total FROM platform_followers WHERE connection_id=? ORDER BY day DESC LIMIT 31').all(browser.connection_id);
      for (const row of followers) byDay.set(String(row.day),{at:String(row.day),fans:Number(row.total),likes:null,works:null,views:null});
      const traffic=db.prepare(`SELECT substr(s.collected_at,1,10) utc_day,s.collected_at,s.views,s.likes,w.work_id
        FROM platform_work_samples s JOIN platform_works w ON w.connection_id=s.connection_id AND w.work_id=s.work_id
        WHERE s.connection_id=? AND w.active=1 AND s.collected_at>=? ORDER BY s.collected_at DESC`).all(browser.connection_id,new Date(now-32*COLLECTION_DAY_MS).toISOString().slice(0,19).replace('T',' '));
      const daily=new Map<string,Map<string,{views:number|null;likes:number|null}>>();
      for(const row of traffic){const day=collectionDay(Date.parse(String(row.collected_at).replace(' ','T')+'Z'));if(!daily.has(day))daily.set(day,new Map());const group=daily.get(day)!;if(!group.has(String(row.work_id)))group.set(String(row.work_id),{views:row.views as number|null,likes:row.likes as number|null});}
      for(const [day,works] of daily){const point=byDay.get(day);if(!point)continue;point.works=works.size;for(const key of ['views','likes'] as const){const values=[...works.values()].map(w=>w[key]);point[key]=values.length && values.every(v=>v!=null)?values.reduce<number>((sum,v)=>sum+v!,0):null;}}
    }
    const series = [...byDay.values()].sort((a, b) => a.at.localeCompare(b.at)).slice(-31);
    const latest = series.at(-1) ?? null;
    const weekBase = series.find(p=>p.at===weekAgo);
    const diffFans = (base: SnapshotPoint | undefined): number | null => {
      const cur = latest?.fans, prev = base?.fans;
      return cur == null || prev == null ? null : cur - prev;
    };
    platforms[provider] = {
      ...state,
      name:PLATFORMS[provider].name,capabilities:{works:PLATFORMS[provider].listWorks},
      collected_at:browser?.collected_at ?? null,stale:!!latest && latest.at!==today,
      latest: latest ? { at: latest.at, fans: latest.fans, likes: latest.likes, works: latest.works, views: latest.views } : null,
      deltaToday: latest?.at===today ? diffFans(series.find(p=>p.at===collectionDay(now-COLLECTION_DAY_MS))) : null,
      delta7d: latest?.at===today ? diffFans(weekBase) : null,
      // 31 个点:表格窗口(昨日/近7天/近30天)的增量在前端按差分计算
      series: series.map(({ at, fans, likes, views }) => ({ at, fans, likes, views })),
    };
  }
  const withData = Object.values(platforms).filter((p: any) => !p.paused && p.latest?.fans != null) as any[];
  const expected=Object.values(platforms).filter((p:any)=>p.configured&&!p.paused).length;
  const sumDelta = (key: 'deltaToday' | 'delta7d'): number | null => {
    const values = withData.map(p => p[key]).filter(v => v != null) as number[];
    return values.length && values.length===withData.length && values.length>=expected ? values.reduce((n, v) => n + v, 0) : null;
  };
  return {
    platforms,
    total: {
      fans: withData.reduce((n, p) => n + p.latest.fans, 0),
      deltaToday: sumDelta('deltaToday'),
      delta7d: sumDelta('delta7d'),
      platforms: withData.length,
    },
  };
}
