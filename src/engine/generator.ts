import {
  ArchetypeType,
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  LayoutDocument,
  PlayerSpawn,
  ProjectWorkspace,
  ZoneShape,
} from '../types/layout';
import { clamp, getZoneBBox, snap } from './geometry';

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randInt(rng: () => number, min: number, max: number): number {
  return Math.floor(rng() * (max - min + 1)) + min;
}

export function generateProceduralLayout(
  archetype: ArchetypeType,
  seed: number,
  tileSize = 8,
  code = 'M1'
): LayoutDocument {
  const rng = mulberry32(seed);
  let zones: ZoneShape[] = [];
  let title = '';
  let summary = '';
  let spawn: PlayerSpawn = { x: 64, y: 180, dir: 'E' };

  if (archetype === 'dungeon') {
    const names = [
      'Sunken Reliquary — Wing A',
      'Obsidian Crypt — Lower Vault',
      'Ashen Catacombs — Floor 2',
      'Ironbound Keep — Undercroft',
    ];
    title = names[seed % names.length];
    summary =
      'High-resolution 640×360 dungeon blueprint featuring intersecting chambers, chamfered sanctum geometry, carved sightline pillars, and itemized encounter manifests.';
    zones = buildDungeonZones(rng, tileSize);
    const z1 = zones[0];
    if (z1) {
      spawn = {
        x: snap(z1.x + 24, tileSize),
        y: snap(z1.y + Math.round(z1.h / 2), tileSize),
        dir: 'E',
      };
    }
  } else if (archetype === 'house') {
    const names = [
      'Alderbrook Manor — Ground Floor',
      'Watchmaker Cottage — Main Plan',
      'Harbor Tavern & Inn — Floor 1',
      'Clockwork Guildhouse — Interior',
    ];
    title = names[seed % names.length];
    summary =
      'Compound architectural interior outline at 640×360 with intersecting room thresholds, carved interior walls/courtyard, and structured furniture & interactable manifests.';
    zones = buildHouseZones(rng, tileSize);
    const z1 = zones[0];
    if (z1) {
      spawn = {
        x: snap(z1.x + Math.round(z1.w / 2), tileSize),
        y: snap(z1.y + z1.h - 16, tileSize),
        dir: 'N',
      };
    }
  } else {
    const names = [
      'Aethelgard Peninsula — Overworld',
      'Shattered Coast — Region Map',
      'Verdant Basin — World Sector 01',
      'Highland Frontier — Overworld',
    ];
    title = names[seed % names.length];
    summary =
      '640×360 overworld region outline built from intersecting biome polygons, a carved/overlaid river artery, settlement clearings, and landmark trigger specs.';
    zones = buildWorldZones(rng, tileSize);
    const village = zones.find((z) => z.id === 'Z4') ?? zones[0];
    if (village) {
      const b = getZoneBBox(village);
      spawn = {
        x: snap(b.x + Math.round(b.w / 2), tileSize),
        y: snap(b.y + Math.round(b.h / 2), tileSize),
        dir: 'S',
      };
    }
  }

  return {
    id: `bp_${archetype}_${seed}_${Math.floor(rng() * 9999)}`,
    code,
    title,
    archetype,
    seed,
    resolution: { w: CANVAS_WIDTH, h: CANVAS_HEIGHT },
    tileSize,
    summary,
    spawn,
    portals: [],
    zones,
    updatedAt: new Date().toISOString(),
  };
}

export function createBlankBlueprint(code: string, title = 'Untitled Area'): LayoutDocument {
  return {
    id: `bp_blank_${Date.now()}_${Math.floor(Math.random() * 999)}`,
    code,
    title,
    archetype: 'dungeon',
    seed: 1000,
    resolution: { w: CANVAS_WIDTH, h: CANVAS_HEIGHT },
    tileSize: 8,
    summary: 'Custom 640×360 level outline.',
    spawn: { x: 160, y: 180, dir: 'E' },
    portals: [],
    zones: [
      {
        id: 'Z1',
        name: 'Starting Room',
        category: 'room',
        op: 'add',
        shape: 'rect',
        x: 112,
        y: 128,
        w: 160,
        h: 104,
        elevation: 0,
        notes: 'Initial room outline. Draw overlapping shapes or carve cutouts to expand.',
        items: [],
      },
    ],
    updatedAt: new Date().toISOString(),
  };
}

