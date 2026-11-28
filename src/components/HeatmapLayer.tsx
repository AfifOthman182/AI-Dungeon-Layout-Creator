import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as d3 from 'd3';
import { HelpCircle } from 'lucide-react';
import {
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  LayoutDocument,
} from '../types/layout';
import {
  RASTER_STEP,
  RASTER_W,
  RasterAnalysis,
  getZoneBBox,
  resolveItemPoint,
} from '../engine/geometry';

export type HeatmapMode = 'combined' | 'density' | 'connectivity';

const GRID_STEP = 8; // 8px cells -> 80x45 scalar grid covering 640x360
const COLS = CANVAS_WIDTH / GRID_STEP; // 80
const ROWS = CANVAS_HEIGHT / GRID_STEP; // 45

export interface HeatmapStats {
  maxValue: number;
  meanActiveValue: number;
  peakZoneId: string | null;
  peakZoneName: string | null;
  maxDegree: number;
  hubZoneId: string | null;
  activeLinks: number;
}

interface ComputedHeatmap {
  values: number[];
  maxVal: number;
  degreeMap: Map<string, number>;
  zoneCentroids: Map<string, { x: number; y: number; name: string; itemCount: number; op: 'add' | 'carve' }>;
  stats: HeatmapStats;
}

function addGaussian(
  grid: Float32Array,
  cx: number,
  cy: number,
  amplitude: number,
  sigma: number
) {
  const radius = Math.ceil(sigma * 2.6);
  const minX = Math.max(0, Math.floor(cx - radius));
  const maxX = Math.min(COLS - 1, Math.ceil(cx + radius));
  const minY = Math.max(0, Math.floor(cy - radius));
  const maxY = Math.min(ROWS - 1, Math.ceil(cy + radius));
  const twoSigmaSq = 2 * sigma * sigma;

  for (let y = minY; y <= maxY; y++) {
    const dy = y - cy;
    const dySq = dy * dy;
    const rowOff = y * COLS;
    for (let x = minX; x <= maxX; x++) {
      const dx = x - cx;
      const w = Math.exp(-(dx * dx + dySq) / twoSigmaSq);
      grid[rowOff + x] += amplitude * w;
    }
  }
}

function smoothGrid(src: Float32Array): number[] {
  const temp = new Float32Array(COLS * ROWS);
  const out = new Array<number>(COLS * ROWS);

  // Horizontal 1-2-1 pass
  for (let y = 0; y < ROWS; y++) {
    const row = y * COLS;
    for (let x = 0; x < COLS; x++) {
      const l = x > 0 ? src[row + x - 1] : src[row + x];
      const c = src[row + x];
      const r = x < COLS - 1 ? src[row + x + 1] : src[row + x];
      temp[row + x] = (l + 2 * c + r) * 0.25;
    }
  }

  // Vertical 1-2-1 pass
  for (let y = 0; y < ROWS; y++) {
    const row = y * COLS;
    const up = y > 0 ? (y - 1) * COLS : row;
    const dn = y < ROWS - 1 ? (y + 1) * COLS : row;
    for (let x = 0; x < COLS; x++) {
      out[row + x] = (temp[up + x] + 2 * temp[row + x] + temp[dn + x]) * 0.25;
    }
  }
  return out;
}

