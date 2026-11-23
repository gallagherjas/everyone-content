import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useApi, fmtTime } from "../api";
import { PLATFORMS, type Platform } from "../../../lib/platforms";
import {
  ActionRow,
  ActiveJobBar,
  Badge,
  Disclosure,
  Empty,
  LoadingSkeleton,
  Msg,
  PlatformTag,
  StatusBadge,
  TimeSelect,
  Toggle,
} from "./Common";
import { useCachedLoad, useInvalidatePages, usePageVisible } from "./PageCache";

export interface ConnectionView {
  id: Platform;
  name: string;
  enabled: boolean;
  status: string;
  error: string | null;
  handle: string;
  expected_id: string;
  identity_id: string | null;
  identity_name: string | null;
  checked_at: string | null;
  collected_at: string | null;
  schedule: { enabled: boolean; times: string[] };
  capabilities: { works: boolean };
}

export interface PlatformTask {
  id: number;
  status: string;
  log: string;
  progress: number | null;
  started_at: string;
}

export interface PlatformState {
  platforms: ConnectionView[];
  jobs: PlatformTask[];
}

/** 统一读取与轮询自有平台状态(供采集页总览/连接/定时/日志共享,避免重复请求) */
export function usePlatformState() {
  const api = useApi();
  const visible = usePageVisible();
  const invalidate = useInvalidatePages();
  const [data, setData] = useState<PlatformState | null>(null);
  const [error, setError] = useState("");
  const [stopping, setStopping] = useState(false);

  const refresh = useCallback(() => {
    void api<PlatformState>("/api/platforms")
      .then((value) => {
        setData(value);
        setError("");
      })
      .catch((e) => setError(String(e)));
  }, [api]);

  useCachedLoad("platforms", refresh);

  const runningJob = data?.jobs.find((j) => j.status === "running") ?? null;
  const running = !!runningJob;

  useEffect(() => {
    if (!visible || !running) return;
    const timer = setInterval(() => {
      void api<PlatformState>("/api/platforms")
        .then((value) => {
          setData(value);
          setError("");
          if (!value.jobs.some((j) => j.status === "running")) {
            invalidate(["monitor", "platforms", "publishing"]);
          }
        })
        .catch((e) => setError(String(e)));
    }, 1500);
    return () => clearInterval(timer);
  }, [api, visible, running, invalidate]);

  const stopJob = useCallback(async (jobId: number) => {
    setStopping(true);
    setError("");
    try {
      await api(`/api/platform-jobs/${jobId}/stop`, { method: "POST" });
      refresh();
    } catch (e) {
      setError(String(e));
    } finally {
      setStopping(false);
    }
  }, [api, refresh]);

  return { data, error, running, runningJob, stopping, refresh, stopJob };
}

/** 正在运行的平台任务进度条 */
export function PlatformJobBanner({
  job,
  stopping,
  onStop,
}: {
  job: PlatformTask | null;
  stopping: boolean;
  onStop: (id: number) => void;
}) {
  if (!job) return null;
  return (
    <ActiveJobBar
      progress={job.progress}
      label={`平台任务执行中 · 开始于 ${fmtTime(job.started_at)}`}
      stopping={stopping}
      onStop={() => onStop(job.id)}
    />
  );
}

