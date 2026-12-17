// The sky dome and the open water beyond the meshed world.

import * as THREE from "three";
import { loadImage } from "./textures";
import { BOUNDS, WATER_LEVEL } from "./world";
import { skyMaterial } from "./shaders";
import { MOON_TEXTURES } from "./daylight";

export const SKY_RADIUS = 2500;

/** A sun or moon texture: pixel-sharp, added onto the sky. */
async function celestialTexture(path: string): Promise<THREE.Texture> {
  const img = await loadImage(path);
  const c = document.createElement("canvas");
  c.width = img.width;
  c.height = img.height;
  c.getContext("2d")!.drawImage(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  return tex;
}

/** The sky dome, and the moon's eight phases (see daylight.ts). */
export async function createSky(): Promise<{ sky: THREE.Mesh; moons: THREE.Texture[] }> {
  const [sunTex, ...moons] = await Promise.all(
    ["/textures/environment/sun.png", ...MOON_TEXTURES].map(celestialTexture),
  );
  const sky = new THREE.Mesh(new THREE.SphereGeometry(SKY_RADIUS, 48, 24), skyMaterial(sunTex));
  sky.renderOrder = -10;
  sky.frustumCulled = false;
  return { sky, moons };
}

const SEA_EXTENT = 4000;

/** Water planes around the meshed area out to the horizon, plus a dark lake bed. */
export function createOpenWater(water: THREE.Material): THREE.Group {
  const group = new THREE.Group();
  const y = WATER_LEVEL + 8 / 9;
  const rects: [number, number, number, number][] = [
    [-SEA_EXTENT, -SEA_EXTENT, SEA_EXTENT, BOUNDS.minZ], // far side
    [-SEA_EXTENT, BOUNDS.minZ, BOUNDS.minX, BOUNDS.maxZ + 1], // left
    [BOUNDS.maxX + 1, BOUNDS.minZ, SEA_EXTENT, BOUNDS.maxZ + 1], // right
  ];
  for (const [x0, z0, x1, z1] of rects) {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute([x0, y, z1, x1, y, z1, x1, y, z0, x0, y, z0], 3));
    // One texture tile per block.
    g.setAttribute("uv", new THREE.Float32BufferAttribute([x0, -z1, x1, -z1, x1, -z0, x0, -z0], 2));
    g.setAttribute("light", new THREE.Uint8BufferAttribute([255, 255, 0, 0, 255, 255, 0, 0, 255, 255, 0, 0, 255, 255, 0, 0], 4, true));
    g.setIndex([0, 1, 2, 2, 3, 0]);
    const mesh = new THREE.Mesh(g, water);
    mesh.renderOrder = 2;
    group.add(mesh);
  }
  const bed = new THREE.Mesh(
    new THREE.PlaneGeometry(SEA_EXTENT * 2, SEA_EXTENT * 2),
    new THREE.MeshBasicMaterial({ color: 0x0b1424 }),
  );
  bed.rotation.x = -Math.PI / 2;
  bed.position.y = WATER_LEVEL - 10;
  group.add(bed);
  return group;
}
