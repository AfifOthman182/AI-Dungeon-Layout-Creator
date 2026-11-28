import React, { useEffect, useMemo, useState } from 'react';
import {
  ANCHOR_LABELS,
  AnchorType,
  ArchetypeType,
  AreaPortal,
  CATEGORY_META,
  FacingDir,
  ITEM_KIND_LABELS,
  ItemKind,
  LayoutDocument,
  PlayerSpawn,
  PortalTransition,
  ZoneCategory,
  ZoneIntersection,
  ZoneItem,
  ZoneShape,
} from '../types/layout';
import {
  convertZoneToPolygon,
  findZoneAtPoint,
  getZoneBBox,
  nextItemId,
  nextPortalId,
  subdividePolygonEdges,
} from '../engine/geometry';
import {
  ArrowLeft,
  ArrowRight,
  Copy,
  Eye,
  EyeOff,
  Plus,
  RefreshCw,
  Search,
  Shuffle,
  Trash2,
} from 'lucide-react';

interface ZoneInspectorProps {
  doc: LayoutDocument;
  blueprints: LayoutDocument[];
  intersections: ZoneIntersection[];
  selectedZoneId: string | null;
  onSelectZone: (id: string | null) => void;
  onUpdateZone: (zone: ZoneShape, commitHistory?: boolean) => void;
  onDeleteZone: (id: string) => void;
  onDuplicateZone: (id: string) => void;
  onUpdateSpawn: (spawn: PlayerSpawn, commitHistory?: boolean) => void;
  onAddPortal: (portal: AreaPortal) => void;
  onUpdatePortal: (portal: AreaPortal, commitHistory?: boolean) => void;
  onDeletePortal: (id: string) => void;
  onFollowPortal: (targetBlueprintId: string) => void;
  onUpdateDocMeta: (patch: Partial<Pick<LayoutDocument, 'title' | 'summary' | 'tileSize' | 'archetype'>>) => void;
  onGenerateNew: (archetype: ArchetypeType, seed: number, tileSize: number) => void;
}

const QUICK_ITEMS: Record<ArchetypeType, Array<{ name: string; kind: ItemKind; anchor: AnchorType }>> = {
  dungeon: [
    { name: 'Wall Torch', kind: 'prop', anchor: 'perimeter' },
    { name: 'Locked Chest', kind: 'loot', anchor: 'ne' },
    { name: 'Enemy Patrol', kind: 'enemy', anchor: 'scattered' },
    { name: 'Pressure Plate', kind: 'trigger', anchor: 'center' },
    { name: 'Iron Door', kind: 'door', anchor: 'south' },
  ],
  house: [
    { name: 'Oak Table', kind: 'prop', anchor: 'center' },
    { name: 'Bookshelf', kind: 'prop', anchor: 'north' },
    { name: 'NPC Resident', kind: 'npc', anchor: 'east' },
    { name: 'Entry Door', kind: 'door', anchor: 'south' },
    { name: 'Save Bed', kind: 'interactable', anchor: 'nw' },
  ],
  world: [
    { name: 'Fast Travel Shrine', kind: 'interactable', anchor: 'center' },
    { name: 'Region Signpost', kind: 'prop', anchor: 'south' },
    { name: 'Wildlife Pack', kind: 'enemy', anchor: 'scattered' },
    { name: 'Dungeon Entrance', kind: 'trigger', anchor: 'ne' },
    { name: 'Merchant Camp', kind: 'npc', anchor: 'west' },
  ],
};