/** 采集 → 总览:七平台手动采集网格 */
export function PlatformCollectionGrid({
  platforms,
  busy,
  archived,
  onRefresh,
  onConnect,
}: {
  platforms?: ConnectionView[];
  busy: boolean;
  archived: boolean;
  onRefresh: () => void;
  onConnect: () => void;
}) {
  const api = useApi();
  const [starting, setStarting] = useState<Platform | null>(null);
  const [feedback, setFeedback] = useState<{ text: string; failed: boolean } | null>(null);

  const collect = async (p: ConnectionView) => {
    if (archived || busy || starting) return;
    setStarting(p.id);
    setFeedback(null);
    try {
      await api(`/api/platforms/${p.id}/collect`, { method: "POST" });
      setFeedback({ text: `已开始采集 ${p.name} 数据，进度见上方任务条。`, failed: false });
      onRefresh();
    } catch (e) {
      setFeedback({ text: String(e), failed: true });
    } finally {
      setStarting(null);
    }
  };

  if (!platforms) return <p className="text-sm text-muted">正在读取平台状态…</p>;

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
        {platforms.map((p) => {
          const ready = p.status === "verified" && p.enabled;
          const metaParts = [
            p.identity_name || (p.status === 'verified' ? '登录已确认，平台帐号标识暂未读取' : '尚未绑定帐号'),
            p.collected_at ? `最近采集 ${fmtTime(p.collected_at)}` : "尚未采集",
          ];
          return (
            <ActionRow
              key={p.id}
              label={
                <>
                  <PlatformTag provider={p.id} />
                  <StatusBadge status={p.status} />
                  {!p.enabled && p.status !== "missing" && <Badge tone="gray">已停用</Badge>}
                </>
              }
              meta={metaParts.join(" · ")}
            >
              {ready ? (
                <button
                  type="button"
                  className="btn-sm-primary shrink-0"
                  aria-label={`采集${p.name}数据`}
                  disabled={archived || busy || starting !== null}
                  onClick={() => void collect(p)}
                >
                  {starting === p.id ? "启动中…" : "采集数据"}
                </button>
              ) : (
                <button
                  type="button"
                  className="btn-sm shrink-0"
                  disabled={archived}
                  onClick={onConnect}
                >
                  去连接
                </button>
              )}
            </ActionRow>
          );
        })}
      </div>
      {feedback && (
        <Msg tone={feedback.failed ? "error" : "ok"} onDismiss={() => setFeedback(null)}>
          {feedback.text}
        </Msg>
      )}
    </div>
  );
}

/** 采集 → 连接:单个平台的登录与身份绑定行(无嵌套白卡,不含重复的采集/定时项) */
function ConnectionRow({
  value,
  busy,
  disabled,
  onRefresh,
}: {
  value: ConnectionView;
  busy: boolean;
  disabled: boolean;
  onRefresh: () => void;
}) {
  const api = useApi();
  const [handle, setHandle] = useState(value.handle);
  const [expected, setExpected] = useState(value.expected_id);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; failed: boolean } | null>(null);

  useEffect(() => {
    setHandle(value.handle);
    setExpected(value.expected_id);
  }, [value.handle, value.expected_id]);

  const locked = disabled || busy || saving;

  const saveAndAct = async (action?: "login" | "verify", nextEnabled = value.enabled || value.status === "missing") => {
    setSaving(true);
    setFeedback(null);
    try {
      await api(`/api/platforms/${value.id}`, {
        method: "PUT",
        body: JSON.stringify({
          handle,
          expected_id: expected,
          enabled: action ? true : nextEnabled,
          schedule: value.schedule,
        }),
      });
      if (action) await api(`/api/platforms/${value.id}/${action}`, { method: "POST" });
      setFeedback({
        text:
          action === "login"
            ? "请在专用 Chrome 完成登录，然后点击「检查登录」。"
            : action === "verify"
              ? "正在检查登录状态，请稍候。"
              : nextEnabled
                ? "帐号设置已保存。"
                : "已停用此平台。",
        failed: false,
      });
      onRefresh();
    } catch (e) {
      setFeedback({ text: String(e), failed: true });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="surface-row space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <PlatformTag provider={value.id} />
            <StatusBadge status={value.status} />
            {!value.enabled && value.status !== "missing" && <Badge tone="gray">已停用</Badge>}
          </div>
          <p className="mt-1.5 text-xs leading-5 text-muted">
            {value.identity_name || (value.status === 'verified' ? '登录已确认，平台帐号标识暂未读取' : '尚未绑定平台帐号')}
            {value.identity_id && <span className="ml-1.5 font-mono text-[11px]">({value.identity_id})</span>}
          </p>
          <p className="mt-0.5 text-xs text-faint">
            粉丝快照 · {value.capabilities.works ? "自动发现作品" : "登记链接后采集指标"} · 支持发布填写
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <button type="button" className="btn-sm" disabled={locked} onClick={() => void saveAndAct("login", true)}>
            登录{value.name}
          </button>
          <button type="button" className="btn-sm" disabled={locked || value.status === "missing"} onClick={() => void saveAndAct("verify", true)}>
            检查登录
          </button>
        </div>
      </div>

      {value.error && <Msg tone="error">{value.error}</Msg>}

      <Disclosure label="帐号设置" trailing={value.handle ? <span className="text-xs text-muted">@{value.handle}</span> : undefined}>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-xs font-medium text-muted">
            平台用户名{value.id === "x" ? "（X 粉丝采集必填）" : ""}
            <input
              className="field"
              aria-label={`${value.name}平台用户名`}
              value={handle}
              maxLength={120}
              disabled={locked}
              onChange={(e) => setHandle(e.target.value)}
              placeholder="不含 @ 和主页链接"
            />
          </label>
          <label className="block text-xs font-medium text-muted">
            平台 ID{!PLATFORMS[value.id].identityRequired ? '（可选）' : ''}
            <input
              className="field"
              aria-label={`${value.name}平台 ID`}
              value={expected}
              maxLength={120}
              disabled={locked}
              onChange={(e) => setExpected(e.target.value)}
              placeholder={PLATFORMS[value.id].identityRequired ? '自动识别失败时填写并核对' : '可选，登录检查无需填写'}
            />
          </label>
        </div>
        <p className="mt-2.5 text-xs leading-5 text-muted">
          每个运营账号的平台登录独立保存。无法自动识别的平台 ID 由本人核对确认；更换平台帐号请新建运营空间。
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button type="button" className="btn-sm-primary" disabled={locked} onClick={() => void saveAndAct(undefined, true)}>
            保存设置
          </button>
          {value.status !== "missing" && (
            <button
              type="button"
              className="btn-sm"
              disabled={locked}
              onClick={() => void saveAndAct(undefined, !value.enabled)}
            >
              {value.enabled ? "停用平台" : "重新启用"}
            </button>
          )}
        </div>
      </Disclosure>

      {feedback && (
        <Msg tone={feedback.failed ? "error" : "ok"} onDismiss={() => setFeedback(null)}>
          {feedback.text}
        </Msg>
      )}
    </div>
  );
}

