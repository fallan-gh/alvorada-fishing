import type { TimePreset, WeatherPreset } from '../core/EventBus';
import type { FishLandmark } from '../world/PierAndProps';

export interface LureSpec {
  id: string;
  name: string;
  shortName: string;
  subtitle: string;
  depthTarget: number; // meters below surface (0 = topwater)
  sinkRate: number; // m/s
  buoyancy: number;
  weightGrams: number;
  actionStyle: 'float' | 'topwater' | 'diver' | 'spinner' | 'jig';
  price: number;
  colorHex: number;
  accentHex: number;
}

export interface FishSpecies {
  id: string;
  name: string;
  scientificName: string;
  description: string;
  minWeightKg: number;
  maxWeightKg: number;
  trophyWeightKg: number;
  legendaryWeightKg: number;
  baseLengthCm: number;
  preferredDepthMin: number;
  preferredDepthMax: number;
  preferredLandmarks: FishLandmark['kind'][];
  preferredLures: string[];
  activeTimes: TimePreset[];
  bonusWeather: WeatherPreset[];
  fightPower: number; // 0.6..2.6
  stamina: number; // seconds of fight energy
  jumpChance: number; // 0..1
  speed: number; // m/s
  xpBase: number;
  coinBase: number;
  // Visual anatomy & palette
  bodyShape: {
    lengthScale: number;
    heightRatio: number;
    widthRatio: number;
    tailFork: number;
    dorsalSize: number;
  };
  colors: {
    dorsal: string;
    flank: string;
    belly: string;
    stripe: string;
    fin: string;
    pattern: 'spots' | 'bars' | 'lateral' | 'scales' | 'gold' | 'catfish';
  };
}

export interface GearUpgrade {
  id: string;
  category: 'rod' | 'reel' | 'line';
  name: string;
  description: string;
  price: number;
  statLabel: string;
  powerBonus: number;
}

export const LURES: LureSpec[] = [
  {
    id: 'bobber',
    name: 'Boia & Minhoca',
    shortName: 'Boia',
    subtitle: 'Superfície / Raso · Versátil',
    depthTarget: 0.75,
    sinkRate: 0.45,
    buoyancy: 1.0,
    weightGrams: 14,
    actionStyle: 'float',
    price: 0,
    colorHex: 0xd93829,
    accentHex: 0xf4efe6,
  },
  {
    id: 'popper',
    name: 'Popper Superfície',
    shortName: 'Popper',
    subtitle: 'Topwater · Ataques Explosivos',
    depthTarget: 0.05,
    sinkRate: 0.1,
    buoyancy: 1.4,
    weightGrams: 18,
    actionStyle: 'topwater',
    price: 0,
    colorHex: 0xe6b832,
    accentHex: 0xd94326,
  },
  {
    id: 'crankbait',
    name: 'Crankbait Mergulhador',
    shortName: 'Crankbait',
    subtitle: 'Meia-Água (2–4m) · Predadores',
    depthTarget: 2.6,
    sinkRate: 0.9,
    buoyancy: 0.35,
    weightGrams: 22,
    actionStyle: 'diver',
    price: 0,
    colorHex: 0x2fa87c,
    accentHex: 0xf0c954,
  },
  {
    id: 'spinner',
    name: 'Spinner Prateado',
    shortName: 'Spinner',
    subtitle: 'Brilho Intenso · Trutas & Dourados',
    depthTarget: 1.8,
    sinkRate: 1.15,
    buoyancy: 0.0,
    weightGrams: 20,
    actionStyle: 'spinner',
    price: 0,
    colorHex: 0xdce6f0,
    accentHex: 0xc92c2c,
  },
  {
    id: 'jig',
    name: 'Jig Profundo',
    shortName: 'Jig Fundo',
    subtitle: 'Fundo (4–9m) · Gigantes & Lendários',
    depthTarget: 6.8,
    sinkRate: 1.9,
    buoyancy: -0.4,
    weightGrams: 34,
    actionStyle: 'jig',
    price: 0,
    colorHex: 0x3b4d7a,
    accentHex: 0xe87b35,
  },
];