export function createStarterProject(): ProjectWorkspace {
  const dungeon = generateProceduralLayout('dungeon', 4042, 8, 'M1');
  const world = generateProceduralLayout('world', 2088, 8, 'M2');
  const house = generateProceduralLayout('house', 3104, 8, 'M3');

  // Connect load-screen portals across the 3 starter areas
  const z1 = dungeon.zones[0];
  const worldHighlands = world.zones.find((z) => z.id === 'Z5');
  const worldVillage = world.zones.find((z) => z.id === 'Z4');
  const housePorch = house.zones[0];

  dungeon.portals = [
    {
      id: 'P1',
      label: 'Surface Exit Stairs',
      x: z1 ? z1.x + 16 : 64,
      y: z1 ? z1.y + 24 : 152,
      targetBlueprintId: world.id,
      transition: 'stairs',
      note: 'Loads overworld outside Highland Gate',
    },
  ];

  world.portals = [
    {
      id: 'P1',
      label: 'Reliquary Dungeon Gate',
      x: worldHighlands ? getZoneBBox(worldHighlands).x + 120 : 512,
      y: worldHighlands ? getZoneBBox(worldHighlands).y + 40 : 96,
      targetBlueprintId: dungeon.id,
      transition: 'stairs',
      note: 'Enters Sunken Reliquary (M1)',
    },
    {
      id: 'P2',
      label: 'Manor Front Door',
      x: worldVillage ? getZoneBBox(worldVillage).x + 96 : 296,
      y: worldVillage ? getZoneBBox(worldVillage).y + 28 : 228,
      targetBlueprintId: house.id,
      transition: 'door',
      note: 'Enters Alderbrook Manor (M3)',
    },
  ];

  house.portals = [
    {
      id: 'P1',
      label: 'Exit to Oakhaven',
      x: housePorch ? housePorch.x + Math.round(housePorch.w / 2) : 312,
      y: housePorch ? housePorch.y + housePorch.h - 8 : 328,
      targetBlueprintId: world.id,
      transition: 'door',
      note: 'Returns to Oakhaven Village (M2)',
    },
  ];

  return {
    activeBlueprintId: dungeon.id,
    blueprints: [dungeon, world, house],
  };
}