export function computeHeatmapField(
  doc: LayoutDocument,
  analysis: RasterAnalysis,
  mode: HeatmapMode
): ComputedHeatmap {
  const grid = new Float32Array(COLS * ROWS);
  const visible = doc.zones.filter((z) => !z.hidden);

  // Build connectivity degree map & zone centroids
  const degreeMap = new Map<string, number>();
  const zoneCentroids = new Map<
    string,
    { x: number; y: number; name: string; itemCount: number; op: 'add' | 'carve' }
  >();

  for (const z of visible) {
    degreeMap.set(z.id, 0);
    const b = getZoneBBox(z);
    zoneCentroids.set(z.id, {
      x: Math.round(b.x + b.w / 2),
      y: Math.round(b.y + b.h / 2),
      name: z.name,
      itemCount: z.items.reduce((s, it) => s + it.qty, 0),
      op: z.op,
    });
  }

  for (const ix of analysis.intersections) {
    degreeMap.set(ix.a, (degreeMap.get(ix.a) ?? 0) + 1);
    degreeMap.set(ix.b, (degreeMap.get(ix.b) ?? 0) + 1);
  }

  // 1. Sample spatial zone occupancy & overlap multiplicity from the raster geometry
  const sampleStride = GRID_STEP / RASTER_STEP; // 4
  for (let gy = 0; gy < ROWS; gy++) {
    const ry = gy * sampleStride + 2;
    const rasterRow = ry * RASTER_W;
    const gridRow = gy * COLS;
    for (let gx = 0; gx < COLS; gx++) {
      const rx = gx * sampleStride + 2;
      const rIdx = rasterRow + rx;
      const isSolid = analysis.composite[rIdx] > 0;

      let overlapCount = 0;
      let connBonus = 0;
      for (const z of visible) {
        if (z.op !== 'add') continue;
        const mask = analysis.zoneMasks.get(z.id);
        if (mask && mask[rIdx]) {
          overlapCount++;
          connBonus += (degreeMap.get(z.id) ?? 0) * 0.22;
        }
      }

      if (overlapCount > 0 && isSolid) {
        if (mode === 'density') {
          grid[gridRow + gx] += 0.65 + (overlapCount - 1) * 1.15;
        } else if (mode === 'connectivity') {
          grid[gridRow + gx] += 0.35 + connBonus + (overlapCount - 1) * 1.0;
        } else {
          grid[gridRow + gx] += 0.55 + (overlapCount - 1) * 1.1 + connBonus * 0.7;
        }
      }
    }
  }

  // 2. Spatial item & entity density kernels
  if (mode === 'density' || mode === 'combined') {
    const itemScale = mode === 'density' ? 1.15 : 0.85;
    for (const z of visible) {
      z.items.forEach((item, idx) => {
        const pt = resolveItemPoint(z, item.anchor, item.pos, idx);
        const weight = (0.75 + Math.min(item.qty, 6) * 0.24) * itemScale;
        addGaussian(grid, pt.x / GRID_STEP, pt.y / GRID_STEP, weight, 3.0);
      });
    }
  }

  // 3. Connectivity threshold & traffic corridor kernels
  if (mode === 'connectivity' || mode === 'combined') {
    const connScale = mode === 'connectivity' ? 1.2 : 0.9;
    for (const ix of analysis.intersections) {
      const amp = (ix.relation === 'carve' ? 0.9 : 2.15) * connScale;
      addGaussian(grid, ix.centroid.x / GRID_STEP, ix.centroid.y / GRID_STEP, amp, 3.6);

      // Add subtle traffic spine along A -> intersection -> B
      const ca = zoneCentroids.get(ix.a);
      const cb = zoneCentroids.get(ix.b);
      if (ca && cb && ix.relation !== 'carve') {
        const samples = 5;
        for (let s = 1; s < samples; s++) {
          const t = s / samples;
          const p1x = ca.x + (ix.centroid.x - ca.x) * t;
          const p1y = ca.y + (ix.centroid.y - ca.y) * t;
          const p2x = ix.centroid.x + (cb.x - ix.centroid.x) * t;
          const p2y = ix.centroid.y + (cb.y - ix.centroid.y) * t;
          addGaussian(grid, p1x / GRID_STEP, p1y / GRID_STEP, 0.32 * connScale, 2.5);
          addGaussian(grid, p2x / GRID_STEP, p2y / GRID_STEP, 0.32 * connScale, 2.5);
        }
      }
    }
  }

  const values = smoothGrid(grid);
  let maxVal = 0;
  let activeSum = 0;
  let activeCount = 0;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (v > maxVal) maxVal = v;
    if (v > 0.15) {
      activeSum += v;
      activeCount++;
    }
  }
  maxVal = Math.max(maxVal, 1);

  // Determine peak heat zone & highest-connectivity hub
  let peakZoneId: string | null = null;
  let peakZoneName: string | null = null;
  let peakScore = -1;
  let maxDegree = 0;
  let hubZoneId: string | null = null;

  for (const z of visible) {
    if (z.op !== 'add') continue;
    const deg = degreeMap.get(z.id) ?? 0;
    if (deg > maxDegree) {
      maxDegree = deg;
      hubZoneId = z.id;
    }
    const c = zoneCentroids.get(z.id);
    if (c) {
      const gx = Math.max(0, Math.min(COLS - 1, Math.round(c.x / GRID_STEP)));
      const gy = Math.max(0, Math.min(ROWS - 1, Math.round(c.y / GRID_STEP)));
      const score = values[gy * COLS + gx] + deg * 0.35;
      if (score > peakScore) {
        peakScore = score;
        peakZoneId = z.id;
        peakZoneName = z.name;
      }
    }
  }

  return {
    values,
    maxVal,
    degreeMap,
    zoneCentroids,
    stats: {
      maxValue: maxVal,
      meanActiveValue: activeCount > 0 ? activeSum / activeCount : 0,
      peakZoneId,
      peakZoneName,
      maxDegree,
      hubZoneId,
      activeLinks: analysis.intersections.length,
    },
  };
}

