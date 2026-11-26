import { useState, type ChangeEvent, type FormEvent, type ReactNode } from "react";
import { useApi } from "../api";
import {
  COVERS,
  FILE_TYPES,
  PUBLISH_LABELS,
  PLATFORMS,
  PLATFORM_IDS,
  publishBundle,
  publishFields,
  textLength,
  type CoverRatio,
  type FileKind,
  type Platform,
  type PublishCopy,
  type PublishField,
} from "../../../lib/platforms";
import { CheckIcon, CloseIcon, DateTimeField, Msg, PlatformTag, SubSection, Toggle } from "./Common";
import { FilePicker } from "./FilePicker";

interface Copy {
  title: string;
  body: string;
  tags: string;
}
interface Draft {
  directory: string;
  video: string;
  covers: Partial<Record<CoverRatio, string>>;
  platforms: Platform[];
  copy: Copy;
  // 只保留各平台改过的字段，其余沿用通用文案
  overrides: Partial<Record<Platform, Partial<Copy>>>;
  editing: Platform[];
  schedule: string;
  autoFill: boolean;
  fillAt: string;
}
const BLANK: Draft = {
  directory: "", video: "", covers: {}, platforms: [], copy: { title: "", body: "", tags: "" }, overrides: {}, editing: [],
  schedule: "", autoFill: false, fillAt: "",
};

const COVER_ITEMS = Object.entries(COVERS) as [CoverRatio, string][];
const splitTags = (text: string) => text.split(/[\s,，、]+/).filter(Boolean);
const toCopy = ({ tags, ...rest }: Copy): PublishCopy => ({ ...rest, tags: splitTags(tags) });
const toOverride = ({ tags, ...rest }: Partial<Copy>): Partial<PublishCopy> => ({ ...rest, ...(tags === undefined ? {} : { tags: splitTags(tags) }) });
const beijing = (value: string) => new Date(`${value}:00+08:00`).toISOString();

/** 通用文案套用到某平台后，超出该平台字数范围的字段 */
function problems(id: Platform, copy: Copy) {
  const fields = publishFields(id);
  return (["title", "body"] as const).flatMap((key) => {
    const field = fields[key];
    if (!field) return [];
    const count = textLength(copy[key]);
    const label = PUBLISH_LABELS[field.key];
    return count < field.min ? [`${PLATFORMS[id].name}${label}至少 ${field.min} 字`]
      : count > field.max ? [`${PLATFORMS[id].name}${label}超过 ${field.max} 字`] : [];
  });
}

const tagHint = (id: Platform) => {
  const tags = publishFields(id).tags;
  return !tags ? "" : [
    tags.max && `最多 ${tags.max} 个`,
    tags.each && `每个不超过 ${tags.each} 字`,
    tags.total && `合计不超过 ${tags.total} 字`,
  ].filter(Boolean).join("，");
};

/** 带字数计数的输入框；field 为空表示不计字数 */
function TextField({ name, label, hint, field, value, onChange, multi, className = "" }: {
  name: string; label: string; hint?: string; field?: PublishField | null; value: string;
  onChange: (value: string) => void; multi?: boolean; className?: string;
}) {
  const count = field ? textLength(value) : 0;
  const invalid = !!field && (count < field.min || count > field.max);
  const props = {
    className: multi ? "field min-h-24 leading-6" : "field",
    "aria-label": name,
    value,
    onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onChange(event.target.value),
  };
  return (
    <label className={`block text-sm font-medium text-ink ${className}`}>
      <span className="flex items-center justify-between gap-3">
        <span>
          {label}
          {hint && <span className="ml-2 text-xs font-normal text-muted">{hint}</span>}
        </span>
        {field && (
          <span className={`text-xs font-normal tabular-nums ${invalid ? "text-danger" : "text-muted"}`}>
            {count}/{field.max}
          </span>
        )}
      </span>
      {multi ? <textarea {...props} /> : <input {...props} />}
    </label>
  );
}