export const FISH_SPECIES: FishSpecies[] = [
  {
    id: 'rainbow_trout',
    name: 'Truta Arco-Íris',
    scientificName: 'Oncorhynchus mykiss',
    description:
      'Ágil e acrobática em águas frias e cristalinas. Adora alvorada e iscas com brilho metálico.',
    minWeightKg: 0.9,
    maxWeightKg: 6.4,
    trophyWeightKg: 4.2,
    legendaryWeightKg: 5.6,
    baseLengthCm: 48,
    preferredDepthMin: 0.7,
    preferredDepthMax: 3.4,
    preferredLandmarks: ['rock_shelf', 'pier_shadow'],
    preferredLures: ['spinner', 'bobber', 'crankbait'],
    activeTimes: ['dawn', 'noon'],
    bonusWeather: ['clear', 'mist'],
    fightPower: 1.05,
    stamina: 14,
    jumpChance: 0.72,
    speed: 3.4,
    xpBase: 90,
    coinBase: 65,
    bodyShape: { lengthScale: 1.0, heightRatio: 0.25, widthRatio: 0.13, tailFork: 0.28, dorsalSize: 0.9 },
    colors: {
      dorsal: '#2d4b3f',
      flank: '#9db8b4',
      belly: '#e6ece8',
      stripe: '#d96b88',
      fin: '#5c6b5e',
      pattern: 'spots',
    },
  },
  {
    id: 'black_bass',
    name: 'Black Bass',
    scientificName: 'Micropterus salmoides',
    description:
      'Predador de emboscada que patrulha nenúfares e troncos submersos. Golpes explosivos na superfície.',
    minWeightKg: 1.1,
    maxWeightKg: 7.2,
    trophyWeightKg: 4.5,
    legendaryWeightKg: 6.1,
    baseLengthCm: 46,
    preferredDepthMin: 0.2,
    preferredDepthMax: 2.8,
    preferredLandmarks: ['lily_cove', 'sunken_log'],
    preferredLures: ['popper', 'crankbait', 'bobber'],
    activeTimes: ['dawn', 'sunset'],
    bonusWeather: ['clear', 'rain'],
    fightPower: 1.22,
    stamina: 16,
    jumpChance: 0.66,
    speed: 3.2,
    xpBase: 110,
    coinBase: 80,
    bodyShape: { lengthScale: 0.95, heightRatio: 0.30, widthRatio: 0.15, tailFork: 0.22, dorsalSize: 1.05 },
    colors: {
      dorsal: '#2b3f22',
      flank: '#6d874c',
      belly: '#dfe4cf',
      stripe: '#23311a',
      fin: '#4b5b36',
      pattern: 'lateral',
    },
  },
  {
    id: 'tucunare',
    name: 'Tucunaré-Açu',
    scientificName: 'Cichla temensis',
    description:
      'Bruto, colorido e territorial. Suas arrancadas iniciais testam imediatamente a regulagem do freio.',
    minWeightKg: 2.2,
    maxWeightKg: 11.8,
    trophyWeightKg: 7.5,
    legendaryWeightKg: 10.2,
    baseLengthCm: 62,
    preferredDepthMin: 0.2,
    preferredDepthMax: 3.2,
    preferredLandmarks: ['lily_cove', 'sunken_log', 'rock_shelf'],
    preferredLures: ['popper', 'crankbait', 'spinner'],
    activeTimes: ['noon', 'dawn', 'sunset'],
    bonusWeather: ['clear'],
    fightPower: 1.65,
    stamina: 21,
    jumpChance: 0.58,
    speed: 4.1,
    xpBase: 165,
    coinBase: 125,
    bodyShape: { lengthScale: 1.12, heightRatio: 0.31, widthRatio: 0.16, tailFork: 0.18, dorsalSize: 1.15 },
    colors: {
      dorsal: '#2d4b24',
      flank: '#d8b434',
      belly: '#f0df94',
      stripe: '#1f2419',
      fin: '#c74d2c',
      pattern: 'bars',
    },
  },
  {
    id: 'dourado',
    name: 'Dourado',
    scientificName: 'Salminus brasiliensis',
    description:
      'O "Rei do Rio": escamas de ouro puro, mandíbula poderosa e saltos espetaculares fora d’água.',
    minWeightKg: 3.0,
    maxWeightKg: 15.5,
    trophyWeightKg: 10.0,
    legendaryWeightKg: 13.5,
    baseLengthCm: 72,
    preferredDepthMin: 0.8,
    preferredDepthMax: 4.5,
    preferredLandmarks: ['rock_shelf', 'deep_channel'],
    preferredLures: ['spinner', 'crankbait', 'popper'],
    activeTimes: ['sunset', 'dawn'],
    bonusWeather: ['clear', 'rain'],
    fightPower: 1.95,
    stamina: 26,
    jumpChance: 0.88,
    speed: 4.6,
    xpBase: 220,
    coinBase: 175,
    bodyShape: { lengthScale: 1.24, heightRatio: 0.27, widthRatio: 0.14, tailFork: 0.36, dorsalSize: 0.95 },
    colors: {
      dorsal: '#7a5c14',
      flank: '#e5b93a',
      belly: '#fae8a2',
      stripe: '#a86b12',
      fin: '#d95724',
      pattern: 'gold',
    },
  },
  {
    id: 'northern_pike',
    name: 'Lúcio-Europeu',
    scientificName: 'Esox lucius',
    description:
      'Torpedo camuflado entre juncos e galhadas. Ataca em explosões súbitas com arrancadas laterais.',
    minWeightKg: 2.5,
    maxWeightKg: 14.0,
    trophyWeightKg: 9.0,
    legendaryWeightKg: 12.2,
    baseLengthCm: 78,
    preferredDepthMin: 1.0,
    preferredDepthMax: 4.2,
    preferredLandmarks: ['sunken_log', 'lily_cove'],
    preferredLures: ['crankbait', 'spinner', 'popper'],
    activeTimes: ['dawn', 'noon', 'sunset'],
    bonusWeather: ['mist', 'rain'],
    fightPower: 1.55,
    stamina: 20,
    jumpChance: 0.35,
    speed: 4.4,
    xpBase: 155,
    coinBase: 120,
    bodyShape: { lengthScale: 1.38, heightRatio: 0.18, widthRatio: 0.12, tailFork: 0.34, dorsalSize: 0.78 },
    colors: {
      dorsal: '#233b2a',
      flank: '#4c6d45',
      belly: '#cfd6be',
      stripe: '#b8c47a',
      fin: '#8c4b32',
      pattern: 'spots',
    },
  },
  {
    id: 'mirror_carp',
    name: 'Carpa Espelho',
    scientificName: 'Cyprinus carpio',
    description:
      'Robusta e incansável junto ao leito do lago. Exige paciência e freio calibrado em corridas longas.',
    minWeightKg: 3.4,
    maxWeightKg: 18.5,
    trophyWeightKg: 12.0,
    legendaryWeightKg: 16.0,
    baseLengthCm: 68,
    preferredDepthMin: 2.4,
    preferredDepthMax: 7.5,
    preferredLandmarks: ['pier_shadow', 'deep_channel', 'sunken_log'],
    preferredLures: ['bobber', 'jig'],
    activeTimes: ['dawn', 'sunset', 'night'],
    bonusWeather: ['mist', 'clear', 'rain'],
    fightPower: 1.68,
    stamina: 30,
    jumpChance: 0.12,
    speed: 2.8,
    xpBase: 170,
    coinBase: 135,
    bodyShape: { lengthScale: 1.15, heightRatio: 0.36, widthRatio: 0.21, tailFork: 0.24, dorsalSize: 1.1 },
    colors: {
      dorsal: '#4f4024',
      flank: '#b98f46',
      belly: '#e6d3a3',
      stripe: '#7d5a24',
      fin: '#a15b2e',
      pattern: 'scales',
    },
  },
  {
    id: 'king_salmon',
    name: 'Salmão-Rei',
    scientificName: 'Oncorhynchus tshawytscha',
    description:
      'Poderoso nadador do canal profundo. Faz corridas imparáveis em águas geladas e tempestuosas.',
    minWeightKg: 4.5,
    maxWeightKg: 21.0,
    trophyWeightKg: 14.0,
    legendaryWeightKg: 18.2,
    baseLengthCm: 84,
    preferredDepthMin: 3.0,
    preferredDepthMax: 8.5,
    preferredLandmarks: ['deep_channel', 'rock_shelf'],
    preferredLures: ['spinner', 'crankbait', 'jig'],
    activeTimes: ['dawn', 'noon', 'sunset'],
    bonusWeather: ['rain', 'storm', 'mist'],
    fightPower: 2.15,
    stamina: 32,
    jumpChance: 0.52,
    speed: 4.5,
    xpBase: 260,
    coinBase: 210,
    bodyShape: { lengthScale: 1.32, heightRatio: 0.26, widthRatio: 0.15, tailFork: 0.30, dorsalSize: 0.92 },
    colors: {
      dorsal: '#1f3e4f',
      flank: '#9eb6c2',
      belly: '#e8eff2',
      stripe: '#a64d56',
      fin: '#4d6572',
      pattern: 'spots',
    },
  },
  {
    id: 'giant_catfish',
    name: 'Pirarara Abissal',
    scientificName: 'Phractocephalus hemioliopterus',
    description:
      'Lenda das profundezas. Caça à noite e em tempestades no canal fundo com força descomunal.',
    minWeightKg: 9.0,
    maxWeightKg: 36.0,
    trophyWeightKg: 23.0,
    legendaryWeightKg: 30.5,
    baseLengthCm: 108,
    preferredDepthMin: 4.5,
    preferredDepthMax: 10.5,
    preferredLandmarks: ['deep_channel'],
    preferredLures: ['jig', 'bobber'],
    activeTimes: ['night', 'sunset'],
    bonusWeather: ['storm', 'rain', 'mist'],
    fightPower: 2.65,
    stamina: 40,
    jumpChance: 0.08,
    speed: 3.1,
    xpBase: 380,
    coinBase: 320,
    bodyShape: { lengthScale: 1.55, heightRatio: 0.28, widthRatio: 0.25, tailFork: 0.20, dorsalSize: 0.85 },
    colors: {
      dorsal: '#23262b',
      flank: '#4c4f54',
      belly: '#e6dfd0',
      stripe: '#d45a2a',
      fin: '#d94d26',
      pattern: 'catfish',
    },
  },
];

