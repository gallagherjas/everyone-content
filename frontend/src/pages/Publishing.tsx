import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useApi, fmtTime, fmtNum } from "../api";
import { PLATFORMS, type Platform } from "../../../lib/platforms";
import {
  Badge,
  ConfirmBtn,
  DateTimeField,
  Disclosure,
  Empty,
  ExternalLinkIcon,
  LoadingSkeleton,
  Msg,
  NUM_TONE,
  Panel,
  PlatformTag,
  SectionHeader,
  StatusBadge,
  Toggle,
} from "../components/Common";
import { Page } from "../components/Layout";
import { PlatformJobBanner, type PlatformTask } from "../components/PlatformConnections";
import { useCachedLoad, usePageVisible, useInvalidatePages } from "../components/PageCache";
import { Sparkline } from "../components/Sparkline";

interface ProjectTask {
  provider: Platform;
  status: string;
  detail: string;
  url: string | null;
  updated_at: string;
  metrics: {
    views: number | null;
    likes: number | null;
    comments: number | null;
    favorites: number | null;
    shares: number | null;
    collected_at: string;
  } | null;
  trend: { views: number | null; at: string }[];
  milestones: { day: number; views: number | null; at: string | null }[];
}

interface Project {
  id: string;
  directory: string;
  name: string;
  fill_at: string | null;
  auto_fill: number;
  bundle: { schedule?: string; platforms: Record<string, Record<string, unknown>> };
  tasks: ProjectTask[];
}

const METRIC_ITEMS = [
  { key: "views", label: "播放", tone: NUM_TONE.index },
  { key: "likes", label: "点赞", tone: NUM_TONE.feedback },
  { key: "comments", label: "评论", tone: NUM_TONE.comment },
  { key: "favorites", label: "收藏", tone: NUM_TONE.audience },
  { key: "shares", label: "分享", tone: NUM_TONE.share },
] as const;

