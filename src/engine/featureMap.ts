import {
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  CATEGORY_META,
  LayoutDocument,
  ZoneIntersection,
  ZoneShape,
} from '../types/layout';
import {
  analyzeLayoutGeometry,
  findZoneAtPoint,
  generateAsciiMap,
  getZoneBBox,
  getZoneVertices,
} from './geometry';

export function estimateTokens(text: string): number {
  // Practical BPE approximation (~3.7 chars per token for compact JSON/code)
  return Math.max(1, Math.ceil(text.length / 3.7));
}

export interface FeatureMapPayload {
  v: 1;
  area: string;
  res: [number, number];
  grid: number;
  type: string;
  title: string;
  spawn: [number, number, string, string | null]; // [x, y, dir, zoneId]
  portals: Array<{
    id: string;
    label: string;
    at: [number, number];
    zone: string | null;
    to: string; // target blueprint code
    via: string;
  }>;
  // Compact zone index: [id, name, cat, mode, shape, [x,y,w,h], links[], itemSummary[]]
  zones: Array<{
    id: string;
    n: string;
    c: string;
    m: 'add' | 'carve';
    s: string;
    b: [number, number, number, number];
    e: number;
    links: string[];
    items: string[];
  }>;
  // Intersections: [zoneA, zoneB, relation, [cx, cy], [x,y,w,h]]
  intersections: Array<[string, string, string, [number, number], [number, number, number, number]]>;
  // Multi-area load screen directory across project
  world_areas?: Array<{
    code: string;
    title: string;
    type: string;
    zones: number;
    exits: string[];
  }>;
  // Minimal patch grammar so external AI can modify without reading full doc
  patch_ops: string[];
}

export function buildFeatureMap(
  doc: LayoutDocument,
  intersections: ZoneIntersection[],
  allBlueprints?: LayoutDocument[]
): FeatureMapPayload {
  const linkLookup = new Map<string, Set<string>>();
  for (const z of doc.zones) linkLookup.set(z.id, new Set());
  for (const ix of intersections) {
    linkLookup.get(ix.a)?.add(ix.b);
    linkLookup.get(ix.b)?.add(ix.a);
  }

  const bpById = new Map<string, LayoutDocument>();
  for (const bp of allBlueprints ?? [doc]) {
    bpById.set(bp.id, bp);
  }

  const spawnZone = findZoneAtPoint(doc.zones, doc.spawn.x, doc.spawn.y);

  const payload: FeatureMapPayload = {
    v: 1,
    area: doc.code,
    res: [doc.resolution.w, doc.resolution.h],
    grid: doc.tileSize,
    type: doc.archetype,
    title: doc.title,
    spawn: [doc.spawn.x, doc.spawn.y, doc.spawn.dir, spawnZone?.id ?? null],
    portals: (doc.portals ?? []).map((p) => {
      const target = bpById.get(p.targetBlueprintId);
      const pZone = findZoneAtPoint(doc.zones, p.x, p.y);
      return {
        id: p.id,
        label: p.label,
        at: [p.x, p.y],
        zone: pZone?.id ?? null,
        to: target ? `${target.code}:${target.title}` : p.targetBlueprintId,
        via: p.transition,
      };
    }),
    zones: doc.zones.map((z) => {
      const b = getZoneBBox(z);
      return {
        id: z.id,
        n: z.name,
        c: z.category,
        m: z.op,
        s: z.shape,
        b: [b.x, b.y, b.w, b.h],
        e: z.elevation,
        links: Array.from(linkLookup.get(z.id) ?? []),
        items: z.items.map(
          (it) =>
            `${it.id}:${it.name}(${it.kind}${it.qty > 1 ? `×${it.qty}` : ''}@${it.anchor})`
        ),
      };
    }),
    intersections: intersections.map((ix) => [
      ix.a,
      ix.b,
      ix.relation,
      [ix.centroid.x, ix.centroid.y],
      [ix.bbox.x, ix.bbox.y, ix.bbox.w, ix.bbox.h],
    ]),
    patch_ops: [
      '{"op":"add_zone","name":"...","cat":"room|corridor|courtyard|exterior|water|hazard|secret|landmark","mode":"add|carve","shape":"rect|chamfer|ellipse|polygon|corridor","b":[x,y,w,h],"pts":[[x,y],...],"cw":24,"notes":"..."}',
      '{"op":"move_zone","id":"Z1","dx":16,"dy":-8}',
      '{"op":"resize_zone","id":"Z1","w":144,"h":96}',
      '{"op":"update_zone","id":"Z1","name":"...","notes":"...","mode":"add|carve"}',
      '{"op":"remove_zone","id":"Z1"}',
      '{"op":"add_item","zone":"Z1","name":"...","kind":"prop|interactable|loot|enemy|npc|spawn|trigger|door","qty":1,"anchor":"center|north|south|east|west|nw|ne|sw|se|perimeter|scattered","note":"..."}',
      '{"op":"update_item","zone":"Z1","id":"I1","qty":2,"anchor":"north"}',
      '{"op":"remove_item","zone":"Z1","id":"I1"}',
      '{"op":"set_spawn","x":80,"y":180,"dir":"E"}',
      '{"op":"add_portal","label":"To Town","x":56,"y":160,"target":"M2","transition":"door|stairs|fade|edge"}',
      '{"op":"remove_portal","id":"P1"}',
    ],
  };

  if (allBlueprints && allBlueprints.length > 1) {
    payload.world_areas = allBlueprints.map((bp) => ({
      code: bp.code,
      title: bp.title,
      type: bp.archetype,
      zones: bp.zones.length,
      exits: (bp.portals ?? []).map((p) => {
        const tgt = bpById.get(p.targetBlueprintId);
        return `${p.id}->${tgt ? tgt.code : p.targetBlueprintId}(${p.transition})`;
      }),
    }));
  }

  return payload;
}

