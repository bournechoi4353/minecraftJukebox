// The sky dome and the open water beyond the meshed world.

import * as THREE from "three";
import { loadImage } from "./textures";
import { BOUNDS, WATER_LEVEL } from "./world";
import { skyMaterial } from "./shaders";

export const SKY_RADIUS = 2500;

export async function createSky(): Promise<THREE.Mesh> {
  const img = await loadImage("/textures/environment/sun.png");
  const c = document.createElement("canvas");
  c.width = img.width;
  c.height = img.height;
  c.getContext("2d")!.drawImage(img, 0, 0);
  const sunTex = new THREE.CanvasTexture(c);
  sunTex.colorSpace = THREE.SRGBColorSpace;
  sunTex.magFilter = THREE.NearestFilter;
  sunTex.minFilter = THREE.LinearFilter;
  sunTex.generateMipmaps = false;

  const mesh = new THREE.Mesh(new THREE.SphereGeometry(SKY_RADIUS, 48, 24), skyMaterial(sunTex));
  mesh.renderOrder = -10;
  mesh.frustumCulled = false;
  return mesh;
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