interface HeatmapLayerProps {
  doc: LayoutDocument;
  analysis: RasterAnalysis;
  mode: HeatmapMode;
  surface: 'paper' | 'slate';
  computed: ComputedHeatmap;
}

export const HeatmapLayer: React.FC<HeatmapLayerProps> = ({
  doc,
  analysis,
  mode,
  surface,
  computed,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl) return;

    const svg = d3.select(svgEl);
    svg.selectAll('*').remove();

    const isDark = surface === 'slate';
    const { values, maxVal, degreeMap, zoneCentroids } = computed;

    // 1. D3 Contour Iso-Bands for Spatial Density / Connectivity Field
    const bandCount = 9;
    const thresholds = d3
      .range(1, bandCount + 1)
      .map((i) => (i / (bandCount + 0.5)) * maxVal);

    const contourGenerator = d3
      .contours()
      .size([COLS, ROWS])
      .thresholds(thresholds);

    const contours = contourGenerator(values);

    const colorScale = isDark
      ? d3.scaleSequential(d3.interpolateInferno).domain([0, maxVal * 1.05])
      : d3.scaleSequential(d3.interpolateYlOrRd).domain([0, maxVal * 1.05]);

    const opacityScale = d3
      .scaleLinear()
      .domain([thresholds[0] ?? 0.2, maxVal])
      .range(isDark ? [0.16, 0.62] : [0.11, 0.54])
      .clamp(true);

    const pathGen = d3.geoPath();

    const contourGroup = svg
      .append('g')
      .attr('class', 'heatmap-contours')
      .attr('transform', `scale(${GRID_STEP}, ${GRID_STEP})`);

    contourGroup
      .selectAll('path')
      .data(contours)
      .join('path')
      .attr('d', (d) => pathGen(d) ?? '')
      .attr('fill', (d) => colorScale(d.value))
      .attr('fill-opacity', (d) => opacityScale(d.value))
      .attr('stroke', (d) => colorScale(d.value))
      .attr('stroke-opacity', isDark ? 0.45 : 0.35)
      .attr('stroke-width', 0.14);

    // 2. D3 Connectivity Network Overlay (Edges through Intersection Centroids + Degree Hub Nodes)
    if (mode === 'combined' || mode === 'connectivity') {
      const linkWidthScale = d3
        .scaleSqrt()
        .domain([32, 3600])
        .range([1.25, 3.6])
        .clamp(true);

      const linkGroup = svg.append('g').attr('class', 'heatmap-links');

      const validLinks = analysis.intersections
        .map((ix) => {
          const a = zoneCentroids.get(ix.a);
          const b = zoneCentroids.get(ix.b);
          if (!a || !b) return null;
          return { ix, a, b };
        })
        .filter((d): d is NonNullable<typeof d> => d !== null);

      // Curved paths connecting zone centroids via intersection threshold point
      linkGroup
        .selectAll('path.conn-link')
        .data(validLinks)
        .join('path')
        .attr('class', 'conn-link')
        .attr(
          'd',
          ({ a, b, ix }) =>
            `M ${a.x} ${a.y} Q ${ix.centroid.x} ${ix.centroid.y} ${b.x} ${b.y}`
        )
        .attr('fill', 'none')
        .attr('stroke', ({ ix }) =>
          ix.relation === 'carve'
            ? isDark
              ? '#FCA5A5'
              : '#B91C1C'
            : isDark
            ? '#F8FAFC'
            : '#0F172A'
        )
        .attr('stroke-opacity', ({ ix }) => (ix.relation === 'carve' ? 0.55 : 0.7))
        .attr('stroke-width', ({ ix }) => linkWidthScale(ix.overlapPx))
        .attr('stroke-dasharray', ({ ix }) => (ix.relation === 'carve' ? '3 3' : 'none'))
        .attr('stroke-linecap', 'round');

      // Threshold bottleneck markers at exact intersection centroids
      linkGroup
        .selectAll('circle.threshold-node')
        .data(validLinks)
        .join('circle')
        .attr('class', 'threshold-node')
        .attr('cx', ({ ix }) => ix.centroid.x)
        .attr('cy', ({ ix }) => ix.centroid.y)
        .attr('r', 3.2)
        .attr('fill', isDark ? '#FBBF24' : '#EA580C')
        .attr('stroke', isDark ? '#0F172A' : '#FFFFFF')
        .attr('stroke-width', 1.2);

      // Zone connectivity degree nodes
      const maxDeg = Math.max(1, computed.stats.maxDegree);
      const nodeRadiusScale = d3
        .scaleSqrt()
        .domain([0, maxDeg])
        .range([5.5, 11.5])
        .clamp(true);

      const visibleAdditive = doc.zones
        .filter((z) => !z.hidden && z.op === 'add')
        .map((z) => {
          const c = zoneCentroids.get(z.id)!;
          return {
            id: z.id,
            x: c.x,
            y: c.y,
            degree: degreeMap.get(z.id) ?? 0,
          };
        });

      const nodeGroup = svg.append('g').attr('class', 'heatmap-hubs');

      const hubEnter = nodeGroup
        .selectAll('g.hub')
        .data(visibleAdditive)
        .join('g')
        .attr('class', 'hub')
        .attr('transform', (d) => `translate(${d.x}, ${d.y})`);

      hubEnter
        .append('circle')
        .attr('r', (d) => nodeRadiusScale(d.degree))
        .attr('fill', isDark ? 'rgba(15, 23, 42, 0.88)' : 'rgba(255, 255, 255, 0.92)')
        .attr('stroke', (d) =>
          d.degree >= maxDeg && d.degree > 0
            ? '#DC2626'
            : isDark
            ? '#F8FAFC'
            : '#0F172A'
        )
        .attr('stroke-width', (d) => (d.degree >= maxDeg && d.degree > 0 ? 1.8 : 1.25));

      hubEnter
        .append('text')
        .attr('text-anchor', 'middle')
        .attr('dominant-baseline', 'central')
        .attr('font-family', '"JetBrains Mono", monospace')
        .attr('font-size', '7.5px')
        .attr('font-weight', '600')
        .attr('fill', isDark ? '#F8FAFC' : '#0F172A')
        .text((d) => String(d.degree));
    }
  }, [analysis.intersections, computed, doc.zones, mode, surface]);

  return (
    <svg
      ref={svgRef}
      viewBox={`0 0 ${CANVAS_WIDTH} ${CANVAS_HEIGHT}`}
      className="absolute inset-0 w-full h-full pointer-events-none select-none"
      aria-label="D3 zone connectivity and spatial density heatmap layer"
    />
  );
};

