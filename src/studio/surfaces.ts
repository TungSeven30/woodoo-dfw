import * as THREE from "three";
import type { FinishSlug } from "@/config/site";
import type { ProxyColors } from "./build";
import type { StudioDesign } from "./design";
import type { Mat } from "./kit";
import type { V3 } from "./mesh";

/**
 * What everything is made of. Wood, stone, tile and floors are photographs or drawings with a
 * known real-world size, so grain and planks stay in scale on every part.
 */

const T = "/textures/studio";

interface FinishSpec {
  color: string;
  map?: string;
  normal?: string;
  rough: number;
  /** Average color, for the bounce light. */
  avg: string;
}

const FINISH: Record<FinishSlug, FinishSpec> = {
  "premium-oak": { color: "#ffffff", map: "oak", normal: "oak_n", rough: 0.56, avg: "#b48f64" },
  "ivory-oak": { color: "#ffffff", map: "ivory", normal: "oak_n", rough: 0.58, avg: "#dbcdb8" },
  "classic-walnut": { color: "#a3ab9f", map: "walnut", normal: "walnut_n", rough: 0.5, avg: "#64432e" },
  "iron-black": { color: "#1d1b1a", rough: 0.44, avg: "#1d1b1a" },
  "frosty-white": { color: "#eeebe4", rough: 0.42, avg: "#eeebe4" },
};
const COUNTER = {
  calacatta: { map: "stone-calacatta", avg: "#eae7e1", rough: 0.2 },
  taj: { map: "stone-taj", avg: "#ddd1bf", rough: 0.24 },
  soapstone: { map: "stone-soapstone", avg: "#383b3c", rough: 0.34 },
} as const;
const FLOOR = { pale: { map: "floor-pale", avg: "#cbb698" }, honey: { map: "floor-honey", avg: "#b88a59" }, dark: { map: "floor-dark", avg: "#513a2c" } } as const;
const WALL = { white: "#f0ece4", linen: "#dcd2c3", sage: "#b3baa7", clay: "#c8a58e" } as const;
const PULL = { brass: { color: "#c39a55", rough: 0.3 }, black: { color: "#191817", rough: 0.42 }, steel: { color: "#c4c6c7", rough: 0.28 }, none: { color: "#c4c6c7", rough: 0.28 } } as const;

const WOOD_M = 0.6;
const STONE_M = 2.4;
const TILE_M = 0.6;
const FLOOR_M = 1.52;

/**
 * Reflections that know the room's size: a ray off the refrigerator lands where the window really
 * is, not on a wall infinitely far away. Reflections also dim where little light reaches.
 */
const roomBox = { uBoxMin: { value: new THREE.Vector3() }, uBoxMax: { value: new THREE.Vector3() }, uBoxEye: { value: new THREE.Vector3() } };
const REFLECT = THREE.ShaderChunk.envmap_physical_pars_fragment.replace(
  "vec4 envMapColor = textureLod( envMap, envMapRotation * reflectVec, roughnessToMip( roughness ) );",
  `vec3 rp = cameraPosition + transformDirectionByInverseViewMatrix( -vViewPosition, viewMatrix ) * length( vViewPosition );
			vec3 r1 = ( uBoxMax - rp ) / reflectVec, r2 = ( uBoxMin - rp ) / reflectVec;
			vec3 rm = max( r1, r2 );
			reflectVec = normalize( rp + reflectVec * max( 0.05, min( min( rm.x, rm.y ), rm.z ) ) - uBoxEye );
			vec4 envMapColor = textureLod( envMap, envMapRotation * reflectVec, roughnessToMip( roughness ) );`
);
const DIM = THREE.ShaderChunk.lights_fragment_maps.replace(
  "radiance += iblRadiance;",
  `#if NUM_LIGHT_PROBE_GRIDS > 0
		const vec3 LW = vec3( 0.3, 0.6, 0.1 );
		float here = ( dot( irradiance, LW ) + 0.05 ) / ( dot( getIBLIrradiance( geometryNormal ), LW ) + 0.05 );
		iblRadiance *= mix( 1.0, clamp( here, 0.2, 1.1 ), smoothstep( 0.06, 0.3, material.roughness ) );
	#endif
	radiance += iblRadiance;`
);
function boxReflect(shader: { uniforms: Record<string, unknown>; fragmentShader: string }): void {
  Object.assign(shader.uniforms, roomBox);
  shader.fragmentShader = shader.fragmentShader
    .replace("#include <envmap_physical_pars_fragment>", `uniform vec3 uBoxMin; uniform vec3 uBoxMax; uniform vec3 uBoxEye;\n${REFLECT}`)
    .replace("#include <lights_fragment_maps>", DIM.replace("iblIrradiance += getIBLIrradiance( geometryNormal );", "#if NUM_LIGHT_PROBE_GRIDS == 0\niblIrradiance += getIBLIrradiance( geometryNormal );\n#endif"));
}