/** 采集 → 连接:自有七平台连接列表 */
export default function PlatformConnections({
  platforms,
  busy = false,
  disabled = false,
  error = "",
  onRefresh,
}: {
  platforms?: ConnectionView[];
  busy?: boolean;
  disabled?: boolean;
  error?: string;
  onRefresh?: () => void;
}) {
  const internal = usePlatformState();
  const list = platforms ?? internal.data?.platforms;
  const isBusy = platforms ? busy : internal.running;
  const err = error || (!platforms ? internal.error : "");
  const refresh = onRefresh ?? internal.refresh;

  return (
    <div className="space-y-3">
      {err && <Msg tone="error">{err}</Msg>}
      {!list && !err && <LoadingSkeleton rows={4} label="正在读取平台连接…" />}
      {list?.map((p) => (
        <ConnectionRow key={p.id} value={p} busy={isBusy} disabled={disabled} onRefresh={refresh} />
      ))}
    </div>
  );
}

/** 采集 → 定时:自有七平台定时采集设置(与抖音指数共用 TimeSelect 与 ActionRow) */
export function PlatformSchedules({
  platforms,
  disabled,
  busy,
  onRefresh,
}: {
  platforms?: ConnectionView[];
  disabled: boolean;
  busy: boolean;
  onRefresh: () => void;
}) {
  const api = useApi();
  const [drafts, setDrafts] = useState<Partial<Record<Platform, { enabled: boolean; times: string[] }>>>({});
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; failed: boolean } | null>(null);

  if (!platforms) return <p className="text-sm text-muted">正在读取平台定时设置…</p>;

  const changed = platforms.filter((p) => {
    const d = drafts[p.id];
    return d && (d.enabled !== p.schedule.enabled || JSON.stringify(d.times) !== JSON.stringify(p.schedule.times));
  });
  const dirty = changed.length > 0;
  const locked = disabled || busy || saving;

  const patch = (p: ConnectionView, next: Partial<{ enabled: boolean; times: string[] }>) => {
    setDrafts((cur) => ({
      ...cur,
      [p.id]: { ...(cur[p.id] ?? p.schedule), ...next },
    }));
    setFeedback(null);
  };

  const saveAll = async (event: FormEvent) => {
    event.preventDefault();
    if (locked || !dirty) return;
    setSaving(true);
    setFeedback(null);
    try {
      for (const p of changed) {
        const nextSchedule = drafts[p.id]!;
        await api(`/api/platforms/${p.id}`, {
          method: "PUT",
          body: JSON.stringify({
            handle: p.handle,
            expected_id: p.expected_id,
            enabled: p.enabled,
            schedule: nextSchedule,
          }),
        });
      }
      setDrafts({});
      setFeedback({ text: "已保存自有平台定时设置。", failed: false });
      onRefresh();
    } catch (e) {
      setFeedback({ text: String(e), failed: true });
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={saveAll} className="space-y-3">
      <div className="space-y-2.5">
        {platforms.map((p) => {
          const sched = drafts[p.id] ?? p.schedule;
          const verified = p.status === "verified" && p.enabled;
          return (
            <ActionRow
              key={p.id}
              label={
                <>
                  <PlatformTag provider={p.id} />
                  {!verified && <StatusBadge status={p.enabled ? p.status : "paused"} label={!p.enabled && p.status !== "missing" ? "已停用" : undefined} />}
                </>
              }
            >
              <div className="flex flex-wrap items-center gap-3">
                <Toggle
                  label={<><span className="sr-only">{p.name}</span>定时</>}
                  checked={sched.enabled}
                  disabled={locked || (!verified && !sched.enabled)}
                  onChange={(enabled) => patch(p, { enabled })}
                />
                <TimeSelect
                  name={p.name}
                  times={sched.times.length ? sched.times : ["10:00"]}
                  maxTimes={4}
                  minTimes={1}
                  disabled={locked}
                  onChange={(times) => patch(p, { times })}
                />
              </div>
            </ActionRow>
          );
        })}
      </div>
      <div className="flex flex-wrap items-center gap-2 pt-1">
        <button type="submit" className="btn-primary" disabled={locked || !dirty}>
          {saving ? "保存中…" : "保存平台定时"}
        </button>
        <button
          type="button"
          className="btn"
          disabled={locked || !dirty}
          onClick={() => {
            setDrafts({});
            setFeedback(null);
          }}
        >
          取消修改
        </button>
      </div>
      {feedback && (
        <Msg tone={feedback.failed ? "error" : "ok"} onDismiss={() => setFeedback(null)}>
          {feedback.text}
        </Msg>
      )}
    </form>
  );
}