export const GEAR_UPGRADES: GearUpgrade[] = [
  {
    id: 'rod_carbon_pro',
    category: 'rod',
    name: 'Vara Carbono Toray X-7',
    description: 'Absorve impactos de saltos e aumenta a distância de arremesso em 22%.',
    price: 260,
    statLabel: '+22% Alcance & Amortecimento',
    powerBonus: 0.22,
  },
  {
    id: 'rod_titan',
    category: 'rod',
    name: 'Vara Titânio Alvorada Pro',
    description: 'Blank de alta modulação projetado para gigantes do canal profundo.',
    price: 680,
    statLabel: '+45% Controle de Troféus',
    powerBonus: 0.45,
  },
  {
    id: 'reel_precision',
    category: 'reel',
    name: 'Carretilha Precisão 7.2:1',
    description: 'Recolhimento mais rápido e freio micro-ajustável super macio.',
    price: 240,
    statLabel: '+28% Velocidade & Freio',
    powerBonus: 0.28,
  },
  {
    id: 'reel_abyssal',
    category: 'reel',
    name: 'Molinete Carbon-Drag 12kg',
    description: 'Discos de carbono selados para domar Dourados e Pirararas.',
    price: 620,
    statLabel: '+55% Potência de Freio',
    powerBonus: 0.55,
  },
  {
    id: 'line_fluoro',
    category: 'line',
    name: 'Linha Fluorocarbono 0.35mm',
    description: 'Invisível na água cristalina (+15% mordidas) e muito mais resistente.',
    price: 200,
    statLabel: '+35% Resistência + Atração',
    powerBonus: 0.35,
  },
  {
    id: 'line_braid_pro',
    category: 'line',
    name: 'Multifilamento 8X 40lb',
    description: 'Resistência extrema contra ruptura em corridas violentas.',
    price: 540,
    statLabel: '+75% Resistência à Ruptura',
    powerBonus: 0.75,
  },
];

export function getSpeciesById(id: string): FishSpecies {
  return FISH_SPECIES.find((s) => s.id === id) ?? FISH_SPECIES[0];
}

export function getLureById(id: string): LureSpec {
  return LURES.find((l) => l.id === id) ?? LURES[0];
}