export function buildCompactBlueprintJson(
  doc: LayoutDocument,
  intersections: ZoneIntersection[],
  allBlueprints?: LayoutDocument[]
): string {
  const bpById = new Map<string, LayoutDocument>();
  for (const bp of allBlueprints ?? [doc]) bpById.set(bp.id, bp);

  const payload = {
    schema: 'gridline.blueprint.v1',
    code: doc.code,
    title: doc.title,
    archetype: doc.archetype,
    seed: doc.seed,
    res: [doc.resolution.w, doc.resolution.h],
    grid: doc.tileSize,
    summary: doc.summary,
    spawn: [doc.spawn.x, doc.spawn.y, doc.spawn.dir],
    portals: (doc.portals ?? []).map((p) => ({
      id: p.id,
      label: p.label,
      at: [p.x, p.y],
      targetId: p.targetBlueprintId,
      targetCode: bpById.get(p.targetBlueprintId)?.code ?? p.targetBlueprintId,
      via: p.transition,
      ...(p.note ? { note: p.note } : {}),
    })),
    zones: doc.zones.map((z) => {
      const entry: Record<string, unknown> = {
        id: z.id,
        name: z.name,
        cat: z.category,
        op: z.op,
        shape: z.shape,
        b: [z.x, z.y, z.w, z.h],
        elev: z.elevation,
      };
      if (z.shape === 'chamfer' && z.chamfer) entry.ch = z.chamfer;
      if (z.shape === 'corridor' && z.corridorWidth) entry.cw = z.corridorWidth;
      if ((z.shape === 'polygon' || z.shape === 'corridor') && z.points) {
        entry.pts = z.points.map((p) => [p.x, p.y]);
      }
      if (z.notes) entry.notes = z.notes;
      if (z.items.length > 0) {
        entry.items = z.items.map((it) => {
          const tuple: unknown[] = [it.id, it.name, it.kind, it.qty, it.anchor];
          if (it.anchor === 'pinned' && it.pos) tuple.push([it.pos.x, it.pos.y]);
          else if (it.note) tuple.push(null);
          if (it.note) tuple.push(it.note);
          return tuple;
        });
      }
      return entry;
    }),
    intersections: intersections.map((ix) => ({
      pair: [ix.a, ix.b],
      rel: ix.relation,
      at: [ix.centroid.x, ix.centroid.y],
      box: [ix.bbox.x, ix.bbox.y, ix.bbox.w, ix.bbox.h],
    })),
  };
  return JSON.stringify(payload, null, 2);
}

