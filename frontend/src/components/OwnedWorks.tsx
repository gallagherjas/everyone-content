import { useCallback, useState, type FormEvent } from "react";
import { useApi, fmtNum, fmtTime } from "../api";
import { PLATFORMS, PLATFORM_IDS, type Platform } from "../../../lib/platforms";
import { useCachedLoad } from "./PageCache";
import {
  Badge,
  Empty,
  ExternalLinkIcon,
  FilterSelect,
  LoadingSkeleton,
  Msg,
  NUM_TONE,
  Panel,
  PlatformTag,
  SectionHeader,
  Select,
  TableBox,
} from "./Common";
import Pager, { usePaged } from "./Pager";

interface Work {
  id: string;
  provider: Platform;
  title: string;
  url: string;
  publishedAt: string | null;
  collectedAt: string | null;
  views: number | null;
  likes: number | null;
  comments: number | null;
  favorites: number | null;
  shares: number | null;
}

const PLATFORM_OPTIONS = PLATFORM_IDS.map((id) => ({
  value: id,
  label: PLATFORMS[id].name,
  dot: PLATFORMS[id].color,
}));

export default function OwnedWorks() {
  const api = useApi();
  const [rows, setRows] = useState<Work[] | null>(null);
  const [filter, setFilter] = useState("all");
  const [showForm, setShowForm] = useState(false);
  const [provider, setProvider] = useState<Platform>("youtube");
  const [title, setTitle] = useState("");
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    void api<Work[]>("/api/platforms/works")
      .then((value) => {
        setRows(value);
        setError("");
      })
      .catch((e) => setError(String(e)));
  }, [api]);

  useCachedLoad("platforms", load);

  const list = rows ?? [];
  const filtered = list.filter((w) => filter === "all" || w.provider === filter);
  const page = usePaged(filtered);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await api("/api/platforms/works", { method: "POST", body: JSON.stringify({ provider, title, url }) });
      setTitle("");
      setUrl("");
      setShowForm(false);
      setMessage("已登记作品，下次采集平台数据时将更新指标。");
      load();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };

  if (rows === null && !error) return <LoadingSkeleton rows={4} label="正在加载自有作品…" />;

  return (
    <div className="space-y-5">
      <Panel className="space-y-5">
        <SectionHeader
          title="自有作品"
          badge={<Badge tone="gray">{filtered.length} 条</Badge>}
          description="B站、抖音、小红书支持自动发现作品；其他平台可在此登记链接，或在「发布」填写后取回链接。"
          actions={
            <>
              <FilterSelect
                label="筛选作品平台"
                value={filter}
                onChange={setFilter}
                options={[{ value: "all", label: "全部平台" }, ...PLATFORM_OPTIONS]}
              />
              <button
                type="button"
                className={showForm ? "btn-sm" : "btn-sm-primary"}
                onClick={() => {
                  setShowForm((v) => !v);
                  setError("");
                }}
              >
                {showForm ? "收起登记" : "登记作品"}
              </button>
            </>
          }
        />

        {showForm && (
          <form onSubmit={save} className="surface-row space-y-4">
            <div className="grid gap-3.5 sm:grid-cols-2">
              <div className="space-y-1.5">
                <span className="block text-xs font-medium text-muted">所属平台</span>
                <Select
                  label="作品平台"
                  value={provider}
                  onChange={(v) => setProvider(v as Platform)}
                  options={PLATFORM_OPTIONS}
                />
              </div>
              <label className="block text-xs font-medium text-muted">
                作品标题
                <input
                  className="field"
                  aria-label="作品标题"
                  placeholder="输入作品标题"
                  value={title}
                  required
                  maxLength={1000}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </label>
              <label className="block text-xs font-medium text-muted sm:col-span-2">
                作品链接
                <input
                  className="field"
                  aria-label="作品链接"
                  type="url"
                  placeholder="https://…"
                  value={url}
                  required
                  onChange={(e) => setUrl(e.target.value)}
                />
              </label>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button type="submit" className="btn-primary" disabled={busy}>
                {busy ? "保存中…" : "确认登记"}
              </button>
              <button type="button" className="btn" disabled={busy} onClick={() => setShowForm(false)}>
                取消
              </button>
            </div>
          </form>
        )}

        {error && <Msg tone="error" onDismiss={() => setError("")}>{error}</Msg>}
        {message && <Msg onDismiss={() => setMessage("")}>{message}</Msg>}

        {filtered.length > 0 ? (
          <>
            <TableBox>
              <table className="tbl min-w-[820px]">
                <thead>
                  <tr>
                    <th>作品</th>
                    <th className="!text-left">平台</th>
                    <th>播放</th>
                    <th>点赞</th>
                    <th>评论</th>
                    <th>收藏</th>
                    <th>分享</th>
                    <th>最近采集</th>
                  </tr>
                </thead>
                <tbody>
                  {page.slice.map((w) => (
                    <tr key={`${w.provider}:${w.id}`}>
                      <td className="max-w-sm">
                        <a
                          className="link inline-flex max-w-full items-center gap-1.5 font-medium text-ink"
                          href={w.url}
                          target="_blank"
                          rel="noreferrer"
                        >
                          <span className="truncate">{w.title}</span>
                          <ExternalLinkIcon className="size-3 shrink-0 text-muted" />
                        </a>
                        <p className="mt-1 text-xs tabular-nums text-muted">
                          {w.publishedAt ? fmtTime(w.publishedAt) : "发布时间待识别"}
                        </p>
                      </td>
                      <td className="whitespace-nowrap">
                        <PlatformTag provider={w.provider} />
                      </td>
                      <td className={`text-right font-medium tabular-nums ${NUM_TONE.index}`}>{fmtNum(w.views)}</td>
                      <td className={`text-right tabular-nums ${NUM_TONE.feedback}`}>{fmtNum(w.likes)}</td>
                      <td className={`text-right tabular-nums ${NUM_TONE.comment}`}>{fmtNum(w.comments)}</td>
                      <td className={`text-right tabular-nums ${NUM_TONE.audience}`}>{fmtNum(w.favorites)}</td>
                      <td className={`text-right tabular-nums ${NUM_TONE.share}`}>{fmtNum(w.shares)}</td>
                      <td className="whitespace-nowrap text-right text-xs tabular-nums text-muted">
                        {w.collectedAt ? fmtTime(w.collectedAt) : "待采集"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableBox>
            <Pager {...page} />
          </>
        ) : (
          <Empty
            title={filter === "all" ? "暂无自有作品" : "当前筛选平台暂无作品"}
            hint="在「采集 → 总览」采集已连接平台，或先手动登记作品链接。"
            action={
              !showForm ? (
                <button type="button" className="btn-primary" onClick={() => setShowForm(true)}>
                  登记作品链接
                </button>
              ) : undefined
            }
          />
        )}
      </Panel>
    </div>
  );
}
