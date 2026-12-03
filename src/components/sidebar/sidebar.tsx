// Modified from IFC Georeferencer by Bedrock.engineer (Apache-2.0) for IFC Georeferencer SG, 2026. See NOTICE.
import type { ReactNode } from "react";

const style = { gridArea: "sidebar" };

interface SidebarProps {
  children: ReactNode;
  saveCard: ReactNode;
}

export function Sidebar({ saveCard, children }: SidebarProps) {
  return (
    <aside
      style={style}
      className="flex flex-col overflow-hidden h-full border-r border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60
      "
    >
      <div className="space-y-3 min-h-0 flex-1 overflow-y-auto p-4 overscroll-contain">
        {children}
      </div>

      {saveCard}
    </aside>
  );
}
