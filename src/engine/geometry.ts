import {
  AnchorType,
  BBox,
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  Point,
  ZoneIntersection,
  ZoneShape,
} from '../types/layout';

export const RASTER_STEP = 2; // 320x180 cell grid covering 640x360 cleanly at 60fps
export const RASTER_W = CANVAS_WIDTH / RASTER_STEP;
export const RASTER_H = CANVAS_HEIGHT / RASTER_STEP;

export function snap(val: number, grid: number): number {
  if (grid <= 1) return Math.round(val);
  return Math.round(val / grid) * grid;
}

export function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function getZoneBBox(zone: ZoneShape): BBox {
  if ((zone.shape === 'polygon' || zone.shape === 'corridor') && zone.points && zone.points.length > 0) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const p of zone.points) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
    const pad = zone.shape === 'corridor' ? Math.ceil((zone.corridorWidth ?? 24) / 2) : 0;
    const x = clamp(Math.floor(minX - pad), 0, CANVAS_WIDTH);
    const y = clamp(Math.floor(minY - pad), 0, CANVAS_HEIGHT);
    const x2 = clamp(Math.ceil(maxX + pad), 0, CANVAS_WIDTH);
    const y2 = clamp(Math.ceil(maxY + pad), 0, CANVAS_HEIGHT);
    return { x, y, w: Math.max(4, x2 - x), h: Math.max(4, y2 - y) };
  }
  return {
    x: Math.round(zone.x),
    y: Math.round(zone.y),
    w: Math.max(4, Math.round(zone.w)),
    h: Math.max(4, Math.round(zone.h)),
  };
}

export function getZoneVertices(zone: ZoneShape): Point[] {
  if (zone.shape === 'rect') {
    return [
      { x: zone.x, y: zone.y },
      { x: zone.x + zone.w, y: zone.y },
      { x: zone.x + zone.w, y: zone.y + zone.h },
      { x: zone.x, y: zone.y + zone.h },
    ];
  }
  if (zone.shape === 'chamfer') {
    const c = clamp(zone.chamfer ?? Math.min(zone.w, zone.h) * 0.24, 4, Math.min(zone.w, zone.h) / 2 - 2);
    const ci = Math.round(c);
    return [
      { x: zone.x + ci, y: zone.y },
      { x: zone.x + zone.w - ci, y: zone.y },
      { x: zone.x + zone.w, y: zone.y + ci },
      { x: zone.x + zone.w, y: zone.y + zone.h - ci },
      { x: zone.x + zone.w - ci, y: zone.y + zone.h },
      { x: zone.x + ci, y: zone.y + zone.h },
      { x: zone.x, y: zone.y + zone.h - ci },
      { x: zone.x, y: zone.y + ci },
    ];
  }
  if (zone.shape === 'ellipse') {
    const cx = zone.x + zone.w / 2;
    const cy = zone.y + zone.h / 2;
    const rx = zone.w / 2;
    const ry = zone.h / 2;
    const steps = 24;
    const pts: Point[] = [];
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      pts.push({
        x: Math.round(cx + Math.cos(a) * rx),
        y: Math.round(cy + Math.sin(a) * ry),
      });
    }
    return pts;
  }
  if (zone.shape === 'polygon' && zone.points && zone.points.length >= 3) {
    return zone.points;
  }
  return [];
}

function pointInPolygon(px: number, py: number, pts: Point[]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i].x;
    const yi = pts[i].y;
    const xj = pts[j].x;
    const yj = pts[j].y;
    const intersect =
      yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function distToSegmentSq(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) {
    return (px - ax) * (px - ax) + (py - ay) * (py - ay);
  }
  let t = ((px - ax) * dx + (py - ay) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  const projX = ax + t * dx;
  const projY = ay + t * dy;
  return (px - projX) * (px - projX) + (py - projY) * (py - projY);
}

