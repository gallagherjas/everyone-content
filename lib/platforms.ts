// 平台元数据供服务端和前端共用；新增平台先登记能力，再接对应适配器。
export const PLATFORMS = {
  bili: { name: 'B站', engine: 'bilibili', color: '#00a1d6', login: 'https://member.bilibili.com/platform/home', hosts: ['bilibili.com'], listWorks: true, identityRequired: true },
  douyin: { name: '抖音', engine: 'douyin', color: '#17191e', login: 'https://creator.douyin.com/', hosts: ['douyin.com'], listWorks: true, identityRequired: true },
  xhs: { name: '小红书', engine: 'xhs', color: '#ff2442', login: 'https://creator.xiaohongshu.com/', hosts: ['xiaohongshu.com', 'xhslink.com'], listWorks: true, identityRequired: true },
  channels: { name: '视频号', engine: 'channels', color: '#14a86c', login: 'https://channels.weixin.qq.com/', hosts: ['channels.weixin.qq.com', 'weixin.qq.com'], listWorks: false, identityRequired: false },
  youtube: { name: 'YouTube', engine: 'youtube', color: '#e52323', login: 'https://studio.youtube.com/', hosts: ['youtube.com', 'youtu.be'], listWorks: false, identityRequired: true },
  x: { name: 'X', engine: 'x', color: '#555b66', login: 'https://x.com/home', hosts: ['x.com', 'twitter.com'], listWorks: false, identityRequired: true },
  instagram: { name: 'Instagram', engine: 'instagram', color: '#ba437d', login: 'https://www.instagram.com/', hosts: ['instagram.com'], listWorks: false, identityRequired: true },
} as const;
export type Platform = keyof typeof PLATFORMS;
export const PLATFORM_IDS = Object.keys(PLATFORMS) as Platform[];
export const PLATFORM_COLLECTION_POLICY = { intervalMs:3600000, dailyRounds:10 } as const;
export const platformId = (value: string): Platform | undefined => PLATFORM_IDS.find(id => id === value || PLATFORMS[id].engine === value);
export const PLATFORM_STATES: Record<string, string> = {
  missing: '未连接', waiting: '等待登录', configured: '待检查', verified: '登录可用', expired: '需重新登录',
  planned: '待填写', running: '处理中', awaiting_user: '待你发布', published: '已发布', scheduled: '已定时', failed: '异常', skipped: '已跳过', interrupted: '需核对页面',
};
export interface PlatformConnection {
  account_id: number; provider: Platform; connection_id: string; debug_port: number; enabled: number;
  handle: string; expected_id: string; identity_id: string | null; identity_name: string | null;
  status: string; error: string | null; checked_at: string | null; collected_at: string | null;
  schedule: string; last_slot: string | null;
}