/** 采集 → 日志:平台任务记录(统一归口,不再在连接页和发布页重复堆叠) */
export function PlatformTasks({
  jobs,
  stopping = false,
  onStop,
  onRefresh,
}: {
  jobs: PlatformTask[];
  stopping?: boolean;
  onStop?: (id: number) => void;
  onRefresh: () => void;
}) {
  const api = useApi();
  const [error, setError] = useState("");

  const handleStop = (id: number) => {
    if (onStop) {
      onStop(id);
      return;
    }
    void api(`/api/platform-jobs/${id}/stop`, { method: "POST" })
      .then(() => onRefresh())
      .catch((e) => setError(String(e)));
  };

  return (
    <div className="space-y-3">
      {error && <Msg tone="error">{error}</Msg>}
      {!jobs.length ? (
        <Empty title="尚无平台任务记录" hint="连接检查、平台数据采集和发布填写的结果会统一记录在这里。" />
      ) : (
        <div className="space-y-2.5">
          {jobs.slice(0, 20).map((job) => (
            <Disclosure
              key={job.id}
              variant="row"
              label={
                <>
                  <span className="font-medium tabular-nums">{fmtTime(job.started_at)}</span>
                  <StatusBadge status={job.status} />
                  {job.status === "running" && (
                    <span className="text-xs tabular-nums text-muted">{job.progress ?? 0}%</span>
                  )}
                </>
              }
            >
              <pre className="codebox max-h-64">{job.log || "暂无日志输出。"}</pre>
              {job.status === "running" && (
                <div className="mt-3">
                  <button type="button" className="btn-sm" disabled={stopping} onClick={() => handleStop(job.id)}>
                    {stopping ? "正在停止…" : "停止任务"}
                  </button>
                </div>
              )}
            </Disclosure>
          ))}
        </div>
      )}
    </div>
  );
}