export function pointInZone(px: number, py: number, zone: ZoneShape): boolean {
  const bbox = getZoneBBox(zone);
  if (px < bbox.x || px > bbox.x + bbox.w || py < bbox.y || py > bbox.y + bbox.h) {
    return false;
  }
  if (zone.shape === 'rect') {
    return true;
  }
  if (zone.shape === 'ellipse') {
    const cx = zone.x + zone.w / 2;
    const cy = zone.y + zone.h / 2;
    const rx = Math.max(1, zone.w / 2);
    const ry = Math.max(1, zone.h / 2);
    const nx = (px - cx) / rx;
    const ny = (py - cy) / ry;
    return nx * nx + ny * ny <= 1;
  }
  if (zone.shape === 'corridor' && zone.points && zone.points.length >= 2) {
    const half = (zone.corridorWidth ?? 24) / 2;
    const halfSq = half * half;
    for (let i = 0; i < zone.points.length - 1; i++) {
      const a = zone.points[i];
      const b = zone.points[i + 1];
      // Blocky rectilinear check when axis-aligned, else Euclidean capsule
      if (Math.abs(a.x - b.x) < 1) {
        const minY = Math.min(a.y, b.y) - half;
        const maxY = Math.max(a.y, b.y) + half;
        if (Math.abs(px - a.x) <= half && py >= minY && py <= maxY) return true;
      } else if (Math.abs(a.y - b.y) < 1) {
        const minX = Math.min(a.x, b.x) - half;
        const maxX = Math.max(a.x, b.x) + half;
        if (Math.abs(py - a.y) <= half && px >= minX && px <= maxX) return true;
      } else if (distToSegmentSq(px, py, a.x, a.y, b.x, b.y) <= halfSq) {
        return true;
      }
    }
    return false;
  }
  const verts = getZoneVertices(zone);
  if (verts.length >= 3) {
    return pointInPolygon(px, py, verts);
  }
  return false;
}

export interface RasterAnalysis {
  // Final composite mask: 0 = empty, >0 = solid (index + 1 of top additive zone)
  composite: Int16Array;
  // Per-zone binary masks (only for visible zones)
  zoneMasks: Map<string, Uint8Array>;
  // Pairwise intersections
  intersections: ZoneIntersection[];
  // Exact blocky silhouette edge segments in 640x360 coordinates
  outlineEdges: Array<{ x1: number; y1: number; x2: number; y2: number }>;
  // Coverage metrics
  playableAreaPx: number;
  carvedAreaPx: number;
}

