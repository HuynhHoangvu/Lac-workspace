import { IconApps } from "../components/Icons";

export function PlaceholderPage({ title, phase }: { title: string; phase: number }) {
  return (
    <div className="flex h-full items-center justify-center overflow-y-auto p-6 safe-bottom-nav">
      <div className="reveal min-w-0 max-w-md text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-black text-white">
          <IconApps className="h-6 w-6" />
        </div>
        <h2 className="mt-4 text-lg font-semibold break-words">{title}</h2>
        <p className="mt-1 text-sm text-gray-500">
          {phase > 0 ? `Đang phát triển trong giai đoạn Phase ${phase}.` : "Chưa có nội dung."}
        </p>
      </div>
    </div>
  );
}
