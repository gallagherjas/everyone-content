import { useEffect, useState, type ReactNode } from "react";
import { AUTH_ERROR, INDEX_SCOPES, type CollectionProvider, type ScheduleScope } from "../../../lib/collection-schedule";
import { useApi } from "../api";
import { collectionNames, reason } from "../labels";
import { ActionRow, SubSection } from "./Common";
import { useInvalidatePages } from "./PageCache";
import { PlatformCollectionGrid, type ConnectionView } from "./PlatformConnections";

const OUTCOME: Record<string, string> = {
  done: "采集完成，结果已更新。",
  partial: "本轮部分采集失败，请查看「采集 → 日志」。",
  failed: "本轮采集失败，请查看「采集 → 日志」。",
  done_with_deferred: "已有结果更新，部分任务延后。",
  deferred: "本轮采集延后，请查看「采集 → 日志」。",
  cached: "本轮复用已有结果。",
  empty: "本轮没有可执行的采集任务。",
};

type RunTarget = ScheduleScope | number;
interface ActiveRun { target: RunTarget; id: number | null; percent: number }
interface RunResult { target: RunTarget; message: string; failed: boolean }
interface Progress { running: boolean; progress: number | null; status: string | null }

export function useManualCollection() {
  const api = useApi(), invalidate = useInvalidatePages();
  const [active, setActive] = useState<ActiveRun | null>(null);
  const [result, setResult] = useState<RunResult | null>(null);
  const id = active?.id, target = active?.target;

  useEffect(() => {
    if (!id || target === undefined) return;
    let live = true;
    const poll = () => api<Progress>(`/api/collection/progress?run_id=${id}`).then((progress) => {
      if (!live) return;
      if (progress.running) {
        setActive({ target, id, percent: progress.progress ?? 0 });
        return;
      }
      live = false;
      const status = progress.status ?? "";
      setActive(null);
      setResult({
        target,
        failed: status === "partial" || status === "failed",
        message: OUTCOME[status] ?? "采集已结束，请查看「采集 → 日志」。",
      });
      invalidate();
    }).catch(() => {});
    void poll();
    const timer = setInterval(poll, 1500);
    return () => { live = false; clearInterval(timer); };
  }, [api, id, target, invalidate]);

  const start = async (nextTarget: RunTarget) => {
    if (active) return;
    setResult(null);
    setActive({ target: nextTarget, id: null, percent: 0 });
    try {
      const { run_id } = await (typeof nextTarget === "number"
        ? api<{ run_id: number }>(`/api/collection/records/${nextTarget}/retry`, { method: "POST" })
        : api<{ run_id: number }>("/api/run/collect", {
          method: "POST",
          body: JSON.stringify({ only: nextTarget }),
        }));
      setActive({ target: nextTarget, id: run_id, percent: 0 });
    } catch (error) {
      setActive(null);
      setResult({ target: nextTarget, message: String(error), failed: true });
      invalidate();
    }
  };
  return { active, result, start };
}

function ManualCollect({ scope, disabled, run }: {
  scope: ScheduleScope; disabled: boolean; run: ReturnType<typeof useManualCollection>;
}) {
  const { active, result, start } = run;
  return (
    <CollectionRow
      label={
        <span className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <span className="shrink-0">{collectionNames[scope]}</span>
          <CollectionRunResult result={result} target={scope} inline />
        </span>
      }
    >
      <button
        type="button"
        className="btn-sm shrink-0"
        disabled={disabled || !!active}
        aria-label={`手动采集${collectionNames[scope]}`}
        onClick={() => void start(scope)}
      >
        {active?.target === scope ? `采集中 ${active.percent}%` : "手动采集"}
      </button>
    </CollectionRow>
  );
}

export function CollectionRunResult({
  result,
  target,
  inline = false,
}: {
  result: RunResult | null;
  target: RunTarget;
  inline?: boolean;
}) {
  return (
    result?.target === target && (
      <p
        role={result.failed ? "alert" : "status"}
        title={result.message}
        className={`${inline ? "min-w-0 truncate font-normal" : "w-full"} text-xs ${
          result.failed ? "text-danger" : "text-muted"
        }`}
      >
        {result.message}
      </p>
    )
  );
}

export function CollectionRow({ label, children }: { label: ReactNode; children: ReactNode }) {
  return <ActionRow label={label}>{children}</ActionRow>;
}

export function SourceBlocker({ error, disabled, onConnect, onResume }: {
  error: string; disabled: boolean; onConnect: () => void; onResume: () => void;
}) {
  const needsConnection = AUTH_ERROR.test(error);
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-warn/25 bg-warn/[0.06] px-3.5 py-2.5 text-xs text-ink">
      <span>{reason(error)}</span>
      <button
        type="button"
        className="btn-sm shrink-0"
        disabled={!needsConnection && disabled}
        onClick={needsConnection ? onConnect : onResume}
      >
        {needsConnection ? "连接设置" : "恢复采集"}
      </button>
    </div>
  );
}

export default function CollectionControls({
  archived,
  blockers,
  hasKeywords,
  hasBloggers,
  run,
  platforms,
  platformBusy = false,
  onRefreshPlatforms,
  onConnect,
  onResume,
}: {
  archived: boolean;
  credentials?: Record<string, boolean>;
  blockers?: Record<CollectionProvider, string | null>;
  hasKeywords: boolean;
  hasBloggers: boolean;
  run: ReturnType<typeof useManualCollection>;
  platforms?: ConnectionView[];
  platformBusy?: boolean;
  onRefreshPlatforms?: () => void;
  onConnect: () => void;
  onResume: (provider: CollectionProvider) => void;
}) {
  const blocked = (provider: CollectionProvider) => {
    const error = blockers?.[provider];
    return (
      error && (
        <SourceBlocker
          error={error}
          disabled={archived || !!run.active}
          onConnect={onConnect}
          onResume={() => onResume(provider)}
        />
      )
    );
  };

  return (
    <div className="mt-6 space-y-6">
      <SubSection
        divided
        title="抖音指数采集"
        description="话题榜、视频榜按采集词查询，达人指数随视频榜更新；博主追踪按已登记昵称拉取。"
      >
        {blocked("index")}
        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-3">
          {INDEX_SCOPES.map((scope) => (
            <ManualCollect
              key={scope}
              scope={scope}
              run={run}
              disabled={archived || blockers?.index !== null || !(scope === "author" ? hasBloggers : hasKeywords)}
            />
          ))}
        </div>
      </SubSection>

      <SubSection
        divided
        title="自有平台采集"
        description="为已通过登录检查的自有账号采集粉丝与作品快照；结果在「数据」页查看。"
      >
        <PlatformCollectionGrid
          platforms={platforms}
          busy={platformBusy}
          archived={archived}
          onRefresh={onRefreshPlatforms ?? (() => {})}
          onConnect={onConnect}
        />
      </SubSection>
    </div>
  );
}
