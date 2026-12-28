import { formatFileSize, useFile } from "../lib/files";
import { IconFileText } from "./Icons";

/** A file attached to a message or a record: a picture, or a link that opens the file. */
export function Attachment({ id }: { id: string }) {
  const { data: f, isError } = useFile(id);
  if (isError) return <p className="mt-1 text-[11px] opacity-60">Tệp không còn hoặc bạn không có quyền xem.</p>;
  if (!f) return <div className="skeleton mt-1 h-10 w-40 rounded-lg" />;
  if (f.content_type.startsWith("image/") && f.download_url)
    return (
      <a href={f.download_url} target="_blank" rel="noreferrer" className="mt-1 block">
        <img src={f.download_url} alt={f.filename} loading="lazy" className="max-h-60 max-w-full rounded-lg object-contain" />
      </a>
    );
  return (
    <a href={f.download_url} target="_blank" rel="noreferrer" className="mt-1 flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-400/40 px-3 py-2">
      <IconFileText className="h-4 w-4 shrink-0" />
      <span className="min-w-0">
        <span className="block truncate font-medium">{f.filename}</span>
        <span className="block text-[10px] opacity-60">{formatFileSize(f.size_bytes)}</span>
      </span>
    </a>
  );
}