export function analyzeLayoutGeometry(zones: ZoneShape[]): RasterAnalysis {
  const visible = zones.filter((z) => !z.hidden);
  const totalCells = RASTER_W * RASTER_H;
  const composite = new Int16Array(totalCells);
  const zoneMasks = new Map<string, Uint8Array>();

  let carvedCells = 0;

  for (let zi = 0; zi < visible.length; zi++) {
    const z = visible[zi];
    const mask = new Uint8Array(totalCells);
    const bbox = getZoneBBox(z);
    const gx0 = clamp(Math.floor(bbox.x / RASTER_STEP), 0, RASTER_W - 1);
    const gy0 = clamp(Math.floor(bbox.y / RASTER_STEP), 0, RASTER_H - 1);
    const gx1 = clamp(Math.ceil((bbox.x + bbox.w) / RASTER_STEP), 0, RASTER_W - 1);
    const gy1 = clamp(Math.ceil((bbox.y + bbox.h) / RASTER_STEP), 0, RASTER_H - 1);

    const verts = z.shape === 'chamfer' || z.shape === 'polygon' ? getZoneVertices(z) : [];

    for (let gy = gy0; gy <= gy1; gy++) {
      const py = gy * RASTER_STEP + RASTER_STEP * 0.5;
      const rowOffset = gy * RASTER_W;
      for (let gx = gx0; gx <= gx1; gx++) {
        const px = gx * RASTER_STEP + RASTER_STEP * 0.5;
        let inside = false;
        if (z.shape === 'rect') {
          inside = px >= z.x && px <= z.x + z.w && py >= z.y && py <= z.y + z.h;
        } else if (z.shape === 'ellipse') {
          const cx = z.x + z.w / 2;
          const cy = z.y + z.h / 2;
          const rx = Math.max(1, z.w / 2);
          const ry = Math.max(1, z.h / 2);
          const nx = (px - cx) / rx;
          const ny = (py - cy) / ry;
          inside = nx * nx + ny * ny <= 1;
        } else if (z.shape === 'corridor') {
          inside = pointInZone(px, py, z);
        } else if (verts.length >= 3) {
          inside = pointInPolygon(px, py, verts);
        }

        if (inside) {
          const idx = rowOffset + gx;
          mask[idx] = 1;
          if (z.op === 'add') {
            composite[idx] = zi + 1;
          } else {
            if (composite[idx] > 0) carvedCells++;
            composite[idx] = 0;
          }
        }
      }
    }
    zoneMasks.set(z.id, mask);
  }

  let playableCells = 0;
  for (let i = 0; i < totalCells; i++) {
    if (composite[i] > 0) playableCells++;
  }

  // Compute pairwise intersections using bbox pre-filter + mask intersection
  const intersections: ZoneIntersection[] = [];
  const bboxes = visible.map(getZoneBBox);

  for (let i = 0; i < visible.length; i++) {
    for (let j = i + 1; j < visible.length; j++) {
      const ba = bboxes[i];
      const bb = bboxes[j];
      const ix0 = Math.max(ba.x, bb.x);
      const iy0 = Math.max(ba.y, bb.y);
      const ix1 = Math.min(ba.x + ba.w, bb.x + bb.w);
      const iy1 = Math.min(ba.y + ba.h, bb.y + bb.h);
      if (ix1 <= ix0 || iy1 <= iy0) continue;

      const za = visible[i];
      const zb = visible[j];
      const ma = zoneMasks.get(za.id)!;
      const mb = zoneMasks.get(zb.id)!;

      const gx0 = clamp(Math.floor(ix0 / RASTER_STEP), 0, RASTER_W - 1);
      const gy0 = clamp(Math.floor(iy0 / RASTER_STEP), 0, RASTER_H - 1);
      const gx1 = clamp(Math.ceil(ix1 / RASTER_STEP), 0, RASTER_W - 1);
      const gy1 = clamp(Math.ceil(iy1 / RASTER_STEP), 0, RASTER_H - 1);

      let count = 0;
      let sumX = 0;
      let sumY = 0;
      let minGX = RASTER_W;
      let minGY = RASTER_H;
      let maxGX = 0;
      let maxGY = 0;

      for (let gy = gy0; gy <= gy1; gy++) {
        const rowOffset = gy * RASTER_W;
        for (let gx = gx0; gx <= gx1; gx++) {
          const idx = rowOffset + gx;
          if (ma[idx] && mb[idx]) {
            count++;
            sumX += gx;
            sumY += gy;
            if (gx < minGX) minGX = gx;
            if (gy < minGY) minGY = gy;
            if (gx > maxGX) maxGX = gx;
            if (gy > maxGY) maxGY = gy;
          }
        }
      }

      if (count > 0) {
        const relation: ZoneIntersection['relation'] =
          za.op === 'carve' || zb.op === 'carve'
            ? 'carve'
            : za.category === 'corridor' || zb.category === 'corridor'
            ? 'connect'
            : 'overlap';
        intersections.push({
          id: `${za.id}<>${zb.id}`,
          a: za.id,
          b: zb.id,
          bbox: {
            x: minGX * RASTER_STEP,
            y: minGY * RASTER_STEP,
            w: (maxGX - minGX + 1) * RASTER_STEP,
            h: (maxGY - minGY + 1) * RASTER_STEP,
          },
          centroid: {
            x: Math.round((sumX / count) * RASTER_STEP + RASTER_STEP * 0.5),
            y: Math.round((sumY / count) * RASTER_STEP + RASTER_STEP * 0.5),
          },
          overlapPx: count * RASTER_STEP * RASTER_STEP,
          relation,
        });
      }
    }
  }

  // Extract merged blocky silhouette outer boundary edges (run-length merged horizontal & vertical runs!)
  const outlineEdges: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];

  // Horizontal edges (top & bottom of solid cells)
  for (let gy = 0; gy < RASTER_H; gy++) {
    let runTopStart = -1;
    let runBotStart = -1;
    for (let gx = 0; gx <= RASTER_W; gx++) {
      const solid = gx < RASTER_W && composite[gy * RASTER_W + gx] > 0;
      const topEmpty = solid && (gy === 0 || composite[(gy - 1) * RASTER_W + gx] === 0);
      const botEmpty = solid && (gy === RASTER_H - 1 || composite[(gy + 1) * RASTER_W + gx] === 0);

      if (topEmpty) {
        if (runTopStart === -1) runTopStart = gx;
      } else if (runTopStart !== -1) {
        outlineEdges.push({
          x1: runTopStart * RASTER_STEP,
          y1: gy * RASTER_STEP,
          x2: gx * RASTER_STEP,
          y2: gy * RASTER_STEP,
        });
        runTopStart = -1;
      }

      if (botEmpty) {
        if (runBotStart === -1) runBotStart = gx;
      } else if (runBotStart !== -1) {
        outlineEdges.push({
          x1: runBotStart * RASTER_STEP,
          y1: (gy + 1) * RASTER_STEP,
          x2: gx * RASTER_STEP,
          y2: (gy + 1) * RASTER_STEP,
        });
        runBotStart = -1;
      }
    }
  }

  // Vertical edges (left & right of solid cells)
  for (let gx = 0; gx < RASTER_W; gx++) {
    let runLeftStart = -1;
    let runRightStart = -1;
    for (let gy = 0; gy <= RASTER_H; gy++) {
      const solid = gy < RASTER_H && composite[gy * RASTER_W + gx] > 0;
      const leftEmpty = solid && (gx === 0 || composite[gy * RASTER_W + (gx - 1)] === 0);
      const rightEmpty = solid && (gx === RASTER_W - 1 || composite[gy * RASTER_W + (gx + 1)] === 0);

      if (leftEmpty) {
        if (runLeftStart === -1) runLeftStart = gy;
      } else if (runLeftStart !== -1) {
        outlineEdges.push({
          x1: gx * RASTER_STEP,
          y1: runLeftStart * RASTER_STEP,
          x2: gx * RASTER_STEP,
          y2: gy * RASTER_STEP,
        });
        runLeftStart = -1;
      }

      if (rightEmpty) {
        if (runRightStart === -1) runRightStart = gy;
      } else if (runRightStart !== -1) {
        outlineEdges.push({
          x1: (gx + 1) * RASTER_STEP,
          y1: runRightStart * RASTER_STEP,
          x2: (gx + 1) * RASTER_STEP,
          y2: gy * RASTER_STEP,
        });
        runRightStart = -1;
      }
    }
  }

  return {
    composite,
    zoneMasks,
    intersections,
    outlineEdges,
    playableAreaPx: playableCells * RASTER_STEP * RASTER_STEP,
    carvedAreaPx: carvedCells * RASTER_STEP * RASTER_STEP,
  };
}

