// 本地采集工作台：账号归属、原始响应和采样事实由SQLite保存。
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';
import { spawn } from 'node:child_process';
import type { DatabaseSync } from 'node:sqlite';
import { openDb } from '../lib/db.ts';
import { lock } from '../lib/tasks.ts';
import {
  account,
  activeAccount,
  createAccount,
  listAccounts,
  sources,
  validateConfig,
  InputError,
  matchKeywords,
} from '../lib/accounts.ts';
import {
  ensureStrategy,
  strategy,
  saveDraft,
  publish,
  rollback,
  context,
  dropProfile,
  ROOT,
  DATA,
} from '../lib/strategies.ts';
import { initializationOverview } from '../lib/initialization.ts';
import { PlatformLoginManager, LOGIN_PLATFORMS } from '../lib/platform-login.ts';
import { monitorOverview } from '../lib/monitor.ts';
import { noticeOverview } from '../lib/notices.ts';
import { CollectionStore, PROVIDERS, atomic } from '../collector/core/store.ts';
import { credentialBudgetKey } from '../collector/core/budget.ts';
import { AUTH_ERROR, COLLECTION_PROVIDERS, COLLECTION_PROVIDER_NAMES, COLLECTION_SCOPES, providerForScope, type CollectionProvider } from '../lib/collection-schedule.ts';
import { availableProviders, sourceBlocker } from '../collector/core/availability.ts';
import { credentialBinding, resumeSource } from '../collector/core/settings.ts';
import { removeUnusedIndexSession } from '../lib/index-sessions.ts';
import { removeUnusedCredentialIdentities } from '../lib/platform-identities.ts';
import { collectionStatus } from '../collector/core/status.ts';
import { normalize } from '../collector/core/discovery.ts';
import { planCollection } from '../collector/core/planner.ts';
import { bloggerOverview, bloggerDetail } from '../collector/core/bloggers.ts';
import { pendingBloggerAccount, runScheduledCollection, type CollectionLaunch } from '../lib/collection-scheduler.ts';
import { writingCorpus, saveWriting } from '../lib/writing.ts';
import { platformApi } from './platforms.ts';
import { schedulePlatforms, platformJobs } from '../lib/platform-jobs.ts';
import { listFiles } from '../lib/platform-data.ts';
const PORT = Number(process.env.WEB_PORT ?? 8788),
  DIST = join(ROOT, 'frontend', 'dist');
