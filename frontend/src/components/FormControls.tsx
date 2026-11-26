import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

export interface SelectOption {
  value: string;
  label: string;
  dot?: string;
  disabled?: boolean;
}

export function ChevronIcon({ open = false, className = "size-3.5" }: { open?: boolean; className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.75"
      strokeLinecap="round" strokeLinejoin="round"
      className={`${className} shrink-0 text-muted transition-transform duration-150 ${open ? "rotate-180" : ""}`}>
      <path d="M4 6l4 4 4-4" />
    </svg>
  );
}

export function CheckIcon({ className = "size-3.5" }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2"
      strokeLinecap="round" strokeLinejoin="round" className={`${className} shrink-0`}>
      <path d="M3.5 8.5L6.5 11.5L12.5 4.5" />
    </svg>
  );
}

export function ClockIcon({ className = "size-3.5" }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6"
      strokeLinecap="round" strokeLinejoin="round" className={`${className} shrink-0 text-muted`}>
      <circle cx="8" cy="8" r="6" />
      <path d="M8 4.8V8l2.2 1.4" />
    </svg>
  );
}

export function CalendarIcon({ className = "size-3.5" }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6"
      strokeLinecap="round" strokeLinejoin="round" className={`${className} shrink-0 text-muted`}>
      <rect x="2.25" y="3.25" width="11.5" height="10.5" rx="2" />
      <path d="M5.25 1.75v2.5M10.75 1.75v2.5M2.25 6.5h11.5" />
    </svg>
  );
}

export function FolderIcon({ className = "size-4" }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"
      strokeLinecap="round" strokeLinejoin="round" className={`${className} shrink-0 text-muted`}>
      <path d="M2.25 5.5A1.75 1.75 0 0 1 4 3.75h2.4c.4 0 .78.16 1.06.44l.89.89c.28.28.66.44 1.06.44H12a1.75 1.75 0 0 1 1.75 1.75v3.73A1.75 1.75 0 0 1 12 12.75H4a1.75 1.75 0 0 1-1.75-1.75V5.5Z" />
    </svg>
  );
}

export function FileIcon({ className = "size-4" }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"
      strokeLinecap="round" strokeLinejoin="round" className={`${className} shrink-0 text-muted`}>
      <path d="M4.25 1.75h5l3.5 3.5v9a.75.75 0 0 1-.75.75H4a.75.75 0 0 1-.75-.75V2.5a.75.75 0 0 1 .75-.75Z" />
      <path d="M9.25 1.75v3.5h3.5" />
    </svg>
  );
}

export function CloseIcon({ className = "size-3.5" }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.75"
      strokeLinecap="round" className={`${className} shrink-0`}>
      <path d="M4.5 4.5l7 7M11.5 4.5l-7 7" />
    </svg>
  );
}

/** 主题开关(替代原生 checkbox) */
export function Toggle({ checked, onChange, disabled, label, hint }: {
  checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; label: ReactNode; hint?: string;
}) {
  return (
    <label className={`inline-flex items-start gap-2.5 ${disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer"}`}>
      <button type="button" role="switch" aria-checked={checked} disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`relative mt-0.5 h-5 w-9 shrink-0 rounded-full border transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${
          checked ? "border-brand bg-brand" : "border-line bg-canvas"
        }`}>
        <span className={`absolute left-0.5 top-1/2 h-4 w-4 -translate-y-1/2 rounded-full transition-transform duration-150 ${
          checked ? "translate-x-4 bg-white" : "bg-faint"
        }`} />
      </button>
      <span className="text-sm leading-6 text-ink">
        {label}
        {hint && <span className="ml-2 text-xs text-muted">{hint}</span>}
      </span>
    </label>
  );
}

