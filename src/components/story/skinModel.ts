// Vanilla Minecraft players on three.js, for /story: head, body, arms (classic 4px or slim 3px), legs and the overlay
// layer, mapped with the standard box UV layout of a 64x64 skin (64x32 legacy skins work too, without the overlays
// below the head). A few of them stand side by side, each floating with its own bob, turn and arm sway.

import * as THREE from "three";

export interface StorySkin {
  url: string;
  slim: boolean;
}

type Size = [w: number, h: number, d: number];

// Each face's rectangle on the skin (x, y, w, h in pixels) for a box whose UV block starts at (u, v), in three's
// BoxGeometry face order: +x (the player's left side), -x (right side), top, bottom, front (+z), back (-z).
function faceRects(u: number, v: number, [w, h, d]: Size): [number, number, number, number][] {
  return [
    [u + d + w, v + d, d, h],
    [u, v + d, d, h],
    [u + d, v, w, d],
    [u + d + w, v, w, d],
    [u + d, v + d, w, h],
    [u + d + w + d, v + d, w, h],
  ];
}

function skinBox(size: Size, u: number, v: number, texH: number, inflate: number, material: THREE.Material): THREE.Mesh {
  const [w, h, d] = size;
  const geo = new THREE.BoxGeometry(w + inflate * 2, h + inflate * 2, d + inflate * 2);
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  faceRects(u, v, size).forEach(([x, y, fw, fh], face) => {
    const u0 = x / 64, u1 = (x + fw) / 64, top = 1 - y / texH, bottom = 1 - (y + fh) / texH;
    const i = face * 4; // BoxGeometry face vertices: top-left, top-right, bottom-left, bottom-right
    uv.setXY(i, u0, top);
    uv.setXY(i + 1, u1, top);
    uv.setXY(i + 2, u0, bottom);
    uv.setXY(i + 3, u1, bottom);
  });
  uv.needsUpdate = true;
  return new THREE.Mesh(geo, material);
}

interface Player {
  root: THREE.Group;
  head: THREE.Group;
  arms: [THREE.Group, THREE.Group];
  dispose(): void;
}

// Units are skin pixels: the player is 32 tall, feet at y = 0, facing +z.
function buildPlayer(texture: THREE.Texture<HTMLImageElement>, slim: boolean): Player {
  const legacy = texture.image.height === 32; // ponytail: legacy left limbs reuse the right ones unmirrored
  const texH = legacy ? 32 : 64;
  const base = new THREE.MeshLambertMaterial({ map: texture });
  const overlay = new THREE.MeshLambertMaterial({ map: texture, transparent: true, alphaTest: 0.5, side: THREE.DoubleSide });
  const root = new THREE.Group();

  // One body part: its box, its overlay when the skin has one, hung from a pivot (shoulder, hip, neck).
  const part = (size: Size, uv: [number, number], over: [number, number] | null, inflate: number, pivot: THREE.Vector3, offsetY: number) => {
    const group = new THREE.Group();
    group.position.copy(pivot);
    const mesh = skinBox(size, uv[0], uv[1], texH, 0, base);
    mesh.position.y = offsetY;
    group.add(mesh);
    if (over) {
      const layer = skinBox(size, over[0], over[1], texH, inflate, overlay);
      layer.position.y = offsetY;
      group.add(layer);
    }
    root.add(group);
    return group;
  };

  const a = slim ? 3 : 4;
  const head = part([8, 8, 8], [0, 0], [32, 0], 0.5, new THREE.Vector3(0, 24, 0), 4);
  part([8, 12, 4], [16, 16], legacy ? null : [16, 32], 0.25, new THREE.Vector3(0, 24, 0), -6);
  const rightArm = part([a, 12, 4], [40, 16], legacy ? null : [40, 32], 0.25, new THREE.Vector3(-(4 + a / 2), 22, 0), -4);
  const leftArm = part([a, 12, 4], legacy ? [40, 16] : [32, 48], legacy ? null : [48, 48], 0.25, new THREE.Vector3(4 + a / 2, 22, 0), -4);
  part([4, 12, 4], [0, 16], legacy ? null : [0, 32], 0.25, new THREE.Vector3(-2, 12, 0), -6);
  part([4, 12, 4], legacy ? [0, 16] : [16, 48], legacy ? null : [0, 48], 0.25, new THREE.Vector3(2, 12, 0), -6);

  return {
    root,
    head,
    arms: [rightArm, leftArm],
    dispose() {
      root.traverse((object) => { if (object instanceof THREE.Mesh) object.geometry.dispose(); });
      base.dispose();
      overlay.dispose();
      texture.dispose();
    },
  };
}