export function buildMarkdownSpec(
  doc: LayoutDocument,
  intersections: ZoneIntersection[],
  allBlueprints?: LayoutDocument[]
): string {
  const ascii = generateAsciiMap(doc.zones, 64, 22);
  const featureMap = buildFeatureMap(doc, intersections, allBlueprints);
  const spawnZone = findZoneAtPoint(doc.zones, doc.spawn.x, doc.spawn.y);

  const lines: string[] = [];
  lines.push(`# [${doc.code}] ${doc.title}`);
  lines.push('');
  lines.push(
    `- **Archetype**: ${doc.archetype} | **Resolution**: ${doc.resolution.w}×${doc.resolution.h}px | **Grid Unit**: ${doc.tileSize}px | **Seed**: ${doc.seed}`
  );
  lines.push(
    `- **Player Spawn**: \`(${doc.spawn.x}, ${doc.spawn.y})\` facing \`${doc.spawn.dir}\`${spawnZone ? ` inside \`${spawnZone.id}\` (${spawnZone.name})` : ''}`
  );
  lines.push(`- **Coordinate System**: Origin \`(0,0)\` top-left to \`(${doc.resolution.w},${doc.resolution.h})\` bottom-right. All bounds \`[x, y, w, h]\` are in native virtual pixels.`);
  lines.push(`- **Summary**: ${doc.summary}`);
  lines.push('');
  if (featureMap.portals.length > 0) {
    lines.push('## Load-Screen Portals & Area Transitions');
    for (const p of featureMap.portals) {
      lines.push(
        `- \`${p.id}\` **${p.label}** at \`(${p.at[0]}, ${p.at[1]})\`${p.zone ? ` in \`${p.zone}\`` : ''} → loads **${p.to}** via \`${p.via}\``
      );
    }
    lines.push('');
  }
  lines.push('## 1. Spatial Overview (640×360 ASCII Projection)');
  lines.push('```text');
  lines.push(ascii);
  lines.push('```');
  lines.push('');
  lines.push('## 2. Low-Token Feature Map Index');
  lines.push('| ID | Zone | Category | Mode | Shape | Bounds [x,y,w,h] | Elev | Intersects | Items |');
  lines.push('| --- | --- | --- | --- | --- | --- | ---: | --- | ---: |');
  for (const z of featureMap.zones) {
    lines.push(
      `| \`${z.id}\` | ${z.n} | ${z.c} | ${z.m} | ${z.s} | \`[${z.b.join(',')}]\` | ${z.e} | ${z.links.length ? z.links.join(', ') : '—'} | ${z.items.length} |`
    );
  }
  lines.push('');
  lines.push('## 3. Zone Intersections & Thresholds');
  if (intersections.length === 0) {
    lines.push('_No overlapping zone boundaries detected._');
  } else {
    for (const ix of intersections) {
      lines.push(
        `- \`${ix.a}\` ↔ \`${ix.b}\` (**${ix.relation}**) at center \`(${ix.centroid.x}, ${ix.centroid.y})\`, overlap box \`[${ix.bbox.x}, ${ix.bbox.y}, ${ix.bbox.w}, ${ix.bbox.h}]\``
      );
    }
  }
  lines.push('');
  lines.push('## 4. Zone Specifications & Item Manifests');
  for (const z of doc.zones) {
    const b = getZoneBBox(z);
    lines.push(`### ${z.id} — ${z.name} (${z.category}, ${z.op})`);
    lines.push(
      `- **Geometry**: \`${z.shape}\` | bbox \`[${b.x}, ${b.y}, ${b.w}, ${b.h}]\` | elevation \`${z.elevation}\`${
        z.points ? ` | vertices \`${JSON.stringify(z.points.map((p) => [p.x, p.y]))}\`` : ''
      }${z.corridorWidth ? ` | width \`${z.corridorWidth}px\`` : ''}${
        z.chamfer ? ` | chamfer \`${z.chamfer}px\`` : ''
      }`
    );
    if (z.notes) lines.push(`- **Rules & Notes**: ${z.notes}`);
    if (z.items.length === 0) {
      lines.push('- **Items**: None');
    } else {
      lines.push('- **Items**:');
      for (const it of z.items) {
        const posStr = it.anchor === 'pinned' && it.pos ? `pinned(${it.pos.x},${it.pos.y})` : it.anchor;
        lines.push(
          `  - \`${it.id}\` **${it.name}** (${it.kind}, qty ${it.qty}, anchor: \`${posStr}\`)${it.note ? ` — ${it.note}` : ''}`
        );
      }
    }
    lines.push('');
  }

  lines.push('## 5. AI Modification Protocol (Low-Token Patch Format)');
  lines.push(
    'To modify this layout without regenerating the full document, return a JSON array of patch operations targeting zone/item IDs from the Feature Map above:'
  );
  lines.push('```json');
  lines.push(
    JSON.stringify(
      [
        { op: 'move_zone', id: doc.zones[0]?.id ?? 'Z1', dx: 16, dy: 0 },
        { op: 'set_spawn', x: doc.spawn.x, y: doc.spawn.y, dir: doc.spawn.dir },
        { op: 'add_item', zone: doc.zones[0]?.id ?? 'Z1', name: 'Checkpoint Lantern', kind: 'interactable', qty: 1, anchor: 'center' },
      ],
      null,
      2
    )
  );
  lines.push('```');
  lines.push('Supported `op` values: `add_zone`, `update_zone`, `move_zone`, `resize_zone`, `remove_zone`, `add_item`, `update_item`, `remove_item`, `set_spawn`, `add_portal`, `remove_portal`, `set_meta`.');

  return lines.join('\n');
}

