import { useCallback, useState, type ReactNode } from "react";
import { useApi, fmtNum } from "../api";
import {
  Badge,
  LoadingSkeleton,
  Msg,
  Panel,
  PlatformTag,
  SectionHeader,
  SegmentedControl,
  StatusBadge,
  TableBox,
  type BadgeTone,
} from "../components/Common";
import { useCachedLoad, KeepAlive } from "../components/PageCache";
import { Sparkline } from "../components/Sparkline";
import { COLLECTION_DAY_MS, collectionDay } from "../../../lib/time";
import { PLATFORMS, PLATFORM_IDS, type Platform } from "../../../lib/platforms";
import { Page } from "../components/Layout";
import OwnedWorks from "../components/OwnedWorks";

type Provider = Platform;
const META = Object.fromEntries(
  PLATFORM_IDS.map((id) => [id, { label: PLATFORMS[id].name, color: PLATFORMS[id].color }]),
) as Record<Provider, { label: string; color: string }>;
const NET_TREND_DAYS = 30;

interface Point { at: string; fans: number | null; likes: number | null; views: number | null }
interface PlatformData {
  configured: boolean;
  paused: boolean;
  status: string;
  latest: { at: string; fans: number | null; likes: number | null; works: number | null; views: number | null } | null;
  deltaToday: number | null;
  delta7d: number | null;
  series: Point[];
}
interface MonitorData {
  platforms: Record<Provider, PlatformData>;
  total: { fans: number; deltaToday: number | null; delta7d: number | null; platforms: number };
}

const Delta = ({ value }: { value: number | null }) =>
  value == null ? (
    <span className="text-xs text-faint">待下次快照</span>
  ) : (
    <Badge tone={value >= 0 ? "up" : "danger"}>
      {value >= 0 ? "+" : ""}
      {fmtNum(value)}
    </Badge>
  );

const platformBadge = (p: PlatformData): { status: string; label: string } => {
  if (p.status === "expired") return { status: "expired", label: "需重新连接" };
  if (p.paused) return { status: "paused", label: "采集暂停" };
  if (p.status === "verified") return { status: "verified", label: "已验证" };
  return p.configured ? { status: "configured", label: "待实采验证" } : { status: "missing", label: "未连接" };
};

/** 速览文案里的动态数值与平台名:墨色中量字重,与次要模板文字区分 */
const Em = ({ children }: { children: ReactNode }) => <span className="font-medium text-ink">{children}</span>;
const signed = (v: number | null) =>
  v == null ? (
    <span className="text-faint">—</span>
  ) : (
    <span className={v >= 0 ? "text-up" : "text-danger"}>
      {v >= 0 ? "+" : ""}
      {fmtNum(v)}
    </span>
  );
const signedText = (v: number | null | undefined) => (v == null ? "—" : `${v >= 0 ? "+" : ""}${fmtNum(v)}`);

/** 刻度取整:向上取到最近的美观倍数,让上限紧贴最高柱。 */
function niceMax(v: number): number {
  const pow = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (v <= m * pow) return m * pow;
  return 10 * pow;
}