interface HeatmapLegendBarProps {
  mode: HeatmapMode;
  onModeChange: (mode: HeatmapMode) => void;
  surface: 'paper' | 'slate';
  stats: HeatmapStats;
}

export const HeatmapLegendBar: React.FC<HeatmapLegendBarProps> = ({
  mode,
  onModeChange,
  surface,
  stats,
}) => {
  const [showGuide, setShowGuide] = useState(true);

  const gradientCss = useMemo(() => {
    const interp = surface === 'slate' ? d3.interpolateInferno : d3.interpolateYlOrRd;
    const stops = d3.range(0, 9).map((i) => {
      const t = i / 8;
      return `${interp(t)} ${Math.round(t * 100)}%`;
    });
    return `linear-gradient(to right, ${stops.join(', ')})`;
  }, [surface]);

  const activeExplanation =
    mode === 'density'
      ? 'Highlights where items, enemies, props, and overlapping zones concentrate. Bright peaks show busy encounter or prop clusters; pale areas reveal empty space that may need points of interest.'
      : mode === 'connectivity'
      ? 'Maps player traffic flow across intersecting rooms and corridors. Curved lines link connected zones, orange dots mark doorway/threshold chokepoints, and numbered circles show how many neighbors each zone connects to.'
      : 'Blends spatial item density with zone connectivity so you can spot both crowded rooms and high-traffic hubs/bottlenecks at a glance before coding your level.';

  return (
    <div className="mt-2.5 bg-white border border-slate-200 rounded-lg text-xs overflow-hidden">
      <div className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-4">
        {/* Mode Switcher */}
        <div className="flex items-center gap-2.5 flex-wrap">
          <span className="font-medium text-slate-900 whitespace-nowrap">Heatmap</span>
          <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-md">
            {(
              [
                ['combined', 'Combined'],
                ['density', 'Spatial Density'],
                ['connectivity', 'Connectivity'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => onModeChange(id)}
                className={`px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                  mode === id
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* D3 Continuous Scale Bar */}
        <div className="flex items-center gap-2 font-mono tabular-nums text-[11px] text-slate-500">
          <span>Low 0.0</span>
          <div
            className="w-28 h-2.5 rounded-xs border border-slate-200"
            style={{ background: gradientCss }}
            aria-label="Heatmap intensity scale"
          />
          <span>Peak {stats.maxValue.toFixed(1)}</span>
        </div>

        {/* Live Unboxed Geometry Telemetry + Guide Toggle */}
        <div className="flex items-center gap-3 text-[11px] text-slate-600 font-mono tabular-nums flex-wrap">
          <span>
            Peak: <strong className="text-slate-900 font-semibold">{stats.peakZoneId ?? '—'}</strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Hub: <strong className="text-slate-900 font-semibold">{stats.hubZoneId ?? '—'}</strong> ({stats.maxDegree} links)
          </span>
          <span aria-hidden="true">·</span>
          <span>Avg {stats.meanActiveValue.toFixed(2)}</span>
          <button
            type="button"
            onClick={() => setShowGuide((v) => !v)}
            className="font-sans text-blue-700 hover:text-blue-900 font-medium flex items-center gap-1 ml-1 whitespace-nowrap"
          >
            <HelpCircle className="w-3.5 h-3.5" />
            <span>{showGuide ? 'Hide Guide' : 'What is this?'}</span>
          </button>
        </div>
      </div>

      {showGuide && (
        <div className="px-3.5 py-2.5 bg-slate-50/80 border-t border-slate-200 text-xs text-slate-600 leading-relaxed flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="max-w-3xl">
            <strong className="text-slate-900 font-medium">How to read this heatmap: </strong>
            {activeExplanation}
          </p>
          <div className="text-[11px] text-slate-500 font-mono whitespace-nowrap shrink-0">
            Circles = neighbor count · Orange dots = chokepoints
          </div>
        </div>
      )}
    </div>
  );
};
