import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useApi, fmtTime } from "../api";
import { FILE_TYPES, type FileKind } from "../../../lib/platforms";
import { CloseIcon, FileIcon, FolderIcon } from "./Common";

interface Listing {
  path: string;
  parent: string | null;
  directories: { name: string; path: string }[];
  files: { name: string; path: string; size: number; mtime: number }[];
}

// 记住上次浏览的位置，再次打开时从那里开始
let lastPath: string | null = null;

const fmtSize = (size: number) =>
  size < 1024 ** 2 ? `${Math.max(1, Math.round(size / 1024))} KB`
    : size < 1024 ** 3 ? `${(size / 1024 ** 2).toFixed(1)} MB`
      : `${(size / 1024 ** 3).toFixed(2)} GB`;

const ROW = "flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm text-ink transition-colors duration-150 hover:bg-canvas focus-visible:bg-canvas focus-visible:outline-none";

/** 本机目录浏览器：directory 模式选择文件夹，video / image 模式只列出对应类型的文件。限定在 root 内浏览，返回的文件路径相对 root。 */
export function FilePicker({ title, kind, root, onPick, onClose }: {
  title: string;
  kind: FileKind | "directory";
  root?: string;
  onPick: (path: string, directory: string) => void;
  onClose: () => void;
}) {
  const api = useApi();
  const [data, setData] = useState<Listing | null>(null);
  const [error, setError] = useState("");
  const request = useRef(0);
  const dialogRef = useRef<HTMLDivElement>(null);

  const open = useCallback((path: string) => {
    const current = ++request.current;
    setData(null);
    setError("");
    api<Listing>(`/api/files?${new URLSearchParams({ path, kind, ...(root ? { root } : {}) })}`)
      .then((value) => {
        if (current !== request.current) return;
        setData(value);
        lastPath = value.path;
      })
      .catch((e: Error) => {
        if (current === request.current) setError(e.message);
      });
  }, [api, kind, root]);

  // 打开时读取起始目录，关闭后把焦点还给触发按钮
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    open(root ?? lastPath ?? "");
    dialogRef.current?.focus();
    return () => previous?.focus();
  }, [open, root]);

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        className="panel flex max-h-[80vh] w-full max-w-xl flex-col gap-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
      >
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-ink">{title}</h2>
          <button type="button" aria-label="关闭目录浏览器" className="btn-sm px-2 py-1.5" onClick={onClose}>
            <CloseIcon />
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            className="btn-sm shrink-0"
            disabled={!data?.parent}
            onClick={() => data?.parent && open(data.parent)}
          >
            上级
          </button>
          <span
            className="min-w-0 flex-1 truncate rounded-xl bg-canvas/70 px-3 py-1.5 font-mono text-xs text-muted"
            title={data?.path}
          >
            {data?.path}
          </span>
        </div>

        <div className="min-h-40 flex-1 overflow-auto rounded-xl border border-line/80">
          {error ? (
            <p className="p-4 text-sm text-danger">{error}</p>
          ) : !data ? (
            <p className="p-4 text-sm text-muted">正在读取…</p>
          ) : (
            <>
              {!data.directories.length && !data.files.length && (
                <p className="p-4 text-sm text-muted">
                  {kind === "directory" ? "没有子目录" : `没有 ${FILE_TYPES[kind].map((ext) => ext.toUpperCase()).join("、")} 文件`}
                </p>
              )}
              {data.directories.map((item) => (
                <button key={item.path} type="button" className={ROW} onClick={() => open(item.path)}>
                  <FolderIcon />
                  <span className="truncate">{item.name}</span>
                </button>
              ))}
              {data.files.map((file) => (
                <button key={file.path} type="button" className={ROW} onClick={() => onPick(file.path, data.path)}>
                  <FileIcon />
                  <span className="min-w-0 flex-1 truncate">{file.name}</span>
                  <span className="shrink-0 text-xs tabular-nums text-muted">{fmtSize(file.size)}</span>
                  <span className="hidden shrink-0 text-xs tabular-nums text-muted sm:inline">
                    {fmtTime(file.mtime).slice(0, 16)}
                  </span>
                </button>
              ))}
            </>
          )}
        </div>

        <div className="flex justify-end gap-2.5">
          <button type="button" className="btn" onClick={onClose}>
            取消
          </button>
          {kind === "directory" && (
            <button type="button" className="btn-primary" disabled={!data} onClick={() => data && onPick(data.path, data.path)}>
              选择此目录
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
