import { useState, type FormEvent } from "react";
import { useApi, type Account } from "../api";
import {
  INDEX_SCOPES,
  providerForScope,
  type CollectionProvider,
  type CollectionSchedule as Schedule,
  type ScheduleScope,
} from "../../../lib/collection-schedule";
import { collectionNames, names } from "../labels";
import { ActionRow, Badge, Msg, SubSection, TimeSelect, Toggle } from "./Common";
import { PlatformSchedules, type ConnectionView } from "./PlatformConnections";

export interface Budget {
  provider: string;
  daily_limit: number;
  used: number;
  account_name?: string | null;
}

export default function CollectionSchedule({
  account,
  onSaved,
  budgets,
  credentials,
  platforms,
  platformBusy = false,
  onRefreshPlatforms,
}: {
  account: Account;
  onSaved: (account: Account) => void;
  budgets?: Budget[];
  credentials?: Record<string, boolean>;
  platforms?: ConnectionView[];
  platformBusy?: boolean;
  onRefreshPlatforms?: () => void;
}) {
  const api = useApi();
  const [draft, setDraft] = useState<Partial<Record<ScheduleScope, Schedule>>>({});
  const [limitDrafts, setLimitDrafts] = useState<Partial<Record<CollectionProvider, string>>>({});
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ text: string; failed: boolean } | null>(null);

  const disabled = account.status === "archived" || saving;
  const saved = account.config.schedules;
  const indexScopes: ScheduleScope[] = [...INDEX_SCOPES, ...(saved.index.enabled ? (["index"] as const) : [])];
  const changes = Object.fromEntries(
    indexScopes
      .filter((scope) => draft[scope] && JSON.stringify(draft[scope]) !== JSON.stringify(saved[scope]))
      .map((scope) => [scope, draft[scope]]),
  );
  const dirty = Object.keys(changes).length > 0;

  const change = (scope: ScheduleScope, patch: Partial<Schedule>) => {
    setDraft((current) => ({ ...current, [scope]: { ...(current[scope] ?? saved[scope]), ...patch } }));
    setMessage(null);
  };

  const commitLimit = (provider: CollectionProvider, budget?: Budget) => {
    const value = Number(limitDrafts[provider]);
    setLimitDrafts((current) => {
      const { [provider]: _, ...rest } = current;
      return rest;
    });
    if (
      disabled ||
      !credentials?.[provider] ||
      !budget ||
      !Number.isInteger(value) ||
      value < 1 ||
      value > 10000 ||
      value === budget.daily_limit
    ) {
      return;
    }
    api("/api/collection/limits", { method: "PUT", body: JSON.stringify({ provider, daily_limit: value }) })
      .then(() => setMessage({ text: "每日上限已更新。", failed: false }))
      .catch((error) => setMessage({ text: String(error), failed: true }));
  };

  const dailyLimit = (provider: CollectionProvider) => {
    const budget = credentials?.[provider] ? budgets?.find((b) => b.provider === provider) : undefined;
    return (
      <label className="flex shrink-0 items-center gap-2.5 text-sm">
        <span className="text-xs tabular-nums text-muted">今日已用 {budget?.used ?? "—"}</span>
        <span className="text-muted">每日上限</span>
        <input
          type="number"
          min={1}
          max={10000}
          step={1}
          className="field mt-0 w-20 tabular-nums"
          aria-label={`${names[provider]}每日采集次数上限`}
          disabled={!budget}
          value={limitDrafts[provider] ?? budget?.daily_limit ?? ""}
          onChange={(event) => setLimitDrafts((current) => ({ ...current, [provider]: event.target.value }))}
          onBlur={() => commitLimit(provider, budget)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              event.currentTarget.blur();
            }
          }}
        />
      </label>
    );
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (disabled || !dirty) return;
    setSaving(true);
    setMessage(null);
    try {
      const updated = await api<Account>("/api/collection/config", {
        method: "PUT",
        body: JSON.stringify({ schedules: changes }),
      });
      onSaved(updated);
      setDraft({});
      setMessage({ text: "已保存定时设置。", failed: false });
    } catch (error) {
      setMessage({ text: String(error), failed: true });
    } finally {
      setSaving(false);
    }
  };

  const scheduleRow = (scope: ScheduleScope) => {
    const label = scope === "index" ? "原抖音指数合并" : collectionNames[scope];
    const provider = providerForScope(scope);
    const schedule = draft[scope] ?? saved[scope];
    const connected = !!credentials?.[provider];
    return (
      <ActionRow
        key={scope}
        label={
          <>
            <span>{label}</span>
            {credentials && !connected && <Badge tone="gray">未连接</Badge>}
          </>
        }
      >
        <div className="flex flex-wrap items-center gap-3">
          <Toggle
            label={<><span className="sr-only">{label}</span>定时</>}
            checked={schedule.enabled}
            disabled={disabled || (!connected && !schedule.enabled)}
            onChange={(enabled) => change(scope, { enabled })}
          />
          <TimeSelect
            name={label}
            times={schedule.times}
            disabled={disabled}
            onChange={(times) => change(scope, { times })}
          />
          <label className="flex shrink-0 items-center gap-2 text-sm">
            <span className="text-muted">每轮上限</span>
            <input
              className="field mt-0 w-16 tabular-nums"
              type="number"
              required
              min={1}
              max={10}
              step={1}
              aria-label={`${label}每轮请求上限`}
              value={schedule.request_limit}
              onChange={(event) => change(scope, { request_limit: Number(event.target.value) })}
            />
          </label>
        </div>
      </ActionRow>
    );
  };

  return (
    <div className="space-y-6">
      <form onSubmit={save} className="space-y-3">
        <fieldset disabled={disabled} className="space-y-3">
          <SubSection
            title="抖音指数采集"
            description="运行时间为北京时间；每日上限适用于当前连接的抖音指数帐号。"
          >
            <div className="space-y-2.5">
              <ActionRow label="抖音指数额度">{dailyLimit("index")}</ActionRow>
              {indexScopes.map(scheduleRow)}
            </div>
          </SubSection>
          <div className="flex flex-wrap gap-2 pt-1">
            <button type="submit" className="btn-primary" disabled={!dirty}>
              {saving ? "保存中…" : "保存定时设置"}
            </button>
            <button
              type="button"
              className="btn"
              disabled={!dirty}
              onClick={() => {
                setDraft({});
                setMessage(null);
              }}
            >
              取消修改
            </button>
          </div>
        </fieldset>
        {message && (
          <Msg tone={message.failed ? "error" : "ok"} onDismiss={() => setMessage(null)}>
            {message.text}
          </Msg>
        )}
      </form>

      <SubSection
        divided
        title="自有平台定时"
        description="开启后，工作台运行期间会按设定的北京时间采集已验证平台的粉丝与作品快照（每个平台最多 4 个时点）。"
      >
        <PlatformSchedules
          platforms={platforms}
          disabled={account.status === "archived"}
          busy={platformBusy}
          onRefresh={onRefreshPlatforms ?? (() => {})}
        />
      </SubSection>
    </div>
  );
}