export class Surfaces {
  readonly mats: Record<Mat, THREE.MeshStandardMaterial | THREE.MeshBasicMaterial>;
  readonly wall = new THREE.MeshStandardMaterial({ roughness: 0.94 });
  readonly frame = new THREE.MeshStandardMaterial({ color: "#1d1c1b", roughness: 0.5 });
  readonly outside = new THREE.MeshBasicMaterial({ fog: false });
  /** Light washing down the backsplash and over the counter. Its color follows the stone. */
  readonly wash = new THREE.MeshBasicMaterial({ vertexColors: true, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  private tex = new Map<string, Promise<THREE.Texture>>();
  private loader = new THREE.TextureLoader();

  constructor(private aniso: number) {
    const std = (p: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(p);
    const phys = (p: THREE.MeshPhysicalMaterialParameters) => new THREE.MeshPhysicalMaterial(p);
    this.mats = {
      base: std({}), upper: std({}), island: std({}),
      gap: std({ color: "#0d0c0b", roughness: 1 }),
      counter: std({}), splash: std({}),
      steel: phys({ color: "#a8a6a2", metalness: 1, roughness: 0.26, anisotropy: 0.75 }),
      trim: std({ color: "#aeadab", metalness: 1, roughness: 0.24 }),
      glass: std({ color: "#070808", roughness: 0.05 }),
      iron: std({ color: "#161514", roughness: 0.62 }),
      black: std({ color: "#121212", roughness: 0.6 }),
      mirror: std({ color: "#e8ebec", metalness: 1, roughness: 0.015 }),
      pull: std({ metalness: 1 }), lamp: std({}),
      ceramic: std({ color: "#e3dccf", roughness: 0.5 }),
      leaf: std({ color: "#5f7350", roughness: 0.62, side: THREE.DoubleSide }),
      soil: std({ color: "#5a4633", roughness: 0.9 }),
      fruit: std({ color: "#c9a13a", roughness: 0.5 }),
      board: std({ color: "#70543d", roughness: 0.6 }),
      linen: std({ color: "#d9d0c1", roughness: 0.95 }),
      seat: std({ color: "#c6b397", roughness: 0.82 }),
      bulb: new THREE.MeshBasicMaterial({ color: "#ffffff" }),
      strip: new THREE.MeshBasicMaterial({ color: "#ffffff" }),
      floor: std({ roughness: 0.42 }),
      wall: std({ roughness: 0.94 }),
      ceiling: std({ color: "#f3f0ea", roughness: 0.96 }),
      white: std({ color: "#f1eee8", roughness: 0.5 }),
    };
    for (const m of [...Object.values(this.mats), this.wall, this.frame]) {
      if ((m as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
        m.onBeforeCompile = boxReflect;
        m.customProgramCacheKey = () => "studio-room";
      }
    }
  }

  /** The room the reflections belong to, and the point they were captured from. Meters. */
  setRoomBox(min: THREE.Vector3, max: THREE.Vector3, eye: THREE.Vector3): void {
    roomBox.uBoxMin.value.copy(min);
    roomBox.uBoxMax.value.copy(max);
    roomBox.uBoxEye.value.copy(eye);
  }

  private load(name: string, meters: number, srgb = true): Promise<THREE.Texture> {
    const key = `${name}@${meters}`;
    let p = this.tex.get(key);
    if (!p) {
      p = this.loader.loadAsync(`${T}/${name}.webp`).then((t) => {
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        t.anisotropy = this.aniso;
        t.repeat.setScalar(1 / meters);
        return t;
      });
      p.catch(() => this.tex.delete(key));
      this.tex.set(key, p);
    }
    return p;
  }

  /** Fetches what a design needs, then hands back the step that puts it on, all at once. */
  async prepare(d: StudioDesign): Promise<() => void> {
    const steps: Array<() => void> = [];
    const set = (m: THREE.MeshStandardMaterial, p: { color?: string; map?: THREE.Texture | null; normalMap?: THREE.Texture | null; roughness?: number }, bump = 0.6): void => void
      steps.push(() => {
        const had = [Boolean(m.map), Boolean(m.normalMap)].join();
        if (p.color) m.color.set(p.color);
        m.map = p.map ?? null;
        m.normalMap = p.normalMap ?? null;
        m.normalScale.set(bump, bump);
        if (p.roughness !== undefined) m.roughness = p.roughness;
        if (had !== [Boolean(m.map), Boolean(m.normalMap)].join()) m.needsUpdate = true;
      });
    const M = this.mats as Record<Mat, THREE.MeshStandardMaterial>;
    const jobs: Promise<void>[] = [];
    for (const [zone, slug] of [["base", d.base], ["upper", d.upper], ["island", d.island]] as const) {
      const f = FINISH[slug];
      jobs.push(
        Promise.all([f.map ? this.load(f.map, WOOD_M) : null, f.normal ? this.load(f.normal, WOOD_M, false) : null]).then(([map, normalMap]) =>
          set(M[zone], { color: f.color, map, normalMap, roughness: f.rough })
        )
      );
    }
    const c = COUNTER[d.counter];
    jobs.push(this.load(c.map, STONE_M).then((map) => {
      set(M.counter, { color: "#ffffff", map, roughness: c.rough });
      if (d.splash === "slab") set(M.splash, { color: "#ffffff", map, roughness: c.rough + 0.04 });
    }));
    if (d.splash === "tile") {
      jobs.push(Promise.all([this.load("tile", TILE_M), this.load("tile_n", TILE_M, false)]).then(([map, normalMap]) => set(M.splash, { color: "#ffffff", map, normalMap, roughness: 0.14 }, 0.8)));
    }
    jobs.push(this.load(FLOOR[d.floor].map, FLOOR_M).then((map) => set(M.floor, { color: "#ffffff", map, roughness: 0.4 })));
    jobs.push(this.load("outside", 1).then((map) => { this.outside.map = map; }));
    await Promise.all(jobs);
    steps.push(() => {
      this.wall.color.set(WALL[d.wall]);
      M.wall.color.set(WALL[d.wall]);
      M.pull.color.set(PULL[d.pull].color);
      M.pull.roughness = PULL[d.pull].rough;
      M.seat.color.set(d.wall === "clay" || d.floor === "dark" ? "#cbb99d" : "#b9a184");
    });
    return () => steps.forEach((s) => s());
  }

  static colors(d: StudioDesign): ProxyColors {
    const v = (hex: string): V3 => new THREE.Color(hex).toArray() as V3;
    return {
      base: v(FINISH[d.base].avg), upper: v(FINISH[d.upper].avg), island: v(FINISH[d.island].avg),
      counter: v(COUNTER[d.counter].avg), splash: v(d.splash === "tile" ? "#e4dfd5" : COUNTER[d.counter].avg),
      wall: v(WALL[d.wall]), floor: v(FLOOR[d.floor].avg), steel: v("#8f9192"), ceiling: v("#f3f0ea"),
    };
  }

  dispose(): void {
    for (const m of [...Object.values(this.mats), this.wall, this.frame, this.outside, this.wash]) m.dispose();
    for (const p of this.tex.values()) void p.then((t) => t.dispose(), () => undefined);
  }
}
