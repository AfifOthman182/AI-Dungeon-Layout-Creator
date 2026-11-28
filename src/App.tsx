import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArchetypeType,
  AreaPortal,
  LayoutDocument,
  PlayerSpawn,
  ProjectWorkspace,
  WorkspaceTab,
  ZoneShape,
} from './types/layout';
import {
  createBlankBlueprint,
  createStarterProject,
  generateProceduralLayout,
} from './engine/generator';
import {
  analyzeLayoutGeometry,
  moveZoneBy,
  nextBlueprintCode,
  nextZoneId,
} from './engine/geometry';
import { AreaSwitcherBar } from './components/AreaSwitcherBar';
import { BlueprintCanvas } from './components/BlueprintCanvas';
import { ZoneInspector } from './components/ZoneInspector';
import { DocumentView } from './components/DocumentView';
import { FeatureMapView } from './components/FeatureMapView';
import { AiPatchView } from './components/AiPatchView';
import { ExportModal } from './components/ExportModal';

const STORAGE_KEY = 'gridline_workspace_v2';

function loadInitialWorkspace(): ProjectWorkspace {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved) as ProjectWorkspace;
      if (
        parsed &&
        Array.isArray(parsed.blueprints) &&
        parsed.blueprints.length > 0
      ) {
        // Ensure every saved blueprint has required spawn & portals fields
        const normalized = parsed.blueprints.map((bp, idx) => ({
          ...bp,
          code: bp.code || `M${idx + 1}`,
          spawn: bp.spawn || { x: 80, y: 180, dir: 'E' as const },
          portals: Array.isArray(bp.portals) ? bp.portals : [],
        }));
        const activeId = normalized.some((b) => b.id === parsed.activeBlueprintId)
          ? parsed.activeBlueprintId
          : normalized[0].id;
        return { activeBlueprintId: activeId, blueprints: normalized };
      }
    }
  } catch {
    // Ignore storage read issues
  }
  return createStarterProject();
}

