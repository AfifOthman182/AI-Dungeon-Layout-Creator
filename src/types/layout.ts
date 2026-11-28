export const CANVAS_WIDTH = 640;
export const CANVAS_HEIGHT = 360;

export type ArchetypeType = 'dungeon' | 'house' | 'world';

export type ShapeKind = 'rect' | 'chamfer' | 'ellipse' | 'polygon' | 'corridor';

export type BooleanOp = 'add' | 'carve';

export type ZoneCategory =
  | 'room'
  | 'corridor'
  | 'courtyard'
  | 'exterior'
  | 'water'
  | 'hazard'
  | 'secret'
  | 'landmark';

export type ItemKind =
  | 'prop'
  | 'interactable'
  | 'loot'
  | 'enemy'
  | 'npc'
  | 'spawn'
  | 'trigger'
  | 'door';

export type AnchorType =
  | 'center'
  | 'north'
  | 'south'
  | 'east'
  | 'west'
  | 'nw'
  | 'ne'
  | 'sw'
  | 'se'
  | 'perimeter'
  | 'scattered'
  | 'pinned';

export interface Point {
  x: number;
  y: number;
}

export interface BBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ZoneItem {
  id: string; // e.g., I1, I2
  name: string;
  kind: ItemKind;
  qty: number;
  anchor: AnchorType;
  pos?: Point; // used when anchor === 'pinned'
  note?: string;
}

export interface ZoneShape {
  id: string; // compact token-efficient ID: Z1, Z2, Z3...
  name: string;
  category: ZoneCategory;
  op: BooleanOp; // 'add' creates playable/defined space; 'carve' subtracts voids/pillars/walls
  shape: ShapeKind;
  // For rect, chamfer, ellipse:
  x: number;
  y: number;
  w: number;
  h: number;
  // For chamfer:
  chamfer?: number;
  // For polygon & corridor:
  points?: Point[];
  // For corridor:
  corridorWidth?: number;
  // Documentation & rules:
  notes: string;
  elevation: number; // e.g., 0 = ground, -1 = pit/water, 1 = raised platform
  items: ZoneItem[];
  locked?: boolean;
  hidden?: boolean;
}

export type FacingDir = 'N' | 'S' | 'E' | 'W';

export type PortalTransition = 'fade' | 'door' | 'stairs' | 'edge';

export interface PlayerSpawn {
  x: number;
  y: number;
  dir: FacingDir;
}

export interface AreaPortal {
  id: string; // e.g., P1, P2
  label: string;
  x: number;
  y: number;
  targetBlueprintId: string;
  transition: PortalTransition;
  note?: string;
}

export interface LayoutDocument {
  id: string;
  code: string; // compact AI area ID: M1, M2, M3...
  title: string;
  archetype: ArchetypeType;
  seed: number;
  resolution: { w: number; h: number };
  tileSize: number; // e.g. 8 or 16 px visual reference grid
  summary: string;
  spawn: PlayerSpawn;
  portals: AreaPortal[];
  zones: ZoneShape[];
  updatedAt: string;
}

export interface ProjectWorkspace {
  activeBlueprintId: string;
  blueprints: LayoutDocument[];
}

export interface ZoneIntersection {
  id: string; // e.g. "Z1<>Z2"
  a: string;
  b: string;
  bbox: BBox;
  centroid: Point;
  overlapPx: number; // approximate overlapping area in 640x360 pixels
  relation: 'connect' | 'carve' | 'overlap';
}

export type CanvasTool =
  | 'select'
  | 'rect'
  | 'chamfer'
  | 'ellipse'
  | 'polygon'
  | 'corridor'
  | 'carve-poly'
  | 'spawn'
  | 'portal';

export type WorkspaceTab = 'blueprint' | 'document' | 'feature-map' | 'ai-patch';

