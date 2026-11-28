import React, { useState } from 'react';
import {
  ANCHOR_LABELS,
  AnchorType,
  ITEM_KIND_LABELS,
  ItemKind,
  LayoutDocument,
  ZoneIntersection,
  ZoneItem,
  ZoneShape,
} from '../types/layout';
import { getZoneBBox, nextItemId } from '../engine/geometry';
import { buildSvgBlueprint } from '../engine/featureMap';
import { Plus, Trash2, ArrowUpRight } from 'lucide-react';

interface DocumentViewProps {
  doc: LayoutDocument;
  blueprints: LayoutDocument[];
  intersections: ZoneIntersection[];
  onUpdateZone: (zone: ZoneShape, commitHistory?: boolean) => void;
  onUpdateDocMeta: (patch: Partial<Pick<LayoutDocument, 'title' | 'summary' | 'tileSize'>>) => void;
  onJumpToCanvasZone: (zoneId: string) => void;
  onFollowPortal: (targetBlueprintId: string) => void;
}

export const DocumentView: React.FC<DocumentViewProps> = ({
  doc,
  blueprints,
  intersections,
  onUpdateZone,
  onUpdateDocMeta,
  onJumpToCanvasZone,
  onFollowPortal,
}) => {
  const [quickDrafts, setQuickDrafts] = useState<
    Record<string, { name: string; kind: ItemKind; qty: number; anchor: AnchorType }>
  >({});

  const svgMarkup = buildSvgBlueprint(doc);
  const totalItems = doc.zones.reduce((sum, z) => sum + z.items.length, 0);

  const getDraft = (zoneId: string) =>
    quickDrafts[zoneId] ?? { name: '', kind: 'prop' as ItemKind, qty: 1, anchor: 'center' as AnchorType };

  const setDraft = (
    zoneId: string,
    patch: Partial<{ name: string; kind: ItemKind; qty: number; anchor: AnchorType }>
  ) => {
    setQuickDrafts((prev) => ({
      ...prev,
      [zoneId]: { ...getDraft(zoneId), ...patch },
    }));
  };

  const handleQuickAdd = (zone: ZoneShape, e: React.FormEvent) => {
    e.preventDefault();
    const d = getDraft(zone.id);
    if (!d.name.trim()) return;
    const item: ZoneItem = {
      id: nextItemId(doc.zones),
      name: d.name.trim(),
      kind: d.kind,
      qty: Math.max(1, d.qty),
      anchor: d.anchor,
    };
    onUpdateZone({ ...zone, items: [...zone.items, item] }, true);
    setDraft(zone.id, { name: '', qty: 1 });
  };

  return (
    <div className="max-w-[1160px] mx-auto px-6 py-8 space-y-10">
      {/* Document Header & Live Outline Preview */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start pb-8 border-b border-slate-200">
        <div className="lg:col-span-7 space-y-4">
          <div className="text-xs text-slate-500 flex items-center gap-2 font-mono tabular-nums">
            <span className="capitalize font-sans text-slate-700 font-medium">{doc.archetype} specification</span>
            <span aria-hidden="true">·</span>
            <span>
              {doc.resolution.w}×{doc.resolution.h}px
            </span>
            <span aria-hidden="true">·</span>
            <span>{doc.tileSize}px grid</span>
            <span aria-hidden="true">·</span>
            <span>Seed {doc.seed}</span>
          </div>

          <input
            type="text"
            value={doc.title}
            onChange={(e) => onUpdateDocMeta({ title: e.target.value })}
            className="w-full text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 bg-transparent border-b border-transparent hover:border-slate-300 focus:border-blue-600 focus:outline-none pb-1"
          />

          <textarea
            rows={3}
            value={doc.summary}
            onChange={(e) => onUpdateDocMeta({ summary: e.target.value })}
            className="w-full text-sm leading-relaxed text-slate-600 bg-transparent border border-transparent hover:border-slate-200 focus:border-blue-500 focus:bg-white rounded-md p-2 -ml-2 focus:outline-none resize-y"
          />

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-2 border-t border-slate-200/80">
            <div>
              <div className="text-xs text-slate-500">Defined Zones</div>
              <div className="text-lg font-semibold text-slate-900 font-mono tabular-nums mt-0.5">
                {doc.zones.length}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Intersections</div>
              <div className="text-lg font-semibold text-slate-900 font-mono tabular-nums mt-0.5">
                {intersections.length}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Manifest Items</div>
              <div className="text-lg font-semibold text-slate-900 font-mono tabular-nums mt-0.5">
                {totalItems}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Player Spawn</div>
              <div className="text-sm font-semibold text-emerald-700 font-mono tabular-nums mt-1">
                ({doc.spawn.x},{doc.spawn.y}) {doc.spawn.dir}
              </div>
            </div>
          </div>

          {doc.portals && doc.portals.length > 0 && (
            <div className="pt-2 space-y-1.5">
              <div className="text-xs font-medium text-slate-700">Load-Screen Portals</div>
              <div className="flex flex-wrap gap-2">
                {doc.portals.map((p) => {
                  const target = blueprints.find((b) => b.id === p.targetBlueprintId);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => target && onFollowPortal(target.id)}
                      className="text-xs font-mono text-violet-700 hover:text-violet-900 bg-white border border-slate-200 rounded-md px-2.5 py-1 transition-colors"
                    >
                      {p.id} {p.label} → {target ? `${target.code} ${target.title}` : p.targetBlueprintId} ({p.transition})
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div className="lg:col-span-5">
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div
              className="w-full aspect-[16/9] [&>svg]:w-full [&>svg]:h-full [&>svg]:block"
              dangerouslySetInnerHTML={{ __html: svgMarkup }}
            />
            <div className="px-3 py-2 border-t border-slate-200 flex items-center justify-between text-xs text-slate-500 font-mono tabular-nums">
              <span>640×360 vector outline</span>
              <span>origin (0,0) top-left</span>
            </div>
          </div>
        </div>
      </section>

      {/* Spatial Connectivity Matrix */}
      <section className="space-y-3">
        <div className="flex items-baseline justify-between gap-4">
          <h2 className="text-base font-semibold text-slate-900">01. Zone Connectivity &amp; Intersections</h2>
          <span className="text-xs text-slate-500 font-mono tabular-nums">
            {intersections.length} detected overlaps
          </span>
        </div>

        {intersections.length === 0 ? (
          <p className="text-sm text-slate-500 py-4">
            No intersecting zones detected. Overlap shapes on the Blueprint canvas to define room thresholds or carved voids.
          </p>
        ) : (
          <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 bg-slate-50/70">
                  <th className="py-2.5 px-4 font-medium">Zone A</th>
                  <th className="py-2.5 px-4 font-medium">Zone B</th>
                  <th className="py-2.5 px-4 font-medium">Relation</th>
                  <th className="py-2.5 px-4 font-medium text-right">Threshold Center</th>
                  <th className="py-2.5 px-4 font-medium text-right">Overlap Bounds</th>
                  <th className="py-2.5 px-4 font-medium text-right">Area (px²)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {intersections.map((ix) => {
                  const za = doc.zones.find((z) => z.id === ix.a);
                  const zb = doc.zones.find((z) => z.id === ix.b);
                  return (
                    <tr key={ix.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-4 text-slate-900">
                        <span className="font-mono font-semibold text-blue-700 mr-1.5">{ix.a}</span>
                        {za?.name}
                      </td>
                      <td className="py-2.5 px-4 text-slate-900">
                        <span className="font-mono font-semibold text-blue-700 mr-1.5">{ix.b}</span>
                        {zb?.name}
                      </td>
                      <td className="py-2.5 px-4 text-slate-700 capitalize">{ix.relation}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">
                        ({ix.centroid.x}, {ix.centroid.y})
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-600">
                        [{ix.bbox.x}, {ix.bbox.y}, {ix.bbox.w}, {ix.bbox.h}]
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-600">
                        {ix.overlapPx.toLocaleString()}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Zone-by-Zone Specification & Item Manifests */}
      <section className="space-y-4">
        <div className="flex items-baseline justify-between gap-4">
          <h2 className="text-base font-semibold text-slate-900">02. Zone Specifications &amp; Item Manifests</h2>
          <span className="text-xs text-slate-500">Inline editable — syncs directly with Feature Map</span>
        </div>

        <div className="space-y-5">
          {doc.zones.map((zone) => {
            const b = getZoneBBox(zone);
            const links = intersections
              .filter((ix) => ix.a === zone.id || ix.b === zone.id)
              .map((ix) => (ix.a === zone.id ? ix.b : ix.a));
            const draft = getDraft(zone.id);

            return (
              <article
                key={zone.id}
                className="bg-white border border-slate-200 rounded-lg p-5 space-y-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span
                        className={`font-mono text-sm font-semibold ${
                          zone.op === 'carve' ? 'text-red-700' : 'text-blue-700'
                        }`}
                      >
                        {zone.id}
                      </span>
                      <h3 className="text-base font-semibold text-slate-900">{zone.name}</h3>
                    </div>
                    <div className="text-xs text-slate-500 flex flex-wrap items-center gap-2 font-mono tabular-nums">
                      <span className="font-sans capitalize text-slate-700">{zone.category}</span>
                      <span aria-hidden="true">·</span>
                      <span>{zone.op === 'carve' ? 'carve cutout' : zone.shape}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        bounds [{b.x}, {b.y}, {b.w}, {b.h}]
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>elev {zone.elevation}</span>
                      {links.length > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>intersects {links.join(', ')}</span>
                        </>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => onJumpToCanvasZone(zone.id)}
                    className="flex items-center gap-1 text-xs font-medium text-blue-700 hover:text-blue-900 transition-colors whitespace-nowrap"
                  >
                    <span>Edit on Canvas</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                </div>

                {/* Editable Notes */}
                <textarea
                  rows={2}
                  value={zone.notes}
                  onChange={(e) => onUpdateZone({ ...zone, notes: e.target.value }, false)}
                  onBlur={() => onUpdateZone(zone, true)}
                  placeholder="Add spatial rules, lighting, collision, or trigger behavior..."
                  className="w-full px-3 py-2 text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-md focus:bg-white focus:outline-none focus:border-blue-500"
                />

                {/* Item Manifest Table */}
                {zone.items.length > 0 && (
                  <div className="overflow-x-auto border-t border-slate-100 pt-2">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="text-slate-500 border-b border-slate-100">
                          <th className="py-1.5 pr-3 font-medium w-12">ID</th>
                          <th className="py-1.5 pr-3 font-medium">Item / Entity</th>
                          <th className="py-1.5 pr-3 font-medium w-28">Type</th>
                          <th className="py-1.5 pr-3 font-medium w-28">Anchor</th>
                          <th className="py-1.5 pr-3 font-medium text-right w-14">Qty</th>
                          <th className="py-1.5 pr-3 font-medium">Specification Note</th>
                          <th className="py-1.5 w-8" />
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {zone.items.map((item) => (
                          <tr key={item.id} className="hover:bg-slate-50/70">
                            <td className="py-2 pr-3 font-mono text-slate-400">{item.id}</td>
                            <td className="py-2 pr-3 font-medium text-slate-900">{item.name}</td>
                            <td className="py-2 pr-3 text-slate-600">{ITEM_KIND_LABELS[item.kind]}</td>
                            <td className="py-2 pr-3 font-mono text-slate-600">
                              {ANCHOR_LABELS[item.anchor]}
                            </td>
                            <td className="py-2 pr-3 text-right font-mono tabular-nums text-slate-800">
                              {item.qty}
                            </td>
                            <td className="py-2 pr-3 text-slate-600">{item.note || '—'}</td>
                            <td className="py-2 text-right">
                              <button
                                type="button"
                                onClick={() =>
                                  onUpdateZone(
                                    { ...zone, items: zone.items.filter((i) => i.id !== item.id) },
                                    true
                                  )
                                }
                                title="Remove item"
                                className="p-1 text-slate-400 hover:text-red-600 transition-colors"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* Inline Add Item Row */}
                <form
                  onSubmit={(e) => handleQuickAdd(zone, e)}
                  className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100"
                >
                  <input
                    type="text"
                    value={draft.name}
                    onChange={(e) => setDraft(zone.id, { name: e.target.value })}
                    placeholder={`Add item to ${zone.id}...`}
                    className="flex-1 min-w-[180px] px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-500"
                  />
                  <select
                    value={draft.kind}
                    onChange={(e) => setDraft(zone.id, { kind: e.target.value as ItemKind })}
                    className="px-2 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-md text-slate-700"
                  >
                    {Object.entries(ITEM_KIND_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                  <select
                    value={draft.anchor}
                    onChange={(e) => setDraft(zone.id, { anchor: e.target.value as AnchorType })}
                    className="px-2 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-md text-slate-700"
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
                    value={draft.qty}
                    onChange={(e) => setDraft(zone.id, { qty: Math.max(1, Number(e.target.value)) })}
                    aria-label="Quantity"
                    className="w-14 px-2 py-1.5 text-xs font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-md text-right"
                  />
                  <button
                    type="submit"
                    className="px-3 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 transition-colors flex items-center gap-1 whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Item</span>
                  </button>
                </form>
              </article>
            );
          })}
        </div>
      </section>
    </div>
  );
};
