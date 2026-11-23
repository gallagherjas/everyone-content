import assert from 'node:assert/strict';
import { test } from 'node:test';
import { verifyPlatformLogin, PlatformVerificationError } from '../collector/platform-verification.ts';
import type { PlatformConnection } from '../lib/platforms.ts';

const connection:PlatformConnection={
  account_id:1,provider:'channels',connection_id:'test-profile',debug_port:20000,enabled:1,
  handle:'',expected_id:'',identity_id:null,identity_name:null,status:'expired',
  error:'登录页面可用，但未识别平台帐号',checked_at:null,collected_at:null,
  schedule:'{"enabled":false,"times":["10:00"]}',last_slot:null,
};
const ready=async()=>({ok:true});

test('视频号后台已登录但未提供账号 ID 时确认登录，身份保持未知',async()=>{
  assert.deepEqual(await verifyPlatformLogin(connection,ready,async()=>null),{id:null,name:null,identified:false});
});
test('必填身份缺失和身份读取故障提示待检查，不误判为登录过期',async()=>{
  const conn={...connection,provider:'bili' as const};
  await assert.rejects(()=>verifyPlatformLogin(conn,ready,async()=>null),error=>error instanceof PlatformVerificationError && error.status==='configured' && error.message.includes('登录页面可用'));
  await assert.rejects(()=>verifyPlatformLogin(conn,ready,async()=>{throw new Error('network');}),error=>error instanceof PlatformVerificationError && error.status==='configured');
});
test('只有明确的未登录结果标记过期，页面超时保留待检查且不读取身份',async()=>{
  let queries=0;
  const identify=async()=>{queries++;return null;};
  await assert.rejects(()=>verifyPlatformLogin(connection,async()=>({ok:false,reason:'视频号没有登录（跳到了登录页）'}),identify),error=>error instanceof PlatformVerificationError && error.status==='expired');
  await assert.rejects(()=>verifyPlatformLogin(connection,async()=>({ok:false,reason:'上传页 60 秒没打开（可能没登录或网络慢）'}),identify),error=>error instanceof PlatformVerificationError && error.status==='configured');
  assert.equal(queries,0);
});
test('身份不一致阻止继续，用户名兼容大小写且手填身份不冒充平台识别',async()=>{
  const conn={...connection,provider:'x' as const,identity_id:'Example',handle:'example'};
  await assert.rejects(()=>verifyPlatformLogin(conn,ready,async()=>({id:'other'})),error=>error instanceof PlatformVerificationError && error.status==='configured' && error.message.includes('不一致'));
  assert.equal((await verifyPlatformLogin(conn,ready,async()=>({id:'EXAMPLE'}))).id,'EXAMPLE');
  assert.deepEqual(await verifyPlatformLogin({...connection,expected_id:'my-channel'},ready,async()=>null),{id:'my-channel',name:'my-channel',identified:false});
});
