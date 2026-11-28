import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AreaPortal,
  BooleanOp,
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  CATEGORY_META,
  CanvasTool,
  LayoutDocument,
  PlayerSpawn,
  Point,
  ZoneShape,
} from '../types/layout';
import {
  RASTER_H,
  RASTER_STEP,
  RASTER_W,
  RasterAnalysis,
  clamp,
  convertZoneToPolygon,
  getZoneBBox,
  getZoneVertices,
  moveZoneBy,
  nextPortalId,
  nextZoneId,
  pointInZone,
  resolveItemPoint,
  snap,
  subdividePolygonEdges,
} from '../engine/geometry';
import {
  Circle,
  Compass,
  DoorOpen,
  Eye,
  Flame,
  Grid3x3,
  Hexagon,
  Layers,
  Map as MapIcon,
  MapPin,
  Minus,
  MousePointer2,
  Pentagon,
  Plus,
  Redo2,
  Route,
  Scissors,
  Square,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  HeatmapLayer,
  HeatmapLegendBar,
  HeatmapMode,
  computeHeatmapField,
} from './HeatmapLayer';

interface BlueprintCanvasProps {
  doc: LayoutDocument;
  blueprints: LayoutDocument[];
  analysis: RasterAnalysis;
  selectedZoneId: string | null;
  onSelectZone: (id: string | null) => void;
  onUpdateZone: (zone: ZoneShape, commitHistory?: boolean) => void;
  onAddZone: (zone: ZoneShape) => void;
  onUpdateSpawn: (spawn: PlayerSpawn, commitHistory?: boolean) => void;
  onAddPortal: (portal: AreaPortal) => void;
  onUpdatePortal: (portal: AreaPortal, commitHistory?: boolean) => void;
  onFollowPortal: (targetBlueprintId: string) => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  canvasSurface: 'paper' | 'slate';
  onToggleSurface: (surface: 'paper' | 'slate') => void;
}

type DragState =
  | { kind: 'none' }
  | {
      kind: 'move';
      zoneId: string;
      startMouse: Point;
      origZone: ZoneShape;
    }
  | {
      kind: 'resize';
      zoneId: string;
      handle: 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';
      startMouse: Point;
      origZone: ZoneShape;
    }
  | {
      kind: 'vertex';
      zoneId: string;
      vertexIndex: number;
      origZone: ZoneShape;
    }
  | {
      kind: 'spawn';
    }
  | {
      kind: 'portal';
      portalId: string;
    }
  | {
      kind: 'draw-box';
      tool: 'rect' | 'chamfer' | 'ellipse';
      start: Point;
      current: Point;
    };

function getEdgeMidpoints(zone: ZoneShape): Array<{ insertAt: number; x: number; y: number }> {
  if (!zone.points || zone.points.length < 2) return [];
  const pts = zone.points;
  const out: Array<{ insertAt: number; x: number; y: number }> = [];
  const count = zone.shape === 'polygon' ? pts.length : pts.length - 1;
  for (let i = 0; i < count; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    if (Math.hypot(b.x - a.x, b.y - a.y) < 16) continue;
    out.push({
      insertAt: i + 1,
      x: Math.round((a.x + b.x) / 2),
      y: Math.round((a.y + b.y) / 2),
    });
  }
  return out;
}

function drawPlayerSpawn(
  ctx: CanvasRenderingContext2D,
  spawn: PlayerSpawn,
  isDark: boolean,
  compact = false
) {
  ctx.save();
  ctx.translate(spawn.x, spawn.y);

  // Outer emerald ring
  ctx.fillStyle = '#16A34A';
  ctx.strokeStyle = isDark ? '#0F172A' : '#FFFFFF';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(0, 0, 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Facing direction chevron
  const angle =
    spawn.dir === 'N'
      ? -Math.PI / 2
      : spawn.dir === 'S'
      ? Math.PI / 2
      : spawn.dir === 'W'
      ? Math.PI
      : 0;
  ctx.save();
  ctx.rotate(angle);
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.moveTo(4.2, 0);
  ctx.lineTo(-2.4, -3.2);
  ctx.lineTo(-1.2, 0);
  ctx.lineTo(-2.4, 3.2);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  if (!compact) {
    ctx.font = '600 7.5px "JetBrains Mono", monospace';
    const text = `SPAWN ${spawn.dir}`;
    const w = ctx.measureText(text).width;
    ctx.fillStyle = '#15803D';
    ctx.fillRect(-w / 2 - 3, 9, w + 6, 10.5);
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 0, 14.4);
  }
  ctx.restore();
}

function drawPortalMarker(
  ctx: CanvasRenderingContext2D,
  portal: AreaPortal,
  targetCode: string,
  isDark: boolean
) {
  ctx.save();
  ctx.translate(portal.x, portal.y);

  // Purple diamond gateway marker
  ctx.fillStyle = '#7C3AED';
  ctx.strokeStyle = isDark ? '#0F172A' : '#FFFFFF';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(0, -6.5);
  ctx.lineTo(6.5, 0);
  ctx.lineTo(0, 6.5);
  ctx.lineTo(-6.5, 0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Inner dot
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(-1.5, -1.5, 3, 3);

  // Compact label
  ctx.font = '600 7.5px "JetBrains Mono", monospace';
  const label = `${portal.id}→${targetCode}`;
  const w = ctx.measureText(label).width;
  ctx.fillStyle = isDark ? 'rgba(88, 28, 135, 0.92)' : '#6D28D9';
  ctx.fillRect(-w / 2 - 3, -18, w + 6, 10.5);
  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 0, -12.6);

  ctx.restore();
}

