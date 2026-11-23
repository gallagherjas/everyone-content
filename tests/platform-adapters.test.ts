import assert from 'node:assert/strict';
import { test,after } from 'node:test';
import { mkdtempSync,writeFileSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
const root=mkdtempSync(join(tmpdir(),'everyone-adapters-'));
const config=join(root,'config.json');writeFileSync(config,JSON.stringify({chromeProfile:join(root,'chrome'),chromePort:28005}));
process.env.MAITIAN_CONFIG=config;
after(()=>{delete process.env.MAITIAN_CONFIG;rmSync(root,{recursive:true,force:true});});
const {readPage,collectDouyinVideos}=await import('../vendor/maitian/account-douyin.mjs');

function page(ids:number[],text='',next:any=null) {
  if(next)next={getAttribute:()=>null,className:'',...next};
  const cards=ids.map(id=>({['__reactFiber$test']:{memoizedProps:{video:{aweme_id:String(id),desc:'作品'+id,publish_time:1700000000,statistics:{play_count:id*10,digg_count:id}}}}}));
  return runInNewContext(readPage,{document:{body:{innerText:text},querySelectorAll:()=>cards,querySelector:()=>next}});
}
function driver(pages:any[]) {
  let index=0,scrolls=0;
  return {withTab:async(_url:string,fn:(tab:number)=>Promise<any>)=>fn(1),evaluate:async(_tab:number,script:string)=>{
    if(script===readPage)return pages[index];scrolls++;index=Math.min(index+1,pages.length-1);return true;
  },click:async()=>{index=Math.min(index+1,pages.length-1);},sleep:async()=>{},get scrolls(){return scrolls;}};
}

test('各平台粉丝采集器可以直接加载，不依赖旧数据库实例',async()=>{
  const {followerCollectors}=await import('../vendor/maitian/followers.mjs');
  for(const id of ['bilibili','douyin','xhs','channels','youtube','x','instagram'])assert.equal(typeof followerCollectors[id],'function');
});
test('抖音单页列表没有分页按钮，已知总数时正常采集全部作品',async()=>{
  const state=page([1,2,3,4,5,6,7],'全部作品（7）');
  assert.equal(state.error,undefined);assert.equal(state.total,7);
  const result=await collectDouyinVideos(driver([state]));
  assert.equal(result.complete,true);assert.equal(result.rows.length,7);
});
test('抖音滚动列表累计跨屏作品，未知终点时保留已读数据且不删除旧作品',async()=>{
  const d=driver([page([1,2,3]),page([4,5,6,7])]);
  const result=await collectDouyinVideos(d);
  assert.equal(result.complete,false);assert.equal(result.rows.length,7);assert.ok(d.scrolls>=3);
  assert.match(result.note,/保留原有作品/);
});
test('抖音滚动列表有总数，达到总数后确认完整',async()=>{
  const result=await collectDouyinVideos(driver([page([1,2,3],'共7个'),page([4,5,6,7],'共7个')]));
  assert.equal(result.complete,true);assert.equal(result.rows.length,7);
});
test('抖音当前列表显示没有更多作品时确认终点，不混用全站作品计数',async()=>{
  const result=await collectDouyinVideos(driver([page([1,2,3,4,5,6,7],'作品 (19)\n没有更多作品')]));
  assert.equal(result.complete,true);assert.equal(result.rows.length,7);
});
test('抖音分页仍等待页面变化，正确累计各页',async()=>{
  const result=await collectDouyinVideos(driver([page([1,2],'共4个',{disabled:false}),page([3,4],'共4个',{disabled:true})]));
  assert.equal(result.complete,true);assert.equal(result.rows.length,4);
});