export function buildAiPatchPromptPacket(
  doc: LayoutDocument,
  intersections: ZoneIntersection[],
  allBlueprints?: LayoutDocument[]
): string {
  const fm = buildFeatureMap(doc, intersections, allBlueprints);
  return [
    `You are editing a 640x360 pixel game layout via Gridline Feature Map.`,
    `Do NOT rewrite the whole layout. Respond ONLY with a valid JSON array of patch operations using the IDs below.`,
    ``,
    `FEATURE_MAP:`,
    JSON.stringify(fm),
  ].join('\n');
}

function zoneToSvgElement(z: ZoneShape): string {
  const meta = CATEGORY_META[z.category];
  const stroke = z.op === 'carve' ? '#DC2626' : meta.stroke;
  const fill = z.op === 'carve' ? 'url(#carveHatch)' : meta.fillPaper;
  const dash = z.op === 'carve' ? ' stroke-dasharray="4 3"' : '';

  if (z.shape === 'rect') {
    return `<rect x="${z.x}" y="${z.y}" width="${z.w}" height="${z.h}" fill="${fill}" stroke="${stroke}" stroke-width="1.5"${dash} />`;
  }
  if (z.shape === 'ellipse') {
    return `<ellipse cx="${z.x + z.w / 2}" cy="${z.y + z.h / 2}" rx="${z.w / 2}" ry="${z.h / 2}" fill="${fill}" stroke="${stroke}" stroke-width="1.5"${dash} />`;
  }
  if (z.shape === 'corridor' && z.points && z.points.length >= 2) {
    const d = z.points.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x} ${p.y}`).join(' ');
    const cw = z.corridorWidth ?? 24;
    return `<path d="${d}" fill="none" stroke="${fill}" stroke-width="${cw}" stroke-linecap="square" stroke-linejoin="miter" /><path d="${d}" fill="none" stroke="${stroke}" stroke-width="1.5" stroke-dasharray="4 3" />`;
  }
  const pts = getZoneVertices(z);
  if (pts.length >= 3) {
    const pStr = pts.map((p) => `${p.x},${p.y}`).join(' ');
    return `<polygon points="${pStr}" fill="${fill}" stroke="${stroke}" stroke-width="1.5"${dash} />`;
  }
  return '';
}

export function buildSvgBlueprint(doc: LayoutDocument): string {
  const analysis = analyzeLayoutGeometry(doc.zones);
  const visible = doc.zones.filter((z) => !z.hidden);
  const gridStep = Math.max(8, doc.tileSize * 2);

  const outlinePath = analysis.outlineEdges
    .map((e) => `M${e.x1} ${e.y1}L${e.x2} ${e.y2}`)
    .join('');

  const zoneEls = visible.map(zoneToSvgElement).join('\n    ');
  const labelEls = visible
    .map((z) => {
      const b = getZoneBBox(z);
      const cx = Math.round(b.x + b.w / 2);
      const cy = Math.round(b.y + b.h / 2);
      return `<text x="${cx}" y="${cy}" text-anchor="middle" dominant-baseline="middle" font-family="monospace" font-size="10" font-weight="600" fill="#0F172A">${z.id}</text>`;
    })
    .join('\n    ');

  const ixEls = analysis.intersections
    .map(
      (ix) =>
        `<rect x="${ix.bbox.x}" y="${ix.bbox.y}" width="${ix.bbox.w}" height="${ix.bbox.h}" fill="url(#ixHatch)" stroke="#2563EB" stroke-width="0.75" stroke-dasharray="2 2" />`
    )
    .join('\n    ');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${CANVAS_WIDTH} ${CANVAS_HEIGHT}" width="${CANVAS_WIDTH}" height="${CANVAS_HEIGHT}">
  <defs>
    <pattern id="grid" width="${gridStep}" height="${gridStep}" patternUnits="userSpaceOnUse">
      <path d="M ${gridStep} 0 L 0 0 0 ${gridStep}" fill="none" stroke="#E2E8F0" stroke-width="0.5" />
    </pattern>
    <pattern id="carveHatch" width="6" height="6" patternTransform="rotate(45 0 0)" patternUnits="userSpaceOnUse">
      <line x1="0" y1="0" x2="0" y2="6" stroke="#DC2626" stroke-width="1" stroke-opacity="0.35" />
    </pattern>
    <pattern id="ixHatch" width="5" height="5" patternTransform="rotate(-45 0 0)" patternUnits="userSpaceOnUse">
      <line x1="0" y1="0" x2="0" y2="5" stroke="#2563EB" stroke-width="1" stroke-opacity="0.35" />
    </pattern>
  </defs>
  <rect width="${CANVAS_WIDTH}" height="${CANVAS_HEIGHT}" fill="#FFFFFF" />
  <rect width="${CANVAS_WIDTH}" height="${CANVAS_HEIGHT}" fill="url(#grid)" />
  <g id="zones">
    ${zoneEls}
  </g>
  <g id="intersections">
    ${ixEls}
  </g>
  <path id="merged-outline" d="${outlinePath}" fill="none" stroke="#0F172A" stroke-width="2" shape-rendering="crispEdges" />
  <g id="labels">
    ${labelEls}
  </g>
</svg>`;
}

