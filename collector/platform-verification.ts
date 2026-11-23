import { PLATFORMS, type PlatformConnection } from '../lib/platforms.ts';

interface Identity { id:string; name?:string }
interface LoginCheck { ok:boolean; reason?:string }
export class PlatformVerificationError extends Error {
  status:'expired'|'configured';
  constructor(message:string,status:'expired'|'configured') {
    super(message);this.status=status;
  }
}

// 后台可用与账号身份分别核对，未知身份保持为空，不生成假平台 ID。
export async function verifyPlatformLogin(conn:PlatformConnection,check:()=>Promise<LoginCheck>,identify:()=>Promise<Identity|null>) {
  const login=await check();
  if(!login.ok) {
    const reason=login.reason || '无法检查登录状态';
    const expired=/没有登录|未登录|跳到了登录页|页面显示扫码登录/.test(reason);
    throw new PlatformVerificationError(reason,expired?'expired':'configured');
  }
  let identity:Identity|null;
  try { identity=await identify(); }
  catch { throw new PlatformVerificationError('登录页面已通过检查，但账号身份暂时无法读取，请稍后重试','configured'); }
  const id=identity?.id || conn.expected_id || null;
  if(!id && PLATFORMS[conn.provider].identityRequired)throw new PlatformVerificationError('登录页面可用，但未识别平台帐号。请在连接设置填写平台 ID 并确认专用浏览器中的帐号','configured');
  const equal=(a:string,b:string)=>['x','instagram'].includes(conn.provider)?a.toLowerCase()===b.toLowerCase():a===b;
  if(id && (conn.identity_id && !equal(conn.identity_id,id) || conn.expected_id && !equal(conn.expected_id,id)
    || ['x','instagram'].includes(conn.provider) && conn.handle && identity && !equal(conn.handle,id))) {
    throw new PlatformVerificationError('登录帐号与已绑定的平台 ID 不一致，请切回原帐号','configured');
  }
  return {id,name:identity?.name || id,identified:identity!==null};
}
