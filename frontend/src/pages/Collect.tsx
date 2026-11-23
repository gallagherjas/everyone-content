import { useCallback, useEffect, useRef, useState } from "react";
import { useApi, fmtTime, type Account } from "../api";
import {
  ActionRow,
  Badge,
  CloseIcon,
  ConfirmBtn,
  Disclosure,
  Empty,
  Msg,
  Panel,
  SectionHeader,
  SegmentedControl,
  StatusBadge,
  Toggle,
} from "../components/Common";
import { Page } from "../components/Layout";
import PlatformAuthorization from "../components/PlatformAuthorization";
import CollectionSchedule, { type Budget } from "../components/CollectionSchedule";
import CollectionControls, { CollectionRunResult, SourceBlocker, useManualCollection } from "../components/CollectionControls";
import CollectionQueue from "../components/CollectionQueue";
import { PlatformJobBanner, PlatformTasks, usePlatformState } from "../components/PlatformConnections";
import type { CollectionTaskStatus } from "../../../collector/core/status";
import type { BloggerSearchStatus } from "../../../collector/core/bloggers";
import type { CollectionProvider } from "../../../lib/collection-schedule";
import ExcludeKeywords from "../components/ExcludeKeywords";
import { names, operations, reason, searchLabels, searchMessage, statuses } from "../labels";
import { useCachedLoad, useInvalidatePages, usePageVisible, KeepAlive } from "../components/PageCache";
import Pager, { usePaged } from "../components/Pager";

interface Run {
  id: number;
  provider: CollectionProvider;
  operation: string;
  target: string;
  status: string;
  observed_at: string;
  version: string | null;
  error: string | null;
}
interface State {
  tasks: CollectionTaskStatus[];
  runs: Run[];
  budgets: Budget[];
  credentials: Record<string, boolean>;
  blockers: Record<CollectionProvider, string | null>;
  queue: { total: number; due: number };
  discovery: { keywords: string[] } | null;
}
interface Source { id: number; name: string }
interface BloggerRow extends Partial<BloggerSearchStatus> {
  id: number;
  kind: "blogger" | "blogger_search";
  name: string;
  status: string;
  userId?: string;
  options?: { core?: boolean; info?: boolean };
  lastCollectAt?: string | null;
}

/** 单个来源的今日额度卡:用量/上限 + 固定预留帐号名行 + 细进度条;未连接的来源弱化展示 */
function BudgetCard({ label, budget, connected }: { label: string; budget: Budget; connected: boolean }) {
  const { used, daily_limit, account_name } = budget;
  const pct = Math.min(100, Math.round((used / Math.max(1, daily_limit)) * 100));
  return (
    <div className={`surface-row flex min-w-44 flex-1 flex-col justify-between ${connected ? "" : "opacity-55"}`}>
      <div className="flex items-baseline justify-between gap-2 text-sm">
        <span className="font-medium text-ink">{label}</span>
        <span className="tabular-nums text-muted">{connected ? `${used} / ${daily_limit}` : "未连接"}</span>
      </div>
      <div className="mt-1 h-4 truncate text-xs leading-4 text-muted" title={account_name ?? undefined}>
        {account_name || "\u00A0"}
      </div>
      <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-ink/[0.07]">
        {connected && (
          <div
            className={`h-full rounded-full transition-all duration-300 ${pct >= 100 ? "bg-danger" : "bg-brand"}`}
            style={{ width: `${pct}%` }}
          />
        )}
      </div>
    </div>
  );
}

export interface CollectJump {
  section: string;
  logTab?: "index" | "platform";
}

