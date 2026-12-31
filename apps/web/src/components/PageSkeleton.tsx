// What the content area shows while a page's code is loading. It appears only after a short delay
// (see .page-skeleton), so a fast load never flashes it.
const Bar = ({ className = "" }: { className?: string }) => <div className={`skeleton rounded-lg ${className}`} />;

const times = (n: number) => Array.from({ length: n }, (_, i) => i);

function kindOf(path: string): "list" | "board" | "calendar" | "cards" {
  if (/^\/(messenger|docs|email|minutes|copilot)/.test(path)) return "list";
  if (/^\/(meegle|base|crm$)/.test(path)) return "board";
  if (/^\/(calendar|rooms)/.test(path)) return "calendar";
  return "cards";
}

export function PageSkeleton({ path }: { path: string }) {
  const kind = kindOf(path);
  return (
    <div role="status" aria-label="Đang tải trang" className="page-skeleton flex h-full flex-col gap-4 overflow-hidden p-4 md:p-6">
      {kind !== "list" && (
        <div className="flex items-center justify-between gap-4">
          <Bar className="h-7 w-40" />
          <Bar className="h-9 w-24" />
        </div>
      )}
      {kind === "list" && (
        <div className="flex min-h-0 flex-1 gap-6">
          <div className="w-full shrink-0 space-y-4 md:w-72">
            <Bar className="h-9 w-full" />
            {times(8).map((i) => (
              <div key={i} className="flex items-center gap-3">
                <div className="skeleton skeleton-avatar h-9 w-9 shrink-0" />
                <div className="flex-1 space-y-2">
                  <Bar className="h-3 w-1/2" />
                  <Bar className="h-3 w-4/5" />
                </div>
              </div>
            ))}
          </div>
          <div className="hidden flex-1 space-y-4 md:block">
            <Bar className="h-8 w-1/2" />
            {times(7).map((i) => <Bar key={i} className={`h-4 ${i % 3 === 2 ? "w-2/3" : "w-full"}`} />)}
          </div>
        </div>
      )}
      {kind === "board" && (
        <div className="grid flex-1 grid-cols-1 gap-4 md:grid-cols-4">
          {times(4).map((c) => (
            <div key={c} className={`space-y-3 ${c ? "hidden md:block" : ""}`}>
              <Bar className="h-5 w-24" />
              {times(4 - (c % 3)).map((i) => <Bar key={i} className="h-24 w-full" />)}
            </div>
          ))}
        </div>
      )}
      {kind === "calendar" && (
        <div className="grid flex-1 grid-cols-7 gap-1.5">
          {times(35).map((i) => <Bar key={i} className="min-h-12" />)}
        </div>
      )}
      {kind === "cards" && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {times(6).map((i) => <Bar key={i} className="h-32" />)}
        </div>
      )}
    </div>
  );
}
