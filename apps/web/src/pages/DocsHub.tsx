import { NavLink, Outlet } from "react-router-dom";
import { useFeatures, type ProductKey } from "../lib/admin";

const TABS: { to: string; label: string; product: ProductKey }[] = [
  { to: "/docs", label: "Tài liệu và tệp", product: "docs" },
  { to: "/slides", label: "Trình chiếu", product: "slides" },
  { to: "/records", label: "Hồ sơ", product: "records" },
];

/** One entry for documents: the tree, slide decks and office records share this tab bar. */
export function DocsHub() {
  const { data } = useFeatures();
  const tabs = TABS.filter((t) => data?.products[t.product] !== false);
  return (
    <div className="flex h-full flex-col">
      {tabs.length > 1 && (
        <nav className="flex shrink-0 gap-1 border-b border-slate-200 bg-white px-2 py-1.5" aria-label="Khu tài liệu">
          {tabs.map((t) => (
            <NavLink
              key={t.to}
              to={t.to}
              className={({ isActive }) =>
                `touch-target-row inline-flex items-center rounded-full px-3 py-1 text-xs font-medium transition-colors motion-reduce:transition-none md:min-h-0 ${
                  isActive ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100"
                }`
              }
            >
              {t.label}
            </NavLink>
          ))}
        </nav>
      )}
      <div className="min-h-0 flex-1">
        <Outlet />
      </div>
    </div>
  );
}
