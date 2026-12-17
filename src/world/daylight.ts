// The sky follows your clock: sunrise behind you, a high sun at midday, golden
// hour and sunset over the far end of the valley, dusk, then a moonlit night
// with stars (in tonight's real moon phase) and the lanterns glowing.
//
// Sunrise and sunset happen at roughly the times they do outside. We don't ask
// for your location, so day length comes from the date at a mid-northern
// latitude (or mid-southern, judged by when your clock observes daylight
// saving), with solar noon at 12:00 standard time.

import * as THREE from "three";

const deg = THREE.MathUtils.degToRad;
type RGB = [number, number, number];

/** Latitude used for the length of the day (degrees from the equator). */
const LATITUDE = 40;
/** The sun sets here, over the far end of the valley (negative = left of straight ahead). */
const SUNSET_AZIMUTH = deg(-35);
/** The sun's path leans this far from straight overhead, so midday light comes from one side. */
const PATH_TILT = deg(28);
/** Below this sun elevation (degrees) the moon takes over as the light source. */
const MOON_TAKES_OVER = -4;

// The path: rises at EAST, sets at WEST, and passes over on the SIDE (behind-left) of straight up.
const WEST = new THREE.Vector3(Math.sin(SUNSET_AZIMUTH), 0, -Math.cos(SUNSET_AZIMUTH));
const EAST = WEST.clone().negate();
const SIDE = new THREE.Vector3(-Math.cos(SUNSET_AZIMUTH), 0, -Math.sin(SUNSET_AZIMUTH));
const ARC_UP = new THREE.Vector3(0, Math.cos(PATH_TILT), 0).addScaledVector(SIDE, Math.sin(PATH_TILT)).normalize();
/** The axis the sky turns around (stars ride along with the sun and moon). */
const SKY_AXIS = new THREE.Vector3().crossVectors(EAST, ARC_UP).normalize();

/**
 * Looks at each sun elevation (degrees). Colours are linear HDR. `sun` is the
 * direct light, `glow` the light around the sun in the sky (it lingers after
 * sunset), `ambient`/`ground` the sky and bounce light.
 */
type Key = {
  e: number;
  zenith: RGB;
  horizon: RGB;
  horizonSun: RGB;
  sun: RGB;
  glow: RGB;
  ambient: RGB;
  ground: RGB;
  fog: number;
  exposure: number;
  bloom: number;
};

const GOLDEN: Key = {
  e: 9,
  zenith: [0.035, 0.075, 0.24],
  horizon: [0.34, 0.27, 0.4],
  horizonSun: [0.95, 0.42, 0.14],
  sun: [4.2, 2.18, 0.92],
  glow: [4.2, 2.18, 0.92],
  ambient: [0.306, 0.357, 0.527],
  ground: [0.17, 0.12, 0.085],
  fog: 0.0019,
  exposure: 1.05,
  bloom: 1.5,
};

const KEYS: Key[] = [
  {
    e: -18,
    zenith: [0.0018, 0.0035, 0.011],
    horizon: [0.008, 0.011, 0.024],
    horizonSun: [0.008, 0.011, 0.024],
    sun: [0, 0, 0],
    glow: [0, 0, 0],
    ambient: [0.006, 0.008, 0.014],
    ground: [0.002, 0.002, 0.003],
    fog: 0.0015,
    exposure: 1.3,
    bloom: 1.0,
  },
  {
    e: -8,
    zenith: [0.005, 0.011, 0.04],
    horizon: [0.03, 0.032, 0.07],
    horizonSun: [0.09, 0.045, 0.05],
    sun: [0, 0, 0],
    glow: [0.15, 0.05, 0.03],
    ambient: [0.03, 0.035, 0.07],
    ground: [0.01, 0.01, 0.012],
    fog: 0.0016,
    exposure: 1.3,
    bloom: 1.1,
  },
  {
    e: -3,
    zenith: [0.014, 0.026, 0.09],
    horizon: [0.15, 0.1, 0.17],
    horizonSun: [0.6, 0.18, 0.07],
    sun: [0, 0, 0],
    glow: [1.2, 0.35, 0.1],
    ambient: [0.1, 0.1, 0.19],
    ground: [0.04, 0.03, 0.03],
    fog: 0.0019,
    exposure: 1.2,
    bloom: 1.3,
  },
  {
    e: 2,
    zenith: [0.025, 0.05, 0.17],
    horizon: [0.3, 0.2, 0.3],
    horizonSun: [1.0, 0.33, 0.08],
    sun: [2.4, 0.85, 0.25],
    glow: [3.0, 1.1, 0.33],
    ambient: [0.22, 0.23, 0.38],
    ground: [0.12, 0.08, 0.06],
    fog: 0.0021,
    exposure: 1.1,
    bloom: 1.5,
  },
  GOLDEN,
  {
    e: 20,
    zenith: [0.055, 0.14, 0.42],
    horizon: [0.44, 0.48, 0.6],
    horizonSun: [0.85, 0.66, 0.48],
    sun: [3.1, 2.35, 1.6],
    glow: [4.0, 3.0, 2.0],
    ambient: [0.38, 0.47, 0.7],
    ground: [0.2, 0.16, 0.12],
    fog: 0.0014,
    exposure: 1.0,
    bloom: 3.0,
  },
  {
    e: 50,
    zenith: [0.06, 0.18, 0.62],
    horizon: [0.45, 0.6, 0.9],
    horizonSun: [0.62, 0.68, 0.8],
    sun: [3.0, 2.8, 2.45],
    glow: [4.0, 3.7, 3.2],
    ambient: [0.42, 0.55, 0.85],
    ground: [0.24, 0.21, 0.16],
    fog: 0.0011,
    exposure: 0.95,
    bloom: 3.4,
  },
];