/** 每日净增堆叠柱状图:含 y 轴刻度/网格线、x 轴日期、悬停高亮与浮动明细,点击可固定。 */
function NetAddChart({
  rows,
  dates,
  labels,
}: {
  rows: { key: string; color: string; values: (number | null)[] }[];
  dates: string[];
  labels: Record<string, string>;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const [pinned, setPinned] = useState<number | null>(null);
  const H = 112;
  const totals = dates.flatMap((_, d) => [
    rows.reduce((n, r) => n + Math.max(0, r.values[d] ?? 0), 0),
    rows.reduce((n, r) => n + Math.max(0, -(r.values[d] ?? 0)), 0),
  ]);
  const max = niceMax(Math.max(1, ...totals));
  const active = pinned ?? hover;
  const show =
    active != null
      ? {
          idx: active,
          at: dates[active],
          segs: rows
            .map((r) => ({ key: r.key, color: r.color, label: labels[r.key], v: r.values[active] }))
            .filter((s) => s.v != null),
        }
      : null;
  const ticks =
    dates.length > 6
      ? Array.from({ length: 6 }, (_, n) => Math.round((n * (dates.length - 1)) / 5))
      : dates.map((_, n) => n);

  return (
    <div className="relative pt-3" onMouseLeave={() => setHover(null)}>
      <div className="relative" style={{ height: H }}>
        <div className="absolute inset-x-0 bottom-0 flex items-end gap-[3px] border-b border-line" style={{ height: H }}>
          {dates.map((at, d) => {
            let positive = 0,
              negative = 0;
            const segs = rows
              .map((r) => ({ ...r, v: r.values[d] ?? 0 }))
              .filter((s) => s.v !== 0)
              .map((s) => {
                const start = s.v > 0 ? positive : negative;
                if (s.v > 0) positive += s.v;
                else negative -= s.v;
                return {
                  ...s,
                  top: s.v > 0 ? 50 - ((start + s.v) / max) * 50 : 50 + (start / max) * 50,
                  height: (Math.abs(s.v) / max) * 50,
                };
              });
            const isActive = active === d;
            return (
              <div
                key={at}
                data-date={at}
                className={`relative min-w-0 flex-1 cursor-pointer self-stretch transition-opacity ${
                  active != null && !isActive ? "opacity-45" : ""
                }`}
                onMouseEnter={() => setHover(d)}
                onClick={() => setPinned(pinned === d ? null : d)}
              >
                {segs.map((s) => (
                  <div
                    key={s.key}
                    className="absolute w-full rounded-[3px]"
                    style={{ top: `${s.top}%`, height: `${s.height}%`, background: s.color }}
                  />
                ))}
              </div>
            );
          })}
        </div>
        {[1, 0.5, 0].map((f) => (
          <div key={f} className="pointer-events-none absolute inset-x-0" style={{ bottom: `${f * 100}%` }}>
            <span className="absolute -top-2 left-0 rounded bg-card/85 px-1 text-[10px] leading-none tabular-nums text-faint">
              {fmtNum(max * (2 * f - 1))}
            </span>
            <div className="h-px w-full bg-line/70" />
          </div>
        ))}
      </div>
      <div className="mt-2 flex justify-between pl-2.5 text-[10px] leading-none tabular-nums text-faint">
        {ticks.map((d) => (
          <span key={d}>{dates[d].slice(5)}</span>
        ))}
      </div>
      {show && (
        <div
          className="pointer-events-none absolute z-10 w-max max-w-64 rounded-xl border border-line bg-card p-3 text-xs shadow-[var(--shadow-popover)]"
          style={{
            left: `${((show.idx + 0.5) / dates.length) * 100}%`,
            bottom: `${H + 40}px`,
            transform:
              show.idx <= 1 ? "translateX(0)" : show.idx >= dates.length - 2 ? "translateX(-100%)" : "translateX(-50%)",
          }}
        >
          <p className="font-medium tabular-nums text-ink">{show.at}</p>
          {show.segs.length ? (
            show.segs.map((s) => (
              <p key={s.key} className="mt-1 flex items-center gap-1.5 text-muted">
                <span className="inline-block size-2 rounded-sm" style={{ background: s.color }} />
                {s.label} <span className="tabular-nums text-ink">{signedText(s.v)}</span>
              </p>
            ))
          ) : (
            <p className="mt-1 text-muted">暂无当日净增数据</p>
          )}
        </div>
      )}
    </div>
  );
}

/** 数据监控:各创作后台账号级快照;总量看柱状图,对比看表格,结论看速览。 */
function Overview({ onOpenConnect }: { onOpenConnect?: () => void }) {
  const api = useApi();
  const [data, setData] = useState<MonitorData | null>(null);
  const [error, setError] = useState("");
  const [win, setWin] = useState<"1" | "7" | "30">("7");
  const load = useCallback(() => api<MonitorData>("/api/monitor").then(setData).catch((e) => setError(String(e))), [api]);
  useCachedLoad("monitor", load);

  if (error) return <Msg tone="error">{error}</Msg>;
  if (!data) return <LoadingSkeleton rows={5} label="正在加载监控数据…" />;

  const winDays = Number(win) as 1 | 7 | 30;
  const platforms = PLATFORM_IDS.map((key) => ({
    key,
    ...(data.platforms[key] ?? {
      configured: false,
      paused: false,
      status: "missing",
      latest: null,
      deltaToday: null,
      delta7d: null,
      series: [],
    }),
  }));
  const now = Date.now();
  const todayStr = collectionDay(now);
  const days = Array.from({ length: NET_TREND_DAYS + 1 }, (_, i) =>
    collectionDay(now - (NET_TREND_DAYS - i) * COLLECTION_DAY_MS),
  );
  const netDates = days.slice(1);
  const netRows = platforms.map((p) => {
    const fansByDay = new Map(p.series.map((s) => [s.at, s.fans]));
    const values = netDates.map((at, i) => {
      const cur = fansByDay.get(at),
        prev = fansByDay.get(days[i]);
      return cur == null || prev == null ? null : cur - prev;
    });
    return { key: p.key, color: META[p.key].color, values };
  });
  const rows = platforms.map((p) => ({ ...p, fans: p.latest?.fans ?? null }));

  let peak: { at: string; total: number; key: string } | null = null;
  for (let d = 0; d < netDates.length; d++) {
    const at = netDates[d];
    const observed = netRows.filter((r) => platforms.some((p) => p.key === r.key && p.configured && !p.paused));
    if (!observed.length || observed.some((r) => r.values[d] == null)) continue;
    let total = 0,
      key = "",
      best = 0;
    for (const r of observed) {
      const v = r.values[d] ?? 0;
      total += v;
      if (v > best) {
        best = v;
        key = r.key;
      }
    }
    if (total > (peak?.total ?? 0)) peak = { at, total, key };
  }

  const winDelta = (p: PlatformData, key: "fans" | "likes" | "views"): number | null => {
    const cur = p.series.find((s) => s.at === todayStr)?.[key];
    const base = p.series.find((s) => s.at === collectionDay(now - winDays * COLLECTION_DAY_MS))?.[key];
    return cur == null || base == null ? null : cur - base;
  };
  const active = rows.filter((r) => r.configured && !r.paused);
  const totalWinFans =
    active.length && active.every((r) => winDelta(r, "fans") != null)
      ? active.reduce((n, r) => n + winDelta(r, "fans")!, 0)
      : 0;

  const netTotals = netDates.map((at, d) => {
    const values = netRows.map((r) => r.values[d]).filter((v) => v != null);
    const expected = platforms.filter((p) => p.configured && !p.paused).length;
    return { at, hasData: expected > 0 && values.length === expected, total: values.reduce((sum, v) => sum + v, 0) };
  });
  const recentWeeks = netTotals.slice(-14);
  const down = netTotals.filter((x) => x.hasData && x.total < 0);
  const worstDown = down.length ? down.reduce((a, b) => (b.total < a.total ? b : a)) : null;
  const eff = platforms
    .filter((p) => p.latest?.likes != null && p.latest.views != null && (p.latest.works ?? 0) > 0)
    .map((p) => ({
      key: p.key,
      perLike: p.latest!.likes! / p.latest!.works!,
      perView: p.latest!.views! / p.latest!.works!,
    }));
  const likeBest = eff.length ? eff.slice().sort((a, b) => b.perLike - a.perLike)[0] : null;
  const viewBest = eff.length ? eff.slice().sort((a, b) => b.perView - a.perView)[0] : null;

  const insightRows: { tag: string; tone: BadgeTone; text: ReactNode }[] = [
    recentWeeks.every((day) => day.hasData)
      ? (() => {
          const cur = recentWeeks.slice(7).reduce((n, x) => n + x.total, 0);
          const prev = recentWeeks.slice(0, 7).reduce((n, x) => n + x.total, 0);
          const up = cur >= prev;
          const pct = prev !== 0 ? ((Math.abs(cur - prev) / Math.abs(prev)) * 100).toFixed(1) : null;
          return {
            tag: "环比",
            tone: (up ? "brand" : "danger") as BadgeTone,
            text: (
              <>
                全平台近7天净增 <Em>{signedText(cur)}</Em>，上个7天 <Em>{signedText(prev)}</Em>
                {pct ? (
                  <>
                    ，环比<Em>{up ? "加速" : "放缓"} {pct}%</Em>
                  </>
                ) : null}
                。
              </>
            ),
          };
        })()
      : { tag: "环比", tone: "gray", text: "近 14 天净增数据齐备后提供环比结论。" },
    likeBest && viewBest
      ? {
          tag: "回报",
          tone: "violet",
          text:
            likeBest.key === viewBest.key ? (
              <>
                内容回报<Em>{META[likeBest.key].label}最好</Em>：篇均获赞{" "}
                <Em>{fmtNum(Math.round(likeBest.perLike))}</Em>、篇均播放{" "}
                <Em>{fmtNum(Math.round(viewBest.perView))}</Em>。
              </>
            ) : (
              <>
                篇均获赞<Em>{META[likeBest.key].label}领先</Em>（
                <Em>{fmtNum(Math.round(likeBest.perLike))}</Em>/篇）；篇均播放
                <Em>{META[viewBest.key].label}领先</Em>（
                <Em>{fmtNum(Math.round(viewBest.perView))}</Em>/篇）。
              </>
            ),
        }
      : { tag: "回报", tone: "violet", text: "暂无内容数据。" },
    worstDown
      ? {
          tag: "回落",
          tone: "warn",
          text: (
            <>
              近30天有 <Em>{down.length}</Em> 天粉丝净回落，最深的一天是{" "}
              <Em>
                {worstDown.at.slice(5)}（{fmtNum(worstDown.total)}）
              </Em>
              。
            </>
          ),
        }
      : {
          tag: "回落",
          tone: "warn",
          text: netTotals.some((day) => day.hasData) ? "近30天无粉丝净回落。" : "暂无净增数据。",
        },
    peak && peak.total > 0
      ? (() => {
          const day = netRows.find((r) => r.key === peak!.key);
          return {
            tag: "峰值",
            tone: "blue" as BadgeTone,
            text: (
              <>
                单日净增峰值 <Em>+{fmtNum(peak!.total)}</Em>（
                <Em>
                  {META[(day?.key ?? "douyin") as Provider].label} · {peak!.at.slice(5)}
                </Em>
                ）。
              </>
            ),
          };
        })()
      : { tag: "峰值", tone: "blue", text: "暂无数据。" },
  ];

  return (
    <div className="space-y-5">
      <div className="grid gap-5 lg:grid-cols-2">
        <Panel className="flex min-h-[316px] flex-col justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-medium text-muted">
                全平台粉丝{data.total.platforms ? ` · ${data.total.platforms} 个平台有数据` : ""}
              </p>
              <div className="flex items-center gap-2 text-xs text-muted">
                <span>今日</span>
                <Delta value={data.total.deltaToday} />
                <span>近7天</span>
                <Delta value={data.total.delta7d} />
              </div>
            </div>
            <p className="mt-2 text-4xl font-semibold tracking-[-0.02em] tabular-nums text-ink">
              {data.total.platforms ? fmtNum(data.total.fans) : "—"}
            </p>
            <p className="mt-1.5 text-xs text-muted">各平台最近一次采集的汇总；缺少当天快照时不计算今日增量。</p>
          </div>
          <div>
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
              <span>每日净增 · 近{NET_TREND_DAYS}天</span>
              <span className="flex flex-wrap gap-2.5">
                {platforms
                  .filter((p) => p.latest)
                  .map((p) => (
                    <span key={p.key} className="inline-flex items-center gap-1.5">
                      <span className="size-2 rounded-sm" style={{ background: META[p.key].color }} />
                      {META[p.key].label}
                    </span>
                  ))}
              </span>
            </div>
            <NetAddChart
              rows={netRows}
              dates={netDates}
              labels={Object.fromEntries(platforms.map((p) => [p.key, META[p.key].label]))}
            />
          </div>
        </Panel>

        <Panel className="flex min-h-[316px] flex-col">
          <SectionHeader title="数据速览" level="h2" />
          <div className="mt-4 flex min-h-0 flex-1 flex-col justify-between gap-2.5">
            {insightRows.map((line) => (
              <div key={line.tag} className="surface-row flex items-center gap-3 py-2.5">
                <Badge tone={line.tone}>{line.tag}</Badge>
                <span className="text-sm leading-5 text-muted">{line.text}</span>
              </div>
            ))}
          </div>
        </Panel>
      </div>

      <Panel className="space-y-4">
        <SectionHeader
          title="平台对比"
          actions={
            <SegmentedControl
              ariaLabel="对比时间窗口"
              value={win}
              onChange={setWin}
              options={[
                { value: "1", label: "今日" },
                { value: "7", label: "近7天" },
                { value: "30", label: "近30天" },
              ]}
            />
          }
        />
        <TableBox>
          <table className="tbl min-w-[820px]">
            <thead>
              <tr>
                <th>平台</th>
                <th className="!text-left">状态</th>
                <th>粉丝</th>
                <th>涨粉</th>
                <th>涨粉率</th>
                <th>涨粉占比</th>
                <th>播放</th>
                <th>点赞</th>
                <th className="!text-center">近30天趋势</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const fansDelta = winDelta(r, "fans");
                const share = fansDelta != null && totalWinFans > 0 ? (fansDelta / totalWinFans) * 100 : null;
                const badge = platformBadge(r);
                const stale = r.latest && r.latest.at !== todayStr;
                return (
                  <tr key={r.key}>
                    <td className="whitespace-nowrap">
                      <PlatformTag provider={r.key} />
                    </td>
                    <td className="whitespace-nowrap">
                      <div className="flex items-center gap-2">
                        <StatusBadge status={badge.status} label={badge.label} />
                        {r.latest && (
                          <span className={`text-[11px] tabular-nums ${stale ? "text-warn" : "text-muted"}`}>
                            {r.latest.at.slice(5)}
                            {stale ? " 旧数据" : ""}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="text-right font-medium tabular-nums text-ink">{fmtNum(r.fans)}</td>
                    <td className="text-right tabular-nums">{signed(fansDelta)}</td>
                    <td className="text-right tabular-nums">
                      {fansDelta == null || r.fans == null || r.fans - fansDelta <= 0 ? (
                        <span className="text-faint">—</span>
                      ) : (
                        <span className={fansDelta >= 0 ? "text-up" : "text-danger"}>
                          {fansDelta >= 0 ? "+" : ""}
                          {((fansDelta / (r.fans - fansDelta)) * 100).toFixed(1)}%
                        </span>
                      )}
                    </td>
                    <td className="text-right tabular-nums">
                      {share == null ? (
                        <span className="text-faint">—</span>
                      ) : share < 0 ? (
                        <span className="text-danger">{share.toFixed(1)}%</span>
                      ) : (
                        <span className="text-ink">{share.toFixed(1)}%</span>
                      )}
                    </td>
                    <td className="text-right tabular-nums">{signed(winDelta(r, "views"))}</td>
                    <td className="text-right tabular-nums">{signed(winDelta(r, "likes"))}</td>
                    <td className="w-32">
                      <Sparkline
                        values={r.series.slice(-30).map((s) => s.fans)}
                        color={META[r.key].color}
                        height={28}
                        className="w-full"
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableBox>
        {data.total.platforms === 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
            <span>平台登录、采集与定时设置已统一归口到「采集」板块。</span>
            {onOpenConnect && (
              <button type="button" className="btn-sm" onClick={onOpenConnect}>
                前往连接平台
              </button>
            )}
          </div>
        )}
      </Panel>
    </div>
  );
}

export default function MonitorPage({ onOpenConnect }: { onOpenConnect?: () => void }) {
  const [section, setSection] = useState("overview");
  return (
    <Page
      head="数据"
      active={section}
      onPick={setSection}
      items={[
        { key: "overview", label: "账号总览" },
        { key: "works", label: "自有作品" },
      ]}
    >
      <KeepAlive active={section === "overview"}>
        <Overview onOpenConnect={onOpenConnect} />
      </KeepAlive>
      <KeepAlive active={section === "works"}>
        <OwnedWorks />
      </KeepAlive>
    </Page>
  );
}
