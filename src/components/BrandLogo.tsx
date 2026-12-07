"use client";

export function BrandLogo({
  collapsed = false,
  size = "md",
}: {
  collapsed?: boolean;
  size?: "sm" | "md" | "lg";
}) {
  const iconSize = size === "lg" ? 44 : size === "sm" ? 28 : 36;

  return (
    <div className="flex items-center gap-2.5 select-none">
      <div
        className="relative flex shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-red-600 to-red-800 shadow-[0_0_20px_rgba(220,38,38,0.45)] border border-red-500/40"
        style={{ width: iconSize, height: iconSize }}
      >
        <svg
          viewBox="0 0 36 36"
          className="h-6 w-6 text-white"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <path
            d="M8 26V10L18 22V10"
            stroke="currentColor"
            strokeWidth="2.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M24 13L27.5 10V26"
            stroke="#fecaca"
            strokeWidth="2.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </div>
      {!collapsed && (
        <div className="flex flex-col leading-tight">
          <span className="text-sm font-extrabold tracking-wide text-[var(--text-primary)]">
            NO1 <span className="text-red-500">TECH CLUB</span>
          </span>
          <span className="text-[10px] font-medium text-[var(--text-secondary)]">
            سیستم جامع مدیریت مجموعه
          </span>
        </div>
      )}
    </div>
  );
}