export default function PublishingPage() {
  const api = useApi();
  const visible = usePageVisible();
  const invalidate = useInvalidatePages();

  const [section, setSection] = useState("projects");
  const [data, setData] = useState<{ projects: Project[]; jobs: PlatformTask[] } | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [directory, setDirectory] = useState("");
  const [bundle, setBundle] = useState("");
  const [autoFill, setAutoFill] = useState(false);
  const [fillAt, setFillAt] = useState("");
  const [saving, setSaving] = useState(false);
  const [stopping, setStopping] = useState(false);

  const load = useCallback(() => {
    void api<{ projects: Project[]; jobs: PlatformTask[] }>("/api/publishing")
      .then((value) => {
        setData(value);
        setError("");
      })
      .catch((e) => setError(String(e)));
  }, [api]);

  useCachedLoad("publishing", load);

  const runningJob = data?.jobs.find((j) => j.status === "running") ?? null;
  const running = !!runningJob;

  useEffect(() => {
    if (!visible || !running) return;
    const timer = setInterval(() => {
      void api<{ projects: Project[]; jobs: PlatformTask[] }>("/api/publishing")
        .then((value) => {
          setData(value);
          if (!value.jobs.some((j) => j.status === "running")) invalidate(["monitor", "platforms"]);
        })
        .catch((e) => setError(String(e)));
    }, 1500);
    return () => clearInterval(timer);
  }, [api, visible, running, invalidate]);

  const stopJob = async (jobId: number) => {
    setStopping(true);
    setError("");
    try {
      await api(`/api/platform-jobs/${jobId}/stop`, { method: "POST" });
      load();
    } catch (e) {
      setError(String(e));
    } finally {
      setStopping(false);
    }
  };

  const perform = async (id: string, action: string, body: Record<string, unknown> = {}) => {
    setError("");
    setMessage("");
    setSaving(true);
    try {
      await api(`/api/publishing/${id}/${action}`, { method: "POST", body: JSON.stringify(body) });
      setMessage(
        action === "fill"
          ? "已开始填写。完成后请到各平台专用 Chrome 核对并发布。"
          : action === "links"
            ? "已开始查找发布链接，完成后将自动关联自有作品。"
            : "发布设置已更新。",
      );
      load();
    } catch (e) {
      setError(String(e));
    } finally {
      setSaving(false);
    }
  };

  const register = async (e: FormEvent) => {
    e.preventDefault();
    if (autoFill && !fillAt) {
      setError("开启到时自动填写时，请先选择开始填写时间。");
      return;
    }
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const result = await api<{ warnings: string[] }>("/api/publishing", {
        method: "POST",
        body: JSON.stringify({
          directory,
          bundle: bundle.trim() ? JSON.parse(bundle) : undefined,
          auto_fill: autoFill,
          fill_at: fillAt ? new Date(`${fillAt}:00+08:00`).toISOString() : null,
        }),
      });
      setMessage(["发布工程已登记。", ...result.warnings].join("\n"));
      setDirectory("");
      setBundle("");
      setAutoFill(false);
      setFillAt("");
      setSection("projects");
      load();
    } catch (e) {
      setError(String(e));
    } finally {
      setSaving(false);
    }
  };

  const projects = data?.projects ?? [];

  return (
    <Page
      head="发布"
      active={section}
      onPick={(key) => {
        setSection(key);
        setError("");
      }}
      items={[
        {
          key: "projects",
          label: (
            <span className="flex items-center gap-1.5">
              <span>发布工程</span>
              {projects.length > 0 && <span className="text-xs text-muted tabular-nums">{projects.length}</span>}
            </span>
          ),
        },
        { key: "create", label: "登记工程" },
      ]}
    >
      <div className="space-y-5">
        <PlatformJobBanner job={runningJob} stopping={stopping} onStop={(id) => void stopJob(id)} />
        {error && <Msg tone="error" onDismiss={() => setError("")}>{error}</Msg>}
        {message && (
          <Msg onDismiss={() => setMessage("")}>
            <span className="whitespace-pre-wrap">{message}</span>
          </Msg>
        )}

        {section === "projects" && (
          <div className="space-y-5">
            {!data && !error && <LoadingSkeleton rows={4} label="正在读取发布工程…" />}
            {data && !projects.length && (
              <Panel>
                <Empty
                  title="尚未登记发布工程"
                  hint="登记成片目录、封面与各平台文案后，可一次自动填写七个平台；最终提交仍在各平台专用 Chrome 完成。"
                  action={
                    <button type="button" className="btn-primary" onClick={() => setSection("create")}>
                      登记发布工程
                    </button>
                  }
                />
              </Panel>
            )}

            {projects.map((p) => {
              const hasPlanned = p.tasks.some((t) => t.status === "planned");
              return (
                <Panel key={p.id} className="space-y-4">
                  <SectionHeader
                    title={p.name}
                    badge={
                      <Badge tone={p.bundle.schedule ? "blue" : "gray"}>
                        {p.bundle.schedule ? `定时发布 ${fmtTime(p.bundle.schedule)}` : "立即发布"}
                      </Badge>
                    }
                    description={
                      <span className="block space-y-1">
                        <span className="block break-all font-mono text-xs text-muted">{p.directory}</span>
                        {!!p.auto_fill && (
                          <span className="inline-block text-xs text-brand">
                            已排期自动填写 · {fmtTime(p.fill_at)}
                          </span>
                        )}
                      </span>
                    }
                    actions={
                      <>
                        <button
                          type="button"
                          className="btn-primary"
                          disabled={running || saving || !hasPlanned}
                          onClick={() => void perform(p.id, "fill")}
                        >
                          填写待发布平台
                        </button>
                        <button
                          type="button"
                          className="btn"
                          disabled={running || saving}
                          onClick={() => void perform(p.id, "links")}
                        >
                          取回发布链接
                        </button>
                        {!!p.auto_fill && (
                          <button
                            type="button"
                            className="btn"
                            disabled={saving}
                            onClick={() => void perform(p.id, "cancel")}
                          >
                            取消自动填写
                          </button>
                        )}
                      </>
                    }
                  />

                  <div className="space-y-3">
                    {p.tasks.map((task) => {
                      const hasMetrics = !!task.metrics;
                      const hasTrend = !!task.trend?.length;
                      return (
                        <div key={task.provider} className="surface-row space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2.5">
                              <PlatformTag provider={task.provider} />
                              <StatusBadge status={task.status} />
                              {task.url && (
                                <a
                                  className="link inline-flex items-center gap-1 text-xs"
                                  href={task.url}
                                  target="_blank"
                                  rel="noreferrer"
                                >
                                  <span>{task.provider === "channels" ? "查看创作后台" : "查看作品"}</span>
                                  <ExternalLinkIcon className="size-3" />
                                </a>
                              )}
                            </div>
                            <div className="flex shrink-0 items-center gap-2">
                              {task.status === "planned" && (
                                <button
                                  type="button"
                                  className="btn-sm"
                                  disabled={running || saving}
                                  onClick={() => void perform(p.id, "fill", { providers: [task.provider] })}
                                >
                                  单独填写
                                </button>
                              )}
                              {["failed", "interrupted"].includes(task.status) && (
                                <ConfirmBtn
                                  label="允许重新上传"
                                  confirmLabel="已核对页面，允许重传"
                                  disabled={running || saving}
                                  onConfirm={() =>
                                    void perform(p.id, "reset", { provider: task.provider, acknowledge: true })
                                  }
                                />
                              )}
                            </div>
                          </div>

                          {(hasMetrics || hasTrend || !!task.milestones?.length) && (
                            <div className="flex flex-wrap items-center justify-between gap-4 border-t border-line/70 pt-2.5">
                              <div className="grid grid-cols-5 gap-x-4 gap-y-1 text-xs">
                                {METRIC_ITEMS.map((item) => (
                                  <div key={item.key}>
                                    <span className="block text-[11px] text-muted">{item.label}</span>
                                    <span className={`font-medium tabular-nums ${item.tone}`}>
                                      {fmtNum(task.metrics?.[item.key])}
                                    </span>
                                  </div>
                                ))}
                              </div>

                              <div className="flex flex-wrap items-center gap-4">
                                {!!task.milestones?.length && (
                                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
                                    {task.milestones.map((m) => (
                                      <span
                                        key={m.day}
                                        title={m.at ? `采样时间 ${fmtTime(m.at)}` : "需要发布时间及对应日附近的采样"}
                                        className="rounded-lg border border-line/80 bg-card px-2 py-0.5 tabular-nums"
                                      >
                                        D{m.day}{" "}
                                        <span className={m.views == null ? "text-faint" : "font-medium text-ink"}>
                                          {m.views == null ? "待积累" : fmtNum(m.views)}
                                        </span>
                                      </span>
                                    ))}
                                  </div>
                                )}
                                {hasTrend && (
                                  <div className="flex items-center gap-2.5">
                                    <Sparkline
                                      values={task.trend.map((s) => s.views)}
                                      color={PLATFORMS[task.provider].color}
                                      height={24}
                                      className="w-28"
                                    />
                                    <span className="text-[11px] tabular-nums text-muted">
                                      {task.metrics ? fmtTime(task.metrics.collected_at).slice(5, 16) : "等待快照"}
                                    </span>
                                  </div>
                                )}
                              </div>
                            </div>
                          )}

                          <Disclosure label="文案与处理记录">
                            <pre className="codebox max-h-64">
                              {JSON.stringify(p.bundle.platforms[PLATFORMS[task.provider].engine], null, 2)}
                              {task.detail ? `\n\n${task.detail}` : ""}
                            </pre>
                          </Disclosure>
                        </div>
                      );
                    })}
                  </div>
                </Panel>
              );
            })}
            {projects.length > 0 && (
              <p className="text-xs text-muted">完整平台执行日志已统一归口至「采集 → 日志 → 平台任务」。</p>
            )}
          </div>
        )}

        {section === "create" && (
          <Panel className="space-y-5">
            <SectionHeader
              title="登记发布工程"
              description="登记成片、封面和各平台文案，通过校验后可立即填写或排期自动填写。最终提交在各平台专用 Chrome 完成。"
            />
            <form className="space-y-4" onSubmit={register}>
              <label className="block text-sm font-medium text-ink">
                工程目录
                <input
                  className="field font-mono text-xs"
                  aria-label="发布工程目录"
                  required
                  placeholder="/Users/…/项目/交付/v01"
                  value={directory}
                  onChange={(e) => setDirectory(e.target.value)}
                />
              </label>

              <label className="block text-sm font-medium text-ink">
                发布文案 JSON
                <span className="ml-2 text-xs font-normal text-muted">留空则读取工程目录中的 publish.json</span>
                <textarea
                  className="field min-h-44 font-mono text-xs leading-6"
                  aria-label="发布文案 JSON"
                  value={bundle}
                  onChange={(e) => setBundle(e.target.value)}
                  placeholder={
                    '{"version":1,"name":"本期标题","video":"成片.mp4","covers":{},"platforms":{"youtube":{"title":"标题","desc":"简介"}}}'
                  }
                />
              </label>
              <p className="text-xs leading-5 text-muted">
                JSON 会在工作台保存不可覆盖的快照；视频和封面路径相对于工程目录，重新导入不会覆盖已有上传记录。
              </p>

              <div className="surface-row space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <Toggle
                    checked={autoFill}
                    onChange={setAutoFill}
                    label="到时自动填写"
                    hint="需保持本地工作台运行"
                  />
                  <DateTimeField
                    label="开始填写时间（北京时间）"
                    value={fillAt}
                    onChange={setFillAt}
                    disabled={!autoFill}
                    placeholder="选择开始填写时间"
                  />
                </div>
                <p className="text-xs text-muted">
                  各平台正式发布时间由 JSON 中的 <code className="rounded bg-card px-1 py-0.5 text-ink">schedule</code> 决定，请提前预留上传时间。
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <button type="submit" className="btn-primary" disabled={saving || running}>
                  {saving ? "保存中…" : "校验并登记"}
                </button>
                {projects.length > 0 && (
                  <button type="button" className="btn" disabled={saving} onClick={() => setSection("projects")}>
                    返回发布工程
                  </button>
                )}
              </div>
            </form>
          </Panel>
        )}
      </div>
    </Page>
  );
}
