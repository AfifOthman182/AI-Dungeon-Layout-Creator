import React, { useState } from 'react';
import { ArchetypeType, LayoutDocument } from '../types/layout';
import { Plus, Trash2, Link2 } from 'lucide-react';

interface AreaSwitcherBarProps {
  blueprints: LayoutDocument[];
  activeBlueprintId: string;
  onSelectBlueprint: (id: string) => void;
  onAddBlueprint: (kind: ArchetypeType | 'blank') => void;
  onDeleteBlueprint: (id: string) => void;
}

export const AreaSwitcherBar: React.FC<AreaSwitcherBarProps> = ({
  blueprints,
  activeBlueprintId,
  onSelectBlueprint,
  onAddBlueprint,
  onDeleteBlueprint,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);

  const active = blueprints.find((b) => b.id === activeBlueprintId);
  const totalPortals = blueprints.reduce((sum, bp) => sum + (bp.portals?.length ?? 0), 0);

  return (
    <div className="px-4 py-2 bg-[#F8FAFC] border-b border-slate-200 flex items-center justify-between gap-4">
      <div className="flex items-center gap-1.5 overflow-x-auto min-w-0">
        <span className="text-xs font-medium text-slate-500 mr-1 whitespace-nowrap shrink-0">
          Areas
        </span>
        {blueprints.map((bp) => {
          const isActive = bp.id === activeBlueprintId;
          const exitCount = bp.portals?.length ?? 0;
          return (
            <div
              key={bp.id}
              className={`group flex items-center rounded-md border transition-colors shrink-0 ${
                isActive
                  ? 'bg-white border-slate-300 text-slate-900 shadow-2xs'
                  : 'bg-transparent border-transparent text-slate-600 hover:bg-white/70 hover:text-slate-900'
              }`}
            >
              <button
                type="button"
                onClick={() => onSelectBlueprint(bp.id)}
                className="flex items-center gap-1.5 px-2.5 py-1 text-xs whitespace-nowrap"
              >
                <span className="font-mono font-semibold text-blue-700">{bp.code}</span>
                <span className="font-medium max-w-[160px] truncate">{bp.title}</span>
                <span className="text-[11px] font-mono tabular-nums text-slate-400">
                  · {bp.zones.length}z{exitCount > 0 ? ` · ${exitCount}p` : ''}
                </span>
              </button>
              {blueprints.length > 1 && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteBlueprint(bp.id);
                  }}
                  title={`Delete ${bp.code} (${bp.title})`}
                  className="pr-2 pl-0.5 py-1 text-slate-400 hover:text-red-600 opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              )}
            </div>
          );
        })}

        {/* Add Area Dropdown */}
        <div className="relative shrink-0">
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            className="flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 hover:text-slate-900 hover:bg-white border border-dashed border-slate-300 rounded-md transition-colors whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Area</span>
          </button>

          {menuOpen && (
            <>
              <div
                className="fixed inset-0 z-30"
                onClick={() => setMenuOpen(false)}
              />
              <div className="absolute left-0 top-full mt-1.5 w-48 bg-white border border-slate-200 rounded-lg shadow-md py-1 z-40">
                {(
                  [
                    ['dungeon', 'New Dungeon Area'],
                    ['house', 'New House Interior'],
                    ['world', 'New World Map'],
                    ['blank', 'Blank 640×360 Canvas'],
                  ] as const
                ).map(([kind, label]) => (
                  <button
                    key={kind}
                    type="button"
                    onClick={() => {
                      onAddBlueprint(kind);
                      setMenuOpen(false);
                    }}
                    className="w-full px-3 py-2 text-left text-xs text-slate-700 hover:bg-slate-50 hover:text-slate-900 transition-colors"
                  >
                    {label}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Right: Quiet multi-area load-screen link summary */}
      <div className="hidden md:flex items-center gap-2 text-xs text-slate-500 font-mono tabular-nums whitespace-nowrap shrink-0">
        <Link2 className="w-3.5 h-3.5 text-slate-400" />
        <span>{blueprints.length} areas</span>
        <span aria-hidden="true">·</span>
        <span>{totalPortals} load-screen portals</span>
        {active && (
          <>
            <span aria-hidden="true">·</span>
            <span>
              spawn ({active.spawn.x},{active.spawn.y})
            </span>
          </>
        )}
      </div>
    </div>
  );
};
