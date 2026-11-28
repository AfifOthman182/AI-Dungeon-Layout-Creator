import {
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  LayoutDocument,
  PatchOp,
  PatchPreviewLine,
  ZoneShape,
} from '../types/layout';
import { clamp, getZoneBBox, moveZoneBy, nextItemId, nextPortalId, nextZoneId } from './geometry';

export interface PatchExecutionResult {
  valid: boolean;
  parseError?: string;
  preview: PatchPreviewLine[];
  nextDoc: LayoutDocument;
  appliedCount: number;
  errorCount: number;
}

export function previewAndApplyPatch(
  doc: LayoutDocument,
  rawInput: string,
  allBlueprints?: LayoutDocument[]
): PatchExecutionResult {
  const cloned: LayoutDocument = structuredClone(doc);
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return {
      valid: false,
      parseError: 'Paste a JSON array of patch operations (or load a sample patch).',
      preview: [],
      nextDoc: cloned,
      appliedCount: 0,
      errorCount: 0,
    };
  }

  let parsed: unknown;
  try {
    // Strip optional markdown code fences if the user pasted straight from an AI chat response
    const cleaned = trimmed
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    parsed = JSON.parse(cleaned);
  } catch (err) {
    return {
      valid: false,
      parseError: `JSON parse error: ${err instanceof Error ? err.message : 'Malformed JSON'}`,
      preview: [],
      nextDoc: cloned,
      appliedCount: 0,
      errorCount: 1,
    };
  }

  let ops: PatchOp[];
  if (Array.isArray(parsed)) {
    ops = parsed as PatchOp[];
  } else if (parsed && typeof parsed === 'object' && Array.isArray((parsed as { ops?: unknown }).ops)) {
    ops = (parsed as { ops: PatchOp[] }).ops;
  } else {
    return {
      valid: false,
      parseError: 'Patch must be a JSON array of operations or {"ops": [...]}.',
      preview: [],
      nextDoc: cloned,
      appliedCount: 0,
      errorCount: 1,
    };
  }

  const preview: PatchPreviewLine[] = [];
  let appliedCount = 0;
  let errorCount = 0;

  for (let i = 0; i < ops.length; i++) {
    const op = ops[i];
    if (!op || typeof op !== 'object' || !('op' in op)) {
      errorCount++;
      preview.push({
        index: i,
        op: 'unknown',
        target: '—',
        description: 'Invalid operation object',
        status: 'error',
        error: 'Missing "op" key',
      });
      continue;
    }

    switch (op.op) {
      case 'add_zone': {
        const id = op.id?.trim() || nextZoneId(cloned.zones);
        if (cloned.zones.some((z) => z.id === id)) {
          errorCount++;
          preview.push({
            index: i,
            op: op.op,
            target: id,
            description: `Add zone ${id}`,
            status: 'error',
            error: `Zone ID "${id}" already exists`,
          });
          break;
        }
        const shape = op.shape ?? 'rect';
        const b = op.b ?? [120, 100, 112, 80];
        const newZone: ZoneShape = {
          id,
          name: op.name || `Zone ${id}`,
          category: op.cat ?? 'room',
          op: op.mode ?? 'add',
          shape,
          x: clamp(Math.round(b[0]), 0, CANVAS_WIDTH - 16),
          y: clamp(Math.round(b[1]), 0, CANVAS_HEIGHT - 16),
          w: clamp(Math.round(b[2]), 16, CANVAS_WIDTH),
          h: clamp(Math.round(b[3]), 16, CANVAS_HEIGHT),
          chamfer: op.ch ?? (shape === 'chamfer' ? 16 : undefined),
          corridorWidth: op.cw ?? (shape === 'corridor' ? 24 : undefined),
          points: op.pts?.map(([px, py]) => ({
            x: clamp(Math.round(px), 0, CANVAS_WIDTH),
            y: clamp(Math.round(py), 0, CANVAS_HEIGHT),
          })),
          elevation: op.elev ?? 0,
          notes: op.notes ?? '',
          items: [],
        };
        if (newZone.points && newZone.points.length > 0) {
          Object.assign(newZone, getZoneBBox(newZone));
        }
        cloned.zones.push(newZone);
        appliedCount++;
        preview.push({
          index: i,
          op: op.op,
          target: id,
          description: `Add ${newZone.op} ${newZone.shape} "${newZone.name}" at [${newZone.x},${newZone.y},${newZone.w},${newZone.h}]`,
          status: 'ok',
        });
        break;
      }

      case 'update_zone': {
        const target = cloned.zones.find((z) => z.id === op.id);
        if (!target) {
          errorCount++;
          preview.push({
            index: i,
            op: op.op,
            target: op.id,
            description: `Update ${op.id}`,
            status: 'error',
            error: `Zone "${op.id}" not found`,
          });
          break;
        }
        const changes: string[] = [];
        if (op.name !== undefined) {
          target.name = op.name;
          changes.push(`name="${op.name}"`);
        }
        if (op.cat !== undefined) {
          target.category = op.cat;
          changes.push(`cat=${op.cat}`);
        }
        if (op.mode !== undefined) {
          target.op = op.mode;
          changes.push(`mode=${op.mode}`);
        }
        if (op.b !== undefined) {
          target.x = clamp(Math.round(op.b[0]), 0, CANVAS_WIDTH - 8);
          target.y = clamp(Math.round(op.b[1]), 0, CANVAS_HEIGHT - 8);
          target.w = clamp(Math.round(op.b[2]), 8, CANVAS_WIDTH);
          target.h = clamp(Math.round(op.b[3]), 8, CANVAS_HEIGHT);
          changes.push(`bounds=[${target.x},${target.y},${target.w},${target.h}]`);
        }
        if (op.pts !== undefined) {
          target.points = op.pts.map(([px, py]) => ({
            x: clamp(Math.round(px), 0, CANVAS_WIDTH),
            y: clamp(Math.round(py), 0, CANVAS_HEIGHT),
          }));
          Object.assign(target, getZoneBBox(target));
          changes.push(`pts(${target.points.length})`);
        }
        if (op.cw !== undefined) {
          target.corridorWidth = op.cw;
          changes.push(`width=${op.cw}px`);
        }
        if (op.ch !== undefined) {
          target.chamfer = op.ch;
          changes.push(`chamfer=${op.ch}px`);
        }
        if (op.elev !== undefined) {
          target.elevation = op.elev;
          changes.push(`elev=${op.elev}`);
        }
        if (op.notes !== undefined) {
          target.notes = op.notes;
          changes.push('notes updated');
        }
        appliedCount++;
        preview.push({
          index: i,
          op: op.op,
          target: op.id,
          description: `Update ${op.id}: ${changes.join(', ') || 'no fields changed'}`,
          status: 'ok',
        });
        break;
      }

      case 'move_zone': {
        const idx = cloned.zones.findIndex((z) => z.id === op.id);
        if (idx === -1) {
          errorCount++;
          preview.push({
            index: i,
            op: op.op,
            target: op.id,
            description: `Move ${op.id}`,
            status: 'error',
            error: `Zone "${op.id}" not found`,
          });
          break;
        }
        cloned.zones[idx] = moveZoneBy(cloned.zones[idx], op.dx ?? 0, op.dy ?? 0, 1);
        appliedCount++;
        preview.push({
          index: i,
          op: op.op,
          target: op.id,
          description: `Shift ${op.id} (${cloned.zones[idx].name}) by (${op.dx >= 0 ? '+' : ''}${op.dx}, ${op.dy >= 0 ? '+' : ''}${op.dy})px`,
          status: 'ok',
        });
        break;
      }

      case 'resize_zone': {
        const target = cloned.zones.find((z) => z.id === op.id);
        if (!target) {
          errorCount++;
          preview.push({
            index: i,
            op: op.op,
            target: op.id,
            description: `Resize ${op.id}`,
            status: 'error',
            error: `Zone "${op.id}" not found`,
          });
          break;
        }
        target.w = clamp(Math.round(op.w), 16, CANVAS_WIDTH - target.x);
        target.h = clamp(Math.round(op.h), 16, CANVAS_HEIGHT - target.y);
        appliedCount++;
        preview.push({
          index: i,
          op: op.op,
          target: op.id,
          description: `Resize ${op.id} (${target.name}) to ${target.w}×${target.h}px`,
          status: 'ok',
        });
        break;
      }

      case 'remove_zone': {
        const idx = cloned.zones.findIndex((z) => z.id === op.id);
        if (idx === -1) {
          errorCount++;
          preview.push({
            index: i,
            op: op.op,
            target: op.id,
            description: `Remove ${op.id}`,
            status: 'error',
            error: `Zone "${op.id}" not found`,
          });
          break;
        }
        const [removed] = cloned.zones.splice(idx, 1);
        appliedCount++;
        preview.push({
          index: i,
          op: op.op,
          target: op.id,
          description: `Remove zone ${removed.id} ("${removed.name}")`,
          status: 'ok',
        });
        break;
      }

      case 'add_item': {
        const target = cloned.zones.find((z) => z.id === op.zone);
        if (!target) {
          errorCount++;
          preview.push({
            index: i,
            op: op.op,
            target: op.zone,
            description: `Add item to ${op.zone}`,
            status: 'error',
            error: `Zone "${op.zone}" not found`,
          });
          break;
        }
        const itemId = op.id?.trim() || nextItemId(cloned.zones);
        target.items.push({
          id: itemId,
          name: op.name || 'Unnamed Item',
          kind: op.kind ?? 'prop',
          qty: Math.max(1, Math.round(op.qty ?? 1)),
          anchor: op.anchor ?? 'center',
          pos: op.pos ? { x: op.pos[0], y: op.pos[1] } : undefined,
          note: op.note,
        });
        appliedCount++;
        preview.push({
          index: i,
          op: op.op,
          target: `${op.zone}.${itemId}`,
          description: `Add "${op.name}" (${op.kind ?? 'prop'} ×${op.qty ?? 1}) to ${op.zone} (${target.name})`,
          status: 'ok',
        });
        break;
      }

      case 'update_item': {
        const target = cloned.zones.find((z) => z.id === op.zone);
        const item = target?.items.find((it) => it.id === op.id);
        if (!target || !item) {
          errorCount++;
          preview.push({
            index: i,
            op: op.op,
            target: `${op.zone}.${op.id}`,
            description: `Update item ${op.id}`,
            status: 'error',
            error: `Item "${op.id}" in zone "${op.zone}" not found`,
          });
          break;
        }
        if (op.name !== undefined) item.name = op.name;
        if (op.kind !== undefined) item.kind = op.kind;
        if (op.qty !== undefined) item.qty = Math.max(1, Math.round(op.qty));
        if (op.anchor !== undefined) item.anchor = op.anchor;
        if (op.pos !== undefined) item.pos = { x: op.pos[0], y: op.pos[1] };
        if (op.note !== undefined) item.note = op.note;
        appliedCount++;
        preview.push({
          index: i,
          op: op.op,
          target: `${op.zone}.${op.id}`,
          description: `Update ${item.id} ("${item.name}") in ${op.zone}`,
          status: 'ok',
        });
        break;
      }

      case 'remove_item': {
        const target = cloned.zones.find((z) => z.id === op.zone);
        const idx = target?.items.findIndex((it) => it.id === op.id) ?? -1;
        if (!target || idx === -1) {
          errorCount++;
          preview.push({
            index: i,
            op: op.op,
            target: `${op.zone}.${op.id}`,
            description: `Remove item ${op.id}`,
            status: 'error',
            error: `Item "${op.id}" in zone "${op.zone}" not found`,
          });
          break;
        }
        const [removed] = target.items.splice(idx, 1);
        appliedCount++;
        preview.push({
          index: i,
          op: op.op,
          target: `${op.zone}.${op.id}`,
          description: `Remove "${removed.name}" from ${op.zone}`,
          status: 'ok',
        });
        break;
      }

      case 'set_spawn': {
        cloned.spawn = {
          x: clamp(Math.round(op.x), 0, CANVAS_WIDTH),
          y: clamp(Math.round(op.y), 0, CANVAS_HEIGHT),
          dir: op.dir ?? cloned.spawn.dir,
        };
        appliedCount++;
        preview.push({
          index: i,
          op: op.op,
          target: 'spawn',
          description: `Move player spawn to (${cloned.spawn.x}, ${cloned.spawn.y}) facing ${cloned.spawn.dir}`,
          status: 'ok',
        });
        break;
      }

      case 'add_portal': {
        const pid = op.id?.trim() || nextPortalId(cloned.portals ?? []);
        const matchedBp = (allBlueprints ?? []).find(
          (bp) => bp.id === op.target || bp.code.toLowerCase() === op.target.toLowerCase()
        );
        cloned.portals = cloned.portals ?? [];
        cloned.portals.push({
          id: pid,
          label: op.label || `Portal ${pid}`,
          x: clamp(Math.round(op.x), 0, CANVAS_WIDTH),
          y: clamp(Math.round(op.y), 0, CANVAS_HEIGHT),
          targetBlueprintId: matchedBp ? matchedBp.id : op.target,
          transition: op.transition ?? 'door',
          note: op.note,
        });
        appliedCount++;
        preview.push({
          index: i,
          op: op.op,
          target: pid,
          description: `Add load-screen portal "${op.label}" at (${op.x}, ${op.y}) → ${matchedBp ? `${matchedBp.code} ${matchedBp.title}` : op.target}`,
          status: 'ok',
        });
        break;
      }

      case 'remove_portal': {
        const portals = cloned.portals ?? [];
        const idx = portals.findIndex((p) => p.id === op.id);
        if (idx === -1) {
          errorCount++;
          preview.push({
            index: i,
            op: op.op,
            target: op.id,
            description: `Remove portal ${op.id}`,
            status: 'error',
            error: `Portal "${op.id}" not found`,
          });
          break;
        }
        const [removed] = portals.splice(idx, 1);
        appliedCount++;
        preview.push({
          index: i,
          op: op.op,
          target: op.id,
          description: `Remove portal "${removed.label}"`,
          status: 'ok',
        });
        break;
      }

      case 'set_meta': {
        if (op.title !== undefined) cloned.title = op.title;
        if (op.summary !== undefined) cloned.summary = op.summary;
        if (op.tileSize !== undefined) cloned.tileSize = op.tileSize;
        if (op.archetype !== undefined) cloned.archetype = op.archetype;
        appliedCount++;
        preview.push({
          index: i,
          op: op.op,
          target: 'meta',
          description: `Update blueprint metadata`,
          status: 'ok',
        });
        break;
      }

      default: {
        errorCount++;
        preview.push({
          index: i,
          op: String((op as { op: unknown }).op),
          target: '—',
          description: 'Unsupported operation',
          status: 'error',
          error: `Unknown op "${String((op as { op: unknown }).op)}"`,
        });
      }
    }
  }

  cloned.updatedAt = new Date().toISOString();

  return {
    valid: appliedCount > 0 && errorCount === 0,
    preview,
    nextDoc: cloned,
    appliedCount,
    errorCount,
  };
}