/** 自定义下拉选择(替代原生 select) */
export function Select({
  label,
  value,
  onChange,
  options,
  placeholder = "请选择",
  disabled = false,
  size = "md",
  align = "left",
  title,
  className = "",
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: readonly SelectOption[];
  placeholder?: string;
  disabled?: boolean;
  size?: "sm" | "md";
  align?: "left" | "right";
  title?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listId = useId();
  const current = options.find((opt) => opt.value === value);

  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const pick = (next: SelectOption) => {
    if (next.disabled) return;
    onChange(next.value);
    setOpen(false);
    triggerRef.current?.focus();
  };

  const onTriggerKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const enabled = options.filter((o) => !o.disabled);
      if (!enabled.length) return;
      const idx = enabled.findIndex((o) => o.value === value);
      const step = event.key === "ArrowDown" ? 1 : -1;
      const next = enabled[(idx + step + enabled.length) % enabled.length];
      if (next) onChange(next.value);
    }
  };

  const triggerSizing = size === "sm"
    ? "rounded-xl border border-line bg-card px-3 py-1.5 text-xs gap-2"
    : "field flex items-center justify-between gap-2 text-left";

  return (
    <div ref={rootRef} className={`relative ${size === "sm" ? "inline-block" : "w-full"} ${className}`}>
      <button
        ref={triggerRef}
        type="button"
        role="combobox"
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        title={title}
        disabled={disabled}
        onKeyDown={onTriggerKeyDown}
        onClick={() => setOpen((v) => !v)}
        className={`${triggerSizing} flex items-center justify-between text-left transition-colors duration-150 hover:border-faint/80 focus-visible:border-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/15 disabled:cursor-not-allowed disabled:bg-canvas/70 disabled:opacity-55 ${
          size === "sm" ? "min-w-28" : "w-full"
        }`}
      >
        <span className={`flex min-w-0 items-center gap-2 truncate ${current ? "text-ink" : "text-muted"}`}>
          {current?.dot && <span className="size-2 shrink-0 rounded-full" style={{ background: current.dot }} />}
          <span className="truncate">{current ? current.label : placeholder}</span>
        </span>
        <ChevronIcon open={open} className={size === "sm" ? "size-3" : "size-3.5"} />
      </button>
      {open && (
        <div
          id={listId}
          role="listbox"
          aria-label={label}
          className={`absolute top-full z-50 mt-1.5 max-h-64 min-w-full overflow-auto rounded-xl border border-line bg-card p-1 shadow-[var(--shadow-popover)] ${
            align === "right" ? "right-0" : "left-0"
          }`}
        >
          {options.map((opt) => {
            const selected = opt.value === value;
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={selected}
                disabled={opt.disabled}
                onClick={() => pick(opt)}
                className={`flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left transition-colors duration-150 ${
                  size === "sm" ? "text-xs" : "text-sm"
                } ${
                  selected
                    ? "bg-brand/10 font-medium text-brand"
                    : "text-ink hover:bg-canvas disabled:cursor-not-allowed disabled:opacity-40"
                }`}
              >
                <span className="flex min-w-0 items-center gap-2">
                  {opt.dot && <span className="size-2 shrink-0 rounded-full" style={{ background: opt.dot }} />}
                  <span className="truncate whitespace-nowrap">{opt.label}</span>
                </span>
                {selected && <CheckIcon className="size-3.5 text-brand" />}
              </button>
            );
          })}
          {!options.length && <p className="px-3 py-2 text-xs text-muted">暂无可选项</p>}
        </div>
      )}
    </div>
  );
}

/** 筛选下拉:面板右上角的类型/口径筛选统一形态,选项为 [值, 文案] 或 SelectOption */
export function FilterSelect({ label, value, onChange, options }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: readonly (readonly [string, string] | SelectOption)[];
}) {
  const normalized = useMemo<SelectOption[]>(
    () => options.map((opt) => (Array.isArray(opt) ? { value: opt[0], label: opt[1] } : (opt as SelectOption))),
    [options],
  );
  return <Select label={label} value={value} onChange={onChange} options={normalized} size="sm" align="right" />;
}

const normalizeTime = (raw: string): string | null => {
  const m = /^\s*(\d{1,2})\s*[:：]\s*(\d{1,2})\s*$/.exec(raw);
  if (!m) return null;
  const h = Number(m[1]), min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
};

const QUICK_TIMES = ["08:00", "10:00", "12:00", "18:00", "21:00", "00:00"] as const;