const platformLogin = new PlatformLoginManager({ onConnected: () => setTimeout(scheduleCollection, 0).unref() });
const json = (res: ServerResponse, data: unknown, code = 200) => {
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(data));
};
async function body(req: IncomingMessage): Promise<Record<string, any>> {
  let text = '';
  for await (const chunk of req) {
    text += chunk;
    if (Buffer.byteLength(text) > 350000) throw new InputError('请求正文过大', 413);
  }
  try {
    const value = JSON.parse(text || '{}');
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error();
    return value;
  } catch {
    throw new InputError('请求须为 JSON 对象');
  }
}
function page(url: URL) {
  return Math.max(1, Math.floor(Number(url.searchParams.get('page')) || 1));
}
function text(value: unknown, label: string, max: number) {
  if (typeof value !== 'string' || value.length > max)
    throw new InputError(`${label}格式无效（最多 ${max} 字）`);
  return value.trim();
}
function profile(value: unknown) {
  const v = text(value, '主页地址', 1000);
  if (!v) return '';
  let u: URL;
  try {
    u = new URL(v);
  } catch {
    throw new InputError('请填写抖音主页链接');
  }
  if (u.protocol !== 'https:' || !/(^|\.)douyin\.com$/.test(u.hostname))
    throw new InputError('请使用 HTTPS 抖音链接');
  return v;
}
function scopedId(req: IncomingMessage) {
  const raw = req.headers['x-everyone-content-account'];
  if (typeof raw !== 'string' || !/^[1-9]\d*$/.test(raw) || !Number.isSafeInteger(Number(raw)))
    throw new InputError('请先选择账号');
  return Number(raw);
}
function taskState(db: DatabaseSync, accountId: number, task: string, runId: number | null = null) {
  const r = db
    .prepare('SELECT * FROM task_runs WHERE account_id=? AND task=? AND (? IS NULL OR id=?) ORDER BY id DESC LIMIT 1')
    .get(accountId, task, runId, runId) as Record<string, any> | undefined;
  if (r?.status === 'running' && r.pid) {
    try {
      process.kill(r.pid, 0);
    } catch {
      db.prepare(
        "UPDATE task_runs SET status='failed',finished_at=datetime('now'),log=log || ? WHERE id=?",
      ).run('\n任务进程已退出，可重新运行。', r.id);
      r.status = 'failed';
    }
  }
  return { ...r, running: r?.status === 'running', log: r?.log || '' };
}
function requireSource(db: DatabaseSync, accountId: number, provider: CollectionProvider) {
  const error = sourceBlocker(db, accountId, provider);
  if (!error) return;
  const label = COLLECTION_PROVIDER_NAMES[provider];
  throw new InputError(AUTH_ERROR.test(error) ? `请到「采集 → 连接」连接或重新连接${label}。`
    : `${label}采集已暂停，请处理后恢复采集。`, 409);
}
function startCollection(db: DatabaseSync, accountId: number, options: CollectionLaunch = {}) {
  activeAccount(db, accountId);
  const { only, scheduled, limit, retryTask } = options;
  if (only) requireSource(db, accountId, providerForScope(only));
  else if (!availableProviders(db, accountId).size)
    throw new InputError('当前账号暂无可用的采集来源。请到「采集 → 连接」检查授权与来源状态。', 409);
  const jobs = db
    .prepare("SELECT id,account_id FROM task_runs WHERE status='running' AND task='collect'")
    .all() as { id: number; account_id: number }[];
  for (const job of jobs)
    if (taskState(db, job.account_id, 'collect', job.id).running)
      throw new InputError('共享采集资源正在使用中，请稍后重试', 409);
  try { const unlock = lock('collection'); unlock(); }
  catch { throw new InputError('共享采集资源正在使用中，请稍后重试', 409); }
  const runId = Number(
    db.prepare("INSERT INTO task_runs(account_id,task) VALUES(?,'collect')").run(accountId).lastInsertRowid,
  );
  const args = ['collector/run.ts', `--account=${accountId}`];
  if (only) args.push(`--only=${only}`);
  if (scheduled) args.push('--scheduled');
  if (limit) args.push(`--limit=${limit}`);
  if (retryTask) args.push(`--retry-task=${retryTask}`);
  const child = spawn(process.execPath, args, {
    cwd: ROOT,
    stdio: ['ignore', 'ignore', 'pipe'],
    env: {
      ...process.env,
      EVERYONE_CONTENT_RUN_ID: String(runId),
      NODE_USE_ENV_PROXY: '1',
      NO_PROXY: [process.env.NO_PROXY, process.env.no_proxy, 'localhost,127.0.0.1,::1']
        .filter(Boolean)
        .join(','),
      no_proxy: [process.env.NO_PROXY, process.env.no_proxy, 'localhost,127.0.0.1,::1']
        .filter(Boolean)
        .join(','),
    },
  });
  db.prepare('UPDATE task_runs SET pid=? WHERE id=?').run(child.pid ?? null, runId);
  let error = '';
  child.stderr?.on('data', (data) => {
    error = (error + String(data)).slice(-2000);
  });
  const finish = (code: number | null) => {
    const conn = openDb();
    try {
      conn
        .prepare(
          "UPDATE task_runs SET status=?,finished_at=datetime('now'),log=log || ? WHERE id=? AND status='running'",
        )
        .run(code === 0 ? 'done' : 'failed', code === 0 ? '' : `\n${error || '任务进程未正常完成'}`, runId);
    } finally {
      conn.close();
    }
    if (code === 0) setTimeout(scheduleCollection, 0).unref();
  };
  child.on('error', (e) => {
    error = String(e);
    finish(1);
  });
  child.on('close', finish);
  return { started: true, run_id: runId };
}