export function renderBlueprintToCanvas(
  ctx: CanvasRenderingContext2D,
  doc: LayoutDocument,
  analysis: RasterAnalysis,
  options: {
    surface: 'paper' | 'slate';
    outlineOnly: boolean;
    showGrid: boolean;
    showMergedOutline: boolean;
    showIntersections: boolean;
    showItems: boolean;
    selectedZoneId: string | null;
    scale: number;
    targetCodeById?: Map<string, string>;
    draftBox?: { tool: 'rect' | 'chamfer' | 'ellipse'; start: Point; current: Point; op: BooleanOp } | null;
    draftPoly?: { tool: 'polygon' | 'corridor' | 'carve-poly'; points: Point[]; cursor: Point | null; op: BooleanOp } | null;
  }
) {
  const {
    surface,
    outlineOnly,
    showGrid,
    showMergedOutline,
    showIntersections,
    showItems,
    selectedZoneId,
    scale,
    targetCodeById,
    draftBox,
    draftPoly,
  } = options;

  const isDark = surface === 'slate';

  ctx.save();
  ctx.scale(scale, scale);

  // Background drafting surface
  ctx.fillStyle = outlineOnly
    ? isDark
      ? '#0B0E14'
      : '#F8FAFC'
    : isDark
    ? '#11151C'
    : '#FFFFFF';
  ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

  // OUTLINE-ONLY MAP VIEW (Clean Real Game Map Silhouette)
  if (outlineOnly) {
    // Fill solid playable composite interior cleanly so map silhouette reads like a real game minimap
    ctx.fillStyle = isDark ? '#1A2230' : '#FFFFFF';
    for (let gy = 0; gy < RASTER_H; gy++) {
      let runStart = -1;
      const rowOff = gy * RASTER_W;
      for (let gx = 0; gx <= RASTER_W; gx++) {
        const solid = gx < RASTER_W && analysis.composite[rowOff + gx] > 0;
        if (solid) {
          if (runStart === -1) runStart = gx;
        } else if (runStart !== -1) {
          ctx.fillRect(
            runStart * RASTER_STEP,
            gy * RASTER_STEP,
            (gx - runStart) * RASTER_STEP,
            RASTER_STEP
          );
          runStart = -1;
        }
      }
    }

    // Crisp pixel-art perimeter outline
    if (analysis.outlineEdges.length > 0) {
      ctx.save();
      ctx.strokeStyle = isDark ? '#F8FAFC' : '#0F172A';
      ctx.lineWidth = 2;
      ctx.lineCap = 'square';
      ctx.beginPath();
      for (const edge of analysis.outlineEdges) {
        ctx.moveTo(edge.x1, edge.y1);
        ctx.lineTo(edge.x2, edge.y2);
      }
      ctx.stroke();
      ctx.restore();
    }

    // Keep player spawn & load-screen portals visible on the real map view
    for (const p of doc.portals ?? []) {
      const code = targetCodeById?.get(p.targetBlueprintId) ?? '?';
      drawPortalMarker(ctx, p, code, isDark);
    }
    if (doc.spawn) {
      drawPlayerSpawn(ctx, doc.spawn, isDark, false);
    }

    // Outer frame border
    ctx.strokeStyle = isDark ? 'rgba(148, 163, 184, 0.25)' : 'rgba(15, 23, 42, 0.16)';
    ctx.lineWidth = 1 / scale;
    ctx.strokeRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    ctx.restore();
    return;
  }

  // Crisp 640x360 grid
  if (showGrid) {
    const minor = Math.max(4, doc.tileSize);
    const major = minor * 4;

    ctx.lineWidth = 1 / scale;
    ctx.beginPath();
    ctx.strokeStyle = isDark ? 'rgba(148, 163, 184, 0.08)' : 'rgba(15, 23, 42, 0.05)';
    for (let x = minor; x < CANVAS_WIDTH; x += minor) {
      if (x % major === 0) continue;
      ctx.moveTo(x, 0);
      ctx.lineTo(x, CANVAS_HEIGHT);
    }
    for (let y = minor; y < CANVAS_HEIGHT; y += minor) {
      if (y % major === 0) continue;
      ctx.moveTo(0, y);
      ctx.lineTo(CANVAS_WIDTH, y);
    }
    ctx.stroke();

    ctx.beginPath();
    ctx.strokeStyle = isDark ? 'rgba(148, 163, 184, 0.17)' : 'rgba(15, 23, 42, 0.11)';
    for (let x = major; x < CANVAS_WIDTH; x += major) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, CANVAS_HEIGHT);
    }
    for (let y = major; y < CANVAS_HEIGHT; y += major) {
      ctx.moveTo(0, y);
      ctx.lineTo(CANVAS_WIDTH, y);
    }
    ctx.stroke();
  }

  // Subtle diagonal hatch patterns for carved zones & intersections
  const makeHatch = (color: string, reverse = false) => {
    const pCanvas = document.createElement('canvas');
    pCanvas.width = 8;
    pCanvas.height = 8;
    const pCtx = pCanvas.getContext('2d');
    if (pCtx) {
      pCtx.strokeStyle = color;
      pCtx.lineWidth = 1;
      pCtx.beginPath();
      if (reverse) {
        pCtx.moveTo(0, 0);
        pCtx.lineTo(8, 8);
      } else {
        pCtx.moveTo(0, 8);
        pCtx.lineTo(8, 0);
      }
      pCtx.stroke();
    }
    return ctx.createPattern(pCanvas, 'repeat');
  };

  const carvePattern = makeHatch(
    isDark ? 'rgba(248, 113, 113, 0.35)' : 'rgba(220, 38, 38, 0.28)',
    false
  );
  const ixPattern = makeHatch(
    isDark ? 'rgba(96, 165, 250, 0.42)' : 'rgba(37, 99, 235, 0.32)',
    true
  );

  const visibleZones = doc.zones.filter((z) => !z.hidden);

  // Draw individual zone shapes
  for (const z of visibleZones) {
    const meta = CATEGORY_META[z.category];
    const isSelected = z.id === selectedZoneId;
    const strokeColor = z.op === 'carve' ? (isDark ? '#F87171' : '#DC2626') : meta.stroke;
    const fillStyle =
      z.op === 'carve'
        ? carvePattern || 'rgba(220,38,38,0.12)'
        : isDark
        ? meta.fillSlate
        : meta.fillPaper;

    ctx.save();
    if (z.op === 'carve') {
      ctx.setLineDash([4, 3]);
    }
    ctx.strokeStyle = isSelected ? (isDark ? '#FFFFFF' : '#0F172A') : strokeColor;
    ctx.lineWidth = isSelected ? 1.75 : 1.1;
    ctx.fillStyle = fillStyle;

    if (z.shape === 'rect') {
      ctx.fillRect(z.x, z.y, z.w, z.h);
      ctx.strokeRect(z.x, z.y, z.w, z.h);
    } else if (z.shape === 'ellipse') {
      ctx.beginPath();
      ctx.ellipse(z.x + z.w / 2, z.y + z.h / 2, z.w / 2, z.h / 2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (z.shape === 'corridor' && z.points && z.points.length >= 2) {
      const cw = z.corridorWidth ?? 24;
      ctx.beginPath();
      ctx.moveTo(z.points[0].x, z.points[0].y);
      for (let i = 1; i < z.points.length; i++) {
        ctx.lineTo(z.points[i].x, z.points[i].y);
      }
      ctx.lineCap = 'square';
      ctx.lineJoin = 'miter';
      ctx.lineWidth = cw;
      ctx.strokeStyle = isDark ? meta.fillSlate : meta.fillPaper;
      ctx.stroke();

      ctx.setLineDash([3, 3]);
      ctx.lineWidth = isSelected ? 1.6 : 1;
      ctx.strokeStyle = isSelected ? (isDark ? '#FFFFFF' : '#0F172A') : strokeColor;
      ctx.stroke();
    } else {
      const verts = getZoneVertices(z);
      if (verts.length >= 3) {
        ctx.beginPath();
        ctx.moveTo(verts[0].x, verts[0].y);
        for (let i = 1; i < verts.length; i++) {
          ctx.lineTo(verts[i].x, verts[i].y);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  // Highlight detected intersections
  if (showIntersections) {
    for (const ix of analysis.intersections) {
      ctx.save();
      ctx.fillStyle = ixPattern || 'rgba(37, 99, 235, 0.2)';
      ctx.fillRect(ix.bbox.x, ix.bbox.y, ix.bbox.w, ix.bbox.h);
      ctx.strokeStyle =
        ix.relation === 'carve'
          ? isDark
            ? 'rgba(248, 113, 113, 0.75)'
            : 'rgba(220, 38, 38, 0.6)'
          : isDark
          ? 'rgba(96, 165, 250, 0.75)'
          : 'rgba(37, 99, 235, 0.65)';
      ctx.lineWidth = 0.85;
      ctx.setLineDash([2, 2]);
      ctx.strokeRect(ix.bbox.x, ix.bbox.y, ix.bbox.w, ix.bbox.h);

      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(ix.centroid.x - 3, ix.centroid.y);
      ctx.lineTo(ix.centroid.x + 3, ix.centroid.y);
      ctx.moveTo(ix.centroid.x, ix.centroid.y - 3);
      ctx.lineTo(ix.centroid.x, ix.centroid.y + 3);
      ctx.stroke();
      ctx.restore();
    }
  }

  // Merged pixel-snapped silhouette outline across intersecting shapes
  if (showMergedOutline && analysis.outlineEdges.length > 0) {
    ctx.save();
    ctx.strokeStyle = isDark ? '#F8FAFC' : '#0F172A';
    ctx.lineWidth = 2;
    ctx.lineCap = 'square';
    ctx.beginPath();
    for (const edge of analysis.outlineEdges) {
      ctx.moveTo(edge.x1, edge.y1);
      ctx.lineTo(edge.x2, edge.y2);
    }
    ctx.stroke();
    ctx.restore();
  }

  // Zone ID labels & optional item markers
  for (const z of visibleZones) {
    const b = getZoneBBox(z);
    const cx = Math.round(b.x + b.w / 2);
    const cy = Math.round(b.y + b.h / 2);
    const isSelected = z.id === selectedZoneId;

    if (showItems && z.items.length > 0) {
      z.items.forEach((item, idx) => {
        const pt = resolveItemPoint(z, item.anchor, item.pos, idx);
        ctx.save();
        const markerColor =
          item.kind === 'enemy'
            ? '#DC2626'
            : item.kind === 'loot'
            ? '#D97706'
            : item.kind === 'spawn'
            ? '#16A34A'
            : item.kind === 'door' || item.kind === 'trigger'
            ? '#7C3AED'
            : '#2563EB';

        ctx.fillStyle = isDark ? '#11151C' : '#FFFFFF';
        ctx.strokeStyle = markerColor;
        ctx.lineWidth = 1.25;
        ctx.fillRect(pt.x - 3, pt.y - 3, 6, 6);
        ctx.strokeRect(pt.x - 3, pt.y - 3, 6, 6);

        if (isSelected) {
          ctx.font = '500 7.5px "JetBrains Mono", monospace';
          ctx.fillStyle = isDark ? '#E2E8F0' : '#0F172A';
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillText(`${item.id} ${item.name}`, pt.x + 5, pt.y);
        }
        ctx.restore();
      });
    }

    ctx.save();
    ctx.font = '600 9.5px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const label = z.op === 'carve' ? `${z.id} (carve)` : z.id;
    const textW = ctx.measureText(label).width;
    ctx.fillStyle = isDark ? 'rgba(17, 21, 28, 0.78)' : 'rgba(255, 255, 255, 0.84)';
    ctx.fillRect(cx - textW / 2 - 3, cy - 6, textW + 6, 12);
    ctx.fillStyle =
      z.op === 'carve'
        ? isDark
          ? '#FCA5A5'
          : '#B91C1C'
        : isSelected
        ? '#2563EB'
        : isDark
        ? '#F1F5F9'
        : '#0F172A';
    ctx.fillText(label, cx, cy + 0.5);

    if (b.w >= 72 && b.h >= 44) {
      ctx.font = '500 7.5px "DM Sans", sans-serif';
      const shortName = z.name.length > 22 ? `${z.name.slice(0, 20)}…` : z.name;
      ctx.fillStyle = isDark ? 'rgba(203, 213, 225, 0.82)' : 'rgba(51, 65, 85, 0.85)';
      ctx.fillText(shortName, cx, cy + 11);
    }
    ctx.restore();
  }

  // Draw Load-Screen Portals & Player Spawn Marker
  for (const p of doc.portals ?? []) {
    const code = targetCodeById?.get(p.targetBlueprintId) ?? '?';
    drawPortalMarker(ctx, p, code, isDark);
  }
  if (doc.spawn) {
    drawPlayerSpawn(ctx, doc.spawn, isDark, false);
  }

  // Selection handles + editable edge midpoints for polygons/corridors
  const selected = visibleZones.find((z) => z.id === selectedZoneId);
  if (selected) {
    ctx.save();
    const b = getZoneBBox(selected);
    ctx.strokeStyle = '#2563EB';
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 2]);
    ctx.strokeRect(b.x - 1, b.y - 1, b.w + 2, b.h + 2);
    ctx.setLineDash([]);

    const dimText = `${b.x},${b.y} · ${b.w}×${b.h}px`;
    ctx.font = '500 8px "JetBrains Mono", monospace';
    const dw = ctx.measureText(dimText).width;
    const labelY = b.y > 16 ? b.y - 11 : b.y + b.h + 10;
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(b.x, labelY - 6, dw + 6, 11);
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(dimText, b.x + 3, labelY);

    if ((selected.shape === 'polygon' || selected.shape === 'corridor') && selected.points) {
      // Edge midpoint insert handles
      const mids = getEdgeMidpoints(selected);
      for (const m of mids) {
        ctx.fillStyle = isDark ? '#1E293B' : '#EFF6FF';
        ctx.strokeStyle = '#2563EB';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(m.x, m.y, 3.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      // Corner vertices
      for (const p of selected.points) {
        ctx.fillStyle = '#FFFFFF';
        ctx.strokeStyle = selected.op === 'carve' ? '#DC2626' : '#2563EB';
        ctx.lineWidth = 1.5;
        ctx.fillRect(p.x - 3.5, p.y - 3.5, 7, 7);
        ctx.strokeRect(p.x - 3.5, p.y - 3.5, 7, 7);
      }
    } else {
      const handles: Point[] = [
        { x: b.x, y: b.y },
        { x: b.x + b.w / 2, y: b.y },
        { x: b.x + b.w, y: b.y },
        { x: b.x + b.w, y: b.y + b.h / 2 },
        { x: b.x + b.w, y: b.y + b.h },
        { x: b.x + b.w / 2, y: b.y + b.h },
        { x: b.x, y: b.y + b.h },
        { x: b.x, y: b.y + b.h / 2 },
      ];
      for (const h of handles) {
        ctx.fillStyle = '#FFFFFF';
        ctx.strokeStyle = '#2563EB';
        ctx.lineWidth = 1.25;
        ctx.fillRect(h.x - 3, h.y - 3, 6, 6);
        ctx.strokeRect(h.x - 3, h.y - 3, 6, 6);
      }
    }
    ctx.restore();
  }

  // Active box drawing preview
  if (draftBox) {
    const x = Math.min(draftBox.start.x, draftBox.current.x);
    const y = Math.min(draftBox.start.y, draftBox.current.y);
    const w = Math.abs(draftBox.current.x - draftBox.start.x);
    const h = Math.abs(draftBox.current.y - draftBox.start.y);
    ctx.save();
    ctx.strokeStyle = draftBox.op === 'carve' ? '#DC2626' : '#2563EB';
    ctx.fillStyle = draftBox.op === 'carve' ? 'rgba(220,38,38,0.12)' : 'rgba(37,99,235,0.12)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 3]);
    if (draftBox.tool === 'ellipse') {
      ctx.beginPath();
      ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (draftBox.tool === 'chamfer' && w >= 16 && h >= 16) {
      const c = Math.round(Math.min(w, h) * 0.24);
      ctx.beginPath();
      ctx.moveTo(x + c, y);
      ctx.lineTo(x + w - c, y);
      ctx.lineTo(x + w, y + c);
      ctx.lineTo(x + w, y + h - c);
      ctx.lineTo(x + w - c, y + h);
      ctx.lineTo(x + c, y + h);
      ctx.lineTo(x, y + h - c);
      ctx.lineTo(x, y + c);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else {
      ctx.fillRect(x, y, w, h);
      ctx.strokeRect(x, y, w, h);
    }
    ctx.setLineDash([]);
    ctx.font = '600 8.5px "JetBrains Mono", monospace';
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(x, Math.max(2, y - 13), 58, 11);
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${w}×${h}px`, x + 3, Math.max(7.5, y - 7.5));
    ctx.restore();
  }

  // Active polygon / corridor / custom carve drafting preview
  if (draftPoly && draftPoly.points.length > 0) {
    const isCarve = draftPoly.tool === 'carve-poly' || draftPoly.op === 'carve';
    ctx.save();
    if (draftPoly.tool === 'corridor') {
      ctx.strokeStyle = isCarve ? 'rgba(220,38,38,0.18)' : 'rgba(37,99,235,0.18)';
      ctx.lineWidth = 24;
      ctx.lineCap = 'square';
      ctx.beginPath();
      ctx.moveTo(draftPoly.points[0].x, draftPoly.points[0].y);
      for (let i = 1; i < draftPoly.points.length; i++) {
        ctx.lineTo(draftPoly.points[i].x, draftPoly.points[i].y);
      }
      if (draftPoly.cursor) ctx.lineTo(draftPoly.cursor.x, draftPoly.cursor.y);
      ctx.stroke();
    }
    ctx.strokeStyle = isCarve ? '#DC2626' : '#2563EB';
    ctx.fillStyle = isCarve ? 'rgba(220,38,38,0.12)' : 'rgba(37,99,235,0.08)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(draftPoly.points[0].x, draftPoly.points[0].y);
    for (let i = 1; i < draftPoly.points.length; i++) {
      ctx.lineTo(draftPoly.points[i].x, draftPoly.points[i].y);
    }
    if (draftPoly.cursor) {
      ctx.lineTo(draftPoly.cursor.x, draftPoly.cursor.y);
    }
    if (draftPoly.tool !== 'corridor' && draftPoly.points.length >= 2) {
      ctx.closePath();
      ctx.fill();
    }
    ctx.stroke();
    ctx.setLineDash([]);
    for (let i = 0; i < draftPoly.points.length; i++) {
      const p = draftPoly.points[i];
      ctx.fillStyle = i === 0 ? (isCarve ? '#DC2626' : '#2563EB') : '#FFFFFF';
      ctx.strokeStyle = isCarve ? '#DC2626' : '#2563EB';
      ctx.lineWidth = 1.5;
      ctx.fillRect(p.x - 3.5, p.y - 3.5, 7, 7);
      ctx.strokeRect(p.x - 3.5, p.y - 3.5, 7, 7);
    }
    ctx.restore();
  }

  // Outer 640x360 frame border
  ctx.strokeStyle = isDark ? 'rgba(148, 163, 184, 0.3)' : 'rgba(15, 23, 42, 0.2)';
  ctx.lineWidth = 1 / scale;
  ctx.strokeRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

  ctx.restore();
}

export function exportBlueprintPngDataUrl(
  doc: LayoutDocument,
  analysis: RasterAnalysis,
  surface: 'paper' | 'slate' = 'paper',
  scale = 2,
  outlineOnly = false
): string {
  const off = document.createElement('canvas');
  off.width = CANVAS_WIDTH * scale;
  off.height = CANVAS_HEIGHT * scale;
  const ctx = off.getContext('2d');
  if (!ctx) return '';
  renderBlueprintToCanvas(ctx, doc, analysis, {
    surface,
    outlineOnly,
    showGrid: !outlineOnly,
    showMergedOutline: true,
    showIntersections: !outlineOnly,
    showItems: !outlineOnly,
    selectedZoneId: null,
    scale,
  });
  return off.toDataURL('image/png');
}

export const BlueprintCanvas: React.FC<BlueprintCanvasProps> = ({
  doc,
  blueprints,
  analysis,
  selectedZoneId,
  onSelectZone,
  onUpdateZone,
  onAddZone,
  onUpdateSpawn,
  onAddPortal,
  onUpdatePortal,
  onFollowPortal,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  canvasSurface,
  onToggleSurface,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [tool, setTool] = useState<CanvasTool>('select');
  const [drawOp, setDrawOp] = useState<BooleanOp>('add');
  const [gridSnap, setGridSnap] = useState<number>(8);
  const [zoom, setZoom] = useState<number | 'fit'>('fit');
  const [outlineOnly, setOutlineOnly] = useState(false);
  const [showGrid, setShowGrid] = useState(true);
  const [showMergedOutline, setShowMergedOutline] = useState(true);
  const [showIntersections, setShowIntersections] = useState(true);
  const [showItems, setShowItems] = useState(true);
  const [showHeatmap, setShowHeatmap] = useState(false);
  const [heatmapMode, setHeatmapMode] = useState<HeatmapMode>('combined');
  const [cursorPt, setCursorPt] = useState<Point | null>(null);
  const [drag, setDrag] = useState<DragState>({ kind: 'none' });
  const [polyPoints, setPolyPoints] = useState<Point[]>([]);

  const targetCodeById = useMemo(() => {
    const m = new Map<string, string>();
    for (const bp of blueprints) m.set(bp.id, bp.code);
    return m;
  }, [blueprints]);

  const computedHeatmap = useMemo(
    () => (showHeatmap && !outlineOnly ? computeHeatmapField(doc, analysis, heatmapMode) : null),
    [analysis, doc, heatmapMode, outlineOnly, showHeatmap]
  );

  const selectedZone = useMemo(
    () => doc.zones.find((z) => z.id === selectedZoneId && !z.hidden) ?? null,
    [doc.zones, selectedZoneId]
  );

  const toVirtualPoint = useCallback(
    (e: React.MouseEvent<HTMLCanvasElement>): Point => {
      const rect = e.currentTarget.getBoundingClientRect();
      const rawX = ((e.clientX - rect.left) / rect.width) * CANVAS_WIDTH;
      const rawY = ((e.clientY - rect.top) / rect.height) * CANVAS_HEIGHT;
      return {
        x: clamp(snap(rawX, gridSnap), 0, CANVAS_WIDTH),
        y: clamp(snap(rawY, gridSnap), 0, CANVAS_HEIGHT),
      };
    },
    [gridSnap]
  );

  const toExactPoint = useCallback((e: React.MouseEvent<HTMLCanvasElement>): Point => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: clamp(((e.clientX - rect.left) / rect.width) * CANVAS_WIDTH, 0, CANVAS_WIDTH),
      y: clamp(((e.clientY - rect.top) / rect.height) * CANVAS_HEIGHT, 0, CANVAS_HEIGHT),
    };
  }, []);

  const finalizePoly = useCallback(
    (pts: Point[], modeTool: 'polygon' | 'corridor' | 'carve-poly') => {
      const minPts = modeTool === 'corridor' ? 2 : 3;
      if (pts.length < minPts) {
        setPolyPoints([]);
        return;
      }
      const id = nextZoneId(doc.zones);
      const isCarve = modeTool === 'carve-poly' || drawOp === 'carve';
      const shape: ZoneShape['shape'] = modeTool === 'corridor' ? 'corridor' : 'polygon';
      const zone: ZoneShape = {
        id,
        name: isCarve
          ? `Custom Carve ${id}`
          : modeTool === 'corridor'
          ? `Corridor ${id}`
          : `Custom Zone ${id}`,
        category: modeTool === 'corridor' ? 'corridor' : isCarve ? 'hazard' : 'room',
        op: isCarve ? 'carve' : 'add',
        shape,
        x: 0,
        y: 0,
        w: 0,
        h: 0,
        points: pts,
        corridorWidth: modeTool === 'corridor' ? 24 : undefined,
        elevation: 0,
        notes: isCarve ? 'Custom polygon cutout carved out of intersecting zones.' : '',
        items: [],
      };
      Object.assign(zone, getZoneBBox(zone));
      onAddZone(zone);
      onSelectZone(zone.id);
      setPolyPoints([]);
      setTool('select');
    },
    [doc.zones, drawOp, onAddZone, onSelectZone]
  );

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }
      if (e.key === 'Escape') {
        setPolyPoints([]);
        setDrag({ kind: 'none' });
        setTool('select');
      } else if (
        e.key === 'Enter' &&
        (tool === 'polygon' || tool === 'corridor' || tool === 'carve-poly') &&
        polyPoints.length >= 2
      ) {
        finalizePoly(polyPoints, tool);
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) onRedo();
        else onUndo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [finalizePoly, onRedo, onUndo, polyPoints, tool]);

  // Render crisp 2x canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const scale = 2;
    if (canvas.width !== CANVAS_WIDTH * scale || canvas.height !== CANVAS_HEIGHT * scale) {
      canvas.width = CANVAS_WIDTH * scale;
      canvas.height = CANVAS_HEIGHT * scale;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    renderBlueprintToCanvas(ctx, doc, analysis, {
      surface: canvasSurface,
      outlineOnly,
      showGrid,
      showMergedOutline,
      showIntersections,
      showItems,
      selectedZoneId: outlineOnly ? null : selectedZoneId,
      scale,
      targetCodeById,
      draftBox:
        drag.kind === 'draw-box'
          ? { tool: drag.tool, start: drag.start, current: drag.current, op: drawOp }
          : null,
      draftPoly:
        (tool === 'polygon' || tool === 'corridor' || tool === 'carve-poly') &&
        polyPoints.length > 0
          ? { tool, points: polyPoints, cursor: cursorPt, op: drawOp }
          : null,
    });
  }, [
    analysis,
    canvasSurface,
    cursorPt,
    doc,
    drag,
    drawOp,
    outlineOnly,
    polyPoints,
    selectedZoneId,
    showGrid,
    showIntersections,
    showItems,
    showMergedOutline,
    targetCodeById,
    tool,
  ]);

  const hitTestHandles = (pt: Point, zone: ZoneShape) => {
    const tol = 7;
    if ((zone.shape === 'polygon' || zone.shape === 'corridor') && zone.points) {
      for (let i = 0; i < zone.points.length; i++) {
        const vp = zone.points[i];
        if (Math.abs(pt.x - vp.x) <= tol && Math.abs(pt.y - vp.y) <= tol) {
          return { type: 'vertex' as const, index: i };
        }
      }
      const mids = getEdgeMidpoints(zone);
      for (const m of mids) {
        if (Math.hypot(pt.x - m.x, pt.y - m.y) <= tol) {
          return { type: 'midpoint' as const, insertAt: m.insertAt, x: m.x, y: m.y };
        }
      }
      return null;
    }
    const b = getZoneBBox(zone);
    const handles: Array<{ id: 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w'; x: number; y: number }> = [
      { id: 'nw', x: b.x, y: b.y },
      { id: 'n', x: b.x + b.w / 2, y: b.y },
      { id: 'ne', x: b.x + b.w, y: b.y },
      { id: 'e', x: b.x + b.w, y: b.y + b.h / 2 },
      { id: 'se', x: b.x + b.w, y: b.y + b.h },
      { id: 's', x: b.x + b.w / 2, y: b.y + b.h },
      { id: 'sw', x: b.x, y: b.y + b.h },
      { id: 'w', x: b.x, y: b.y + b.h / 2 },
    ];
    for (const h of handles) {
      if (Math.abs(pt.x - h.x) <= tol && Math.abs(pt.y - h.y) <= tol) {
        return { type: 'resize' as const, handle: h.id };
      }
    }
    return null;
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const snappedPt = toVirtualPoint(e);
    const exactPt = toExactPoint(e);

    if (tool === 'spawn') {
      onUpdateSpawn({ ...doc.spawn, x: snappedPt.x, y: snappedPt.y }, true);
      setTool('select');
      return;
    }

    if (tool === 'portal') {
      const otherBp = blueprints.find((b) => b.id !== doc.id) ?? doc;
      const pid = nextPortalId(doc.portals ?? []);
      onAddPortal({
        id: pid,
        label: otherBp.id === doc.id ? `Load Trigger ${pid}` : `To ${otherBp.title}`,
        x: snappedPt.x,
        y: snappedPt.y,
        targetBlueprintId: otherBp.id,
        transition: 'door',
      });
      setTool('select');
      return;
    }

    if (tool === 'polygon' || tool === 'corridor' || tool === 'carve-poly') {
      if (
        (tool === 'polygon' || tool === 'carve-poly') &&
        polyPoints.length >= 3 &&
        Math.hypot(snappedPt.x - polyPoints[0].x, snappedPt.y - polyPoints[0].y) <= 10
      ) {
        finalizePoly(polyPoints, tool);
        return;
      }
      setPolyPoints((prev) => [...prev, snappedPt]);
      return;
    }

    if (tool === 'rect' || tool === 'chamfer' || tool === 'ellipse') {
      setDrag({ kind: 'draw-box', tool, start: snappedPt, current: snappedPt });
      return;
    }

    // Select mode: first check Spawn marker
    if (doc.spawn && Math.hypot(exactPt.x - doc.spawn.x, exactPt.y - doc.spawn.y) <= 10) {
      setDrag({ kind: 'spawn' });
      return;
    }

    // Check Portal markers
    for (const p of doc.portals ?? []) {
      if (Math.hypot(exactPt.x - p.x, exactPt.y - p.y) <= 10) {
        setDrag({ kind: 'portal', portalId: p.id });
        return;
      }
    }

    if (outlineOnly) return;

    // Check handles of currently selected zone
    if (selectedZone && !selectedZone.locked) {
      const handleHit = hitTestHandles(exactPt, selectedZone);
      if (handleHit?.type === 'vertex' && selectedZone.points) {
        // Alt-click removes a vertex if polygon has >3 or corridor has >2
        const minPts = selectedZone.shape === 'polygon' ? 3 : 2;
        if (e.altKey && selectedZone.points.length > minPts) {
          const nextPts = selectedZone.points.filter((_, idx) => idx !== handleHit.index);
          const updated: ZoneShape = { ...selectedZone, points: nextPts };
          Object.assign(updated, getZoneBBox(updated));
          onUpdateZone(updated, true);
          return;
        }
        setDrag({
          kind: 'vertex',
          zoneId: selectedZone.id,
          vertexIndex: handleHit.index,
          origZone: structuredClone(selectedZone),
        });
        return;
      }
      if (handleHit?.type === 'midpoint' && selectedZone.points) {
        // Insert new vertex on the edge and immediately start dragging it!
        const nextPts = [...selectedZone.points];
        nextPts.splice(handleHit.insertAt, 0, { x: snappedPt.x, y: snappedPt.y });
        const inserted: ZoneShape = { ...selectedZone, points: nextPts };
        Object.assign(inserted, getZoneBBox(inserted));
        onUpdateZone(inserted, false);
        setDrag({
          kind: 'vertex',
          zoneId: inserted.id,
          vertexIndex: handleHit.insertAt,
          origZone: structuredClone(inserted),
        });
        return;
      }
      if (handleHit?.type === 'resize') {
        setDrag({
          kind: 'resize',
          zoneId: selectedZone.id,
          handle: handleHit.handle,
          startMouse: snappedPt,
          origZone: structuredClone(selectedZone),
        });
        return;
      }
    }

    // Hit test zones topmost-first
    const visible = doc.zones.filter((z) => !z.hidden);
    for (let i = visible.length - 1; i >= 0; i--) {
      const z = visible[i];
      if (pointInZone(exactPt.x, exactPt.y, z)) {
        onSelectZone(z.id);
        if (!z.locked) {
          setDrag({
            kind: 'move',
            zoneId: z.id,
            startMouse: snappedPt,
            origZone: structuredClone(z),
          });
        }
        return;
      }
    }

    onSelectZone(null);
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const pt = toVirtualPoint(e);
    setCursorPt(pt);

    if (drag.kind === 'none') return;

    if (drag.kind === 'spawn') {
      onUpdateSpawn({ ...doc.spawn, x: pt.x, y: pt.y }, false);
      return;
    }

    if (drag.kind === 'portal') {
      const p = (doc.portals ?? []).find((item) => item.id === drag.portalId);
      if (p) onUpdatePortal({ ...p, x: pt.x, y: pt.y }, false);
      return;
    }

    if (drag.kind === 'draw-box') {
      setDrag({ ...drag, current: pt });
      return;
    }

    if (drag.kind === 'move') {
      const dx = pt.x - drag.startMouse.x;
      const dy = pt.y - drag.startMouse.y;
      const moved = moveZoneBy(drag.origZone, dx, dy, gridSnap);
      onUpdateZone(moved, false);
      return;
    }

    if (drag.kind === 'vertex' && drag.origZone.points) {
      const nextPts = drag.origZone.points.map((p, idx) =>
        idx === drag.vertexIndex ? { x: pt.x, y: pt.y } : p
      );
      const updated: ZoneShape = { ...drag.origZone, points: nextPts };
      Object.assign(updated, getZoneBBox(updated));
      onUpdateZone(updated, false);
      return;
    }

    if (drag.kind === 'resize') {
      const o = drag.origZone;
      let x = o.x;
      let y = o.y;
      let w = o.w;
      let h = o.h;
      const minSize = Math.max(16, gridSnap * 2);

      if (drag.handle.includes('e')) {
        w = clamp(pt.x - o.x, minSize, CANVAS_WIDTH - o.x);
      }
      if (drag.handle.includes('s')) {
        h = clamp(pt.y - o.y, minSize, CANVAS_HEIGHT - o.y);
      }
      if (drag.handle.includes('w')) {
        const right = o.x + o.w;
        const nx = clamp(pt.x, 0, right - minSize);
        x = nx;
        w = right - nx;
      }
      if (drag.handle.includes('n')) {
        const bottom = o.y + o.h;
        const ny = clamp(pt.y, 0, bottom - minSize);
        y = ny;
        h = bottom - ny;
      }
      onUpdateZone({ ...o, x, y, w, h }, false);
    }
  };

  const handleMouseUp = () => {
    if (drag.kind === 'spawn') {
      onUpdateSpawn(doc.spawn, true);
      setDrag({ kind: 'none' });
      return;
    }
    if (drag.kind === 'portal') {
      const p = (doc.portals ?? []).find((item) => item.id === drag.portalId);
      if (p) onUpdatePortal(p, true);
      setDrag({ kind: 'none' });
      return;
    }
    if (drag.kind === 'draw-box') {
      const x = Math.min(drag.start.x, drag.current.x);
      const y = Math.min(drag.start.y, drag.current.y);
      const w = Math.abs(drag.current.x - drag.start.x);
      const h = Math.abs(drag.current.y - drag.start.y);
      if (w >= 12 && h >= 12) {
        const id = nextZoneId(doc.zones);
        const newZone: ZoneShape = {
          id,
          name:
            drawOp === 'carve'
              ? `Carved Cutout ${id}`
              : drag.tool === 'ellipse'
              ? `Rotunda ${id}`
              : drag.tool === 'chamfer'
              ? `Chamber ${id}`
              : `Zone ${id}`,
          category: drawOp === 'carve' ? 'hazard' : 'room',
          op: drawOp,
          shape: drag.tool,
          x,
          y,
          w,
          h,
          chamfer: drag.tool === 'chamfer' ? snap(Math.min(w, h) * 0.22, gridSnap) : undefined,
          elevation: 0,
          notes: '',
          items: [],
        };
        onAddZone(newZone);
        onSelectZone(newZone.id);
        setTool('select');
      }
      setDrag({ kind: 'none' });
      return;
    }

    if (drag.kind === 'move' || drag.kind === 'resize' || drag.kind === 'vertex') {
      const latest = doc.zones.find((z) => z.id === drag.zoneId);
      if (latest) onUpdateZone(latest, true);
      setDrag({ kind: 'none' });
    }
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (
      (tool === 'polygon' || tool === 'corridor' || tool === 'carve-poly') &&
      polyPoints.length >= 2
    ) {
      const deduped =
        polyPoints.length > 2 &&
        polyPoints[polyPoints.length - 1].x === polyPoints[polyPoints.length - 2].x &&
        polyPoints[polyPoints.length - 1].y === polyPoints[polyPoints.length - 2].y
          ? polyPoints.slice(0, -1)
          : polyPoints;
      finalizePoly(deduped, tool);
      return;
    }

    // Double-click on a portal jumps straight through the load screen into target blueprint
    const exactPt = toExactPoint(e);
    for (const p of doc.portals ?? []) {
      if (Math.hypot(exactPt.x - p.x, exactPt.y - p.y) <= 12) {
        if (p.targetBlueprintId && p.targetBlueprintId !== doc.id) {
          onFollowPortal(p.targetBlueprintId);
        }
        return;
      }
    }
  };

  const handleContextMenu = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!selectedZone || (selectedZone.shape !== 'polygon' && selectedZone.shape !== 'corridor') || !selectedZone.points) {
      return;
    }
    const exactPt = toExactPoint(e);
    const minPts = selectedZone.shape === 'polygon' ? 3 : 2;
    if (selectedZone.points.length <= minPts) return;
    for (let i = 0; i < selectedZone.points.length; i++) {
      const vp = selectedZone.points[i];
      if (Math.abs(exactPt.x - vp.x) <= 8 && Math.abs(exactPt.y - vp.y) <= 8) {
        e.preventDefault();
        const nextPts = selectedZone.points.filter((_, idx) => idx !== i);
        const updated: ZoneShape = { ...selectedZone, points: nextPts };
        Object.assign(updated, getZoneBBox(updated));
        onUpdateZone(updated, true);
        return;
      }
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    const current = zoom === 'fit' ? 150 : zoom;
    const step = e.deltaY < 0 ? 25 : -25;
    setZoom(clamp(current + step, 50, 300));
  };

  const adjustZoom = (delta: number) => {
    const current = zoom === 'fit' ? 150 : zoom;
    setZoom(clamp(current + delta, 50, 300));
  };

  const shapeTools: Array<{ id: CanvasTool; label: string; icon: React.ReactNode }> = [
    { id: 'select', label: 'Select', icon: <MousePointer2 className="w-3.5 h-3.5" /> },
    { id: 'rect', label: 'Rect', icon: <Square className="w-3.5 h-3.5" /> },
    { id: 'chamfer', label: 'Chamfer', icon: <Hexagon className="w-3.5 h-3.5" /> },
    { id: 'ellipse', label: 'Ellipse', icon: <Circle className="w-3.5 h-3.5" /> },
    { id: 'polygon', label: 'Polygon', icon: <Pentagon className="w-3.5 h-3.5" /> },
    { id: 'corridor', label: 'Corridor', icon: <Route className="w-3.5 h-3.5" /> },
    { id: 'carve-poly', label: 'Carve Cut', icon: <Scissors className="w-3.5 h-3.5" /> },
    { id: 'spawn', label: 'Spawn', icon: <Compass className="w-3.5 h-3.5" /> },
    { id: 'portal', label: 'Portal', icon: <DoorOpen className="w-3.5 h-3.5" /> },
  ];

  const coveragePct = ((analysis.playableAreaPx / (CANVAS_WIDTH * CANVAS_HEIGHT)) * 100).toFixed(1);
  const canvasPixelWidth = zoom === 'fit' ? undefined : Math.round((CANVAS_WIDTH * zoom) / 100);

  return (
    <div className="flex flex-col flex-1 min-w-0 bg-[#F6F7F9]">
      {/* Drafting Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-2 bg-white border-b border-slate-200">
        {/* Shape & Marker Drawing Tools */}
        <div className="flex items-center gap-0.5 p-1 bg-slate-100 rounded-lg overflow-x-auto">
          {shapeTools.map((t) => {
            const active = tool === t.id;
            const accent =
              t.id === 'carve-poly'
                ? active
                  ? 'bg-white text-red-700 shadow-xs'
                  : 'text-red-700/80 hover:text-red-800'
                : t.id === 'spawn'
                ? active
                  ? 'bg-white text-emerald-700 shadow-xs'
                  : 'text-emerald-700/80 hover:text-emerald-800'
                : t.id === 'portal'
                ? active
                  ? 'bg-white text-violet-700 shadow-xs'
                  : 'text-violet-700/80 hover:text-violet-800'
                : active
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900';

            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setTool(t.id);
                  setPolyPoints([]);
                  if (t.id !== 'select') setOutlineOnly(false);
                }}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${accent}`}
              >
                {t.icon}
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        {/* Add/Carve + Snap + Zoom + Undo/Redo */}
        <div className="flex items-center gap-2.5 flex-wrap">
          <div className="flex items-center gap-0.5 p-1 bg-slate-100 rounded-lg" title="Boolean mode for box/ellipse/polygon shapes">
            <button
              type="button"
              onClick={() => setDrawOp('add')}
              className={`flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                drawOp === 'add' ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Plus className="w-3 h-3" />
              <span>Add</span>
            </button>
            <button
              type="button"
              onClick={() => setDrawOp('carve')}
              className={`flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                drawOp === 'carve' ? 'bg-white text-red-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Minus className="w-3 h-3" />
              <span>Carve</span>
            </button>
          </div>

          {/* Zoom Controls */}
          <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg">
            <button
              type="button"
              onClick={() => adjustZoom(-25)}
              title="Zoom out"
              className="p-1 text-slate-600 hover:text-slate-900 hover:bg-white rounded transition-colors"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setZoom(zoom === 'fit' ? 150 : 'fit')}
              title="Toggle Fit / 150%"
              className="px-2 py-0.5 text-xs font-mono tabular-nums font-medium text-slate-800 hover:bg-white rounded transition-colors whitespace-nowrap min-w-[46px]"
            >
              {zoom === 'fit' ? 'Fit' : `${zoom}%`}
            </button>
            <button
              type="button"
              onClick={() => adjustZoom(25)}
              title="Zoom in"
              className="p-1 text-slate-600 hover:text-slate-900 hover:bg-white rounded transition-colors"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>

          <select
            aria-label="Grid snap"
            value={gridSnap}
            onChange={(e) => setGridSnap(Number(e.target.value))}
            className="px-2 py-1 text-xs font-mono tabular-nums bg-white border border-slate-200 rounded-md text-slate-800 focus:outline-none focus:border-blue-500"
          >
            <option value={1}>1px snap</option>
            <option value={4}>4px snap</option>
            <option value={8}>8px snap</option>
            <option value={16}>16px snap</option>
            <option value={32}>32px snap</option>
          </select>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onUndo}
              disabled={!canUndo}
              title="Undo (Ctrl+Z)"
              className="p-1.5 rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onRedo}
              disabled={!canRedo}
              title="Redo (Ctrl+Shift+Z)"
              className="p-1.5 rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Main Zoomable Drafting Viewport */}
      <div
        onWheel={handleWheel}
        className="flex-1 flex flex-col p-4 lg:p-5 overflow-auto"
      >
        {/* Contextual Sculpt / Drawing Assistance Strip */}
        {(tool === 'polygon' || tool === 'corridor' || tool === 'carve-poly') && (
          <div className="mb-3 flex items-center justify-between gap-4 px-3.5 py-2 bg-white border border-slate-200 rounded-lg text-xs text-slate-700">
            <span>
              {tool === 'carve-poly'
                ? `Click custom polygon points to carve a shaped cutout directly out of existing rooms (${polyPoints.length} points). Double-click or press Enter to apply cutout.`
                : `Click on the 640×360 canvas to place ${tool === 'polygon' ? 'polygon vertices' : 'corridor waypoints'} (${polyPoints.length} placed). Double-click or press Enter to complete.`}
            </span>
            <div className="flex items-center gap-2 shrink-0">
              {polyPoints.length >= (tool === 'corridor' ? 2 : 3) && (
                <button
                  type="button"
                  onClick={() => finalizePoly(polyPoints, tool)}
                  className={`px-2.5 py-1 text-white font-medium rounded-md transition-colors whitespace-nowrap ${
                    tool === 'carve-poly'
                      ? 'bg-red-600 hover:bg-red-700'
                      : 'bg-blue-600 hover:bg-blue-700'
                  }`}
                >
                  {tool === 'carve-poly' ? 'Apply Cutout' : 'Finish Shape'}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setPolyPoints([]);
                  setTool('select');
                }}
                className="px-2.5 py-1 text-slate-600 hover:text-slate-900 font-medium whitespace-nowrap"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {(tool === 'spawn' || tool === 'portal') && (
          <div className="mb-3 flex items-center justify-between gap-4 px-3.5 py-2 bg-white border border-slate-200 rounded-lg text-xs text-slate-700">
            <span>
              {tool === 'spawn'
                ? 'Click anywhere on the 640×360 blueprint to set the Player Spawn location.'
                : 'Click anywhere on the 640×360 blueprint to place a Load-Screen Portal connecting to another area.'}
            </span>
            <button
              type="button"
              onClick={() => setTool('select')}
              className="text-slate-600 hover:text-slate-900 font-medium whitespace-nowrap"
            >
              Cancel
            </button>
          </div>
        )}

        {tool === 'select' && selectedZone && !outlineOnly && (
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-3 px-3.5 py-2 bg-white border border-slate-200 rounded-lg text-xs text-slate-600">
            <span className="truncate">
              <strong className="font-mono text-blue-700 mr-1.5">{selectedZone.id}</strong>
              {selectedZone.shape === 'polygon' || selectedZone.shape === 'corridor'
                ? 'Drag square vertices to reshape · Drag round midpoints to add new corners · Right-click or Alt-click a vertex to remove it.'
                : 'Drag handles to resize, or convert to an editable polygon to sculpt custom walls and alcoves.'}
            </span>
            <div className="flex items-center gap-2 shrink-0">
              {selectedZone.shape !== 'polygon' && selectedZone.shape !== 'corridor' && (
                <button
                  type="button"
                  onClick={() => onUpdateZone(convertZoneToPolygon(selectedZone), true)}
                  className="px-2.5 py-1 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-md transition-colors whitespace-nowrap"
                >
                  Convert to Editable Polygon
                </button>
              )}
              {(selectedZone.shape === 'polygon' || selectedZone.shape !== 'corridor') && (
                <button
                  type="button"
                  onClick={() => onUpdateZone(subdividePolygonEdges(selectedZone, gridSnap), true)}
                  className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap"
                >
                  Subdivide Edges
                </button>
              )}
            </div>
          </div>
        )}

        {/* Scrollable Zoom Stage */}
        <div className="flex-1 flex flex-col items-center justify-center min-h-[340px]">
          <div
            className="mx-auto transition-[width] duration-150"
            style={{
              width: canvasPixelWidth ? `${canvasPixelWidth}px` : '100%',
              maxWidth: canvasPixelWidth ? undefined : '1360px',
            }}
          >
            <div
              className={`relative w-full aspect-[16/9] rounded-lg overflow-hidden border transition-colors ${
                canvasSurface === 'slate'
                  ? 'border-slate-800 bg-[#11151C] shadow-sm'
                  : 'border-slate-300 bg-white shadow-xs'
              }`}
            >
              <canvas
                ref={canvasRef}
                onMouseDown={handleMouseDown}
                onMouseMove={handleMouseMove}
                onMouseUp={handleMouseUp}
                onMouseLeave={() => {
                  setCursorPt(null);
                  if (drag.kind !== 'none') handleMouseUp();
                }}
                onDoubleClick={handleDoubleClick}
                onContextMenu={handleContextMenu}
                className={`w-full h-full block pixelated ${
                  tool === 'select' ? 'cursor-default' : 'cursor-crosshair'
                }`}
              />
              {showHeatmap && !outlineOnly && computedHeatmap && (
                <HeatmapLayer
                  doc={doc}
                  analysis={analysis}
                  mode={heatmapMode}
                  surface={canvasSurface}
                  computed={computedHeatmap}
                />
              )}
            </div>
          </div>
        </div>

        {/* Clean View Options & Coordinate Strip */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => setOutlineOnly((v) => !v)}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md border transition-colors whitespace-nowrap ${
                outlineOnly
                  ? 'bg-slate-900 border-slate-900 text-white font-medium'
                  : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'
              }`}
              title="Show only the clean merged map silhouette without drafting overlays"
            >
              <MapIcon className="w-3.5 h-3.5" />
              <span>Outline Map</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setShowHeatmap((v) => !v);
                if (outlineOnly) setOutlineOnly(false);
              }}
              className={`flex items-center gap-1.5 px-2 py-1 rounded-md border transition-colors whitespace-nowrap ${
                showHeatmap && !outlineOnly
                  ? 'bg-white border-blue-400 text-blue-700 font-medium'
                  : 'bg-transparent border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <Flame className="w-3.5 h-3.5" />
              <span>Heatmap</span>
            </button>

            {!outlineOnly && (
              <>
                <button
                  type="button"
                  onClick={() => setShowMergedOutline((v) => !v)}
                  className={`flex items-center gap-1.5 px-2 py-1 rounded-md border transition-colors whitespace-nowrap ${
                    showMergedOutline
                      ? 'bg-white border-slate-300 text-slate-900 font-medium'
                      : 'bg-transparent border-transparent text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <Layers className="w-3.5 h-3.5" />
                  <span>Merged Outline</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowIntersections((v) => !v)}
                  className={`flex items-center gap-1.5 px-2 py-1 rounded-md border transition-colors whitespace-nowrap ${
                    showIntersections
                      ? 'bg-white border-slate-300 text-slate-900 font-medium'
                      : 'bg-transparent border-transparent text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>Intersections ({analysis.intersections.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowItems((v) => !v)}
                  className={`flex items-center gap-1.5 px-2 py-1 rounded-md border transition-colors whitespace-nowrap ${
                    showItems
                      ? 'bg-white border-slate-300 text-slate-900 font-medium'
                      : 'bg-transparent border-transparent text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <MapPin className="w-3.5 h-3.5" />
                  <span>Item Pins</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowGrid((v) => !v)}
                  className={`flex items-center gap-1.5 px-2 py-1 rounded-md border transition-colors whitespace-nowrap ${
                    showGrid
                      ? 'bg-white border-slate-300 text-slate-900 font-medium'
                      : 'bg-transparent border-transparent text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <Grid3x3 className="w-3.5 h-3.5" />
                  <span>Grid</span>
                </button>
              </>
            )}

            <div className="flex items-center gap-1 p-0.5 bg-slate-200/70 rounded-md ml-1">
              <button
                type="button"
                onClick={() => onToggleSurface('paper')}
                className={`px-2 py-0.5 rounded text-xs font-medium transition-colors whitespace-nowrap ${
                  canvasSurface === 'paper' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                }`}
              >
                Paper
              </button>
              <button
                type="button"
                onClick={() => onToggleSurface('slate')}
                className={`px-2 py-0.5 rounded text-xs font-medium transition-colors whitespace-nowrap ${
                  canvasSurface === 'slate' ? 'bg-slate-900 text-white shadow-2xs' : 'text-slate-600'
                }`}
              >
                Slate
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2 font-mono tabular-nums text-xs text-slate-500 whitespace-nowrap">
            <span>
              {cursorPt ? `X ${String(cursorPt.x).padStart(3, ' ')}  Y ${String(cursorPt.y).padStart(3, ' ')}` : '640×360'}
            </span>
            <span aria-hidden="true">·</span>
            <span>{doc.zones.length} zones</span>
            <span aria-hidden="true">·</span>
            <span>{coveragePct}% area</span>
          </div>
        </div>

        {showHeatmap && !outlineOnly && computedHeatmap && (
          <HeatmapLegendBar
            mode={heatmapMode}
            onModeChange={setHeatmapMode}
            surface={canvasSurface}
            stats={computedHeatmap.stats}
          />
        )}
      </div>
    </div>
  );
};