/** 自定义多时间点选择器(北京时间 HH:MM, 替代原生 time input 与逗号文本输入) */
export function TimeSelect({
  name,
  times,
  disabled = false,
  onChange,
  maxTimes = 24,
  minTimes = 1,
}: {
  name: string;
  times: string[];
  disabled?: boolean;
  onChange: (times: string[]) => void;
  maxTimes?: number;
  minTimes?: number;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const parsed = normalizeTime(draft);
  const canAdd = !!parsed && !times.includes(parsed) && times.length < maxTimes;

  const addTime = (value: string) => {
    const normalized = normalizeTime(value);
    if (!normalized || times.includes(normalized) || times.length >= maxTimes) return;
    onChange([...times, normalized].sort());
    setDraft("");
  };

  const summary = times.length === 0 ? "未设置" : times.length <= 2 ? times.join("、") : `${times.length} 个时间`;

  return (
    <div className="relative shrink-0" ref={ref}>
      <button
        type="button"
        className="field flex min-w-36 items-center justify-between gap-2 text-left tabular-nums"
        disabled={disabled}
        aria-label={`${name}运行时间`}
        aria-expanded={open}
        title={times.join("、")}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="flex min-w-0 items-center gap-1.5 truncate">
          <ClockIcon />
          <span className="truncate">{summary}</span>
        </span>
        <ChevronIcon open={open} />
      </button>
      {open && (
        <div className="absolute right-0 z-50 mt-1.5 w-64 rounded-xl border border-line bg-card p-3 shadow-[var(--shadow-popover)]">
          <div className="flex items-center gap-2">
            <input
              type="text"
              inputMode="numeric"
              className="field min-w-0 flex-1 tabular-nums"
              aria-label={`新增${name}运行时间`}
              placeholder="HH:MM，如 09:30"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  addTime(draft);
                }
              }}
            />
            <button type="button" className="btn-sm-primary shrink-0" disabled={!canAdd} onClick={() => addTime(draft)}>
              ＋ 添加
            </button>
          </div>
          <div className="mt-2.5 flex flex-wrap gap-1.5 border-b border-line pb-2.5">
            {QUICK_TIMES.map((preset) => {
              const exists = times.includes(preset);
              return (
                <button
                  key={preset}
                  type="button"
                  disabled={exists || times.length >= maxTimes}
                  onClick={() => addTime(preset)}
                  className={`rounded-lg border px-2 py-0.5 text-xs tabular-nums transition-colors duration-150 ${
                    exists
                      ? "border-brand/30 bg-brand/10 text-brand"
                      : "border-line bg-canvas text-muted hover:border-brand/60 hover:text-brand disabled:opacity-40"
                  }`}
                >
                  {preset}
                </button>
              );
            })}
          </div>
          <div className="mt-2 max-h-40 space-y-1 overflow-auto">
            {times.map((time) => (
              <div key={time} className="flex items-center justify-between rounded-lg bg-canvas/70 px-2.5 py-1.5 text-sm tabular-nums">
                <span>{time}</span>
                <button
                  type="button"
                  aria-label={`移除${name}运行时间${time}`}
                  title={times.length <= minTimes ? `至少保留 ${minTimes} 个运行时间` : undefined}
                  className="rounded-lg p-1 text-muted transition-colors hover:bg-danger/10 hover:text-danger disabled:opacity-35"
                  disabled={times.length <= minTimes}
                  onClick={() => onChange(times.filter((v) => v !== time))}
                >
                  <CloseIcon className="size-3" />
                </button>
              </div>
            ))}
          </div>
          <p className="mt-2 text-[11px] text-muted">北京时间，最多 {maxTimes} 个时点</p>
        </div>
      )}
    </div>
  );
}

const WEEKDAYS = ["一", "二", "三", "四", "五", "六", "日"] as const;
const pad2 = (n: number) => String(n).padStart(2, "0");

function beijingNowParts() {
  const now = new Date(Date.now() + 8 * 3600_000);
  return {
    year: now.getUTCFullYear(),
    month: now.getUTCMonth(),
    day: now.getUTCDate(),
    hour: now.getUTCHours(),
    minute: now.getUTCMinutes(),
  };
}

function parseDateTimeValue(value: string) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!m) return null;
  return { year: Number(m[1]), month: Number(m[2]) - 1, day: Number(m[3]), hour: Number(m[4]), minute: Number(m[5]) };
}

function formatDateTimeValue(y: number, m: number, d: number, h: number, min: number) {
  return `${y}-${pad2(m + 1)}-${pad2(d)}T${pad2(h)}:${pad2(min)}`;
}