export default function CollectPage({
  current,
  onUpdate,
  jumpTo,
}: {
  current: Account;
  onUpdate: (account: Account) => void;
  jumpTo?: CollectJump | null;
}) {
  const api = useApi();
  const archived = current.status === "archived";
  const visible = usePageVisible();
  const invalidate = useInvalidatePages();
  const manualRun = useManualCollection();
  const platformState = usePlatformState();

  const [section, setSection] = useState("overview");
  const [logTab, setLogTab] = useState<"index" | "platform">("index");

  // 提醒中的操作可以直接打开连接或日志(含平台任务日志)。
  useEffect(() => {
    if (!jumpTo?.section) return;
    setSection(jumpTo.section);
    if (jumpTo.logTab) setLogTab(jumpTo.logTab);
  }, [jumpTo]);

  const [state, setState] = useState<State | null>(null);
  const [src, setSrc] = useState<{ keywords: Source[] }>({ keywords: [] });
  const [keyword, setKeyword] = useState("");
  const [bloggerName, setBloggerName] = useState("");
  const [bloggers, setBloggers] = useState<BloggerRow[]>([]);
  const [runDetail, setRunDetail] = useState<{ id: number; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState(false);
  const [message, setMessage] = useState("");
  const lastRuns = useRef<string | null>(null);

  const load = useCallback(
    () =>
      api<State>("/api/collection").then((value) => {
        setState(value);
        const runs = value.runs.map((run) => `${run.id}:${run.status}`).join(",");
        if (lastRuns.current !== null && lastRuns.current !== runs) invalidate(["monitor", "sources"]);
        lastRuns.current = runs;
      }),
    [api, invalidate],
  );
  useCachedLoad("collection", load);
  useCachedLoad("sources", useCallback(() => api<{ keywords: Source[] }>("/api/sources").then(setSrc).catch(() => {}), [api]));
  const loadBloggers = useCallback(() => api<BloggerRow[]>("/api/bloggers").then(setBloggers).catch(() => {}), [api]);
  useCachedLoad("bloggers", loadBloggers);

  // 昵称解析与博主首轮采集是异步任务:有进行中的登记时轮询刷新列表。
  useEffect(() => {
    if (!visible || !bloggers.some((b) => b.kind === "blogger_search" && b.status === "ready")) return;
    const timer = setTimeout(loadBloggers, 3000);
    return () => clearTimeout(timer);
  }, [visible, bloggers, loadBloggers]);
  useEffect(() => {
    if (!visible) return;
    const timer = setInterval(load, 10000);
    return () => clearInterval(timer);
  }, [visible, load]);

  const action = async (fn: () => Promise<unknown>, text: string) => {
    if (busy) return;
    setBusy(true);
    setFailure(false);
    setMessage("");
    try {
      const value = await fn();
      setMessage(typeof value === "string" ? value : text);
    } catch (e) {
      setFailure(true);
      setMessage(String(e));
    } finally {
      setBusy(false);
    }
  };

  const addKeyword = () => {
    if (archived || !keyword.trim()) return;
    void action(async () => {
      await api("/api/keywords", { method: "POST", body: JSON.stringify({ keyword }) });
      setKeyword("");
      invalidate(["collection", "sources"]);
    }, "已保存并重新筛选。");
  };

  const runPage = usePaged(state?.runs ?? []);
  const tracked = bloggers.filter((b) => b.kind === "blogger");
  const pending = bloggers.filter((b) => b.kind === "blogger_search");
  const indexBlocker = state?.blockers?.index;
  const onConnect = () => {
    setMessage("");
    setSection("auth");
  };
  const onResume = (provider: CollectionProvider) =>
    void action(() => api("/api/collection/resume", { method: "POST", body: JSON.stringify({ provider }) }), "已恢复采集。");
  const removeBlogger = (id: number) =>
    void action(() => api(`/api/bloggers/${id}`, { method: "DELETE" }), "已移出。");

  const platformJobs = platformState.data?.jobs ?? [];

  return (
    <Page
      head="采集"
      active={section}
      onPick={(key) => {
        setSection(key);
        setMessage("");
        setRunDetail(null);
      }}
      items={[
        { key: "overview", label: "总览" },
        { key: "auth", label: "连接" },
        { key: "schedule", label: "定时" },
        { key: "keywords", label: "采集词" },
        { key: "bloggers", label: "博主" },
        { key: "queue", label: "队列" },
        { key: "logs", label: "日志" },
      ]}
    >
      <div className="space-y-5">
        <PlatformJobBanner
          job={platformState.runningJob}
          stopping={platformState.stopping}
          onStop={(jobId) => void platformState.stopJob(jobId)}
        />

        <KeepAlive active={section === "overview"}>
          <Panel>
            <SectionHeader
              title="采集总览"
              description="集中管理抖音指数与自有七平台的手动采集。同一来源的同一平台帐号共用额度，每日北京时间 00:00 重置。"
            />
            {!!state?.budgets?.length && (
              <div className="mt-4 flex flex-wrap gap-2.5">
                {[...state.budgets]
                  .sort((a, b) => (a.provider === "index" ? 0 : 1) - (b.provider === "index" ? 0 : 1))
                  .map((b) => (
                    <BudgetCard
                      key={b.provider}
                      label={names[b.provider] ?? b.provider}
                      budget={b}
                      connected={!!state?.credentials?.[b.provider]}
                    />
                  ))}
              </div>
            )}
            <CollectionControls
              archived={archived}
              credentials={state?.credentials}
              blockers={state?.blockers}
              hasKeywords={!!state?.discovery?.keywords.length}
              hasBloggers={bloggers.some((row) => row.status === "ready")}
              run={manualRun}
              platforms={platformState.data?.platforms}
              platformBusy={platformState.running}
              onRefreshPlatforms={platformState.refresh}
              onConnect={onConnect}
              onResume={onResume}
            />
          </Panel>

          <Disclosure variant="panel" label="采集规则" trailing="点击展开说明">
            <ol className="list-decimal space-y-1.5 pl-5 text-xs leading-6 text-muted">
              <li>话题榜与视频榜按采集词分别查询。视频采集近 7 天和近 30 天两个窗口，达人指数随视频榜更新。</li>
              <li>排除关键词全程生效：话题名称、视频标题或标签、达人昵称命中任一词即排除。</li>
              <li>页面按指数排名展示榜单：话题 Top20、视频 Top200（可切近7天/近30天口径与类型）、达人 Top10。</li>
              <li>博主走达友域单独采集：添加时搜索定位，此后每天一次作品榜，日增曲线与资料页按开关追加。</li>
            </ol>
            <p className="mt-2.5 text-xs leading-6 text-muted">
              删除采集词和调整排除词会重新筛选已有数据。新增采集词后，可在上方补采话题榜和视频榜。
            </p>
          </Disclosure>
        </KeepAlive>

        <KeepAlive active={section === "keywords"}>
          <Panel className="space-y-6">
            <SectionHeader title="采集词" description="管理抖音指数的采集关键词与全局排除词，增删立即生效并重新筛选已有数据。" />
            <div className="space-y-3">
              <div className="flex items-baseline justify-between gap-2">
                <label className="text-sm font-medium text-ink" htmlFor="source-keyword">
                  采集关键词
                  <span className="ml-2 text-xs font-normal text-muted">{src.keywords.length} 个</span>
                </label>
                <span className="text-xs text-muted">每个关键词每天消耗 3 次额度</span>
              </div>
              <div className="flex gap-2">
                <input
                  id="source-keyword"
                  className="field min-w-0 flex-1"
                  value={keyword}
                  onChange={(e) => setKeyword(e.target.value)}
                  placeholder="例如：效率工具、职场技能、日常生活"
                  aria-label="新增关键词"
                  maxLength={80}
                  disabled={archived}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.nativeEvent.isComposing) addKeyword();
                  }}
                />
                <button
                  type="button"
                  className="btn-primary shrink-0"
                  disabled={archived || busy || !keyword.trim()}
                  onClick={addKeyword}
                >
                  添加
                </button>
              </div>
              <div className="flex flex-wrap gap-2 pt-0.5">
                {src.keywords.map((s) => (
                  <span
                    className="inline-flex max-w-full items-center gap-1 rounded-full border border-line bg-canvas pl-3 pr-1.5 py-0.5 text-sm"
                    key={s.id}
                  >
                    <span className="break-all">{s.name}</span>
                    <button
                      type="button"
                      className="rounded-full p-1 text-muted transition-colors hover:bg-danger/10 hover:text-danger disabled:opacity-40"
                      aria-label={`移除关键词“${s.name}”`}
                      disabled={archived || busy}
                      onClick={() =>
                        void action(async () => {
                          await api(`/api/sources/${s.id}`, { method: "DELETE" });
                          invalidate(["collection", "sources"]);
                        }, "已移出关键词并重新筛选。")
                      }
                    >
                      <CloseIcon className="size-3" />
                    </button>
                  </span>
                ))}
                {!src.keywords.length && <p className="text-sm text-muted">尚未添加采集词</p>}
              </div>
            </div>
            <ExcludeKeywords disabled={archived} />
          </Panel>
        </KeepAlive>

        <KeepAlive active={section === "bloggers"}>
          <Panel className="space-y-5">
            <SectionHeader
              title="博主追踪"
              description="输入抖音昵称经指数搜索定位后开始追踪；作品榜固定 1 次/天，日增曲线与资料页按开关追加。数据浏览见「博主」页。"
            />
            <div className="flex gap-2">
              <input
                className="field min-w-0 flex-1"
                value={bloggerName}
                onChange={(e) => setBloggerName(e.target.value)}
                placeholder="例如：AI 造物笔记"
                aria-label="博主昵称"
                maxLength={80}
                disabled={archived}
              />
              <button
                type="button"
                className="btn-primary shrink-0"
                disabled={archived || busy || indexBlocker !== null || !bloggerName.trim()}
                onClick={() =>
                  void action(async () => {
                    await api("/api/bloggers", { method: "POST", body: JSON.stringify({ keyword: bloggerName }) });
                    setBloggerName("");
                  }, "已登记昵称，等待解析。")
                }
              >
                添加
              </button>
            </div>
            {indexBlocker && (
              <SourceBlocker
                error={indexBlocker}
                disabled={archived || busy || !!manualRun.active}
                onConnect={onConnect}
                onResume={() => onResume("index")}
              />
            )}
            {pending.length > 0 && (
              <div className="space-y-2.5">
                {pending.map((p) => {
                  const detail = p.searchState !== "blocked" && searchMessage(p);
                  return (
                    <ActionRow
                      key={p.id}
                      label={
                        <>
                          <span>{p.name}</span>
                          <Badge tone="warn">{searchLabels[p.searchState ?? "queued"]}</Badge>
                        </>
                      }
                      meta={detail || undefined}
                    >
                      <ConfirmBtn
                        label="移出"
                        confirmLabel="确认移出"
                        disabled={archived || busy}
                        onConfirm={() => removeBlogger(p.id)}
                      />
                    </ActionRow>
                  );
                })}
              </div>
            )}
            {!!tracked.length && (
              <div className="space-y-2.5">
                {tracked.map((b) => (
                  <div key={b.id} className="surface-row space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm font-medium text-ink">{b.name}</span>
                      <div className="flex flex-wrap items-center gap-3 text-xs tabular-nums text-muted">
                        <span>{1 + (b.options?.core ? 1 : 0) + (b.options?.info ? 1 : 0)} 次/天</span>
                        <span>{b.lastCollectAt ? `最近采集 ${fmtTime(b.lastCollectAt)}` : "尚未采集"}</span>
                        <ConfirmBtn
                          label="移出"
                          confirmLabel="确认移出"
                          disabled={busy}
                          onConfirm={() => removeBlogger(b.id)}
                        />
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-x-6 gap-y-2 border-t border-line/80 pt-2.5">
                      <Toggle
                        checked={b.status === "ready"}
                        disabled={busy}
                        label="追踪中"
                        hint="暂停不消耗额度"
                        onChange={(v) =>
                          void action(async () => {
                            await api(`/api/bloggers/${b.id}`, {
                              method: "PUT",
                              body: JSON.stringify({ status: v ? "ready" : "paused" }),
                            });
                            loadBloggers();
                          }, "已更新。")
                        }
                      />
                      <Toggle
                        checked={!!b.options?.core}
                        disabled={busy}
                        label="日增曲线"
                        hint="+1 次/天"
                        onChange={(v) =>
                          void action(async () => {
                            await api(`/api/bloggers/${b.id}`, { method: "PUT", body: JSON.stringify({ core: v }) });
                            loadBloggers();
                          }, "已更新，下轮采集生效。")
                        }
                      />
                      <Toggle
                        checked={!!b.options?.info}
                        disabled={busy}
                        label="资料页"
                        hint="+1 次/天"
                        onChange={(v) =>
                          void action(async () => {
                            await api(`/api/bloggers/${b.id}`, { method: "PUT", body: JSON.stringify({ info: v }) });
                            loadBloggers();
                          }, "已更新，下轮采集生效。")
                        }
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
            {!tracked.length && !pending.length && (
              <Empty title="尚未追踪博主" hint="在上方输入抖音昵称并添加，匹配成功后会自动每日采集作品榜。" />
            )}
          </Panel>
        </KeepAlive>

        <KeepAlive active={section === "queue"}>
          <CollectionQueue
            tasks={state?.tasks}
            counts={state?.queue}
            bloggerNames={new Map(tracked.filter((b) => b.userId).map((b) => [b.userId!, b.name]))}
          />
        </KeepAlive>

        <KeepAlive active={section === "logs"}>
          <Panel className="space-y-4">
            <SectionHeader
              title="采集日志"
              description="时间均为北京时间。指数采集记录支持查看入库数据或重试，平台任务记录集中展示登录检查、数据采集与发布填写日志。"
              actions={
                <SegmentedControl
                  ariaLabel="日志分类"
                  value={logTab}
                  onChange={setLogTab}
                  options={[
                    { value: "index", label: `指数记录${state?.runs.length ? ` (${state.runs.length})` : ""}` },
                    { value: "platform", label: `平台任务${platformJobs.length ? ` (${platformJobs.length})` : ""}` },
                  ]}
                />
              }
            />

            {logTab === "index" ? (
              <div className="space-y-2.5">
                {runPage.slice.map((r) => (
                  <div key={r.id} className="surface-row text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2 tabular-nums">
                      <span className="flex min-w-0 items-baseline gap-2.5">
                        <span className="w-24 shrink-0 text-muted">{names[r.provider]}</span>
                        <span className="w-24 shrink-0 text-muted">{operations[r.operation] ?? r.operation}</span>
                        {r.target !== r.operation && (
                          <span className="min-w-0 flex-1 truncate font-medium text-ink">{r.target}</span>
                        )}
                      </span>
                      <span className="flex shrink-0 items-center gap-2.5 text-xs text-muted">
                        <span>{fmtTime(r.observed_at)}</span>
                        {r.version && <span>版本 {r.version}</span>}
                        <StatusBadge status={r.status} label={statuses[r.status] ?? r.status} />
                        {r.status === "ok" && (
                          <button
                            type="button"
                            className="link ml-1"
                            onClick={() => {
                              if (runDetail?.id === r.id) {
                                setRunDetail(null);
                                return;
                              }
                              api<{ observed_at: string }>(`/api/collection/records/${r.id}`)
                                .then((data) =>
                                  setRunDetail({
                                    id: r.id,
                                    text: JSON.stringify({ ...data, observed_at: fmtTime(data.observed_at) }, null, 2),
                                  }),
                                )
                                .catch((err) => {
                                  setFailure(true);
                                  setMessage(String(err));
                                });
                            }}
                          >
                            {runDetail?.id === r.id ? "收起记录" : "查看记录"}
                          </button>
                        )}
                        {r.status === "failed" && (
                          <button
                            type="button"
                            className="link ml-1 shrink-0 enabled:cursor-pointer disabled:cursor-not-allowed disabled:text-faint disabled:no-underline"
                            disabled={archived || !!manualRun.active || state?.blockers?.[r.provider] !== null}
                            title={reason(state?.blockers?.[r.provider] ?? null) ?? undefined}
                            aria-label={`重试${operations[r.operation] ?? r.operation}记录 ${r.id}`}
                            onClick={() => void manualRun.start(r.id)}
                          >
                            {manualRun.active?.target === r.id ? `重试中 ${manualRun.active.percent}%` : "重试"}
                          </button>
                        )}
                      </span>
                    </div>
                    {r.error && (
                      <p
                        className={`mt-1.5 break-words text-xs leading-5 ${r.status === "failed" ? "text-danger" : "text-muted"}`}
                        title={r.error}
                      >
                        {reason(r.error)}
                      </p>
                    )}
                    <CollectionRunResult result={manualRun.result} target={r.id} />
                    {runDetail?.id === r.id && <div className="codebox mt-3 max-h-96">{runDetail.text}</div>}
                  </div>
                ))}
                {!state?.runs.length && <Empty title="尚无指数采集记录" hint="在「采集 → 总览」手动采集或开启定时后会在这里生成记录。" />}
                <Pager {...runPage} />
              </div>
            ) : (
              <PlatformTasks
                jobs={platformJobs}
                stopping={platformState.stopping}
                onStop={(jobId) => void platformState.stopJob(jobId)}
                onRefresh={platformState.refresh}
              />
            )}
          </Panel>
        </KeepAlive>

        <KeepAlive active={section === "auth"}>
          <Panel className="space-y-6">
            <SectionHeader title="平台连接" description="统一管理抖音指数与七个自有平台的登录授权。" />
            <PlatformAuthorization
              disabled={archived}
              platforms={platformState.data?.platforms}
              platformBusy={platformState.running}
              platformError={platformState.error}
              onRefreshPlatforms={platformState.refresh}
            />
          </Panel>
        </KeepAlive>

        <KeepAlive active={section === "schedule"}>
          <Panel className="space-y-6">
            <SectionHeader title="定时采集" description="统一配置抖音指数和自有平台的自动采集时间表与每日上限。" />
            <CollectionSchedule
              account={current}
              onSaved={onUpdate}
              budgets={state?.budgets}
              credentials={state?.credentials}
              platforms={platformState.data?.platforms}
              platformBusy={platformState.running}
              onRefreshPlatforms={platformState.refresh}
            />
          </Panel>
        </KeepAlive>

        {message && (
          <Msg tone={failure ? "error" : "ok"} onDismiss={() => setMessage("")}>
            <span className="block max-h-96 overflow-auto whitespace-pre-wrap break-all">{message}</span>
          </Msg>
        )}
      </div>
    </Page>
  );
}