export function parseImportedBlueprint(raw: string): { doc?: LayoutDocument; error?: string } {
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') {
      return { error: 'JSON root must be an object.' };
    }
    // Support both full internal LayoutDocument and compact schema
    if (Array.isArray(parsed.zones)) {
      const zones: ZoneShape[] = parsed.zones.map((z: Record<string, unknown>, idx: number) => {
        const b = Array.isArray(z.b) ? (z.b as number[]) : [Number(z.x ?? 32), Number(z.y ?? 32), Number(z.w ?? 96), Number(z.h ?? 64)];
        const pts = Array.isArray(z.pts)
          ? (z.pts as [number, number][]).map(([px, py]) => ({ x: Number(px), y: Number(py) }))
          : Array.isArray(z.points)
          ? (z.points as { x: number; y: number }[])
          : undefined;

        const rawItems = Array.isArray(z.items) ? z.items : [];
        const items = rawItems.map((it: unknown, ii: number) => {
          if (Array.isArray(it)) {
            return {
              id: String(it[0] ?? `I${idx * 10 + ii + 1}`),
              name: String(it[1] ?? 'Item'),
              kind: (it[2] ?? 'prop') as ZoneShape['items'][number]['kind'],
              qty: Number(it[3] ?? 1),
              anchor: (it[4] ?? 'center') as ZoneShape['items'][number]['anchor'],
              pos: Array.isArray(it[5]) ? { x: Number(it[5][0]), y: Number(it[5][1]) } : undefined,
              note: it[6] ? String(it[6]) : undefined,
            };
          }
          const obj = it as Record<string, unknown>;
          return {
            id: String(obj.id ?? `I${idx * 10 + ii + 1}`),
            name: String(obj.name ?? 'Item'),
            kind: (obj.kind ?? 'prop') as ZoneShape['items'][number]['kind'],
            qty: Number(obj.qty ?? 1),
            anchor: (obj.anchor ?? 'center') as ZoneShape['items'][number]['anchor'],
            pos: obj.pos as { x: number; y: number } | undefined,
            note: obj.note ? String(obj.note) : undefined,
          };
        });

        return {
          id: String(z.id ?? `Z${idx + 1}`),
          name: String(z.name ?? `Zone ${idx + 1}`),
          category: (z.cat ?? z.category ?? 'room') as ZoneShape['category'],
          op: (z.op ?? 'add') as ZoneShape['op'],
          shape: (z.shape ?? 'rect') as ZoneShape['shape'],
          x: b[0],
          y: b[1],
          w: b[2],
          h: b[3],
          chamfer: z.ch !== undefined ? Number(z.ch) : z.chamfer !== undefined ? Number(z.chamfer) : undefined,
          corridorWidth: z.cw !== undefined ? Number(z.cw) : z.corridorWidth !== undefined ? Number(z.corridorWidth) : undefined,
          points: pts,
          notes: String(z.notes ?? ''),
          elevation: Number(z.elev ?? z.elevation ?? 0),
          items,
        };
      });

      const rawSpawn = parsed.spawn;
      const spawn = Array.isArray(rawSpawn)
        ? { x: Number(rawSpawn[0] ?? 80), y: Number(rawSpawn[1] ?? 180), dir: (rawSpawn[2] ?? 'E') as LayoutDocument['spawn']['dir'] }
        : rawSpawn && typeof rawSpawn === 'object'
        ? {
            x: Number((rawSpawn as { x?: number }).x ?? 80),
            y: Number((rawSpawn as { y?: number }).y ?? 180),
            dir: ((rawSpawn as { dir?: string }).dir ?? 'E') as LayoutDocument['spawn']['dir'],
          }
        : { x: 80, y: 180, dir: 'E' as const };

      const rawPortals = Array.isArray(parsed.portals) ? parsed.portals : [];
      const portals = rawPortals.map((p: Record<string, unknown>, pi: number) => ({
        id: String(p.id ?? `P${pi + 1}`),
        label: String(p.label ?? `Portal ${pi + 1}`),
        x: Array.isArray(p.at) ? Number(p.at[0] ?? 120) : Number(p.x ?? 120),
        y: Array.isArray(p.at) ? Number(p.at[1] ?? 120) : Number(p.y ?? 120),
        targetBlueprintId: String(p.targetId ?? p.targetBlueprintId ?? p.targetCode ?? ''),
        transition: (p.via ?? p.transition ?? 'door') as LayoutDocument['portals'][number]['transition'],
        note: p.note ? String(p.note) : undefined,
      }));

      const doc: LayoutDocument = {
        id: String(parsed.id ?? `bp_import_${Date.now()}`),
        code: String(parsed.code ?? 'M1'),
        title: String(parsed.title ?? 'Imported Blueprint'),
        archetype: (parsed.archetype ?? 'dungeon') as LayoutDocument['archetype'],
        seed: Number(parsed.seed ?? 101),
        resolution: { w: CANVAS_WIDTH, h: CANVAS_HEIGHT },
        tileSize: Number(parsed.grid ?? parsed.tileSize ?? 8),
        summary: String(parsed.summary ?? 'Imported 640×360 pixel game layout blueprint.'),
        spawn,
        portals,
        zones,
        updatedAt: new Date().toISOString(),
      };
      return { doc };
    }
    return { error: 'Missing "zones" array in imported JSON.' };
  } catch (err) {
    return { error: err instanceof Error ? err.message : 'Invalid JSON syntax.' };
  }
}
