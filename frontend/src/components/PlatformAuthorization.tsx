import { useCallback, useEffect, useState } from "react";
import { useApi } from "../api";
import { ActionRow, Msg, Select, StatusBadge, SubSection } from "./Common";
import { useCachedLoad, useInvalidatePages, usePageVisible } from "./PageCache";
import PlatformConnections, { type ConnectionView } from "./PlatformConnections";

interface AuthState {
  provider: string;
  label: string;
  status: string;
  configured: boolean;
  message: string;
  attempt_message?: string | null;
  account_name?: string | null;
  session_accounts?: string[];
  reuse_accounts?: { id: number; name: string; account_name: string | null }[];
}

const INDEX_PROVIDERS: { provider: string; label: string; hint: string }[] = [
  { provider: "index", label: "抖音指数", hint: "按关键词发现话题、视频和达人指数，并支持博主追踪。" },
];

const connecting = (status?: string) => status === "preparing" || status === "waiting";

/** 采集 → 连接:统一管理抖音指数授权与自有七平台浏览器连接 */
export default function PlatformAuthorization({
  disabled,
  platforms,
  platformBusy,
  platformError,
  onRefreshPlatforms,
}: {
  disabled: boolean;
  platforms?: ConnectionView[];
  platformBusy?: boolean;
  platformError?: string;
  onRefreshPlatforms?: () => void;
}) {
  const api = useApi();
  const visible = usePageVisible();
  const invalidate = useInvalidatePages();
  const [states, setStates] = useState<AuthState[]>([]);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(() => {
    Promise.all(INDEX_PROVIDERS.map((p) => api<AuthState>(`/api/auth/${p.provider}`)))
      .then((all) => setStates(all))
      .catch((value) => setError(String(value)));
  }, [api]);

  useCachedLoad("collection", load);

  const anyRunning = states.some((s) => connecting(s.status));
  useEffect(() => {
    if (!visible || !anyRunning) return;
    const timer = setInterval(() => {
      Promise.all(INDEX_PROVIDERS.map((p) => api<AuthState>(`/api/auth/${p.provider}`)))
        .then((all) => {
          setStates(all);
          if (!all.some((s) => connecting(s.status))) invalidate();
        })
        .catch((value) => setError(String(value)));
    }, 1000);
    return () => clearInterval(timer);
  }, [api, visible, anyRunning, invalidate]);

  const action = async (provider: string, path: string, source?: number) => {
    if (busy) return;
    setBusy(provider);
    setError("");
    try {
      const state = await api<AuthState>(`/api/auth/${provider}/${path}`, {
        method: "POST",
        ...(source === undefined ? {} : { body: JSON.stringify({ source_account_id: source }) }),
      });
      setStates((list) => list.map((s) => (s.provider === provider ? state : s)));
    } catch (value) {
      setError(String(value));
    } finally {
      setBusy("");
    }
  };

  return (
    <div className="space-y-6">
      <SubSection
        title="抖音指数授权"
        description="打开专用登录窗口，扫码并按页面提示完成验证。登录会话保存在本机并绑定当前账号。"
      >
        <div className="space-y-2.5">
          {INDEX_PROVIDERS.map((p) => {
            const state = states.find((s) => s.provider === p.provider);
            const members = state?.session_accounts ?? [];
            const shared = members.length > 1;
            const reuse = state?.reuse_accounts ?? [];
            const identity = state?.account_name
              ? `${state.status === "expired" ? "上次登录" : "登录帐号"}：${state.account_name}`
              : state?.configured && !connecting(state.status) && state.status !== "expired"
                ? "平台帐号未识别"
                : "";
            const statusSummary = [identity, state?.message ?? "正在检查连接状态…"].filter(Boolean).join(" · ");
            const reuseOptions = reuse.map((option) => ({
              value: String(option.id),
              label: option.account_name ? `${option.account_name} · ${option.name}` : option.name,
            }));

            return (
              <ActionRow
                key={p.provider}
                label={
                  <>
                    <span>{p.label}</span>
                    {state && <StatusBadge status={state.status} />}
                  </>
                }
                meta={
                  <>
                    <span className="block">{p.hint}</span>
                    <span className="mt-1 block text-ink/80" aria-label={`${p.label}登录状态`}>
                      {statusSummary}
                    </span>
                    {state?.attempt_message && (
                      <span className="mt-1 block text-warn">{state.attempt_message}</span>
                    )}
                  </>
                }
              >
                {connecting(state?.status) ? (
                  <button
                    type="button"
                    className="btn-sm shrink-0"
                    disabled={busy !== ""}
                    onClick={() => void action(p.provider, "cancel")}
                  >
                    取消登录
                  </button>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      className="btn-primary shrink-0"
                      title={shared ? "重新登录会更新这些帐号共用的会话" : undefined}
                      disabled={disabled || busy !== "" || !state}
                      onClick={() => void action(p.provider, "start")}
                    >
                      {state?.configured ? "重新登录" : "扫码连接"}
                    </button>
                    {p.provider === "index" && (
                      <Select
                        label="复用其他帐号的抖音指数登录"
                        placeholder="复用其他帐号"
                        title={reuse.length ? undefined : "暂无其他可用的抖音指数会话"}
                        value=""
                        disabled={disabled || busy !== "" || !reuse.length}
                        options={reuseOptions}
                        align="right"
                        className="!w-48"
                        onChange={(val) => {
                          if (val) void action(p.provider, "reuse", Number(val));
                        }}
                      />
                    )}
                  </div>
                )}
              </ActionRow>
            );
          })}
        </div>
        {error && <Msg tone="error">{error}</Msg>}
      </SubSection>

      <SubSection
        divided
        title="自有平台连接"
        description="先在专用 Chrome 完成登录，再点击「检查登录」。每个运营账号与每个平台独立保存浏览器资料；手动采集在「采集 → 总览」，定时采集在「采集 → 定时」。"
      >
        <PlatformConnections
          platforms={platforms}
          busy={platformBusy}
          disabled={disabled}
          error={platformError}
          onRefresh={onRefreshPlatforms}
        />
      </SubSection>
    </div>
  );
}