/** 自定义北京时间日期时间选择器(替代原生 datetime-local) */
export function DateTimeField({
  label,
  value,
  onChange,
  disabled = false,
  placeholder = "选择北京时间",
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const parsed = parseDateTimeValue(value);
  const today = beijingNowParts();
  const [viewYear, setViewYear] = useState(parsed?.year ?? today.year);
  const [viewMonth, setViewMonth] = useState(parsed?.month ?? today.month);
  const [timeDraft, setTimeDraft] = useState(parsed ? `${pad2(parsed.hour)}:${pad2(parsed.minute)}` : "10:00");
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (parsed) {
      setViewYear(parsed.year);
      setViewMonth(parsed.month);
      setTimeDraft(`${pad2(parsed.hour)}:${pad2(parsed.minute)}`);
    }
  }, [value]);

  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const daysInMonth = new Date(Date.UTC(viewYear, viewMonth + 1, 0)).getUTCDate();
  const firstDow = (new Date(Date.UTC(viewYear, viewMonth, 1)).getUTCDay() + 6) % 7;
  const cells: (number | null)[] = [
    ...Array.from({ length: firstDow }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];

  const shiftMonth = (delta: number) => {
    const next = new Date(Date.UTC(viewYear, viewMonth + delta, 1));
    setViewYear(next.getUTCFullYear());
    setViewMonth(next.getUTCMonth());
  };

  const selectDay = (day: number) => {
    const normalized = normalizeTime(timeDraft) ?? "10:00";
    const [h, min] = normalized.split(":").map(Number);
    onChange(formatDateTimeValue(viewYear, viewMonth, day, h, min));
  };

  const applyTime = (nextRaw: string) => {
    setTimeDraft(nextRaw);
    const normalized = normalizeTime(nextRaw);
    if (!normalized) return;
    const [h, min] = normalized.split(":").map(Number);
    const base = parsed ?? today;
    onChange(formatDateTimeValue(base.year, base.month, base.day, h, min));
  };

  const applyPreset = (kind: "1h" | "tonight" | "tomorrow") => {
    if (kind === "1h") {
      const target = new Date(Date.now() + 9 * 3600_000);
      onChange(formatDateTimeValue(target.getUTCFullYear(), target.getUTCMonth(), target.getUTCDate(), target.getUTCHours(), target.getUTCMinutes()));
      return;
    }
    if (kind === "tonight") {
      onChange(formatDateTimeValue(today.year, today.month, today.day, 20, 0));
      return;
    }
    const tmr = new Date(Date.UTC(today.year, today.month, today.day + 1));
    onChange(formatDateTimeValue(tmr.getUTCFullYear(), tmr.getUTCMonth(), tmr.getUTCDate(), 10, 0));
  };

  return (
    <div ref={rootRef} className="relative w-full sm:w-64">
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          aria-label={label}
          aria-expanded={open}
          disabled={disabled}
          onClick={() => setOpen((v) => !v)}
          className="field flex flex-1 items-center justify-between gap-2 text-left tabular-nums"
        >
          <span className={`flex min-w-0 items-center gap-2 truncate ${value ? "text-ink" : "text-muted"}`}>
            <CalendarIcon />
            <span className="truncate">{value ? value.replace("T", " ") : placeholder}</span>
          </span>
          <ChevronIcon open={open} />
        </button>
        {value && !disabled && (
          <button
            type="button"
            aria-label={`清除${label}`}
            onClick={() => onChange("")}
            className="btn-sm px-2 py-2"
          >
            <CloseIcon className="size-3.5" />
          </button>
        )}
      </div>
      {open && (
        <div className="absolute left-0 z-50 mt-1.5 w-72 rounded-xl border border-line bg-card p-3 shadow-[var(--shadow-popover)]">
          <div className="flex items-center justify-between">
            <button type="button" className="btn-sm px-2 py-1" aria-label="上个月" onClick={() => shiftMonth(-1)}>‹</button>
            <span className="text-sm font-medium tabular-nums">{viewYear}年 {viewMonth + 1}月</span>
            <button type="button" className="btn-sm px-2 py-1" aria-label="下个月" onClick={() => shiftMonth(1)}>›</button>
          </div>
          <div className="mt-2.5 grid grid-cols-7 gap-1 text-center text-[11px] text-muted">
            {WEEKDAYS.map((w) => <span key={w} className="py-1">{w}</span>)}
          </div>
          <div className="grid grid-cols-7 gap-1 text-center text-xs tabular-nums">
            {cells.map((day, idx) => {
              if (!day) return <span key={`e-${idx}`} />;
              const isSelected = parsed?.year === viewYear && parsed?.month === viewMonth && parsed?.day === day;
              const isToday = today.year === viewYear && today.month === viewMonth && today.day === day;
              return (
                <button
                  key={day}
                  type="button"
                  onClick={() => selectDay(day)}
                  className={`rounded-lg py-1.5 transition-colors duration-150 ${
                    isSelected
                      ? "bg-brand font-medium text-white"
                      : isToday
                        ? "border border-brand/50 bg-brand/10 font-medium text-brand hover:bg-brand/15"
                        : "text-ink hover:bg-canvas"
                  }`}
                >
                  {day}
                </button>
              );
            })}
          </div>
          <div className="mt-3 flex items-center gap-2 border-t border-line pt-2.5">
            <ClockIcon />
            <span className="text-xs text-muted">时间</span>
            <input
              type="text"
              inputMode="numeric"
              aria-label={`${label}时分`}
              className="field flex-1 py-1 text-xs tabular-nums"
              placeholder="HH:MM"
              value={timeDraft}
              onChange={(e) => applyTime(e.target.value)}
            />
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <button type="button" className="btn-sm px-2 py-1 text-[11px]" onClick={() => applyPreset("1h")}>1小时后</button>
            <button type="button" className="btn-sm px-2 py-1 text-[11px]" onClick={() => applyPreset("tonight")}>今晚 20:00</button>
            <button type="button" className="btn-sm px-2 py-1 text-[11px]" onClick={() => applyPreset("tomorrow")}>明早 10:00</button>
          </div>
        </div>
      )}
    </div>
  );
}