export function buildSamplePatches(doc: LayoutDocument): Array<{ label: string; description: string; json: string }> {
  const first = doc.zones.find((z) => z.op === 'add') ?? doc.zones[0];
  const second = doc.zones.find((z) => z.op === 'add' && z.id !== first?.id) ?? first;
  const nextZ = nextZoneId(doc.zones);
  const firstBox = first ? getZoneBBox(first) : { x: 80, y: 80, w: 120, h: 80 };
  const secondBox = second ? getZoneBBox(second) : { x: 240, y: 120, w: 140, h: 100 };

  return [
    {
      label: 'Add intersecting side chamber',
      description: `Creates ${nextZ} intersecting ${first?.id ?? 'Z1'} and places a treasure chest inside.`,
      json: JSON.stringify(
        [
          {
            op: 'add_zone',
            id: nextZ,
            name: 'Secret Alcove',
            cat: 'secret',
            mode: 'add',
            shape: 'chamfer',
            b: [
              clamp(firstBox.x + firstBox.w - 16, 16, 520),
              clamp(firstBox.y - 24, 16, 260),
              96,
              72,
            ],
            ch: 16,
            notes: 'Added via AI micro-patch intersecting neighbor edge.',
          },
          {
            op: 'add_item',
            zone: nextZ,
            name: 'Relic Coffer',
            kind: 'loot',
            qty: 1,
            anchor: 'center',
            note: 'Rewards exploration',
          },
        ],
        null,
        2
      ),
    },
    {
      label: 'Carve interior courtyard cutout',
      description: `Subtracts a centered void cutout inside ${second?.id ?? 'Z2'} without altering surrounding zones.`,
      json: JSON.stringify(
        [
          {
            op: 'add_zone',
            id: nextZ,
            name: 'Carved Lightwell',
            cat: 'courtyard',
            mode: 'carve',
            shape: 'rect',
            b: [
              clamp(secondBox.x + Math.round(secondBox.w / 2) - 16, 16, 580),
              clamp(secondBox.y + Math.round(secondBox.h / 2) - 16, 16, 300),
              32,
              32,
            ],
            notes: 'Carved non-walkable interior opening.',
          },
        ],
        null,
        2
      ),
    },
    {
      label: 'Populate zone props & shift layout',
      description: `Adds two interactables to ${first?.id ?? 'Z1'} and nudges ${second?.id ?? 'Z2'} by +16px.`,
      json: JSON.stringify(
        [
          {
            op: 'add_item',
            zone: first?.id ?? 'Z1',
            name: 'Checkpoint Brazier',
            kind: 'interactable',
            qty: 1,
            anchor: 'center',
            note: 'Auto-saves player state',
          },
          {
            op: 'add_item',
            zone: first?.id ?? 'Z1',
            name: 'Wall Torch',
            kind: 'prop',
            qty: 2,
            anchor: 'perimeter',
          },
          ...(second
            ? [{ op: 'move_zone', id: second.id, dx: 16, dy: 0 }]
            : []),
        ],
        null,
        2
      ),
    },
  ];
}