function buildDungeonZones(rng: () => number, g: number): ZoneShape[] {
  const shiftY = snap(randInt(rng, -16, 16), g);
  const bossX = snap(randInt(rng, 432, 464), g);
  const bossY = snap(clamp(88 + shiftY, 40, 144), g);
  const hubX = snap(randInt(rng, 216, 248), g);
  const hubY = snap(clamp(120 + shiftY, 80, 160), g);
  const entryX = snap(randInt(rng, 32, 56), g);
  const entryY = snap(clamp(136 - Math.round(shiftY / 2), 96, 192), g);
  const northX = snap(hubX + randInt(rng, -24, 16), g);
  const southX = snap(hubX + randInt(rng, -16, 40), g);
  const secretX = snap(randInt(rng, 488, 520), g);
  const secretY = snap(randInt(rng, 248, 268), g);

  const z1: ZoneShape = {
    id: 'Z1',
    name: 'Entrance Vestibule',
    category: 'room',
    op: 'add',
    shape: 'rect',
    x: entryX,
    y: entryY,
    w: snap(112, g),
    h: snap(88, g),
    elevation: 0,
    notes: 'Player entry room. Warm torchlight near stairs; safe zone with no enemy aggro.',
    items: [
      { id: 'I1', name: 'Entry Stairwell', kind: 'spawn', qty: 1, anchor: 'west', note: 'Player spawn face east' },
      { id: 'I2', name: 'Wall Brazier', kind: 'prop', qty: 2, anchor: 'north', note: 'Flickering point light r=48px' },
      { id: 'I3', name: 'Lore Tablet', kind: 'interactable', qty: 1, anchor: 'se', note: 'Inspectable dungeon hint' },
    ],
  };

  const z2: ZoneShape = {
    id: 'Z2',
    name: 'West Approach Corridor',
    category: 'corridor',
    op: 'add',
    shape: 'corridor',
    x: 0,
    y: 0,
    w: 0,
    h: 0,
    corridorWidth: snap(32, g),
    points: [
      { x: z1.x + z1.w - 8, y: z1.y + Math.round(z1.h / 2) },
      { x: hubX + 16, y: z1.y + Math.round(z1.h / 2) },
      { x: hubX + 16, y: hubY + 56 },
    ],
    elevation: 0,
    notes: 'Intersecting stone corridor linking Z1 to Z3. Narrow chokepoint with spike trap.',
    items: [
      { id: 'I4', name: 'Floor Spike Strip', kind: 'trigger', qty: 1, anchor: 'center', note: 'Cycles every 2.4s' },
      { id: 'I5', name: 'Iron Gate', kind: 'door', qty: 1, anchor: 'west', note: 'Opens automatically on entry' },
    ],
  };
  Object.assign(z2, getZoneBBox(z2));

  const z3: ZoneShape = {
    id: 'Z3',
    name: 'Central Pillared Hall',
    category: 'room',
    op: 'add',
    shape: 'chamfer',
    x: hubX,
    y: hubY,
    w: snap(160, g),
    h: snap(120, g),
    chamfer: snap(24, g),
    elevation: 0,
    notes: 'Main multi-exit hub. Chamfered corners give diagonal sightlines; central pillar carved by Z7.',
    items: [
      { id: 'I6', name: 'Skeleton Sentinel', kind: 'enemy', qty: 2, anchor: 'scattered', note: 'Patrols around carved pillar' },
      { id: 'I7', name: 'Cracked Urn Cluster', kind: 'prop', qty: 4, anchor: 'perimeter', note: 'Destructible; drops coins' },
      { id: 'I8', name: 'Pressure Switch', kind: 'interactable', qty: 1, anchor: 'north', note: 'Unlocks Z6 Vault gate' },
    ],
  };

  const z4: ZoneShape = {
    id: 'Z4',
    name: 'Northern Scriptorium',
    category: 'room',
    op: 'add',
    shape: 'rect',
    x: clamp(northX, 160, 360),
    y: snap(24, g),
    w: snap(136, g),
    h: snap(Math.max(72, hubY - 8), g),
    elevation: 1,
    notes: 'Directly intersects north edge of Z3 to form an open wide archway. Raised 1 tile.',
    items: [
      { id: 'I9', name: 'Runed Bookshelf', kind: 'prop', qty: 3, anchor: 'north', note: 'Solid collider along north wall' },
      { id: 'I10', name: 'Silver Key Chest', kind: 'loot', qty: 1, anchor: 'ne', note: 'Contains Sanctum Key' },
      { id: 'I11', name: 'Arcane Wisp', kind: 'enemy', qty: 1, anchor: 'center', note: 'Ranged orb attack' },
    ],
  };

  const z5: ZoneShape = {
    id: 'Z5',
    name: 'Boss Sanctum',
    category: 'landmark',
    op: 'add',
    shape: 'ellipse',
    x: bossX,
    y: bossY,
    w: snap(152, g),
    h: snap(136, g),
    elevation: 0,
    notes: 'Circular/pixelated arena for chapter boss. Intersects east bridge Z8; locks on boss aggro.',
    items: [
      { id: 'I12', name: 'Stone Boss Altar', kind: 'prop', qty: 1, anchor: 'center', note: 'Low cover obstacle' },
      { id: 'I13', name: 'Warden Boss Spawn', kind: 'enemy', qty: 1, anchor: 'east', note: 'Triggers encounter cutscene' },
      { id: 'I14', name: 'Exit Portal Pedestal', kind: 'trigger', qty: 1, anchor: 'se', note: 'Activates after boss defeat' },
    ],
  };

  const z6: ZoneShape = {
    id: 'Z6',
    name: 'Flooded Cistern',
    category: 'water',
    op: 'add',
    shape: 'polygon',
    x: 0,
    y: 0,
    w: 0,
    h: 0,
    points: [
      { x: clamp(southX, 160, 320), y: hubY + z3.h - 16 },
      { x: clamp(southX + 144, 304, 464), y: hubY + z3.h - 16 },
      { x: clamp(southX + 168, 328, 480), y: snap(328, g) },
      { x: clamp(southX + 24, 184, 344), y: snap(336, g) },
      { x: clamp(southX - 16, 144, 304), y: snap(288, g) },
    ],
    elevation: -1,
    notes: 'Irregular shallow water basin intersecting south face of Z3. Slows movement by 30%.',
    items: [
      { id: 'I15', name: 'Stepping Stones', kind: 'prop', qty: 5, anchor: 'scattered', note: 'Dry walkable patches' },
      { id: 'I16', name: 'Sunken Relic', kind: 'loot', qty: 1, anchor: 'sw', note: 'Optional collectible' },
    ],
  };
  Object.assign(z6, getZoneBBox(z6));

  const z7: ZoneShape = {
    id: 'Z7',
    name: 'Carved Obelisk Pillar',
    category: 'hazard',
    op: 'carve',
    shape: 'chamfer',
    x: snap(z3.x + Math.round(z3.w / 2) - 20, g),
    y: snap(z3.y + Math.round(z3.h / 2) - 20, g),
    w: snap(40, g),
    h: snap(40, g),
    chamfer: snap(8, g),
    elevation: 2,
    notes: 'Subtracted solid masonry cutout inside Z3. Blocks projectiles and enemy line-of-sight.',
    items: [],
  };

  const z8: ZoneShape = {
    id: 'Z8',
    name: 'Sanctum Causeway',
    category: 'corridor',
    op: 'add',
    shape: 'rect',
    x: z3.x + z3.w - 16,
    y: snap(bossY + 48, g),
    w: snap(Math.max(48, bossX - (z3.x + z3.w) + 32), g),
    h: snap(36, g),
    elevation: 0,
    notes: 'Short bridge intersecting Z3 and Z5. Hosts the locked Sanctum Door.',
    items: [
      { id: 'I17', name: 'Sanctum Double Door', kind: 'door', qty: 1, anchor: 'center', note: 'Requires Silver Key from Z4' },
    ],
  };

  const z9: ZoneShape = {
    id: 'Z9',
    name: 'Hidden Reliquary',
    category: 'secret',
    op: 'add',
    shape: 'rect',
    x: clamp(secretX, 448, 536),
    y: clamp(secretY, 224, 272),
    w: snap(88, g),
    h: snap(64, g),
    elevation: 0,
    notes: 'Secret alcove connected via breakable south wall of Z5.',
    items: [
      { id: 'I18', name: 'Cracked Wall Seam', kind: 'interactable', qty: 1, anchor: 'north', note: 'Bombable entrance' },
      { id: 'I19', name: 'Gilded Chest', kind: 'loot', qty: 1, anchor: 'center', note: 'Rare weapon upgrade' },
    ],
  };

  return [z1, z2, z3, z4, z5, z6, z7, z8, z9];
}