/** 已选文件与选择按钮 */
function Pick({ name, label, meta, value, disabled, title, onPick, onClear }: {
  name: string; label: string; meta?: ReactNode; value: string; disabled?: boolean; title?: string;
  onPick: () => void; onClear: () => void;
}) {
  return (
    <div className="space-y-2">
      <span className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-sm font-medium text-ink">
        <span>{label}</span>
        {meta && <span className="text-xs font-normal text-muted">{meta}</span>}
      </span>
      <div className="flex items-center gap-2">
        <span className="field block flex-1 truncate py-2" aria-label={name} title={value || undefined}>
          <span className={value ? undefined : "text-faint"}>{value || "未选择"}</span>
        </span>
        {value && (
          <button type="button" aria-label={`清除${label}`} className="btn-sm px-2 py-2" onClick={onClear}>
            <CloseIcon />
          </button>
        )}
        <button type="button" className="btn shrink-0" disabled={disabled} title={title} onClick={onPick}>
          选择
        </button>
      </div>
    </div>
  );
}

/** 发布登记表单：选择素材、勾选平台、填写文案，通过校验后立即填写或排期 */
export default function PublishForm({ running, onRegistered, onCancel }: {
  running: boolean;
  onRegistered: (warnings: string[]) => void;
  onCancel?: () => void;
}) {
  const api = useApi();
  const [draft, setDraft] = useState<Draft>(BLANK);
  const [picker, setPicker] = useState<{ kind: FileKind | "directory"; title: string; cover?: CoverRatio } | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const patch = (value: Partial<Draft>) => setDraft((current) => ({ ...current, ...value }));
  const { copy } = draft;
  const setCopy = (value: Partial<Copy>) => patch({ copy: { ...copy, ...value } });

  // 工程目录决定相对路径的起点，更换后重新选择成片和封面
  const chooseDirectory = (directory: string) => patch({ directory, video: "", covers: {} });
  const togglePlatform = (id: Platform) =>
    patch({ platforms: draft.platforms.includes(id) ? draft.platforms.filter((item) => item !== id) : [...draft.platforms, id] });
  const override = (id: Platform, key: keyof Copy, value: string) =>
    patch({ overrides: { ...draft.overrides, [id]: { ...draft.overrides[id], [key]: value } } });

  const picked = (path: string, listed: string) => {
    const current = picker!;
    if (current.kind === "directory") chooseDirectory(path);
    else if (current.kind === "video") {
      if (!draft.directory) chooseDirectory(listed);
      patch({ video: path });
    } else patch({ covers: { ...draft.covers, [current.cover!]: path } });
    setPicker(null);
  };

  const register = async (event: FormEvent) => {
    event.preventDefault();
    const missing = !draft.directory.trim() ? "请选择工程目录。"
      : !draft.video ? "请选择成片视频。" : !draft.platforms.length ? "请至少选择一个发布平台。" : "";
    const issues = draft.platforms.map((id) => problems(id, { ...copy, ...draft.overrides[id] }));
    const messages = [
      missing,
      draft.autoFill && !draft.fillAt ? "开启到时自动填写时，请先选择开始填写时间。" : "",
      ...issues.flat(),
    ].filter(Boolean);
    setError(messages.join("\n"));
    if (messages.length) {
      // 有文案超限的平台直接展开，便于修改
      const invalid = draft.platforms.filter((_, index) => issues[index].length);
      if (invalid.length) patch({ editing: [...new Set([...draft.editing, ...invalid])] });
      return;
    }
    setSaving(true);
    try {
      const result = await api<{ warnings: string[] }>("/api/publishing", {
        method: "POST",
        body: JSON.stringify({
          directory: draft.directory,
          bundle: publishBundle({
            video: draft.video,
            covers: draft.covers,
            platforms: draft.platforms,
            copy: toCopy(copy),
            overrides: Object.fromEntries(Object.entries(draft.overrides).map(([id, value]) => [id, toOverride(value)])),
            schedule: draft.schedule ? beijing(draft.schedule) : null,
          }),
          auto_fill: draft.autoFill,
          fill_at: draft.fillAt ? beijing(draft.fillAt) : null,
        }),
      });
      setDraft(BLANK);
      onRegistered(result.warnings);
    } catch (e) {
      setError(String(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form className="space-y-6" onSubmit={register}>
      <SubSection
        title="素材"
        description="成片和封面须位于工程目录内。同一目录再次登记会更新文案，已有上传记录的工程不能覆盖。"
      >
        <div className="space-y-3.5">
          <div className="flex items-center gap-2.5">
            <input
              className="field font-mono text-xs"
              aria-label="发布工程目录"
              placeholder="/Users/…/项目/交付/v01"
              value={draft.directory}
              onChange={(e) => chooseDirectory(e.target.value)}
            />
            <button type="button" className="btn shrink-0" onClick={() => setPicker({ kind: "directory", title: "选择工程目录" })}>
              浏览目录
            </button>
          </div>
          <div className="grid gap-3.5 sm:grid-cols-2">
            <Pick
              name="成片视频"
              label="成片视频"
              meta={FILE_TYPES.video.map((ext) => ext.toUpperCase()).join("、")}
              value={draft.video}
              onPick={() => setPicker({ kind: "video", title: "选择成片视频" })}
              onClear={() => patch({ video: "" })}
            />
            {COVER_ITEMS.map(([ratio, label]) => (
              <Pick
                key={ratio}
                name={`${label}封面`}
                label={label}
                meta={`用于 ${PLATFORM_IDS.filter((id) => PLATFORMS[id].publish.covers.some((item) => item === ratio)).map((id) => PLATFORMS[id].name).join("、")}`}
                value={draft.covers[ratio] ?? ""}
                disabled={!draft.directory.trim()}
                title={!draft.directory.trim() ? "请先选择工程目录" : undefined}
                onPick={() => setPicker({ kind: "image", title: `选择${label}封面`, cover: ratio })}
                onClear={() => patch({ covers: { ...draft.covers, [ratio]: "" } })}
              />
            ))}
          </div>
        </div>
      </SubSection>

      <SubSection title="发布平台" description="填写前需在「采集 → 连接」登录并启用所选平台。">
        <div className="flex flex-wrap gap-2">
          {PLATFORM_IDS.map((id) => {
            const on = draft.platforms.includes(id);
            return (
              <button
                key={id}
                type="button"
                aria-pressed={on}
                aria-label={`选择${PLATFORMS[id].name}`}
                onClick={() => togglePlatform(id)}
                className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-sm transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${
                  on ? "border-brand/50 bg-brand/10 font-medium text-brand" : "border-line bg-card text-ink hover:border-brand/70 hover:text-brand"
                }`}
              >
                <span className="size-2.5 rounded-full" style={{ background: PLATFORMS[id].color }} />
                {PLATFORMS[id].name}
                {on && <CheckIcon />}
              </button>
            );
          })}
        </div>
      </SubSection>

      <SubSection title="通用文案" description="用于所有已勾选的平台，支持标签或话题的平台一并套用。">
        <div className="grid gap-3.5 sm:grid-cols-2">
          <TextField name="标题" label="标题" value={copy.title} onChange={(title) => setCopy({ title })} />
          <TextField
            name="标签"
            label="标签"
            hint="用空格或逗号分隔"
            value={copy.tags}
            onChange={(tags) => setCopy({ tags })}
          />
          <TextField
            name="简介"
            label="简介"
            multi
            className="sm:col-span-2"
            value={copy.body}
            onChange={(body) => setCopy({ body })}
          />
        </div>
      </SubSection>

      {draft.platforms.length > 0 && (
        <SubSection title="各平台文案" description="默认沿用通用文案；超出平台字数上限或需要不同表达时，可单独填写。">
          <div className="space-y-3">
            {draft.platforms.map((id) => {
              const fields = publishFields(id);
              const own = draft.overrides[id];
              const issues = problems(id, { ...copy, ...own });
              const open = draft.editing.includes(id);
              const toggleEditing = () =>
                patch({ editing: open ? draft.editing.filter((item) => item !== id) : [...draft.editing, id] });
              return (
                <div key={id} className="surface-row space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <PlatformTag provider={id} />
                    <div className="flex gap-2">
                      {open && own && (
                        <button
                          type="button"
                          className="btn-sm"
                          onClick={() => {
                            const overrides = { ...draft.overrides };
                            delete overrides[id];
                            patch({ overrides });
                          }}
                        >
                          恢复通用
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn-sm"
                        aria-label={`${open ? "收起" : "单独填写"}${PLATFORMS[id].name}文案`}
                        onClick={toggleEditing}
                      >
                        {open ? "收起" : "单独填写"}
                      </button>
                    </div>
                  </div>
                  {!open && (
                    <p className={`text-xs leading-5 ${issues.length ? "text-danger" : "text-muted"}`}>
                      {issues.length ? issues.join("；") : own ? "已单独调整" : "沿用通用文案"}
                    </p>
                  )}
                  {open && (
                    <div className="grid gap-3.5 sm:grid-cols-2">
                      {fields.title && (
                        <TextField
                          name={`${PLATFORMS[id].name}${PUBLISH_LABELS[fields.title.key]}`}
                          label={PUBLISH_LABELS[fields.title.key]}
                          field={fields.title}
                          value={own?.title ?? copy.title}
                          onChange={(value) => override(id, "title", value)}
                        />
                      )}
                      {fields.tags && (
                        <TextField
                          name={`${PLATFORMS[id].name}${PUBLISH_LABELS[fields.tags.key]}`}
                          label={PUBLISH_LABELS[fields.tags.key]}
                          hint={tagHint(id)}
                          value={own?.tags ?? copy.tags}
                          onChange={(value) => override(id, "tags", value)}
                        />
                      )}
                      <TextField
                        name={`${PLATFORMS[id].name}${PUBLISH_LABELS[fields.body.key]}`}
                        label={PUBLISH_LABELS[fields.body.key]}
                        field={fields.body}
                        multi
                        className="sm:col-span-2"
                        value={own?.body ?? copy.body}
                        onChange={(value) => override(id, "body", value)}
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </SubSection>
      )}

      <SubSection title="发布时间">
        <div className="surface-row space-y-3">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-sm font-medium text-ink">定时发布</span>
            <DateTimeField
              label="定时发布时间（北京时间）"
              value={draft.schedule}
              onChange={(schedule) => patch({ schedule })}
              placeholder="不填则立即发布"
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Toggle
              checked={draft.autoFill}
              onChange={(autoFill) => patch({ autoFill })}
              label="到时自动填写"
              hint="需保持本地工作台运行"
            />
            <DateTimeField
              label="开始填写时间（北京时间）"
              value={draft.fillAt}
              onChange={(fillAt) => patch({ fillAt })}
              disabled={!draft.autoFill}
              placeholder="选择开始填写时间"
            />
          </div>
          <p className="text-xs text-muted">定时发布请提前预留上传时间；自动填写的时间须早于定时发布时间。</p>
        </div>
      </SubSection>

      {error && (
        <Msg tone="error" onDismiss={() => setError("")}>
          <span className="whitespace-pre-wrap">{error}</span>
        </Msg>
      )}

      <div className="flex flex-wrap items-center gap-2.5">
        <button type="submit" className="btn-primary" disabled={saving || running}>
          {saving ? "保存中…" : "校验并登记"}
        </button>
        {onCancel && (
          <button type="button" className="btn" disabled={saving} onClick={onCancel}>
            返回发布工程
          </button>
        )}
      </div>

      {picker && (
        <FilePicker
          title={picker.title}
          kind={picker.kind}
          root={draft.directory.trim() || undefined}
          onPick={picked}
          onClose={() => setPicker(null)}
        />
      )}
    </form>
  );
}
