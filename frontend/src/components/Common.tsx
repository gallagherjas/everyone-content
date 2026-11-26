import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { PLATFORMS, PLATFORM_STATES, type Platform } from "../../../lib/platforms";
import { ChevronIcon, CloseIcon } from "./FormControls";

export {
  CalendarIcon,
  CheckIcon,
  ChevronIcon,
  ClockIcon,
  CloseIcon,
  DateTimeField,
  FileIcon,
  FilterSelect,
  FolderIcon,
  Select,
  TimeSelect,
  Toggle,
  type SelectOption,
} from "./FormControls";

export function ExternalLinkIcon({ className = "size-3.5" }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6"
      strokeLinecap="round" strokeLinejoin="round" className={`${className} shrink-0`}>
      <path d="M6.5 3.5H4a1.5 1.5 0 0 0-1.5 1.5v7A1.5 1.5 0 0 0 4 13.5h7a1.5 1.5 0 0 0 1.5-1.5V9.5M9.5 2.5h4v4M13.25 2.75L7.5 8.5" />
    </svg>
  );
}

/** 面板容器(全站统一圆角卡片) */
export function Panel({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <section className={`panel ${className}`}>{children}</section>;
}

/** 面板主标题区:标题、可选计数/状态、说明与右侧操作位 */
export function SectionHeader({
  title,
  description,
  badge,
  actions,
  level = "h2",
}: {
  title: ReactNode;
  description?: ReactNode;
  badge?: ReactNode;
  actions?: ReactNode;
  level?: "h2" | "h3";
}) {
  const Heading = level;
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2.5">
          <Heading className={level === "h2" ? "text-xl font-semibold tracking-[-0.015em] text-ink" : "text-base font-semibold tracking-[-0.01em] text-ink"}>
            {title}
          </Heading>
          {badge}
        </div>
        {description && <p className="mt-1.5 max-w-[70ch] text-sm leading-6 text-muted">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/** 面板内子区块:用分隔线和统一间距划分职责,不嵌套白底卡片 */
export function SubSection({
  title,
  description,
  actions,
  divided = false,
  children,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  divided?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={`space-y-3 ${divided ? "border-t border-line pt-5" : ""}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h3 className="text-base font-semibold tracking-[-0.01em] text-ink">{title}</h3>
          {description && <p className="mt-1 text-xs leading-5 text-muted">{description}</p>}
        </div>
        {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {children}
    </div>
  );
}

/** 面板内统一操作行(替代各处手写的圆角灰底行) */
export function ActionRow({
  label,
  meta,
  children,
  className = "",
}: {
  label: ReactNode;
  meta?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <div className={`surface-row flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5 ${className}`}>
      <div className="min-w-28 flex-1">
        <div className="flex flex-wrap items-center gap-2 text-sm font-medium text-ink">{label}</div>
        {meta && <div className="mt-1 text-xs leading-5 text-muted">{meta}</div>}
      </div>
      {children}
    </div>
  );
}

/** 平台色彩标识(色点 + 平台名,跨监控/作品/采集/发布共用) */
export function PlatformTag({ provider, className = "" }: { provider: Platform; className?: string }) {
  const info = PLATFORMS[provider];
  return (
    <span className={`inline-flex items-center gap-2 font-medium text-ink ${className}`}>
      <span className="size-2.5 shrink-0 rounded-full" style={{ background: info.color }} />
      <span>{info.name}</span>
    </span>
  );
}

/** 空状态占位(各列表页共用,支持附带引导动作) */
export function Empty({ title, hint, action }: { title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed border-line bg-canvas/60 px-6 py-12 text-center">
      <div className="text-base font-semibold text-ink">{title}</div>
      {hint && <p className="mx-auto mt-1.5 max-w-md text-sm leading-6 text-muted">{hint}</p>}
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}

/** 加载骨架占位(替代裸 loading 文案) */
export function LoadingSkeleton({ rows = 3, label = "正在加载…" }: { rows?: number; label?: string }) {
  return (
    <div className="panel space-y-3" role="status" aria-label={label}>
      <span className="sr-only">{label}</span>
      <div className="h-5 w-40 animate-pulse rounded-lg bg-ink/[0.06]" />
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="h-12 w-full animate-pulse rounded-xl bg-ink/[0.04]" />
      ))}
    </div>
  );
}

/** 表格容器(各表格页共用) */
export function TableBox({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`overflow-x-auto rounded-2xl border border-line/90 bg-card ${className}`}>{children}</div>;
}

/** 全局徽标:无边框浅底胶囊(视频榜/速览/状态共用) */
const BADGE_TONES = {
  brand: "bg-brand/10 text-brand",
  blue: "bg-blue/10 text-blue",
  up: "bg-up/10 text-up",
  rose: "bg-rose/10 text-rose",
  violet: "bg-violet/10 text-violet",
  warn: "bg-warn/10 text-warn",
  danger: "bg-danger/10 text-danger",
  gray: "bg-ink/[0.06] text-muted",
};
export type BadgeTone = keyof typeof BADGE_TONES;

/** 跨页面统一状态语义色 */
const STATUS_TONES: Record<string, BadgeTone> = {
  verified: "up",
  ok: "up",
  done: "up",
  published: "up",
  collected: "up",
  ready: "up",
  planned: "blue",
  due: "blue",
  scheduled: "blue",
  configured: "blue",
  running: "warn",
  waiting: "warn",
  preparing: "warn",
  awaiting_user: "warn",
  partial: "warn",
  deferred: "warn",
  paused: "warn",
  interrupted: "warn",
  expired: "danger",
  failed: "danger",
  disabled: "danger",
  missing: "gray",
  cached: "gray",
  skipped: "gray",
  archived: "gray",
};

export function StatusBadge({ status, label }: { status: string; label?: string }) {
  const fallbackLabels: Record<string, string> = { done: "完成", partial: "部分完成" };
  const text = label ?? PLATFORM_STATES[status] ?? fallbackLabels[status] ?? status;
  return <Badge tone={STATUS_TONES[status] ?? "gray"}>{text}</Badge>;
}

/** 视频官方标记的唯一口径：指数榜与博主作品共用同一份标签色与文案 */
export const VIDEO_BADGES: Record<string, { label: string; tone: BadgeTone }> = {
  lowFansHot: { label: "低粉爆款", tone: "blue" },
  highFansRise: { label: "高涨粉", tone: "up" },
  highLikeRate: { label: "高点赞率", tone: "rose" },
  highPlayOver: { label: "高完播率", tone: "violet" },
};

/** 指标数值分色口径,跨卡片一致:指数=墨,粉丝/关注=蓝,赞=玫红,评=琥珀,转=绿;标签保持灰色 */
export const NUM_TONE = { index: "text-ink", audience: "text-blue", feedback: "text-rose", comment: "text-yellow", share: "text-up" };

export function Badge({ tone = "gray", children }: { tone?: BadgeTone; children: ReactNode }) {
  return <span className={`inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium leading-4 ${BADGE_TONES[tone]}`}>{children}</span>;
}

/** 悬浮提示:默认在上方显示带小角的面板,上方空间不足时翻到下方 */
export function HoverTip({ text, children }: { text: string; children: ReactNode }) {
  const hostRef = useRef<HTMLDivElement>(null), tipRef = useRef<HTMLDivElement>(null);
  const [show, setShow] = useState(false), [below, setBelow] = useState(false);
  const enter = () => {
    const host = hostRef.current, tip = tipRef.current;
    if (host && tip) setBelow(host.getBoundingClientRect().top < tip.offsetHeight + 12);
    setShow(true);
  };
  return (
    <div className="relative" ref={hostRef} onMouseEnter={enter} onMouseLeave={() => setShow(false)}>
      {children}
      <div ref={tipRef} className={`pointer-events-none absolute left-0 z-50 w-max max-w-2xl rounded-xl border border-line bg-card p-3 text-xs leading-6 break-words whitespace-normal text-ink shadow-[var(--shadow-popover)] transition-opacity duration-150 ${show ? "opacity-100" : "opacity-0"} ${below ? "top-full mt-2" : "bottom-full mb-2"}`}>
        {text}
        <span className={`absolute left-4 h-0 w-0 border-8 border-transparent ${below ? "-top-4 border-b-line" : "-bottom-4 border-t-line"}`} />
        <span className={`absolute left-[17px] h-0 w-0 border-[7px] border-transparent ${below ? "-top-[13px] border-b-card" : "-bottom-[13px] border-t-card"}`} />
      </div>
    </div>
  );
}

/** 行内提示:操作结果(ok)或错误(error),替代各页自绘的消息文案 */
export function Msg({ tone = "ok", children, onDismiss }: { tone?: "ok" | "error"; children: ReactNode; onDismiss?: () => void }) {
  return (
    <div role={tone === "error" ? "alert" : "status"}
      className={`flex items-start justify-between gap-3 rounded-xl border px-4 py-2.5 text-sm leading-6 ${
        tone === "ok"
          ? "border-brand/20 bg-brand/[0.08] text-brand-deep"
          : "border-danger/25 bg-danger/[0.08] text-danger"
      }`}>
      <div className="min-w-0 flex-1">{children}</div>
      {onDismiss && (
        <button type="button" aria-label="关闭提示" onClick={onDismiss}
          className="mt-0.5 rounded-lg p-0.5 opacity-70 transition-opacity hover:opacity-100">
          <CloseIcon className="size-3.5" />
        </button>
      )}
    </div>
  );
}

/** 胶囊页签(顶部导航分段容器内):选中白底浮起,未选中弱化;dot 为真时右上角红点 */
export function PillTab({ active, onClick, dot, children }: {
  active: boolean; onClick: () => void; dot?: boolean | number; children: ReactNode;
}) {
  return (
    <button type="button" onClick={onClick}
      className={`relative shrink-0 rounded-full px-4 py-1.5 text-sm transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${
        active ? "bg-card font-medium text-ink shadow-sm" : "text-muted hover:text-ink"
      }`}>
      {children}
      {dot === true && <span className="absolute -right-1 -top-1 h-2 w-2 rounded-full bg-danger" />}
      {typeof dot === "number" && dot > 0 && (
        <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-danger px-1 text-[10px] font-medium leading-none text-white">
          {dot > 99 ? "99+" : dot}
        </span>
      )}
    </button>
  );
}

/** 分段切换器(用于时间窗口、日志分类等二至四项切换) */
export function SegmentedControl<T extends string>({
  value,
  onChange,
  options,
  ariaLabel,
}: {
  value: T;
  onChange: (value: T) => void;
  options: readonly { value: T; label: ReactNode }[];
  ariaLabel?: string;
}) {
  return (
    <div role="tablist" aria-label={ariaLabel} className="inline-flex items-center gap-0.5 rounded-full bg-ink/[0.06] p-1">
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(opt.value)}
            className={`rounded-full px-3 py-1 text-xs transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand ${
              active ? "bg-card font-medium text-ink shadow-sm" : "text-muted hover:text-ink"
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

/** 自定义折叠区块(替代原生 details/summary,统一绘制箭头与键盘交互) */
export function Disclosure({
  label,
  trailing,
  defaultOpen = false,
  open: controlledOpen,
  onOpenChange,
  variant = "inline",
  children,
}: {
  label: ReactNode;
  trailing?: ReactNode;
  defaultOpen?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  variant?: "inline" | "row" | "panel";
  children: ReactNode;
}) {
  const [internalOpen, setInternalOpen] = useState(defaultOpen);
  const isOpen = controlledOpen ?? internalOpen;
  const contentId = useId();
  const toggle = () => {
    const next = !isOpen;
    if (controlledOpen === undefined) setInternalOpen(next);
    onOpenChange?.(next);
  };

  if (variant === "panel") {
    return (
      <section className="panel">
        <button
          type="button"
          aria-expanded={isOpen}
          aria-controls={contentId}
          onClick={toggle}
          className="flex w-full items-center justify-between gap-3 text-left focus-visible:rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        >
          <span className="flex min-w-0 items-center gap-2 text-base font-semibold text-ink">{label}</span>
          <span className="flex shrink-0 items-center gap-2.5 text-xs text-muted">
            {trailing}
            <ChevronIcon open={isOpen} />
          </span>
        </button>
        {isOpen && <div id={contentId} className="mt-4 border-t border-line pt-4">{children}</div>}
      </section>
    );
  }

  if (variant === "row") {
    return (
      <div className="surface-row">
        <button
          type="button"
          aria-expanded={isOpen}
          aria-controls={contentId}
          onClick={toggle}
          className="flex w-full items-center justify-between gap-3 text-left focus-visible:rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        >
          <span className="flex min-w-0 flex-1 flex-wrap items-center gap-2 text-sm text-ink">{label}</span>
          <span className="flex shrink-0 items-center gap-2.5">
            {trailing}
            <ChevronIcon open={isOpen} />
          </span>
        </button>
        {isOpen && <div id={contentId} className="mt-3 border-t border-line/80 pt-3">{children}</div>}
      </div>
    );
  }

  return (
    <div className="border-t border-line/80 pt-2.5">
      <button
        type="button"
        aria-expanded={isOpen}
        aria-controls={contentId}
        onClick={toggle}
        className="flex w-full items-center justify-between gap-2 text-left text-xs font-medium text-muted transition-colors duration-150 hover:text-ink focus-visible:rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
      >
        <span className="flex items-center gap-1.5">
          <ChevronIcon open={isOpen} className="size-3" />
          <span>{label}</span>
        </span>
        {trailing}
      </button>
      {isOpen && <div id={contentId} className="mt-3">{children}</div>}
    </div>
  );
}

/** 平台后台任务进行中状态条(带进度条与停止按钮,供连接/采集/发布页共用) */
export function ActiveJobBar({
  progress,
  label = "平台任务执行中",
  onStop,
  stopping = false,
}: {
  progress: number | null;
  label?: string;
  onStop: () => void;
  stopping?: boolean;
}) {
  const pct = Math.min(100, Math.max(0, progress ?? 0));
  return (
    <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-brand/30 bg-brand/[0.06] px-4 py-3">
      <div className="min-w-44 flex-1">
        <div className="flex items-center justify-between gap-2 text-xs font-medium text-brand-deep">
          <span>{label}</span>
          <span className="tabular-nums">{pct}%</span>
        </div>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-brand/15">
          <div className="h-full rounded-full bg-brand transition-all duration-300" style={{ width: `${Math.max(4, pct)}%` }} />
        </div>
      </div>
      <button type="button" className="btn-sm shrink-0" disabled={stopping} onClick={onStop}>
        {stopping ? "正在停止…" : "停止任务"}
      </button>
    </div>
  );
}

/** 文字链接按钮(展开/收起类交互) */
export function LinkBtn({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick}
      className="text-sm text-brand underline decoration-brand/40 underline-offset-4 transition-colors duration-150 hover:text-brand-deep hover:decoration-brand-deep focus-visible:rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand">
      {children}
    </button>
  );
}

/** 两步确认按钮:首击进入确认态,再击执行,3 秒未确认或失焦自动复原。替代原生 confirm() */
export function ConfirmBtn({ label, confirmLabel = "确认？", onConfirm, size = "sm", disabled }: {
  label: string; confirmLabel?: string; onConfirm: () => void; size?: "sm" | "md"; disabled?: boolean;
}) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 3000);
    return () => clearTimeout(t);
  }, [armed]);
  const shape = size === "md"
    ? "rounded-xl border px-4 py-2 text-sm font-medium transition-colors duration-150"
    : "rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors duration-150";
  return (
    <button type="button" disabled={disabled} onBlur={() => setArmed(false)}
      onClick={() => { if (armed) { setArmed(false); onConfirm(); } else setArmed(true); }}
      className={`${shape} focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:cursor-not-allowed disabled:opacity-40 ${
        armed
          ? "border-danger/60 bg-danger/10 text-danger"
          : "border-line bg-card text-muted hover:border-brand/70 hover:text-brand"
      }`}>
      {armed ? confirmLabel : label}
    </button>
  );
}
