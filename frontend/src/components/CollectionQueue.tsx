import type { CollectionTaskStatus } from "../../../collector/core/status";
import { fmtTime } from "../api";
import { names, operations, reason } from "../labels";
import { ActionRow, Empty, Panel, SectionHeader, StatusBadge } from "./Common";
import Pager, { usePaged } from "./Pager";

const statusLabel: Record<CollectionTaskStatus["status"], string> = {
  due: "待执行",
  collected: "本日已采",
  waiting: "未到时间",
  running: "执行中",
  paused: "已暂停",
  disabled: "已停用",
  archived: "已归档",
};

export default function CollectionQueue({
  tasks,
  counts,
  bloggerNames,
}: {
  tasks?: CollectionTaskStatus[];
  counts?: { total: number; due: number };
  bloggerNames: Map<string, string>;
}) {
  const page = usePaged(tasks ?? []);
  return (
    <Panel className="space-y-4">
      <SectionHeader
        title="采集队列"
        description="每轮结果见「采集 → 日志」。时间按北京时间显示。"
        actions={
          counts && (
            <p className="text-sm tabular-nums text-muted">
              共 {counts.total} 项 · 待执行 {counts.due} 项
            </p>
          )
        }
      />
      {!page.total && (
        <Empty
          title={!tasks ? "正在读取队列…" : "当前帐号暂无排队任务"}
          hint="添加采集关键词或追踪博主后，会自动生成对应采集任务。"
        />
      )}
      {!!page.slice.length && (
        <div className="space-y-2.5">
          {page.slice.map((task) => {
            const windowMatch = task.operation === "videos" ? /^(.*)#(7|30)$/.exec(task.target) : null;
            const target = windowMatch
              ? `${windowMatch[1]} · 近${windowMatch[2]}天`
              : task.operation.startsWith("author_")
                ? bloggerNames.get(task.target) ?? task.target
                : task.target;
            const detail = reason(task.status === "paused" ? task.source_error : task.error);
            return (
              <ActionRow
                key={task.key}
                label={
                  <>
                    <span className="text-xs font-normal text-muted">{names[task.provider] ?? task.provider}</span>
                    <span>{operations[task.operation] ?? task.operation}</span>
                    {target && target !== task.operation && (
                      <span className="break-words font-normal text-muted">· {target}</span>
                    )}
                  </>
                }
                meta={detail || undefined}
              >
                <div className="flex shrink-0 items-center gap-3">
                  <span className="text-xs tabular-nums text-muted">
                    {task.last_success_at == null ? "暂无成功记录" : `上次成功 ${fmtTime(task.last_success_at)}`}
                  </span>
                  <StatusBadge status={task.status} label={statusLabel[task.status]} />
                </div>
              </ActionRow>
            );
          })}
        </div>
      )}
      <Pager {...page} />
    </Panel>
  );
}