/** Moonlight at full moon; it scales with how much of the moon is lit. */
const MOON_LIGHT: RGB = [0.36, 0.48, 0.8];
const MOON_AMBIENT: RGB = [0.022, 0.03, 0.058];
const MOON_DISC: RGB = [2.2, 2.3, 2.5];
const MOON_GLOW: RGB = [0.05, 0.065, 0.1];

const MOON_PHASES = [
  "new_moon",
  "waxing_crescent",
  "first_quarter",
  "waxing_gibbous",
  "full_moon",
  "waning_gibbous",
  "third_quarter",
  "waning_crescent",
] as const;
export const MOON_TEXTURES = MOON_PHASES.map((p) => `/textures/environment/moon/${p}.png`);

export type Daylight = {
  /** Where the sun and moon are (unit vectors). */
  sunPos: THREE.Vector3;
  moonPos: THREE.Vector3;
  /** The light that lights and shadows the world: the sun by day, the moon by night. */
  lightDir: THREE.Vector3;
  lightColor: RGB;
  sunDisc: RGB;
  glow: RGB;
  moonDisc: RGB;
  moonGlow: RGB;
  zenith: RGB;
  horizon: RGB;
  horizonSun: RGB;
  ambient: RGB;
  ground: RGB;
  fog: number;
  exposure: number;
  bloom: number;
  /** 0 by day, 1 when the stars are fully out. */
  night: number;
  /** Turns the star field with the sky. */
  starRotation: THREE.Matrix3;
  /** Index into MOON_TEXTURES. */
  moonPhase: number;
  /** How strongly the sun's shafts show (strong low in the sky, none at night). */
  shafts: number;
  /** Sun elevation in degrees (handy for debugging). */
  elevation: number;
};