export const ZoneInspector: React.FC<ZoneInspectorProps> = ({
  doc,
  blueprints,
  intersections,
  selectedZoneId,
  onSelectZone,
  onUpdateZone,
  onDeleteZone,
  onDuplicateZone,
  onUpdateSpawn,
  onAddPortal,
  onUpdatePortal,
  onDeletePortal,
  onFollowPortal,
  onUpdateDocMeta,
  onGenerateNew,
}) => {
  const [search, setSearch] = useState('');
  const [newItemName, setNewItemName] = useState('');
  const [newItemKind, setNewItemKind] = useState<ItemKind>('prop');
  const [newItemQty, setNewItemQty] = useState(1);
  const [newItemAnchor, setNewItemAnchor] = useState<AnchorType>('center');
  const [newItemNote, setNewItemNote] = useState('');

  const [genArchetype, setGenArchetype] = useState<ArchetypeType>(doc.archetype);
  const [genSeed, setGenSeed] = useState<number>(doc.seed);

  useEffect(() => {
    setGenArchetype(doc.archetype);
    setGenSeed(doc.seed);
  }, [doc.archetype, doc.seed]);

  const selectedZone = useMemo(
    () => doc.zones.find((z) => z.id === selectedZoneId) ?? null,
    [doc.zones, selectedZoneId]
  );

  const zoneIntersections = useMemo(() => {
    if (!selectedZone) return [];
    return intersections.filter((ix) => ix.a === selectedZone.id || ix.b === selectedZone.id);
  }, [intersections, selectedZone]);

  const filteredZones = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return doc.zones;
    return doc.zones.filter(
      (z) =>
        z.id.toLowerCase().includes(q) ||
        z.name.toLowerCase().includes(q) ||
        z.category.toLowerCase().includes(q) ||
        z.items.some((it) => it.name.toLowerCase().includes(q))
    );
  }, [doc.zones, search]);

  const handleAddItem = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedZone || !newItemName.trim()) return;
    const item: ZoneItem = {
      id: nextItemId(doc.zones),
      name: newItemName.trim(),
      kind: newItemKind,
      qty: Math.max(1, newItemQty),
      anchor: newItemAnchor,
      note: newItemNote.trim() || undefined,
    };
    onUpdateZone({ ...selectedZone, items: [...selectedZone.items, item] }, true);
    setNewItemName('');
    setNewItemQty(1);
    setNewItemNote('');
  };

  const handleQuickAddItem = (preset: { name: string; kind: ItemKind; anchor: AnchorType }) => {
    if (!selectedZone) return;
    const item: ZoneItem = {
      id: nextItemId(doc.zones),
      name: preset.name,
      kind: preset.kind,
      qty: 1,
      anchor: preset.anchor,
    };
    onUpdateZone({ ...selectedZone, items: [...selectedZone.items, item] }, true);
  };

  const handleUpdateItem = (itemId: string, patch: Partial<ZoneItem>) => {
    if (!selectedZone) return;
    onUpdateZone(
      {
        ...selectedZone,
        items: selectedZone.items.map((it) => (it.id === itemId ? { ...it, ...patch } : it)),
      },
      true
    );
  };

  const handleRemoveItem = (itemId: string) => {
    if (!selectedZone) return;
    onUpdateZone(
      {
        ...selectedZone,
        items: selectedZone.items.filter((it) => it.id !== itemId),
      },
      true
    );
  };

  // Selected Zone Specification Inspector
  if (selectedZone) {
    const b = getZoneBBox(selectedZone);
    return (
      <aside className="w-full lg:w-[376px] xl:w-[400px] shrink-0 bg-white border-t lg:border-t-0 lg:border-l border-slate-200 flex flex-col max-h-[calc(100vh-3.5rem)] overflow-y-auto">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2 sticky top-0 bg-white z-10">
          <button
            type="button"
            onClick={() => onSelectZone(null)}
            className="flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 transition-colors whitespace-nowrap"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>All Zones</span>
          </button>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => onDuplicateZone(selectedZone.id)}
              title="Duplicate zone"
              className="p-1.5 rounded-md text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors"
            >
              <Copy className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onDeleteZone(selectedZone.id)}
              title="Delete zone"
              className="p-1.5 rounded-md text-slate-600 hover:bg-red-50 hover:text-red-700 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="p-4 space-y-5">
          {/* Identity */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="font-mono text-xs font-semibold text-blue-700">{selectedZone.id}</span>
              <span className="text-xs text-slate-500 font-mono tabular-nums">
                {selectedZone.shape} · {b.w}×{b.h}px
              </span>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Zone Name</label>
              <input
                type="text"
                value={selectedZone.name}
                onChange={(e) => onUpdateZone({ ...selectedZone, name: e.target.value }, false)}
                onBlur={() => onUpdateZone(selectedZone, true)}
                className="w-full px-2.5 py-1.5 text-sm bg-white border border-slate-200 rounded-md text-slate-900 focus:outline-none focus:border-blue-500"
              />
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Category</label>
                <select
                  value={selectedZone.category}
                  onChange={(e) =>
                    onUpdateZone({ ...selectedZone, category: e.target.value as ZoneCategory }, true)
                  }
                  className="w-full px-2 py-1.5 text-xs bg-white border border-slate-200 rounded-md text-slate-800 focus:outline-none focus:border-blue-500"
                >
                  {Object.entries(CATEGORY_META).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Boolean</label>
                <select
                  value={selectedZone.op}
                  onChange={(e) =>
                    onUpdateZone({ ...selectedZone, op: e.target.value as 'add' | 'carve' }, true)
                  }
                  className="w-full px-2 py-1.5 text-xs bg-white border border-slate-200 rounded-md text-slate-800 focus:outline-none focus:border-blue-500"
                >
                  <option value="add">Add (Floor)</option>
                  <option value="carve">Carve (Void)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Elevation</label>
                <input
                  type="number"
                  value={selectedZone.elevation}
                  onChange={(e) =>
                    onUpdateZone({ ...selectedZone, elevation: Number(e.target.value) }, true)
                  }
                  className="w-full px-2 py-1.5 text-xs font-mono tabular-nums bg-white border border-slate-200 rounded-md text-slate-800 focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>
          </div>

          {/* Geometry Coordinates */}
          <div className="pt-4 border-t border-slate-200 space-y-2.5">
            <h3 className="text-xs font-semibold text-slate-900">Pixel Geometry (640×360)</h3>
            {selectedZone.shape !== 'polygon' && selectedZone.shape !== 'corridor' ? (
              <div className="grid grid-cols-4 gap-2">
                {(
                  [
                    ['X', 'x'],
                    ['Y', 'y'],
                    ['W', 'w'],
                    ['H', 'h'],
                  ] as const
                ).map(([label, key]) => (
                  <div key={key}>
                    <label className="block text-[11px] text-slate-500 mb-1">{label}</label>
                    <input
                      type="number"
                      value={selectedZone[key]}
                      onChange={(e) =>
                        onUpdateZone(
                          { ...selectedZone, [key]: Math.max(key === 'w' || key === 'h' ? 8 : 0, Number(e.target.value)) },
                          true
                        )
                      }
                      className="w-full px-2 py-1 text-xs font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-md text-slate-900 focus:bg-white focus:outline-none focus:border-blue-500"
                    />
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-xs text-slate-600 font-mono tabular-nums space-y-1.5">
                <div>
                  Bounds: [{b.x}, {b.y}, {b.w}, {b.h}] · {selectedZone.points?.length ?? 0} vertices
                </div>
                <p className="font-sans text-slate-500">
                  Drag square vertex handles directly on the canvas to reshape this {selectedZone.shape}.
                </p>
              </div>
            )}

            {selectedZone.shape === 'chamfer' && (
              <div className="flex items-center justify-between gap-3 pt-1">
                <label className="text-xs text-slate-600">Corner Chamfer (px)</label>
                <input
                  type="number"
                  min={4}
                  max={64}
                  step={4}
                  value={selectedZone.chamfer ?? 16}
                  onChange={(e) => onUpdateZone({ ...selectedZone, chamfer: Number(e.target.value) }, true)}
                  className="w-20 px-2 py-1 text-xs font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-md"
                />
              </div>
            )}

            {selectedZone.shape === 'corridor' && (
              <div className="flex items-center justify-between gap-3 pt-1">
                <label className="text-xs text-slate-600">Corridor Width (px)</label>
                <input
                  type="number"
                  min={8}
                  max={96}
                  step={4}
                  value={selectedZone.corridorWidth ?? 24}
                  onChange={(e) =>
                    onUpdateZone({ ...selectedZone, corridorWidth: Math.max(8, Number(e.target.value)) }, true)
                  }
                  className="w-20 px-2 py-1 text-xs font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-md"
                />
              </div>
            )}

            {/* Shape Sculpting Controls */}
            {selectedZone.shape !== 'corridor' && (
              <div className="flex flex-wrap items-center gap-1.5 pt-2">
                {selectedZone.shape !== 'polygon' && (
                  <button
                    type="button"
                    onClick={() => onUpdateZone(convertZoneToPolygon(selectedZone), true)}
                    className="px-2.5 py-1 text-[11px] font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-md transition-colors whitespace-nowrap"
                  >
                    Convert to Editable Polygon
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onUpdateZone(subdividePolygonEdges(selectedZone, doc.tileSize), true)}
                  className="px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap"
                >
                  Subdivide Edges
                </button>
              </div>
            )}
          </div>

          {/* Detected Intersections */}
          <div className="pt-4 border-t border-slate-200 space-y-2">
            <h3 className="text-xs font-semibold text-slate-900">
              Intersecting Zones ({zoneIntersections.length})
            </h3>
            {zoneIntersections.length === 0 ? (
              <p className="text-xs text-slate-500">
                No overlaps detected. Drag this shape across another zone to create an intersection threshold.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-md">
                {zoneIntersections.map((ix) => {
                  const otherId = ix.a === selectedZone.id ? ix.b : ix.a;
                  const other = doc.zones.find((z) => z.id === otherId);
                  return (
                    <button
                      key={ix.id}
                      type="button"
                      onClick={() => onSelectZone(otherId)}
                      className="w-full px-2.5 py-2 text-left flex items-center justify-between gap-2 hover:bg-slate-50 transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-slate-900 truncate">
                          <span className="font-mono text-blue-700 mr-1.5">{otherId}</span>
                          {other?.name ?? otherId}
                        </div>
                        <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                          {ix.relation} · ({ix.centroid.x},{ix.centroid.y}) · {ix.bbox.w}×{ix.bbox.h}px
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Zone Specification Notes */}
          <div className="pt-4 border-t border-slate-200 space-y-1.5">
            <label className="block text-xs font-semibold text-slate-900">
              Zone Rules &amp; Implementation Notes
            </label>
            <textarea
              rows={3}
              value={selectedZone.notes}
              onChange={(e) => onUpdateZone({ ...selectedZone, notes: e.target.value }, false)}
              onBlur={() => onUpdateZone(selectedZone, true)}
              placeholder="Lighting, tileset material, collider rules, encounter triggers..."
              className="w-full px-2.5 py-2 text-xs bg-white border border-slate-200 rounded-md text-slate-800 focus:outline-none focus:border-blue-500 resize-y"
            />
          </div>

          {/* Zone Item Manifest */}
          <div className="pt-4 border-t border-slate-200 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-slate-900">
                Items &amp; Entities ({selectedZone.items.length})
              </h3>
            </div>

            {selectedZone.items.length === 0 ? (
              <p className="text-xs text-slate-500">No items assigned to {selectedZone.id} yet.</p>
            ) : (
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-md">
                {selectedZone.items.map((item) => (
                  <div key={item.id} className="p-2.5 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0 flex items-center gap-1.5">
                        <span className="font-mono text-[11px] text-slate-400 shrink-0">{item.id}</span>
                        <input
                          type="text"
                          value={item.name}
                          onChange={(e) => handleUpdateItem(item.id, { name: e.target.value })}
                          className="text-xs font-medium text-slate-900 bg-transparent border-b border-transparent hover:border-slate-300 focus:border-blue-500 focus:outline-none min-w-0 w-full"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRemoveItem(item.id)}
                        title="Remove item"
                        className="p-1 text-slate-400 hover:text-red-600 transition-colors shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="flex items-center gap-2 text-[11px]">
                      <select
                        value={item.kind}
                        onChange={(e) => handleUpdateItem(item.id, { kind: e.target.value as ItemKind })}
                        className="px-1.5 py-0.5 bg-slate-50 border border-slate-200 rounded text-slate-700"
                      >
                        {Object.entries(ITEM_KIND_LABELS).map(([k, v]) => (
                          <option key={k} value={k}>
                            {v}
                          </option>
                        ))}
                      </select>

                      <select
                        value={item.anchor}
                        onChange={(e) => {
                          const nextAnchor = e.target.value as AnchorType;
                          handleUpdateItem(item.id, {
                            anchor: nextAnchor,
                            pos:
                              nextAnchor === 'pinned'
                                ? item.pos ?? {
                                    x: Math.round(b.x + b.w / 2),
                                    y: Math.round(b.y + b.h / 2),
                                  }
                                : item.pos,
                          });
                        }}
                        className="px-1.5 py-0.5 bg-slate-50 border border-slate-200 rounded text-slate-700"
                      >
                        {Object.entries(ANCHOR_LABELS).map(([k, v]) => (
                          <option key={k} value={k}>
                            {v}
                          </option>
                        ))}
                      </select>

                      <div className="flex items-center gap-1 ml-auto font-mono tabular-nums">
                        <span className="text-slate-400">×</span>
                        <input
                          type="number"
                          min={1}
                          max={99}
                          value={item.qty}
                          onChange={(e) =>
                            handleUpdateItem(item.id, { qty: Math.max(1, Number(e.target.value)) })
                          }
                          className="w-11 px-1 py-0.5 bg-slate-50 border border-slate-200 rounded text-slate-800 text-right"
                        />
                      </div>
                    </div>

                    {item.anchor === 'pinned' && (
                      <div className="flex items-center gap-2 text-[11px] font-mono tabular-nums">
                        <label className="flex items-center gap-1 text-slate-500">
                          <span>X</span>
                          <input
                            type="number"
                            value={item.pos?.x ?? Math.round(b.x + b.w / 2)}
                            onChange={(e) =>
                              handleUpdateItem(item.id, {
                                pos: {
                                  x: Number(e.target.value),
                                  y: item.pos?.y ?? Math.round(b.y + b.h / 2),
                                },
                              })
                            }
                            className="w-14 px-1.5 py-0.5 bg-slate-50 border border-slate-200 rounded text-slate-800"
                          />
                        </label>
                        <label className="flex items-center gap-1 text-slate-500">
                          <span>Y</span>
                          <input
                            type="number"
                            value={item.pos?.y ?? Math.round(b.y + b.h / 2)}
                            onChange={(e) =>
                              handleUpdateItem(item.id, {
                                pos: {
                                  x: item.pos?.x ?? Math.round(b.x + b.w / 2),
                                  y: Number(e.target.value),
                                },
                              })
                            }
                            className="w-14 px-1.5 py-0.5 bg-slate-50 border border-slate-200 rounded text-slate-800"
                          />
                        </label>
                      </div>
                    )}

                    <input
                      type="text"
                      value={item.note ?? ''}
                      onChange={(e) => handleUpdateItem(item.id, { note: e.target.value })}
                      placeholder="Behavior or placement note..."
                      className="w-full text-[11px] text-slate-600 bg-transparent border-b border-transparent hover:border-slate-200 focus:border-blue-500 focus:outline-none"
                    />
                  </div>
                ))}
              </div>
            )}

            {/* Add Item Form */}
            <form onSubmit={handleAddItem} className="space-y-2 pt-2">
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={newItemName}
                  onChange={(e) => setNewItemName(e.target.value)}
                  placeholder="Add item, enemy, prop, or trigger..."
                  className="flex-1 min-w-0 px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-500"
                />
                <button
                  type="submit"
                  className="px-2.5 py-1.5 bg-slate-900 text-white text-xs font-medium rounded-md hover:bg-slate-800 transition-colors flex items-center gap-1 shrink-0 whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add</span>
                </button>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                <select
                  value={newItemKind}
                  onChange={(e) => setNewItemKind(e.target.value as ItemKind)}
                  className="px-2 py-1 text-xs bg-slate-50 border border-slate-200 rounded-md text-slate-700"
                >
                  {Object.entries(ITEM_KIND_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
                <select
                  value={newItemAnchor}
                  onChange={(e) => setNewItemAnchor(e.target.value as AnchorType)}
                  className="px-2 py-1 text-xs bg-slate-50 border border-slate-200 rounded-md text-slate-700"
                >
                  {Object.entries(ANCHOR_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min={1}
                  max={99}
                  value={newItemQty}
                  onChange={(e) => setNewItemQty(Math.max(1, Number(e.target.value)))}
                  aria-label="Quantity"
                  className="px-2 py-1 text-xs font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-md text-slate-800"
                />
              </div>
              <input
                type="text"
                value={newItemNote}
                onChange={(e) => setNewItemNote(e.target.value)}
                placeholder="Optional behavior note (e.g. drops Silver Key)"
                className="w-full px-2.5 py-1 text-xs bg-slate-50 border border-slate-200 rounded-md text-slate-700 focus:bg-white focus:outline-none focus:border-blue-500"
              />
            </form>

            {/* Quick Add Buttons */}
            <div className="pt-1">
              <div className="text-[11px] text-slate-500 mb-1.5">Quick add ({doc.archetype})</div>
              <div className="flex flex-wrap gap-1.5">
                {QUICK_ITEMS[doc.archetype].map((preset) => (
                  <button
                    key={preset.name}
                    type="button"
                    onClick={() => handleQuickAddItem(preset)}
                    className="px-2 py-1 text-[11px] text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap"
                  >
                    + {preset.name}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </aside>
    );
  }

  // Blueprint Overview & Procedural Generator Inspector
  const totalItems = doc.zones.reduce((sum, z) => sum + z.items.length, 0);

  return (
    <aside className="w-full lg:w-[376px] xl:w-[400px] shrink-0 bg-white border-t lg:border-t-0 lg:border-l border-slate-200 flex flex-col max-h-[calc(100vh-3.5rem)] overflow-y-auto">
      <div className="p-4 space-y-5">
        {/* Procedural Layout Generator */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">Procedural Generator</h2>
            <span className="text-xs font-mono tabular-nums text-slate-500">640×360</span>
          </div>

          <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-lg">
            {(
              [
                ['dungeon', 'Dungeon'],
                ['house', 'House'],
                ['world', 'World Map'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setGenArchetype(id);
                  onGenerateNew(id, genSeed, doc.tileSize);
                }}
                className={`py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  genArchetype === id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <div className="flex-1 flex items-center border border-slate-200 rounded-md overflow-hidden bg-white">
              <span className="px-2.5 text-xs text-slate-500 border-r border-slate-200 bg-slate-50 py-1.5">
                Seed
              </span>
              <input
                type="number"
                value={genSeed}
                onChange={(e) => setGenSeed(Number(e.target.value))}
                className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums text-slate-900 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => {
                  const next = Math.floor(Math.random() * 9000) + 1000;
                  setGenSeed(next);
                  onGenerateNew(genArchetype, next, doc.tileSize);
                }}
                title="Randomize seed & generate"
                className="px-2 py-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors"
              >
                <Shuffle className="w-3.5 h-3.5" />
              </button>
            </div>
            <button
              type="button"
              onClick={() => onGenerateNew(genArchetype, genSeed, doc.tileSize)}
              className="px-3 py-1.5 bg-blue-600 text-white text-xs font-medium rounded-md hover:bg-blue-700 transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Generate</span>
            </button>
          </div>
        </div>

        {/* Blueprint Metadata */}
        <div className="pt-4 border-t border-slate-200 space-y-2.5">
          <h3 className="text-xs font-semibold text-slate-900">Blueprint Document</h3>
          <div>
            <label className="block text-[11px] text-slate-500 mb-1">Title</label>
            <input
              type="text"
              value={doc.title}
              onChange={(e) => onUpdateDocMeta({ title: e.target.value })}
              className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md text-slate-900 focus:outline-none focus:border-blue-500"
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-500 mb-1">Design Summary</label>
            <textarea
              rows={2}
              value={doc.summary}
              onChange={(e) => onUpdateDocMeta({ summary: e.target.value })}
              className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md text-slate-800 focus:outline-none focus:border-blue-500 resize-y"
            />
          </div>
          <div className="flex items-center justify-between text-xs text-slate-500 font-mono tabular-nums pt-0.5">
            <span>{doc.zones.length} zones</span>
            <span aria-hidden="true">·</span>
            <span>{intersections.length} intersections</span>
            <span aria-hidden="true">·</span>
            <span>{totalItems} items</span>
          </div>
        </div>

        {/* Player Spawn Configuration */}
        <div className="pt-4 border-t border-slate-200 space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-slate-900">Player Spawn</h3>
            <span className="text-[11px] font-mono text-emerald-700">
              {(() => {
                const z = findZoneAtPoint(doc.zones, doc.spawn.x, doc.spawn.y);
                return z ? `inside ${z.id}` : 'outside zones';
              })()}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">X (px)</label>
              <input
                type="number"
                value={doc.spawn.x}
                onChange={(e) => onUpdateSpawn({ ...doc.spawn, x: Number(e.target.value) }, true)}
                className="w-full px-2 py-1 text-xs font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-md text-slate-900"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">Y (px)</label>
              <input
                type="number"
                value={doc.spawn.y}
                onChange={(e) => onUpdateSpawn({ ...doc.spawn, y: Number(e.target.value) }, true)}
                className="w-full px-2 py-1 text-xs font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-md text-slate-900"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">Facing</label>
              <select
                value={doc.spawn.dir}
                onChange={(e) =>
                  onUpdateSpawn({ ...doc.spawn, dir: e.target.value as FacingDir }, true)
                }
                className="w-full px-2 py-1 text-xs font-mono bg-slate-50 border border-slate-200 rounded-md text-slate-900"
              >
                <option value="N">North</option>
                <option value="S">South</option>
                <option value="E">East</option>
                <option value="W">West</option>
              </select>
            </div>
          </div>
        </div>

        {/* Load-Screen Portals & Connected Blueprints */}
        <div className="pt-4 border-t border-slate-200 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-slate-900">
              Load-Screen Portals ({doc.portals?.length ?? 0})
            </h3>
            <button
              type="button"
              onClick={() => {
                const other = blueprints.find((b) => b.id !== doc.id) ?? doc;
                const pid = nextPortalId(doc.portals ?? []);
                onAddPortal({
                  id: pid,
                  label: other.id === doc.id ? `Load Exit ${pid}` : `To ${other.title}`,
                  x: Math.min(600, doc.spawn.x + 32),
                  y: doc.spawn.y,
                  targetBlueprintId: other.id,
                  transition: 'door',
                });
              }}
              className="text-[11px] font-medium text-blue-700 hover:text-blue-900 flex items-center gap-1 whitespace-nowrap"
            >
              <Plus className="w-3 h-3" />
              <span>Add Portal</span>
            </button>
          </div>

          {(!doc.portals || doc.portals.length === 0) ? (
            <p className="text-xs text-slate-500">
              No load-screen exits yet. Use the Portal tool or click Add Portal to link this area to another blueprint.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-md">
              {doc.portals.map((portal) => {
                const targetBp = blueprints.find((b) => b.id === portal.targetBlueprintId);
                return (
                  <div key={portal.id} className="p-2.5 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0 flex-1">
                        <span className="font-mono text-[11px] font-semibold text-violet-700 shrink-0">
                          {portal.id}
                        </span>
                        <input
                          type="text"
                          value={portal.label}
                          onChange={(e) =>
                            onUpdatePortal({ ...portal, label: e.target.value }, true)
                          }
                          className="text-xs font-medium text-slate-900 bg-transparent border-b border-transparent hover:border-slate-300 focus:border-blue-500 focus:outline-none min-w-0 w-full"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => onDeletePortal(portal.id)}
                        title="Delete portal"
                        className="p-1 text-slate-400 hover:text-red-600 transition-colors shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                      <select
                        value={portal.targetBlueprintId}
                        onChange={(e) =>
                          onUpdatePortal({ ...portal, targetBlueprintId: e.target.value }, true)
                        }
                        className="px-1.5 py-1 bg-slate-50 border border-slate-200 rounded text-slate-800 truncate"
                      >
                        {blueprints.map((bp) => (
                          <option key={bp.id} value={bp.id}>
                            {bp.code} · {bp.title}
                          </option>
                        ))}
                      </select>

                      <select
                        value={portal.transition}
                        onChange={(e) =>
                          onUpdatePortal(
                            { ...portal, transition: e.target.value as PortalTransition },
                            true
                          )
                        }
                        className="px-1.5 py-1 bg-slate-50 border border-slate-200 rounded text-slate-700"
                      >
                        <option value="door">Door transition</option>
                        <option value="stairs">Stairs transition</option>
                        <option value="fade">Fade load screen</option>
                        <option value="edge">Map edge scroll</option>
                      </select>
                    </div>

                    <div className="flex items-center justify-between text-[11px] text-slate-500 font-mono tabular-nums">
                      <span>
                        at ({portal.x}, {portal.y})
                      </span>
                      {targetBp && targetBp.id !== doc.id && (
                        <button
                          type="button"
                          onClick={() => onFollowPortal(targetBp.id)}
                          className="font-sans text-blue-700 hover:text-blue-900 font-medium flex items-center gap-1"
                        >
                          <span>Go to {targetBp.code}</span>
                          <ArrowRight className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Incoming portals from other areas */}
          {(() => {
            const incoming = blueprints
              .filter((bp) => bp.id !== doc.id)
              .flatMap((bp) =>
                (bp.portals ?? [])
                  .filter((p) => p.targetBlueprintId === doc.id)
                  .map((p) => ({ from: bp, portal: p }))
              );
            if (incoming.length === 0) return null;
            return (
              <div className="text-[11px] text-slate-500 pt-0.5 space-y-1">
                <div>Incoming load screens:</div>
                {incoming.map(({ from, portal }) => (
                  <button
                    key={`${from.id}-${portal.id}`}
                    type="button"
                    onClick={() => onFollowPortal(from.id)}
                    className="block text-left text-slate-700 hover:text-blue-700 font-mono"
                  >
                    ← {from.code} ({portal.label})
                  </button>
                ))}
              </div>
            );
          })()}
        </div>

        {/* Zone Directory */}
        <div className="pt-4 border-t border-slate-200 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-slate-900">Zones &amp; Shapes</h3>
            <span className="text-[11px] text-slate-500">Click to edit manifest</span>
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter zones or items..."
              className="w-full pl-8 pr-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-md focus:bg-white focus:outline-none focus:border-blue-500"
            />
          </div>

          {filteredZones.length === 0 ? (
            <p className="text-xs text-slate-500 py-4 text-center">No matching zones found.</p>
          ) : (
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-md">
              {filteredZones.map((z) => {
                const b = getZoneBBox(z);
                return (
                  <div
                    key={z.id}
                    className="flex items-center justify-between gap-2 px-2.5 py-2 hover:bg-slate-50 transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => onSelectZone(z.id)}
                      className="flex-1 min-w-0 text-left"
                    >
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`font-mono text-xs font-semibold shrink-0 ${
                            z.op === 'carve' ? 'text-red-600' : 'text-blue-700'
                          }`}
                        >
                          {z.id}
                        </span>
                        <span className="text-xs font-medium text-slate-900 truncate">{z.name}</span>
                      </div>
                      <div className="text-[11px] text-slate-500 flex items-center gap-1.5 mt-0.5 font-mono tabular-nums truncate">
                        <span>{z.category}</span>
                        <span aria-hidden="true">·</span>
                        <span>{z.op === 'carve' ? 'carve' : z.shape}</span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {b.w}×{b.h}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{z.items.length} items</span>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => onUpdateZone({ ...z, hidden: !z.hidden }, false)}
                      title={z.hidden ? 'Show zone' : 'Hide zone'}
                      className="p-1 text-slate-400 hover:text-slate-800 transition-colors shrink-0"
                    >
                      {z.hidden ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </aside>
  );
};