export function resolveItemPoint(zone: ZoneShape, anchor: AnchorType, pos?: Point, idx = 0): Point {
  if (anchor === 'pinned' && pos) {
    return pos;
  }
  const b = getZoneBBox(zone);
  const padX = Math.min(14, b.w * 0.2);
  const padY = Math.min(14, b.h * 0.2);
  const cx = b.x + b.w / 2;
  const cy = b.y + b.h / 2;
  // Deterministic slight offset so multiple items at the same anchor don't stack invisibly
  const jitterX = ((idx % 3) - 1) * 10;
  const jitterY = (Math.floor(idx / 3) % 3 - 1) * 8;

  switch (anchor) {
    case 'center':
      return { x: Math.round(cx + jitterX), y: Math.round(cy + jitterY) };
    case 'north':
      return { x: Math.round(cx + jitterX * 1.4), y: Math.round(b.y + padY) };
    case 'south':
      return { x: Math.round(cx + jitterX * 1.4), y: Math.round(b.y + b.h - padY) };
    case 'east':
      return { x: Math.round(b.x + b.w - padX), y: Math.round(cy + jitterY * 1.4) };
    case 'west':
      return { x: Math.round(b.x + padX), y: Math.round(cy + jitterY * 1.4) };
    case 'nw':
      return { x: Math.round(b.x + padX), y: Math.round(b.y + padY) };
    case 'ne':
      return { x: Math.round(b.x + b.w - padX), y: Math.round(b.y + padY) };
    case 'sw':
      return { x: Math.round(b.x + padX), y: Math.round(b.y + b.h - padY) };
    case 'se':
      return { x: Math.round(b.x + b.w - padX), y: Math.round(b.y + b.h - padY) };
    case 'perimeter': {
      const angle = (idx * 2.1) % (Math.PI * 2);
      return {
        x: Math.round(cx + Math.cos(angle) * (b.w * 0.36)),
        y: Math.round(cy + Math.sin(angle) * (b.h * 0.36)),
      };
    }
    case 'scattered':
    default: {
      const rx = ((idx * 37 + 19) % 70) / 100 + 0.15;
      const ry = ((idx * 53 + 29) % 70) / 100 + 0.15;
      return {
        x: Math.round(b.x + b.w * rx),
        y: Math.round(b.y + b.h * ry),
      };
    }
  }
}

