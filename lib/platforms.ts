// 平台元数据供服务端和前端共用；新增平台先登记能力，再接对应适配器。
import { PLATFORMS as SPECS, len } from '../vendor/maitian/publisher/lib/bundle.js';

/** 发布封面按比例各选一张；适配器取用自己支持的比例 */
export const COVERS = { '4x3': '横版 4:3', '3x4': '竖版 3:4', '16x9': '16:9' } as const;
export type CoverRatio = keyof typeof COVERS;
/** 发布素材可选的文件类型 */
export const FILE_TYPES = { video: ['mp4', 'mov', 'm4v'], image: ['jpg', 'jpeg', 'png'] } as const;
export type FileKind = keyof typeof FILE_TYPES;

// publish：登记表单使用的文案字段名（title 为 null 表示该平台只有正文）和适配器取用的封面比例。
export const PLATFORMS = {
  bili: { name: 'B站', engine: 'bilibili', color: '#00a1d6', login: 'https://member.bilibili.com/platform/home', hosts: ['bilibili.com'], listWorks: true, identityRequired: true, publish: { title: 'title', body: 'desc', covers: ['4x3'] } },
  douyin: { name: '抖音', engine: 'douyin', color: '#17191e', login: 'https://creator.douyin.com/', hosts: ['douyin.com'], listWorks: true, identityRequired: true, publish: { title: 'title', body: 'body', covers: ['4x3', '3x4'] } },
  xhs: { name: '小红书', engine: 'xhs', color: '#ff2442', login: 'https://creator.xiaohongshu.com/', hosts: ['xiaohongshu.com', 'xhslink.com'], listWorks: true, identityRequired: true, publish: { title: 'title', body: 'body', covers: ['3x4'] } },
  channels: { name: '视频号', engine: 'channels', color: '#14a86c', login: 'https://channels.weixin.qq.com/', hosts: ['channels.weixin.qq.com', 'weixin.qq.com'], listWorks: false, identityRequired: false, publish: { title: 'shortTitle', body: 'body', covers: ['3x4', '4x3'] } },
  youtube: { name: 'YouTube', engine: 'youtube', color: '#e52323', login: 'https://studio.youtube.com/', hosts: ['youtube.com', 'youtu.be'], listWorks: false, identityRequired: true, publish: { title: 'title', body: 'desc', covers: ['16x9'] } },
  x: { name: 'X', engine: 'x', color: '#555b66', login: 'https://x.com/home', hosts: ['x.com', 'twitter.com'], listWorks: false, identityRequired: true, publish: { title: null, body: 'text', covers: [] } },
  instagram: { name: 'Instagram', engine: 'instagram', color: '#ba437d', login: 'https://www.instagram.com/', hosts: ['instagram.com'], listWorks: false, identityRequired: true, publish: { title: null, body: 'caption', covers: ['16x9', '4x3'] } },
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

/** 字数按码点计数，与上游校验一致 */
export { len as textLength };

interface PublishSpec {
  fields: Record<string, number[]>;
  tags?: { max?: number; each?: number; total?: number };
  topics?: boolean;
  maxTopics?: number;
}
export interface PublishField { key: string; min: number; max: number }
/** 文案字段在界面上的名称 */
export const PUBLISH_LABELS: Record<string, string> = { title: '标题', shortTitle: '标题', desc: '简介', body: '简介', text: '正文', caption: '正文', tags: '标签', topics: '话题', covers: '封面' };

/** 各平台的文案字段；字段名取自平台注册表，字数范围和标签上限取自上游校验规格 */
export function publishFields(id: Platform) {
  const { publish, engine } = PLATFORMS[id];
  const spec = (SPECS as Record<string, PublishSpec>)[engine];
  const field = (key: string): PublishField => { const [min, max] = spec.fields[key]; return { key, min, max }; };
  return {
    title: publish.title ? field(publish.title) : null,
    body: field(publish.body),
    tags: spec.tags || spec.topics ? { key: spec.tags ? 'tags' as const : 'topics' as const, max: spec.tags?.max ?? spec.maxTopics, each: spec.tags?.each, total: spec.tags?.total } : null,
  };
}

export interface PublishCopy { title: string; body: string; tags: string[] }

/** 登记表单的文案快照：通用文案用于所有勾选的平台，overrides 按平台覆盖其中的字段 */
export function publishBundle(form: {
  video: string; covers: Partial<Record<CoverRatio, string>>; platforms: readonly Platform[];
  copy: PublishCopy; overrides?: Partial<Record<Platform, Partial<PublishCopy>>>; schedule?: string | null;
}) {
  const { video, copy } = form;
  const covers = (Object.entries(form.covers) as [CoverRatio, string][]).filter(([, file]) => file);
  const ratios = covers.map(([ratio]) => ratio);
  return {
    name: copy.title.trim() || video.split('/').pop()!.replace(/\.[^.]+$/, ''),
    video,
    ...(covers.length && { covers: Object.fromEntries(covers) }),
    ...(form.schedule && { schedule: form.schedule }),
    platforms: Object.fromEntries(form.platforms.map((id): [string, Record<string, unknown>] => {
      const { title, body, tags } = publishFields(id);
      const own = { ...copy, ...form.overrides?.[id] };
      const used = PLATFORMS[id].publish.covers.filter((ratio) => ratios.includes(ratio));
      return [PLATFORMS[id].engine, {
        ...(title && { [title.key]: own.title }),
        [body.key]: own.body,
        ...(tags && own.tags?.length && { [tags.key]: own.tags }),
        ...(used.length && { covers: used }),
      }];
    })),
  };
}