const SPACING = 17; // skin pixels between the players' centers

/** Puts the skins side by side on the canvas, left to right; resolves once they're on screen. Throws without WebGL. */
export async function createSkinGroup(
  canvas: HTMLCanvasElement,
  skins: StorySkin[],
  { animate }: { animate: boolean },
): Promise<{ dispose(): void }> {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  const scene = new THREE.Scene();
  scene.add(new THREE.AmbientLight(0xffffff, 1.4));
  const sun = new THREE.DirectionalLight(0xfff1dd, 2.2);
  sun.position.set(30, 50, 60);
  scene.add(sun);
  const camera = new THREE.PerspectiveCamera(30, 1, 1, 600);

  const loader = new THREE.TextureLoader();
  const textures = await Promise.all(skins.map((skin) => loader.loadAsync(skin.url)));
  const players = textures.map((texture, i) => {
    texture.magFilter = THREE.NearestFilter;
    texture.minFilter = THREE.NearestFilter;
    texture.generateMipmaps = false;
    texture.colorSpace = THREE.SRGBColorSpace;
    const player = buildPlayer(texture, skins[i].slim);
    const x = (i - (skins.length - 1) / 2) * SPACING;
    player.root.position.x = x;
    player.root.position.z = -Math.abs(x) * 0.25; // a slight arc: the middle one a step forward
    scene.add(player.root);
    return { player, x, phase: i * 1.7 };
  });

  // Frame the whole group whatever the canvas shape: fit its width or its height, whichever is tighter.
  const groupWidth = skins.length * SPACING + 6, groupHeight = 38;
  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const distance = Math.max(groupHeight / 2 / tan, groupWidth / 2 / (tan * camera.aspect));
    camera.position.set(0, 18, distance);
    camera.lookAt(0, 16, 0);
    camera.updateProjectionMatrix();
  }

  let frame = 0;
  const start = performance.now();
  function draw() {
    const t = animate ? (performance.now() - start) / 1000 : 0;
    for (const { player, x, phase } of players) {
      const s = t + phase;
      player.root.rotation.y = -x * 0.012 + (animate ? Math.sin(s * 0.5) * 0.3 : 0); // turned a bit toward the middle
      player.root.position.y = animate ? Math.sin(s * 1.6) * 0.6 : 0; // floating bob
      player.head.rotation.y = animate ? Math.sin(s * 0.7) * 0.15 : 0;
      player.arms[0].rotation.set(animate ? Math.sin(s * 1.2) * 0.12 : 0, 0, 0.06);
      player.arms[1].rotation.set(animate ? -Math.sin(s * 1.2) * 0.12 : 0, 0, -0.06);
    }
    renderer.render(scene, camera);
  }
  const observer = new ResizeObserver(() => { resize(); if (!animate) draw(); });
  observer.observe(canvas);
  resize();
  const loop = () => { draw(); frame = requestAnimationFrame(loop); };
  if (animate) loop(); else draw();

  return {
    dispose() {
      cancelAnimationFrame(frame);
      observer.disconnect();
      players.forEach(({ player }) => player.dispose());
      renderer.dispose();
    },
  };
}