export function generateAsciiMap(zones: ZoneShape[], cols = 64, rows = 24): string {
  const visible = zones.filter((z) => !z.hidden);
  const lines: string[] = [];
  const legend: string[] = [];

  // Assign single-character visual key per additive zone: 1-9, A-Z
  const charset = '123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const charMap = new Map<string, string>();
  let addIndex = 0;
  for (const z of visible) {
    if (z.op === 'add') {
      const ch = charset[addIndex % charset.length];
      charMap.set(z.id, ch);
      legend.push(`${ch}=${z.id}(${z.name})`);
      addIndex++;
    }
  }

  for (let r = 0; r < rows; r++) {
    let row = '';
    const py = ((r + 0.5) / rows) * CANVAS_HEIGHT;
    for (let c = 0; c < cols; c++) {
      const px = ((c + 0.5) / cols) * CANVAS_WIDTH;
      let hits = 0;
      let topChar = '.';
      let carved = false;
      for (const z of visible) {
        if (pointInZone(px, py, z)) {
          if (z.op === 'carve') {
            carved = true;
          } else {
            hits++;
            topChar = charMap.get(z.id) ?? '#';
            carved = false;
          }
        }
      }
      if (carved) {
        row += 'x';
      } else if (hits > 1) {
        row += '+';
      } else {
        row += topChar;
      }
    }
    lines.push(row);
  }

  return `${lines.join('\n')}\n\nLegend: . = void | + = zone intersection | x = carved cutout\n${legend.join(' | ')}`;
}

export function nextZoneId(zones: ZoneShape[]): string {
  let maxNum = 0;
  for (const z of zones) {
    const m = /^Z(\d+)$/i.exec(z.id);
    if (m) maxNum = Math.max(maxNum, parseInt(m[1], 10));
  }
  return `Z${maxNum + 1}`;
}