export type PatchOp =
  | {
      op: 'add_zone';
      id?: string;
      name: string;
      cat?: ZoneCategory;
      mode?: BooleanOp;
      shape?: ShapeKind;
      b?: [number, number, number, number]; // [x, y, w, h]
      pts?: [number, number][]; // for polygon or corridor
      cw?: number; // corridorWidth
      ch?: number; // chamfer size
      elev?: number;
      notes?: string;
    }
  | {
      op: 'update_zone';
      id: string;
      name?: string;
      cat?: ZoneCategory;
      mode?: BooleanOp;
      b?: [number, number, number, number];
      pts?: [number, number][];
      cw?: number;
      ch?: number;
      elev?: number;
      notes?: string;
    }
  | {
      op: 'move_zone';
      id: string;
      dx: number;
      dy: number;
    }
  | {
      op: 'resize_zone';
      id: string;
      w: number;
      h: number;
    }
  | {
      op: 'remove_zone';
      id: string;
    }
  | {
      op: 'add_item';
      zone: string;
      id?: string;
      name: string;
      kind?: ItemKind;
      qty?: number;
      anchor?: AnchorType;
      pos?: [number, number];
      note?: string;
    }
  | {
      op: 'update_item';
      zone: string;
      id: string;
      name?: string;
      kind?: ItemKind;
      qty?: number;
      anchor?: AnchorType;
      pos?: [number, number];
      note?: string;
    }
  | {
      op: 'remove_item';
      zone: string;
      id: string;
    }
  | {
      op: 'set_spawn';
      x: number;
      y: number;
      dir?: FacingDir;
    }
  | {
      op: 'add_portal';
      id?: string;
      label: string;
      x: number;
      y: number;
      target: string; // blueprint id or code like M2
      transition?: PortalTransition;
      note?: string;
    }
  | {
      op: 'remove_portal';
      id: string;
    }
  | {
      op: 'set_meta';
      title?: string;
      summary?: string;
      tileSize?: number;
      archetype?: ArchetypeType;
    };

export interface PatchPreviewLine {
  index: number;
  op: string;
  target: string;
  description: string;
  status: 'ok' | 'error';
  error?: string;
}

export const CATEGORY_META: Record<
  ZoneCategory,
  { label: string; stroke: string; fillPaper: string; fillSlate: string; code: string }
> = {
  room: {
    label: 'Room',
    stroke: '#2563EB',
    fillPaper: 'rgba(37, 99, 235, 0.08)',
    fillSlate: 'rgba(96, 165, 250, 0.14)',
    code: 'R',
  },
  corridor: {
    label: 'Corridor',
    stroke: '#475569',
    fillPaper: 'rgba(71, 85, 105, 0.09)',
    fillSlate: 'rgba(148, 163, 184, 0.14)',
    code: 'C',
  },
  courtyard: {
    label: 'Courtyard',
    stroke: '#16A34A',
    fillPaper: 'rgba(22, 163, 74, 0.09)',
    fillSlate: 'rgba(74, 222, 128, 0.13)',
    code: 'Y',
  },
  exterior: {
    label: 'Exterior',
    stroke: '#0D9488',
    fillPaper: 'rgba(13, 148, 136, 0.08)',
    fillSlate: 'rgba(45, 212, 191, 0.12)',
    code: 'E',
  },
  water: {
    label: 'Water',
    stroke: '#0284C7',
    fillPaper: 'rgba(2, 132, 199, 0.11)',
    fillSlate: 'rgba(56, 189, 248, 0.16)',
    code: 'W',
  },
  hazard: {
    label: 'Hazard',
    stroke: '#DC2626',
    fillPaper: 'rgba(220, 38, 38, 0.09)',
    fillSlate: 'rgba(248, 113, 113, 0.15)',
    code: 'H',
  },
  secret: {
    label: 'Secret',
    stroke: '#7C3AED',
    fillPaper: 'rgba(124, 58, 237, 0.09)',
    fillSlate: 'rgba(167, 139, 250, 0.15)',
    code: 'S',
  },
  landmark: {
    label: 'Landmark',
    stroke: '#D97706',
    fillPaper: 'rgba(217, 119, 6, 0.09)',
    fillSlate: 'rgba(251, 191, 36, 0.14)',
    code: 'L',
  },
};

export const ITEM_KIND_LABELS: Record<ItemKind, string> = {
  prop: 'Prop',
  interactable: 'Interactable',
  loot: 'Loot',
  enemy: 'Enemy',
  npc: 'NPC',
  spawn: 'Spawn',
  trigger: 'Trigger',
  door: 'Door',
};

export const ANCHOR_LABELS: Record<AnchorType, string> = {
  center: 'Center',
  north: 'North edge',
  south: 'South edge',
  east: 'East edge',
  west: 'West edge',
  nw: 'NW corner',
  ne: 'NE corner',
  sw: 'SW corner',
  se: 'SE corner',
  perimeter: 'Perimeter',
  scattered: 'Scattered',
  pinned: 'Pinned (X, Y)',
};