function scheduleCollection() {
  let db: DatabaseSync | undefined;
  try {
    db = openDb();
    if (schedulePlatforms(db)) return;
    if (runScheduledCollection(db, (id, options) => startCollection(db!, id, options))) return;
    const pending = pendingBloggerAccount(db);
    if (pending) startCollection(db, pending, { only: 'author' });
  } catch (error) {
    if (!(error instanceof InputError && error.status === 409)) console.error('定时采集调度失败：', error instanceof Error ? error.message : '未知错误');
  } finally { db?.close(); }
}

async function api(req: IncomingMessage, res: ServerResponse, url: URL, db: DatabaseSync) {
  const path = url.pathname,
    method = req.method;
  if (path === '/api/initialization' && method === 'GET') return json(res, initializationOverview(db));
  if (path === '/api/health' && method === 'GET') return json(res, { app: 'everyone-content' });
  if (path === '/api/accounts') {
    if (method === 'GET') return json(res, listAccounts(db));
    if (method === 'POST') {
      const a = createAccount(db, (await body(req)).name);
      ensureStrategy(db, a.id);
      return json(res, account(db, a.id), 201);
    }
  }
  const id = scopedId(req),
    a = account(db, id);
  if (path === '/api/context' && method === 'GET')
    return json(res, context(db, id, url.searchParams.get('strategy_sha')));
  if (method !== 'GET' && !/^\/api\/(auth\/[\w-]+\/cancel|accounts\/\d+)$/.test(path)) activeAccount(db, id);
  const platformResult = await platformApi(db,id,path,method,()=>body(req));
  if (platformResult) return json(res,platformResult.data,platformResult.code ?? 200);
  if (path === '/api/files' && method === 'GET') return json(res, listFiles(url.searchParams));
  const auth = path.match(/^\/api\/auth\/([\w-]+)(?:\/(start|cancel|reuse))?$/);
  if (auth && Object.hasOwn(LOGIN_PLATFORMS, auth[1])) {
    const provider = auth[1] as CollectionProvider;
    if (auth[2] === 'start' && method === 'POST') return json(res, platformLogin.start(db, id, provider), 202);
    if (auth[2] === 'cancel' && method === 'POST') return json(res, await platformLogin.cancel(db, id, provider));
    if (auth[2] === 'reuse' && provider === 'index' && method === 'POST') {
      const { source_account_id } = await body(req);
      if (!Number.isSafeInteger(source_account_id) || source_account_id < 1) throw new InputError('请选择要复用会话的帐号');
      return json(res, await platformLogin.reuseIndex(db, id, source_account_id));
    }
    if (!auth[2] && method === 'GET') return json(res, await platformLogin.inspect(db, id, provider));
  }
  const acct = path.match(/^\/api\/accounts\/(\d+)$/);
  if (acct && method === 'PUT') {
    if (Number(acct[1]) !== id) throw new InputError('账号上下文不一致', 409);
    const b = await body(req);
    const name = b.name === undefined ? a.name : text(b.name, '账号名称', 80);
    if (!name) throw new InputError('账号名称不能为空');
    const status = b.status ?? a.status;
    if (!['active', 'archived'].includes(status)) throw new InputError('账号状态无效');
    if(status==='archived' && platformJobs(db,id).some(job=>job.status==='running'))throw new InputError('平台任务正在运行，请完成或停止后归档账号',409);
    const config = b.config === undefined ? a.config : validateConfig(b.config);
    db.prepare('UPDATE accounts SET name=?,profile_url=?,status=?,config=? WHERE id=?').run(
      name,
      b.profile_url === undefined ? a.profile_url : profile(b.profile_url),
      status,
      JSON.stringify(config),
      id,
    );
    if (status === 'archived') for (const provider of Object.keys(LOGIN_PLATFORMS)) await platformLogin.cancel(db, id, provider);
    return json(res, account(db, id));
  }
  if (acct && method === 'DELETE') {
    if (Number(acct[1]) !== id) throw new InputError('账号上下文不一致', 409);
    if(platformJobs(db,id).some(job=>job.status==='running'))throw new InputError('平台任务正在运行，请完成或停止后删除账号',409);
    let unlock: () => void;
    try { unlock = lock('collection'); }
    catch { throw new InputError('采集正在运行，请等本轮结束后删除帐号。', 409); }
    try {
      const file = credentialBinding(db, id, 'index')?.auth_path;
      atomic(db, () => {
        db.prepare('DELETE FROM content_snapshots WHERE content_id IN (SELECT id FROM contents WHERE account_id=?)').run(id);
        db.prepare('DELETE FROM collection_schedule_runs WHERE account_id=?').run(id);
        for (const table of ['contents', 'task_runs', 'account_sources', 'account_works', 'account_initialization',
          'strategy_audit', 'collection_run_accounts', 'collection_task_accounts', 'collection_credentials'])
          db.prepare(`DELETE FROM ${table} WHERE account_id=?`).run(id);
        db.prepare('DELETE FROM accounts WHERE id=?').run(id);
        removeUnusedCredentialIdentities(db);
      });
      removeUnusedIndexSession(db, file);
      dropProfile(id);
    } finally { unlock(); }
    return json(res, { ok: true });
  }
  if (path === '/api/collection/config') {
    if (method === 'GET') return json(res, a);
    if (method === 'PUT') {
      const update = await body(req);
      let unlock: () => void;
      try { unlock = lock('collection'); }
      catch { throw new InputError('采集任务正在运行，请稍后保存规则。', 409); }
      try {
        const current = activeAccount(db, id);
        const patch = Object.hasOwn(update, 'discovery') || Object.hasOwn(update, 'tasks') ? { index: update } : update;
        const schedules = patch.schedules;
        if (schedules && typeof schedules === 'object' && !Array.isArray(schedules))
          patch.schedules = { ...current.config.schedules, ...schedules };
        const config = validateConfig({ ...current.config, ...patch });
        atomic(db, () => {
          db.prepare('UPDATE accounts SET config=? WHERE id=?').run(JSON.stringify(config), id);
          planCollection(new CollectionStore(db, DATA), { accountIds: [id] });
        });
        return json(res, account(db, id));
      } finally { unlock(); }
    }
  }
  if (path === '/api/collection' && method === 'GET') return json(res, collectionStatus(db, a, new CollectionStore(db, DATA)));
  if (path === '/api/collection/progress' && method === 'GET') {
    const requested = url.searchParams.get('run_id');
    const runId = requested === null ? null : Number(requested);
    if (runId !== null && (!Number.isSafeInteger(runId) || runId < 1)) throw new InputError('采集轮次编号无效');
    const t = taskState(db, id, 'collect', runId);
    if (runId !== null && t.id === undefined) throw new InputError('采集轮次不存在或不属于当前账号', 404);
    return json(res, {
      run_id: t.id ?? null, status: t.status ?? null, running: t.running,
      progress: t.running ? Number(t.progress ?? 0) : null,
    });
  }
  if (path === '/api/collection/limits' && method === 'PUT') {
    const b = await body(req);
    if (!PROVIDERS.includes(b.provider)) throw new InputError('采集来源无效');
    if (!Number.isInteger(b.daily_limit) || b.daily_limit < 1 || b.daily_limit > 10000)
      throw new InputError('每日采集次数上限须为1–10000的整数');
    const credential = credentialBinding(db, id, b.provider);
    const key = credential && credentialBudgetKey(db, b.provider, credential.auth_path);
    if (!key) throw new InputError('请先连接采集来源', 409);
    db.prepare(`INSERT INTO collection_daily_limits(provider,budget_key,daily_limit,updated_at) VALUES(?,?,?,?)
      ON CONFLICT(provider,budget_key) DO UPDATE SET daily_limit=excluded.daily_limit,updated_at=excluded.updated_at`)
      .run(b.provider, key, b.daily_limit, Date.now());
    return json(res, { ok: true });
  }
  const collectionRecord = path.match(/^\/api\/collection\/records\/(\d+)(?:\/(raw|retry))?$/);
  if (collectionRecord && (collectionRecord[2] === 'retry' ? method === 'POST' : method === 'GET')) {
    const r = db
      .prepare(
        `SELECT r.* FROM collection_runs r JOIN collection_run_accounts x ON x.run_id=r.id WHERE r.id=? AND x.account_id=?`,
      )
      .get(Number(collectionRecord[1]), id) as Record<string, any> | undefined;
    if (!r) throw new InputError('采集记录不存在或不属于当前账号', 404);
    if (collectionRecord[2] === 'retry') {
      if (r.status !== 'failed') throw new InputError('请选择失败的采集记录', 409);
      if (!r.task_key || !PROVIDERS.includes(r.provider) ||
        !db.prepare('SELECT 1 FROM collection_task_accounts WHERE account_id=? AND task_key=?').get(id, r.task_key))
        throw new InputError('关联任务已移出队列。', 409);
      return json(res, startCollection(db, id, { only: r.provider, retryTask: r.task_key }), 202);
    }
    const store = new CollectionStore(db, DATA);
    if (collectionRecord[2]) {
      const raw = db
        .prepare(
          'SELECT raw_path,raw_sha FROM collection_requests WHERE run_id=? AND raw_path IS NOT NULL ORDER BY id DESC LIMIT 1',
        )
        .get(r.id) as { raw_path: string; raw_sha: string } | undefined;
      if (!raw) throw new InputError('本次没有可读取的原始响应', 404);
      return json(res, { raw: store.read(raw.raw_path, raw.raw_sha) });
    }
    return json(res, {
      id: r.id,
      provider: r.provider,
      operation: r.operation,
      observed_at: r.observed_at,
      version: r.version,
      status: r.status,
      data: r.data_path ? store.data(r) : null,
    });
  }
  if (path === '/api/collection/resume' && method === 'POST') {
    const provider = text((await body(req)).provider, '来源', 20) as CollectionProvider;
    if (!COLLECTION_PROVIDERS.includes(provider)) throw new InputError('采集来源无效');
    const error = sourceBlocker(db, id, provider);
    if (error && AUTH_ERROR.test(error)) requireSource(db, id, provider);
    const credential = db.prepare('SELECT scope FROM collection_credentials WHERE account_id=? AND provider=?').get(id, provider);
    if (!credential) throw new InputError('来源不属于当前账号', 404);
    let unlock: () => void;
    try { unlock = lock('collection'); }
    catch { throw new InputError('共享采集资源正在使用中，请稍后重试', 409); }
    try { resumeSource(db, id, provider, String(credential.scope)); }
    finally { unlock(); }
    setTimeout(scheduleCollection, 0).unref();
    return json(res, { ok: true });
  }
  if (path === '/api/sources' && method === 'GET') {
    const all = sources(db, id);
    return json(res, {
      config: a.config,
      keywords: all.filter((s) => s.kind === 'keyword'),
    });
  }
  if (path === '/api/keywords' && method === 'POST') {
    const b = await body(req),
      sourceKey = text(b.keyword, '关键词', 80),
      name = sourceKey;
    if (!sourceKey) throw new InputError('关键词不能为空');
    if (sources(db, id).some((s) => s.kind === 'keyword' && s.source_key === sourceKey))
      throw new InputError('该账号已添加此采集源', 409);
    db.prepare('INSERT INTO account_sources(account_id,kind,source_key,name,note) VALUES(?,?,?,?,?)').run(
      id,
      'keyword',
      sourceKey,
      name,
      b.note ? text(b.note, '备注', 1000) : '',
    );
    matchKeywords(db, a);
    return json(res, { ok: true, name, message: '已加入本账号；公共历史数据已关联。' }, 201);
  }
  if (path === '/api/bloggers' && method === 'GET')
    return json(res, bloggerOverview(db, new CollectionStore(db, DATA), id));
  if (path === '/api/bloggers' && method === 'POST') {
    activeAccount(db, id);
    const keyword = text((await body(req)).keyword, '博主昵称', 80).trim();
    if (!keyword) throw new InputError('博主昵称不能为空');
    requireSource(db, id, 'index');
    if (sources(db, id).some(s => s.kind === 'blogger_search' && s.source_key === keyword))
      throw new InputError('该昵称已登记，请查看现有解析状态。', 409);
    db.prepare("INSERT INTO account_sources(account_id,kind,source_key,name,note) VALUES(?,'blogger_search',?,?,'')").run(id, keyword, keyword);
    setTimeout(scheduleCollection, 0).unref();
    return json(res, { ok: true, message: '已登记昵称，等待解析。' }, 201);
  }
  const blogger = path.match(/^\/api\/bloggers\/(\d+)$/);
  if (blogger && ['GET', 'PUT', 'DELETE'].includes(method || '')) {
    const row = sources(db, id).find(s => s.id === Number(blogger[1]) && s.kind !== 'keyword');
    if (!row) throw new InputError('博主不存在', 404);
    if (method === 'DELETE') {
      db.prepare('DELETE FROM account_sources WHERE id=? AND account_id=?').run(row.id, id);
      return json(res, { ok: true });
    }
    if (method === 'GET') return json(res, bloggerDetail(new CollectionStore(db, DATA), id, row));
    const b = await body(req), status = b.status ?? row.status;
    if (!['ready', 'paused'].includes(status)) throw new InputError('状态必须为 ready / paused');
    let options = row.options;
    if (b.core !== undefined || b.info !== undefined) {
      let current: any = {};
      try { current = JSON.parse(row.options || '{}'); } catch { /* 忽略历史脏值，重写为合法开关 */ }
      options = JSON.stringify({ ...current, ...(b.core !== undefined ? { core: !!b.core } : {}), ...(b.info !== undefined ? { info: !!b.info } : {}) });
    }
    db.prepare('UPDATE account_sources SET status=?,name=?,options=? WHERE id=? AND account_id=?').run(
      status, b.name === undefined ? row.name : text(b.name, '名称', 100), options, row.id, id);
    return json(res, { ok: true });
  }
  const source = path.match(/^\/api\/sources\/(\d+)$/);
  if (source && ['PUT', 'DELETE'].includes(method || '')) {
    const s = sources(db, id).find((s) => s.id === Number(source[1]));
    if (!s) throw new InputError('采集源不存在', 404);
    if (method === 'DELETE') {
      atomic(db, () => {
        db.prepare('DELETE FROM account_sources WHERE id=? AND account_id=?').run(s.id, id);
        if (s.kind !== 'keyword') return;
        const key = normalize(s.source_key);
        const { index } = a.config;
        const tasks = index.tasks.filter(task =>
          !['videos', 'topic_search'].includes(task.type) || normalize(task.keyword) !== key);
        if (tasks.length !== index.tasks.length)
          db.prepare('UPDATE accounts SET config=? WHERE id=?').run(JSON.stringify({ ...a.config, index: { ...index, tasks } }), id);
      });
    }
    else {
      const b = await body(req),
        status = b.status ?? s.status;
      if (!['ready', 'paused'].includes(status)) throw new InputError('状态必须为 ready / paused');
      db.prepare('UPDATE account_sources SET status=?,name=?,note=? WHERE id=? AND account_id=?').run(
        status,
        b.name === undefined ? s.name : text(b.name, '名称', 100),
        b.note === undefined ? s.note : text(b.note, '备注', 1000),
        s.id,
        id,
      );
      if (s.kind === 'keyword' && status === 'ready') matchKeywords(db, a);
    }
    return json(res, { ok: true });
  }
  if (path === '/api/writing') {
    if (method === 'GET') { activeAccount(db, id); return json(res, writingCorpus(id)); }
    if (method === 'PUT') {
      activeAccount(db, id);
      const b = await body(req);
      try { return json(res, saveWriting(id, { preferences: b.preferences, originals: b.originals })); }
      catch (error) { throw new InputError((error as Error).message === 'writing_corpus_too_large' ? '写作语料过大，偏好或原稿超出可保存长度。' : '写作语料格式无效。', 400); }
    }
  }
  if (path === '/api/strategy' && method === 'GET') return json(res, strategy(db, id));
  if (path === '/api/strategy/draft' && method === 'PUT') {
    const b = await body(req);
    return json(res, saveDraft(db, id, b.docs, b.base_sha));
  }
  if (path === '/api/strategy/publish' && method === 'POST') {
    const b = await body(req);
    return json(res, publish(db, id, b.base_sha, b.note));
  }
  if (path === '/api/strategy/rollback' && method === 'POST') {
    const b = await body(req);
    return json(res, rollback(db, id, b.sha, b.base_sha));
  }
  if (path === '/api/monitor' && method === 'GET') return json(res, monitorOverview(db, id));
  if (path === '/api/notices' && method === 'GET') return json(res, noticeOverview(db, id));
  if (path === '/api/run/collect' && method === 'POST') {
    const { only } = await body(req);
    if (only !== undefined && !COLLECTION_SCOPES.includes(only)) throw new InputError('采集范围无效');
    return json(res, startCollection(db, id, { only }), 202);
  }
  throw new InputError('接口不存在', 404);
}