function buildHouseZones(rng: () => number, g: number): ZoneShape[] {
  const offsetX = snap(randInt(rng, -16, 16), g);
  const offsetY = snap(randInt(rng, -8, 8), g);

  const z1: ZoneShape = {
    id: 'Z1',
    name: 'Front Porch',
    category: 'exterior',
    op: 'add',
    shape: 'rect',
    x: snap(248 + offsetX, g),
    y: snap(280 + offsetY, g),
    w: snap(128, g),
    h: snap(56, g),
    elevation: 0,
    notes: 'Wooden entry veranda overlapping the south doorway of the Living Hall (Z2).',
    items: [
      { id: 'I1', name: 'Front Door Mat', kind: 'spawn', qty: 1, anchor: 'south', note: 'Exterior-to-interior transition' },
      { id: 'I2', name: 'Porch Lantern', kind: 'prop', qty: 2, anchor: 'north', note: 'Warm yellow glow at dusk' },
      { id: 'I3', name: 'Mailbox', kind: 'interactable', qty: 1, anchor: 'se', note: 'Displays quest letters' },
    ],
  };

  const z2: ZoneShape = {
    id: 'Z2',
    name: 'Main Living Hall',
    category: 'room',
    op: 'add',
    shape: 'rect',
    x: snap(192 + offsetX, g),
    y: snap(144 + offsetY, g),
    w: snap(240, g),
    h: snap(144, g),
    elevation: 0,
    notes: 'Central timber-floored hall connecting all house wings. Center hearth column carved by Z7.',
    items: [
      { id: 'I4', name: 'Woven Area Rug', kind: 'prop', qty: 1, anchor: 'center', note: 'Non-colliding floor layer' },
      { id: 'I5', name: 'Oak Reading Table', kind: 'prop', qty: 1, anchor: 'sw', note: 'Solid furniture collider' },
      { id: 'I6', name: 'Caretaker NPC', kind: 'npc', qty: 1, anchor: 'east', note: 'Idle dialogue loop' },
    ],
  };

  const z3: ZoneShape = {
    id: 'Z3',
    name: 'Kitchen & Pantry',
    category: 'room',
    op: 'add',
    shape: 'rect',
    x: snap(64 + offsetX, g),
    y: snap(144 + offsetY, g),
    w: snap(144, g),
    h: snap(128, g),
    elevation: 0,
    notes: 'West wing intersecting Z2 by 16px for open pass-through doorway.',
    items: [
      { id: 'I7', name: 'Cast-Iron Stove', kind: 'interactable', qty: 1, anchor: 'north', note: 'Opens cooking craft menu' },
      { id: 'I8', name: 'Prep Counter', kind: 'prop', qty: 2, anchor: 'west', note: 'Tiled counter with utensils' },
      { id: 'I9', name: 'Pantry Barrel', kind: 'loot', qty: 3, anchor: 'sw', note: 'Refills ingredients daily' },
    ],
  };

  const z4: ZoneShape = {
    id: 'Z4',
    name: 'Sunroom Conservatory',
    category: 'courtyard',
    op: 'add',
    shape: 'chamfer',
    x: snap(416 + offsetX, g),
    y: snap(136 + offsetY, g),
    w: snap(144, g),
    h: snap(136, g),
    chamfer: snap(24, g),
    elevation: 0,
    notes: 'Glass-walled bay room on the east side with octagonal chamfered outer edges.',
    items: [
      { id: 'I10', name: 'Potted Fern Planter', kind: 'prop', qty: 4, anchor: 'perimeter', note: 'Decorative foliage' },
      { id: 'I11', name: 'Tea Table Set', kind: 'interactable', qty: 1, anchor: 'center', note: 'Restores stamina' },
    ],
  };

  const z5: ZoneShape = {
    id: 'Z5',
    name: 'Master Bedroom',
    category: 'room',
    op: 'add',
    shape: 'rect',
    x: snap(112 + offsetX, g),
    y: snap(32 + offsetY, g),
    w: snap(176, g),
    h: snap(120, g),
    elevation: 0,
    notes: 'North-west private bedroom intersecting north edge of Z2 & Z3.',
    items: [
      { id: 'I12', name: 'Canopy Bed', kind: 'interactable', qty: 1, anchor: 'nw', note: 'Save game & advance day' },
      { id: 'I13', name: 'Wardrobe Closet', kind: 'interactable', qty: 1, anchor: 'ne', note: 'Outfit swap menu' },
      { id: 'I14', name: 'Bedroom Door', kind: 'door', qty: 1, anchor: 'south', note: 'Swings inward' },
    ],
  };

  const z6: ZoneShape = {
    id: 'Z6',
    name: 'Study & Loft Stairs',
    category: 'room',
    op: 'add',
    shape: 'rect',
    x: snap(304 + offsetX, g),
    y: snap(32 + offsetY, g),
    w: snap(160, g),
    h: snap(120, g),
    elevation: 0,
    notes: 'North-east study intersecting Z2. Houses stairs to upper floor.',
    items: [
      { id: 'I15', name: 'Drafting Desk', kind: 'interactable', qty: 1, anchor: 'north', note: 'Displays world map UI' },
      { id: 'I16', name: 'Upstairs Flight', kind: 'trigger', qty: 1, anchor: 'east', note: 'Loads Floor 2 scene' },
      { id: 'I17', name: 'Locked Journal Drawer', kind: 'loot', qty: 1, anchor: 'nw', note: 'Contains cellar key' },
    ],
  };

  const z7: ZoneShape = {
    id: 'Z7',
    name: 'Stone Hearth Chimney',
    category: 'hazard',
    op: 'carve',
    shape: 'rect',
    x: snap(288 + offsetX, g),
    y: snap(152 + offsetY, g),
    w: snap(40, g),
    h: snap(32, g),
    elevation: 1,
    notes: 'Carved structural masonry fireplace block inside Z2 separating north room doors.',
    items: [],
  };

  return [z1, z2, z3, z4, z5, z6, z7];
}

