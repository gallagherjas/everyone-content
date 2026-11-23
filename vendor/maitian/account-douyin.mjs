// Modified by everyone-content: support scroll lists and preserve incomplete discoveries.
import { withTab, evaluate, click, sleep } from './driver.mjs';

const NEXT = '[aria-label="下一页"],[title="下一页"],[aria-label="Next Page"],[title="Next Page"],[class*="page-next"]';
export const readPage = `(() => {
  const cards = [...document.querySelectorAll('[class*=video-card-info]')], text = document.body.innerText || '';
  if (!cards.length) {
    if (/扫码登录|登录后查看|请先登录/.test(text)) return {error:'请先登录抖音'};
    if (/暂无作品|暂无视频|还没有作品/.test(text)) return {videos:[], signature:'empty', finished:true};
    return null;
  }
  const videos = [], ids = [];
  for (const card of cards) {
    const key = Object.keys(card).find(k => k.startsWith('__reactFiber'));
    let fiber = card[key], video;
    for (let i=0; i<25 && fiber; i++, fiber=fiber.return) {
      if (!fiber.memoizedProps) continue;
      video = Object.values(fiber.memoizedProps).find(v => v && typeof v==='object' && v.aweme_id && v.desc!==undefined);
      if (video) break;
    }
    if (!video || !/^\\d+$/.test(String(video.aweme_id))) return {error:'抖音作品数据格式已变化'};
    const id = String(video.aweme_id), published = Number(video.publish_time || video.create_time);
    ids.push(id);
    if (video.status?.in_reviewing || published * 1000 > Date.now()) continue;
    const stat = video.statistics;
    if (!stat || typeof stat!=='object') return {error:'抖音作品统计数据未读到'};
    const metric = key => stat[key] == null ? null : typeof stat[key]==='number' || typeof stat[key]==='string' && /^\\d+$/.test(stat[key]) ? Number(stat[key]) : NaN;
    const m = {views:metric('play_count'),likes:metric('digg_count'),comments:metric('comment_count'),favorites:metric('collect_count'),shares:metric('share_count')};
    if (Object.values(m).every(v => v==null) || Object.values(m).some(v => v!=null && (!Number.isSafeInteger(v) || v<0))) return {error:'抖音作品统计数据格式已变化'};
    videos.push({id,title:String(video.item_title || video.desc || id),url:'https://www.douyin.com/video/'+id,publishedAt:Number.isFinite(published)&&published>0?new Date(published*1000).toISOString():null,...m,extra:{}});
  }
  const next = document.querySelector(${JSON.stringify(NEXT)});
  const disabled = !!next && (next.disabled || next.getAttribute('aria-disabled')==='true' || /disabled/.test(String(next.className)+' '+String(next.parentElement?.className || '')));
  const totalMatch=text.match(/共\\s*(\\d+)\\s*(?:条|个)|全部(?:作品|视频)?\\s*[（(]?\\s*(\\d+)/);
  const total=totalMatch?Number(totalMatch[1]??totalMatch[2]):null;
  const uniqueIds = [...new Set(ids)];
  const ended=/没有更多(?:了|作品|视频)|暂无更多|已全部加载|已经到底|已到底/.test(text);
  return {videos,signature:uniqueIds.join(','),total,next:!!next,finished:disabled||ended||(total!=null&&total<=uniqueIds.length)};
})()`;

const scrollPage=`(()=>{
  const last=[...document.querySelectorAll('[class*=video-card-info]')].at(-1);
  let parent=last?.parentElement;
  while(parent&&!(/auto|scroll/.test(getComputedStyle(parent).overflowY)&&parent.scrollHeight>parent.clientHeight))parent=parent.parentElement;
  const root=parent||document.scrollingElement||document.documentElement;
  if(root)root.scrollTop=root.scrollHeight;
  last?.scrollIntoView({block:'end'});
  return true;
})()`;

export async function collectDouyinVideos(driver={withTab,evaluate,click,sleep}) {
  return driver.withTab('https://creator.douyin.com/creator-micro/content/manage', async tab => {
    const videos = new Map(), seen = new Set();
    let previous = '',stagnant=0,waitingForPage=false;
    // shortcut: cap at 500 pages, raise this only when a verified account needs more.
    for (let page = 0; page < 500; page++) {
      let data;
      for (let attempt = 0; attempt < 30; attempt++) {
        data = await driver.evaluate(tab, readPage);
        if (data?.error) throw new Error(data.error);
        if (data && (!waitingForPage || data.signature!==previous)) break;
        await driver.sleep(1000);
      }
      if (!data) throw new Error('抖音作品列表未就绪');
      if(waitingForPage && data.signature===previous)throw new Error('抖音翻页后作品列表未变化');
      if (data.signature===previous)stagnant++;else stagnant=0;
      if (data.next && seen.has(data.signature)) throw new Error('抖音分页重复，未保存不完整采集');
      seen.add(data.signature);
      for (const video of data.videos) videos.set(video.id, video);
      if (data.finished || data.total!=null && videos.size>=data.total)return {rows:[...videos.values()],complete:true};
      if(stagnant>=3)return {rows:[...videos.values()],complete:false,note:`已保存当前可读取的 ${videos.size} 条抖音作品；页面未提供可确认的列表终点，保留原有作品记录。`};
      previous = data.signature;
      waitingForPage=data.next;
      if(data.next)await driver.click(tab, `document.querySelector(${JSON.stringify(NEXT)})`);
      else await driver.evaluate(tab,scrollPage);
      await driver.sleep(1500);
    }
    throw new Error('抖音作品超过 500 页，未保存不完整采集');
  }, { wait: 6000 });
}