export function nextItemId(zones: ZoneShape[]): string {
  let maxNum = 0;
  for (const z of zones) {
    for (const item of z.items) {
      const m = /^I(\d+)$/i.exec(item.id);
      if (m) maxNum = Math.max(maxNum, parseInt(m[1], 10));
    }
  }
  return `I${maxNum + 1}`;
}

export function moveZoneBy(zone: ZoneShape, dx: number, dy: number, grid: number): ZoneShape {
  const sdx = snap(dx, grid);
  const sdy = snap(dy, grid);
  if (zone.points && (zone.shape === 'polygon' || zone.shape === 'corridor')) {
    const movedPts = zone.points.map((p) => ({
      x: clamp(p.x + sdx, 0, CANVAS_WIDTH),
      y: clamp(p.y + sdy, 0, CANVAS_HEIGHT),
    }));
    const updated: ZoneShape = { ...zone, points: movedPts };
    const b = getZoneBBox(updated);
    return { ...updated, x: b.x, y: b.y, w: b.w, h: b.h };
  }
  return {
    ...zone,
    x: clamp(zone.x + sdx, 0, CANVAS_WIDTH - zone.w),
    y: clamp(zone.y + sdy, 0, CANVAS_HEIGHT - zone.h),
  };
}

export function convertZoneToPolygon(zone: ZoneShape): ZoneShape {
  if (zone.shape === 'polygon' && zone.points && zone.points.length >= 3) {
    return zone;
  }
  let pts: Point[];
  if (zone.shape === 'ellipse') {
    const cx = zone.x + zone.w / 2;
    const cy = zone.y + zone.h / 2;
    const rx = zone.w / 2;
    const ry = zone.h / 2;
    const steps = 12; // 12 editable handles so users can easily sculpt circular rooms
    pts = [];
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      pts.push({
        x: clamp(Math.round(cx + Math.cos(a) * rx), 0, CANVAS_WIDTH),
        y: clamp(Math.round(cy + Math.sin(a) * ry), 0, CANVAS_HEIGHT),
      });
    }
  } else {
    pts = getZoneVertices(zone);
  }
  const next: ZoneShape = {
    ...zone,
    shape: 'polygon',
    points: pts,
    chamfer: undefined,
  };
  Object.assign(next, getZoneBBox(next));
  return next;
}

export function subdividePolygonEdges(zone: ZoneShape, grid = 4): ZoneShape {
  const poly = zone.shape === 'polygon' ? zone : convertZoneToPolygon(zone);
  const pts = poly.points ?? [];
  if (pts.length < 3 || pts.length >= 32) return poly;
  const expanded: Point[] = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    expanded.push(a);
    expanded.push({
      x: clamp(snap((a.x + b.x) / 2, grid), 0, CANVAS_WIDTH),
      y: clamp(snap((a.y + b.y) / 2, grid), 0, CANVAS_HEIGHT),
    });
  }
  const next: ZoneShape = { ...poly, points: expanded };
  Object.assign(next, getZoneBBox(next));
  return next;
}

export function findZoneAtPoint(zones: ZoneShape[], x: number, y: number): ZoneShape | null {
  const visible = zones.filter((z) => !z.hidden && z.op === 'add');
  for (let i = visible.length - 1; i >= 0; i--) {
    if (pointInZone(x, y, visible[i])) {
      return visible[i];
    }
  }
  return null;
}

export function nextPortalId(portals: Array<{ id: string }>): string {
  let maxNum = 0;
  for (const p of portals) {
    const m = /^P(\d+)$/i.exec(p.id);
    if (m) maxNum = Math.max(maxNum, parseInt(m[1], 10));
  }
  return `P${maxNum + 1}`;
}

export function nextBlueprintCode(blueprints: Array<{ code: string }>): string {
  let maxNum = 0;
  for (const bp of blueprints) {
    const m = /^M(\d+)$/i.exec(bp.code);
    if (m) maxNum = Math.max(maxNum, parseInt(m[1], 10));
  }
  return `M${maxNum + 1}`;
}