/** GLSL-style smoothstep from a to b (either order). */
const smooth = (a: number, b: number, x: number) => {
  const t = THREE.MathUtils.clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const add = (a: RGB, b: RGB, k = 1): RGB => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const scale = (a: RGB, k: number): RGB => [a[0] * k, a[1] * k, a[2] * k];

function sample(e: number): Key {
  if (e <= KEYS[0].e) return KEYS[0];
  const last = KEYS[KEYS.length - 1];
  if (e >= last.e) return last;
  let i = 0;
  while (KEYS[i + 1].e < e) i++;
  const a = KEYS[i];
  const b = KEYS[i + 1];
  const t = smooth(0, 1, (e - a.e) / (b.e - a.e));
  const n = (x: number, y: number) => x + (y - x) * t;
  return {
    e,
    zenith: mix(a.zenith, b.zenith, t),
    horizon: mix(a.horizon, b.horizon, t),
    horizonSun: mix(a.horizonSun, b.horizonSun, t),
    sun: mix(a.sun, b.sun, t),
    glow: mix(a.glow, b.glow, t),
    ambient: mix(a.ambient, b.ambient, t),
    ground: mix(a.ground, b.ground, t),
    fog: n(a.fog, b.fog),
    exposure: n(a.exposure, b.exposure),
    bloom: n(a.bloom, b.bloom),
  };
}

/** Today's sunrise and sunset, in hours on the local clock. */
function sunTimes(date: Date) {
  const year = date.getFullYear();
  const jan = new Date(year, 0, 1).getTimezoneOffset();
  const jul = new Date(year, 6, 1).getTimezoneOffset();
  // Clocks go forward in summer; summer in January means the southern hemisphere.
  const lat = deg(jul > jan ? -LATITUDE : LATITUDE);
  const dst = date.getTimezoneOffset() < Math.max(jan, jul) ? 1 : 0;

  const day = (date.getTime() - new Date(year, 0, 0).getTime()) / 86_400_000;
  const decl = deg(-23.44) * Math.cos((2 * Math.PI * (day + 10)) / 365);
  const cosH = (Math.sin(deg(-0.833)) - Math.sin(lat) * Math.sin(decl)) / (Math.cos(lat) * Math.cos(decl));
  const half = (Math.acos(THREE.MathUtils.clamp(cosH, -1, 1)) / Math.PI) * 12;
  const noon = 12 + dst;
  return { sunrise: noon - half, sunset: noon + half };
}

/** 0 = new moon, 0.5 = full, from a known new moon (6 Jan 2000, 18:14 UTC). */
function moonAge(date: Date) {
  const synodic = 29.530588853;
  const days = (date.getTime() - Date.UTC(2000, 0, 6, 18, 14)) / 86_400_000;
  return (((days % synodic) + synodic) % synodic) / synodic;
}

/** The sky for a moment in time. */
export function daylightAt(date: Date): Daylight {
  const { sunrise, sunset } = sunTimes(date);
  const hour = date.getHours() + date.getMinutes() / 60 + date.getSeconds() / 3600;
  // Angle along the sun's path: 0 at sunrise, π at sunset, on round through the night.
  let theta: number;
  if (hour >= sunrise && hour < sunset) {
    theta = (Math.PI * (hour - sunrise)) / (sunset - sunrise);
  } else {
    const since = (hour - sunset + 24) % 24;
    theta = Math.PI + (Math.PI * since) / (24 - (sunset - sunrise));
  }
  const sunPos = EAST.clone().multiplyScalar(Math.cos(theta)).addScaledVector(ARC_UP, Math.sin(theta)).normalize();
  const moonPos = sunPos.clone().negate();
  const e = THREE.MathUtils.radToDeg(Math.asin(sunPos.y));
  const k = sample(e);

  // A little morning mist in the valley that burns off as the sun climbs.
  const sinceSunrise = (hour - sunrise + 24) % 24;
  const mist = theta < Math.PI / 2 ? 1 + 1.3 * Math.exp(-sinceSunrise / 1.5) : 1;

  const age = moonAge(date);
  const lit = (1 - Math.cos(2 * Math.PI * age)) / 2;
  const moonStrength = 0.2 + 0.8 * lit;
  const moonElevation = -e;
  const moonUp = smooth(-2, 12, moonElevation);

  const moonLight = scale(MOON_LIGHT, moonStrength * smooth(-MOON_TAKES_OVER, 14, moonElevation));
  const useMoon = e < MOON_TAKES_OVER;
  const night = smooth(-4, -12, e);

  return {
    sunPos,
    moonPos,
    lightDir: useMoon ? moonPos.clone() : sunPos.clone(),
    lightColor: useMoon ? moonLight : k.sun,
    sunDisc: sample(Math.max(e, 2)).sun,
    glow: k.glow,
    moonDisc: MOON_DISC,
    moonGlow: scale(MOON_GLOW, moonStrength * night),
    zenith: k.zenith,
    horizon: k.horizon,
    horizonSun: k.horizonSun,
    ambient: add(k.ambient, MOON_AMBIENT, moonStrength * moonUp * night),
    ground: add(k.ground, MOON_AMBIENT, 0.25 * moonStrength * moonUp * night),
    fog: k.fog * mist,
    exposure: k.exposure,
    bloom: k.bloom,
    night,
    starRotation: new THREE.Matrix3().setFromMatrix4(new THREE.Matrix4().makeRotationAxis(SKY_AXIS, -theta)),
    moonPhase: Math.round(age * 8) % 8,
    shafts: smooth(-1, 4, e) * (1 - smooth(22, 45, e)),
    elevation: e,
  };
}

/**
 * The clock the sky follows. `?time=HH:MM` in the page URL pins it (for
 * previewing other times of day); otherwise it's the real time.
 */
export function skyClock(): () => Date {
  const pinned = new URLSearchParams(window.location.search).get("time");
  const m = pinned?.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return () => new Date();
  return () => {
    const d = new Date();
    d.setHours(+m[1], +m[2], 0, 0);
    return d;
  };
}