function buildWorldZones(rng: () => number, g: number): ZoneShape[] {
  const jitter = snap(randInt(rng, -16, 16), g);

  const z1: ZoneShape = {
    id: 'Z1',
    name: 'Mainland Coastline',
    category: 'exterior',
    op: 'add',
    shape: 'polygon',
    x: 0,
    y: 0,
    w: 0,
    h: 0,
    points: [
      { x: snap(48, g), y: snap(80 + jitter, g) },
      { x: snap(176, g), y: snap(32, g) },
      { x: snap(448, g), y: snap(24, g) },
      { x: snap(584, g), y: snap(88, g) },
      { x: snap(600, g), y: snap(240, g) },
      { x: snap(480, g), y: snap(320, g) },
      { x: snap(248, g), y: snap(328, g) },
      { x: snap(88, g), y: snap(288, g) },
      { x: snap(32, g), y: snap(192, g) },
    ],
    elevation: 0,
    notes: 'Outer landmass polygon bounding the playable overworld island on 640×360.',
    items: [
      { id: 'I1', name: 'Region Boundary Sign', kind: 'prop', qty: 2, anchor: 'perimeter', note: 'Coastal cliff markers' },
    ],
  };
  Object.assign(z1, getZoneBBox(z1));

  const z2: ZoneShape = {
    id: 'Z2',
    name: 'Whispering Pine Forest',
    category: 'courtyard',
    op: 'add',
    shape: 'polygon',
    x: 0,
    y: 0,
    w: 0,
    h: 0,
    points: [
      { x: snap(72, g), y: snap(104, g) },
      { x: snap(232, g), y: snap(72, g) },
      { x: snap(256, g), y: snap(184, g) },
      { x: snap(184, g), y: snap(240, g) },
      { x: snap(64, g), y: snap(208, g) },
    ],
    elevation: 0,
    notes: 'Dense woodland biome intersecting western half of Z1. Canopy shadows & foraging nodes.',
    items: [
      {
        id: 'I2',
        name: 'Timber Shrine',
        kind: 'interactable',
        qty: 1,
        anchor: 'center',
        note: 'Fast travel beacon',
      },
      { id: 'I3', name: 'Wild Boar Pack', kind: 'enemy', qty: 3, anchor: 'scattered', note: 'Low-level forest encounter' },
      { id: 'I4', name: 'Herb Cluster', kind: 'loot', qty: 5, anchor: 'perimeter', note: 'Respawns every 10 min' },
    ],
  };
  Object.assign(z2, getZoneBBox(z2));

  const z3: ZoneShape = {
    id: 'Z3',
    name: 'Silvermelt River',
    category: 'water',
    op: 'add',
    shape: 'corridor',
    x: 0,
    y: 0,
    w: 0,
    h: 0,
    corridorWidth: snap(24, g),
    points: [
      { x: snap(360 + jitter, g), y: snap(32, g) },
      { x: snap(344 + jitter, g), y: snap(136, g) },
      { x: snap(296 + jitter, g), y: snap(208, g) },
      { x: snap(320 + jitter, g), y: snap(328, g) },
    ],
    elevation: -1,
    notes: 'Winding water artery intersecting Z1, Z4, and Z5. Crossable only at bridge triggers.',
    items: [
      { id: 'I5', name: 'Timber Arch Bridge', kind: 'prop', qty: 1, anchor: 'center', note: 'Walkable river crossing' },
      { id: 'I6', name: 'Fishing Pier', kind: 'interactable', qty: 1, anchor: 'south', note: 'Launches fishing minigame' },
    ],
  };
  Object.assign(z3, getZoneBBox(z3));

  const z4: ZoneShape = {
    id: 'Z4',
    name: 'Oakhaven Village',
    category: 'room',
    op: 'add',
    shape: 'chamfer',
    x: snap(200, g),
    y: snap(200, g),
    w: snap(128, g),
    h: snap(96, g),
    chamfer: snap(20, g),
    elevation: 0,
    notes: 'Central settlement intersecting south forest Z2 and west bank of river Z3.',
    items: [
      { id: 'I7', name: 'Town Square Well', kind: 'spawn', qty: 1, anchor: 'center', note: 'Default world respawn' },
      { id: 'I8', name: 'Blacksmith NPC', kind: 'npc', qty: 1, anchor: 'nw', note: 'Gear upgrade vendor' },
      { id: 'I9', name: 'Inn Entrance Trigger', kind: 'door', qty: 1, anchor: 'ne', note: 'Loads House Interior map' },
    ],
  };

  const z5: ZoneShape = {
    id: 'Z5',
    name: 'Ironpeak Highlands',
    category: 'landmark',
    op: 'add',
    shape: 'polygon',
    x: 0,
    y: 0,
    w: 0,
    h: 0,
    points: [
      { x: snap(392, g), y: snap(48, g) },
      { x: snap(544, g), y: snap(72, g) },
      { x: snap(568, g), y: snap(176, g) },
      { x: snap(440, g), y: snap(192, g) },
      { x: snap(376, g), y: snap(128, g) },
    ],
    elevation: 2,
    notes: 'Elevated rocky plateau in NE quadrant. Houses entrance to the Sunken Reliquary dungeon.',
    items: [
      { id: 'I10', name: 'Dungeon Gate', kind: 'trigger', qty: 1, anchor: 'ne', note: 'Loads Dungeon layout' },
      { id: 'I11', name: 'Stone Golem', kind: 'enemy', qty: 2, anchor: 'center', note: 'Guards mountain trail' },
    ],
  };
  Object.assign(z5, getZoneBBox(z5));

  const z6: ZoneShape = {
    id: 'Z6',
    name: 'East Harbor Bay',
    category: 'water',
    op: 'carve',
    shape: 'ellipse',
    x: snap(488, g),
    y: snap(216, g),
    w: snap(120, g),
    h: snap(88, g),
    elevation: -1,
    notes: 'Carved coastal cove cutting into the SE shoreline of Z1.',
    items: [
      { id: 'I12', name: 'Ferry Dock', kind: 'interactable', qty: 1, anchor: 'west', note: 'Fast travel to island' },
    ],
  };

  const z7: ZoneShape = {
    id: 'Z7',
    name: 'King’s Road',
    category: 'corridor',
    op: 'add',
    shape: 'corridor',
    x: 0,
    y: 0,
    w: 0,
    h: 0,
    corridorWidth: snap(16, g),
    points: [
      { x: snap(144, g), y: snap(168, g) },
      { x: snap(264, g), y: snap(248, g) },
      { x: snap(376, g), y: snap(208, g) },
      { x: snap(472, g), y: snap(128, g) },
    ],
    elevation: 0,
    notes: 'Dirt highway linking Forest Shrine (Z2), Village (Z4), River Bridge (Z3), and Highlands (Z5).',
    items: [
      { id: 'I13', name: 'Wooden Signpost', kind: 'interactable', qty: 2, anchor: 'center', note: 'Shows region directions' },
    ],
  };
  Object.assign(z7, getZoneBBox(z7));

  return [z1, z2, z3, z4, z5, z6, z7];
}