export default function App() {
  const [workspace, setWorkspace] = useState<ProjectWorkspace>(loadInitialWorkspace);
  const [history, setHistory] = useState<ProjectWorkspace[]>([]);
  const [future, setFuture] = useState<ProjectWorkspace[]>([]);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('blueprint');
  const [selectedZoneId, setSelectedZoneId] = useState<string | null>(null);
  const [canvasSurface, setCanvasSurface] = useState<'paper' | 'slate'>('paper');
  const [exportOpen, setExportOpen] = useState(false);

  // Persist workspace locally
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(workspace));
    } catch {
      // Ignore quota errors
    }
  }, [workspace]);

  const doc = useMemo(
    () =>
      workspace.blueprints.find((b) => b.id === workspace.activeBlueprintId) ??
      workspace.blueprints[0],
    [workspace]
  );

  const analysis = useMemo(() => analyzeLayoutGeometry(doc.zones), [doc.zones]);

  const commitWorkspace = useCallback((updater: (prev: ProjectWorkspace) => ProjectWorkspace) => {
    setWorkspace((prev) => {
      setHistory((h) => [...h.slice(-29), prev]);
      setFuture([]);
      return updater(prev);
    });
  }, []);

  const updateActiveDoc = useCallback(
    (updater: (current: LayoutDocument) => LayoutDocument, commitHistory = true) => {
      const apply = (prev: ProjectWorkspace): ProjectWorkspace => ({
        ...prev,
        blueprints: prev.blueprints.map((bp) =>
          bp.id === prev.activeBlueprintId
            ? { ...updater(bp), updatedAt: new Date().toISOString() }
            : bp
        ),
      });
      if (commitHistory) {
        commitWorkspace(apply);
      } else {
        setWorkspace(apply);
      }
    },
    [commitWorkspace]
  );

  const handleUndo = useCallback(() => {
    setHistory((h) => {
      if (h.length === 0) return h;
      const previous = h[h.length - 1];
      setWorkspace((current) => {
        setFuture((f) => [current, ...f.slice(0, 29)]);
        return previous;
      });
      return h.slice(0, -1);
    });
  }, []);

  const handleRedo = useCallback(() => {
    setFuture((f) => {
      if (f.length === 0) return f;
      const next = f[0];
      setWorkspace((current) => {
        setHistory((h) => [...h.slice(-29), current]);
        return next;
      });
      return f.slice(1);
    });
  }, []);

  const handleSelectBlueprint = useCallback((id: string) => {
    setWorkspace((prev) => ({ ...prev, activeBlueprintId: id }));
    setSelectedZoneId(null);
  }, []);

  const handleAddBlueprint = useCallback(
    (kind: ArchetypeType | 'blank') => {
      commitWorkspace((prev) => {
        const code = nextBlueprintCode(prev.blueprints);
        const nextBp =
          kind === 'blank'
            ? createBlankBlueprint(code, `Area ${code}`)
            : generateProceduralLayout(
                kind,
                Math.floor(Math.random() * 8000) + 1000,
                8,
                code
              );
        return {
          activeBlueprintId: nextBp.id,
          blueprints: [...prev.blueprints, nextBp],
        };
      });
      setSelectedZoneId(null);
    },
    [commitWorkspace]
  );

  const handleDeleteBlueprint = useCallback(
    (id: string) => {
      commitWorkspace((prev) => {
        if (prev.blueprints.length <= 1) return prev;
        const remaining = prev.blueprints
          .filter((b) => b.id !== id)
          .map((bp) => ({
            ...bp,
            portals: (bp.portals ?? []).filter((p) => p.targetBlueprintId !== id),
          }));
        const nextActive =
          prev.activeBlueprintId === id ? remaining[0].id : prev.activeBlueprintId;
        return { activeBlueprintId: nextActive, blueprints: remaining };
      });
      setSelectedZoneId(null);
    },
    [commitWorkspace]
  );

  const handleUpdateZone = useCallback(
    (updated: ZoneShape, commitHistory = true) => {
      updateActiveDoc(
        (cur) => ({
          ...cur,
          zones: cur.zones.map((z) => (z.id === updated.id ? updated : z)),
        }),
        commitHistory
      );
    },
    [updateActiveDoc]
  );

  const handleAddZone = useCallback(
    (zone: ZoneShape) => {
      updateActiveDoc((cur) => ({ ...cur, zones: [...cur.zones, zone] }), true);
    },
    [updateActiveDoc]
  );

  const handleDeleteZone = useCallback(
    (id: string) => {
      updateActiveDoc(
        (cur) => ({ ...cur, zones: cur.zones.filter((z) => z.id !== id) }),
        true
      );
      setSelectedZoneId((curr) => (curr === id ? null : curr));
    },
    [updateActiveDoc]
  );

  const handleDuplicateZone = useCallback(
    (id: string) => {
      const src = doc.zones.find((z) => z.id === id);
      if (!src) return;
      const copyId = nextZoneId(doc.zones);
      const clone: ZoneShape = moveZoneBy(
        {
          ...structuredClone(src),
          id: copyId,
          name: `${src.name} Copy`,
          items: [],
        },
        16,
        16,
        doc.tileSize
      );
      updateActiveDoc((cur) => ({ ...cur, zones: [...cur.zones, clone] }), true);
      setSelectedZoneId(copyId);
    },
    [doc.tileSize, doc.zones, updateActiveDoc]
  );

  const handleUpdateSpawn = useCallback(
    (spawn: PlayerSpawn, commitHistory = true) => {
      updateActiveDoc((cur) => ({ ...cur, spawn }), commitHistory);
    },
    [updateActiveDoc]
  );

  const handleAddPortal = useCallback(
    (portal: AreaPortal) => {
      updateActiveDoc(
        (cur) => ({ ...cur, portals: [...(cur.portals ?? []), portal] }),
        true
      );
    },
    [updateActiveDoc]
  );

  const handleUpdatePortal = useCallback(
    (portal: AreaPortal, commitHistory = true) => {
      updateActiveDoc(
        (cur) => ({
          ...cur,
          portals: (cur.portals ?? []).map((p) => (p.id === portal.id ? portal : p)),
        }),
        commitHistory
      );
    },
    [updateActiveDoc]
  );

  const handleDeletePortal = useCallback(
    (portalId: string) => {
      updateActiveDoc(
        (cur) => ({
          ...cur,
          portals: (cur.portals ?? []).filter((p) => p.id !== portalId),
        }),
        true
      );
    },
    [updateActiveDoc]
  );

  const handleUpdateDocMeta = useCallback(
    (patch: Partial<Pick<LayoutDocument, 'title' | 'summary' | 'tileSize' | 'archetype'>>) => {
      updateActiveDoc((cur) => ({ ...cur, ...patch }), false);
    },
    [updateActiveDoc]
  );

  const handleGenerateNew = useCallback(
    (archetype: ArchetypeType, seed: number, tileSize: number) => {
      updateActiveDoc((cur) => {
        const next = generateProceduralLayout(archetype, seed, tileSize, cur.code);
        return {
          ...next,
          id: cur.id,
          portals: cur.portals ?? [],
        };
      }, true);
      setSelectedZoneId(null);
    },
    [updateActiveDoc]
  );

  const handleApplyDocument = useCallback(
    (nextDoc: LayoutDocument) => {
      updateActiveDoc(() => nextDoc, true);
    },
    [updateActiveDoc]
  );

  const navItems: Array<{ id: WorkspaceTab; label: string }> = [
    { id: 'blueprint', label: 'Blueprint' },
    { id: 'document', label: 'Document' },
    { id: 'feature-map', label: 'Feature Map' },
    { id: 'ai-patch', label: 'AI Patch' },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-[#F6F7F9] text-slate-900">
      {/* Three-Zone Top Bar Contract */}
      <header className="h-14 px-6 bg-white border-b border-slate-200 flex items-center justify-between gap-8 sticky top-0 z-30">
        <button
          type="button"
          onClick={() => setActiveTab('blueprint')}
          className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
          style={{ fontFamily: 'var(--font-display)' }}
        >
          Gridline
        </button>

        <nav className="flex items-center gap-6 overflow-x-auto" aria-label="Workspace views">
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`relative py-4 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                  active ? 'text-slate-900' : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                {item.label}
                {active && (
                  <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-blue-600" />
                )}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={() => setExportOpen(true)}
            className="px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            Export Spec
          </button>
        </div>
      </header>

      {/* Multi-Area Blueprint Switcher (Load-Screen Connected Areas) */}
      <AreaSwitcherBar
        blueprints={workspace.blueprints}
        activeBlueprintId={workspace.activeBlueprintId}
        onSelectBlueprint={handleSelectBlueprint}
        onAddBlueprint={handleAddBlueprint}
        onDeleteBlueprint={handleDeleteBlueprint}
      />

      {/* Main Workspace */}
      <main className="flex-1 flex flex-col min-h-0">
        {activeTab === 'blueprint' && (
          <div className="flex-1 flex flex-col lg:flex-row min-h-[calc(100vh-6rem)]">
            <BlueprintCanvas
              doc={doc}
              blueprints={workspace.blueprints}
              analysis={analysis}
              selectedZoneId={selectedZoneId}
              onSelectZone={setSelectedZoneId}
              onUpdateZone={handleUpdateZone}
              onAddZone={handleAddZone}
              onUpdateSpawn={handleUpdateSpawn}
              onAddPortal={handleAddPortal}
              onUpdatePortal={handleUpdatePortal}
              onFollowPortal={handleSelectBlueprint}
              canUndo={history.length > 0}
              canRedo={future.length > 0}
              onUndo={handleUndo}
              onRedo={handleRedo}
              canvasSurface={canvasSurface}
              onToggleSurface={setCanvasSurface}
            />
            <ZoneInspector
              doc={doc}
              blueprints={workspace.blueprints}
              intersections={analysis.intersections}
              selectedZoneId={selectedZoneId}
              onSelectZone={setSelectedZoneId}
              onUpdateZone={handleUpdateZone}
              onDeleteZone={handleDeleteZone}
              onDuplicateZone={handleDuplicateZone}
              onUpdateSpawn={handleUpdateSpawn}
              onAddPortal={handleAddPortal}
              onUpdatePortal={handleUpdatePortal}
              onDeletePortal={handleDeletePortal}
              onFollowPortal={handleSelectBlueprint}
              onUpdateDocMeta={handleUpdateDocMeta}
              onGenerateNew={handleGenerateNew}
            />
          </div>
        )}

        {activeTab === 'document' && (
          <DocumentView
            doc={doc}
            blueprints={workspace.blueprints}
            intersections={analysis.intersections}
            onUpdateZone={handleUpdateZone}
            onUpdateDocMeta={handleUpdateDocMeta}
            onJumpToCanvasZone={(zoneId) => {
              setSelectedZoneId(zoneId);
              setActiveTab('blueprint');
            }}
            onFollowPortal={handleSelectBlueprint}
          />
        )}

        {activeTab === 'feature-map' && (
          <FeatureMapView
            doc={doc}
            blueprints={workspace.blueprints}
            analysis={analysis}
            intersections={analysis.intersections}
            onImportDocument={(imported) => {
              commitWorkspace((prev) => {
                const code = nextBlueprintCode(prev.blueprints);
                const nextBp = { ...imported, code: imported.code || code };
                return {
                  activeBlueprintId: nextBp.id,
                  blueprints: [...prev.blueprints, nextBp],
                };
              });
              setSelectedZoneId(null);
              setActiveTab('blueprint');
            }}
          />
        )}

        {activeTab === 'ai-patch' && (
          <AiPatchView
            doc={doc}
            blueprints={workspace.blueprints}
            intersections={analysis.intersections}
            onApplyDocument={handleApplyDocument}
            canUndo={history.length > 0}
            onUndo={handleUndo}
            onGoToBlueprint={() => setActiveTab('blueprint')}
          />
        )}
      </main>

      <ExportModal
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        doc={doc}
        blueprints={workspace.blueprints}
        analysis={analysis}
        intersections={analysis.intersections}
      />
    </div>
  );
}