{
  const db = openDb();
  try {
    for (const a of listAccounts(db)) ensureStrategy(db, a.id);
  } finally {
    db.close();
  }
}
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};
createServer(async (req, res) => {
  let db: DatabaseSync | undefined;
  try {
    const url = new URL(req.url || '/', `http://127.0.0.1:${PORT}`);
    if (
      !['GET', 'HEAD'].includes(req.method || '') &&
      req.headers.origin &&
      req.headers.origin !== `http://${req.headers.host}`
    )
      throw new InputError('禁止跨站写入', 403);
    if (url.pathname.startsWith('/api/')) {
      db = openDb();
      return await api(req, res, url, db);
    }
    let file = resolve(DIST, `.${decodeURIComponent(url.pathname)}`);
    if (!file.startsWith(DIST + sep) || !existsSync(file) || statSync(file).isDirectory())
      file = join(DIST, 'index.html');
    if (!existsSync(file)) return json(res, { error: '前端尚未构建，请运行 npm run build:web' }, 503);
    res.writeHead(200, {
      'content-type': MIME[extname(file)] || 'application/octet-stream',
      'cache-control': extname(file) === '.html' ? 'no-cache' : 'public,max-age=3600',
    });
    res.end(readFileSync(file));
  } catch (e) {
    json(
      res,
      { error: e instanceof Error ? e.message : '服务异常' },
      e instanceof InputError ? e.status : 500,
    );
  } finally {
    db?.close();
  }
}).listen(PORT, '127.0.0.1', () => console.log(`everyone-content → http://127.0.0.1:${PORT}`));

setInterval(scheduleCollection, 30_000).unref();
setTimeout(scheduleCollection, 1000).unref();
