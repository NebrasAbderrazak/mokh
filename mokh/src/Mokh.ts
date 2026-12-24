import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { GTAOPass } from "three/examples/jsm/postprocessing/GTAOPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { noise3 } from "./noise";

/** Long-running moods: Mokh stays in one until told otherwise. */
export type MokhState = "idle" | "listening" | "thinking" | "talking" | "sleeping" | "sad";

/** One-shot reactions tied to what happens in El Mokh. */
export type MokhAction =
  | "hello"      // greeting when the app opens
  | "filed"      // a capture was filed
  | "expense"    // money out: a TND coin flies away
  | "income"     // money in: a coin drops into his brain
  | "reminder"   // a reminder fires: bell rings
  | "remember"   // a memory fact saved or recalled: light bulb
  | "dontKnow"   // the data isn't there: shrug and "?"
  | "celebrate"  // streak, goal, first capture
  | "nod"        // yes / understood
  | "no"         // shakes head
  | "tap";       // user poked him

export const ACTION_DURATION: Record<MokhAction, number> = {
  hello: 1.8, filed: 0.9, expense: 1.6, income: 1.5, reminder: 2.2, remember: 1.9,
  dontKnow: 2.2, celebrate: 1.5, nod: 0.9, no: 1.0, tap: 0.55,
};

const LIME = new THREE.Color("#cdf564");
const SPARK = new THREE.Color("#ffd75e");
const C = THREE.MathUtils;
const smooth = (a: number, b: number, x: number) => C.smoothstep(x, a, b);
const bump = (p: number) => Math.sin(Math.PI * C.clamp(p, 0, 1)); // 0→1→0

// Head layout (head-local coordinates, origin = middle of the face).
const BRAIN_C = new THREE.Vector3(0, 0.67, -0.1);
const BRAIN_S = new THREE.Vector3(1.1, 0.9, 1.0);
const HEAD_TOP = 1.61; // world y of the top of the glass dome at rest
/** The brain's lower half is flattened so it rests on the head like a cap instead of hanging over the eyes. */
const underSquash = (y: number) => (y < 0 ? 0.8 : 1);

type Running = { name: MokhAction; t: number; dur: number };
type Floater = { obj: THREE.Object3D; vel: THREE.Vector3; life: number; max: number; grow: number; spin: number };
type Neuron = { curve: THREE.CatmullRomCurve3; pulse: THREE.Mesh; speed: number; offset: number };

interface Pose {
  rootY: number; squash: number; rotX: number; rotY: number; rotZ: number;
  armL: number; armR: number; armFwd: number; eyeOpen: number; eyeWide: number;
  browY: number; browL: number; browR: number; mouthOpen: number; mouthW: number; frown: number;
  glow: number; foldGlow: number; lookX: number; lookY: number; cheeks: number;
}

/** Layer for see-through things (glass, halos, sprites) that must not
 *  darken the ambient-occlusion pass. */
const FX_LAYER = 1;

export interface MokhOptions {
  /** "high" adds ambient occlusion; "low" is for weak phones. Default: auto. */
  quality?: "high" | "low";
  /** Follow the pointer with eyes and head (default true). */
  followPointer?: boolean;
  /** Solid background colour to sit on a card (e.g. "#ffffff"). Default: the soft night backdrop. */
  background?: string;
  /** Keep the drawing buffer so the canvas can be snapshotted (dev tools). Default false. */
  capture?: boolean;
}

export class Mokh {
  readonly renderer: THREE.WebGLRenderer;
  readonly canvas: HTMLCanvasElement;
  state: MokhState = "idle";

  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(28, 1, 0.1, 60);
  private clock = new THREE.Clock();
  private raf = 0;
  private ro: ResizeObserver;
  private time = 0;

  private root = new THREE.Group();        // whole character (jumps)
  private bodyPivot = new THREE.Group();   // squash & stretch from the hips
  private body = new THREE.Group();        // torso, arms, head
  private head = new THREE.Group();        // turns and tilts on the neck
  private brainMat!: THREE.MeshPhysicalMaterial;
  private foldUniforms = { uWave: { value: 0 }, uGlow: { value: 0 } };
  private eyes: THREE.Group[] = [];
  private brows: THREE.Mesh[] = [];
  private smile!: THREE.Mesh;
  private openMouth!: THREE.Group;
  private cheekMat!: THREE.MeshBasicMaterial;
  private arms: THREE.Group[] = [];
  private shadow!: THREE.Mesh;
  private crown!: THREE.Object3D;
  private ring!: THREE.Mesh;
  private innerLight!: THREE.PointLight;
  private nodeMats: THREE.MeshStandardMaterial[] = [];
  private halos: THREE.Sprite[] = [];
  private wireMat!: THREE.MeshStandardMaterial;
  private neurons: Neuron[] = [];

  private coin!: THREE.Group;
  private bell!: THREE.Group;
  private bulb!: THREE.Group;
  private bulbMat!: THREE.MeshStandardMaterial;
  private question!: THREE.Sprite;
  private thinkDots = new THREE.Group();

  private actions: Running[] = [];
  private floaters: Floater[] = [];
  private nextBlink = 2;
  private blinkT = -1;
  private nextZ = 0;
  private mouthPulse = 0;
  private look = new THREE.Vector2();
  private lookTarget = new THREE.Vector2();
  private cur: Pose;
  private raycaster = new THREE.Raycaster();
  private glowTex = glowTexture();
  private composer!: EffectComposer;
  private gtao: GTAOPass | null = null;
  private aoCamera = new THREE.PerspectiveCamera();
  private glassUniforms = { uTime: { value: 0 } };
  private high: boolean;

  constructor(private container: HTMLElement, opts: MokhOptions = {}) {
    const weak = (navigator.hardwareConcurrency ?? 8) <= 4 || matchMedia("(pointer: coarse) and (max-width: 420px)").matches && (navigator.hardwareConcurrency ?? 8) <= 6;
    this.high = (opts.quality ?? (weak ? "low" : "high")) === "high";
    this.renderer = new THREE.WebGLRenderer({ antialias: false, alpha: false, preserveDrawingBuffer: opts.capture ?? false, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.canvas = this.renderer.domElement;
    Object.assign(this.canvas.style, { display: "block", width: "100%", height: "100%", touchAction: "manipulation" });
    container.appendChild(this.canvas);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    this.scene.background = opts.background ? untonemapped(opts.background) : backdropTexture();
    this.camera.layers.enable(FX_LAYER);
    this.scene.add(new THREE.HemisphereLight("#fff7f2", "#3a2f55", 0.6));
    const key = new THREE.DirectionalLight("#fff4ea", 2.1);
    key.position.set(2.5, 5, 4.5);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    Object.assign(key.shadow.camera, { left: -2.4, right: 2.4, top: 2.6, bottom: -2.2, near: 1, far: 14 });
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.025;
    key.shadow.radius = 6;
    const fill = new THREE.DirectionalLight("#c9d8ff", 0.6);
    fill.position.set(-4, 1.5, 3);
    const rim = new THREE.DirectionalLight(LIME, 1.3);
    rim.position.set(-3, 3, -4);
    const rim2 = new THREE.DirectionalLight("#b9a6ff", 1.1);
    rim2.position.set(4, 2, -4);
    this.scene.add(key, fill, rim, rim2);

    this.build();
    this.cur = this.basePose();
    this.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const mat = m.material as THREE.Material;
      if (mat.transparent || o.layers.isEnabled(FX_LAYER)) return;
      m.castShadow = true;
      m.receiveShadow = true;
    });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), new THREE.ShadowMaterial({ color: "#05040a", opacity: 0.35 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -1.57;
    floor.receiveShadow = true;
    this.scene.add(floor);

    // Post: AO in the brain folds and body creases, 4x MSAA, filmic output.
    const rt = new THREE.WebGLRenderTarget(1, 1, { samples: 4, type: THREE.HalfFloatType });
    this.composer = new EffectComposer(this.renderer, rt);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.aoCamera.layers.set(0);
    if (this.high) {
      this.gtao = new GTAOPass(this.scene, this.aoCamera, 1, 1);
      this.gtao.updateGtaoMaterial({ radius: 0.22, distanceExponent: 1.4, thickness: 1.2, scale: 1.1, samples: 16 });
      this.gtao.blendIntensity = 0.9;
      this.composer.addPass(this.gtao);
    }
    this.composer.addPass(new OutputPass());

    if (opts.followPointer ?? true) window.addEventListener("pointermove", this.onPointer);
    this.canvas.addEventListener("pointerdown", this.onTap);

    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(container);
    this.resize();
    this.loop();
  }

  // ---------- public API ----------

  setState(s: MokhState) {
    this.state = s;
    this.nextZ = 0;
  }

  play(a: MokhAction) {
    this.actions = this.actions.filter((r) => r.name !== a);
    this.actions.push({ name: a, t: 0, dur: ACTION_DURATION[a] });
    const top = new THREE.Vector3(0, HEAD_TOP, 0.3);
    if (a === "filed") this.burst(top, 18, [LIME, new THREE.Color("#ffffff")]);
    if (a === "celebrate") this.burst(top.clone().setY(1.1), 44, [LIME, new THREE.Color("#ffb3c7"), new THREE.Color("#b9a6ff"), new THREE.Color("#ffffff")]);
    if (a === "remember") this.burst(top.clone().setY(HEAD_TOP + 0.45), 10, [new THREE.Color("#fff3a6")]);
  }

  /** Call on each spoken word or audio peak while talking; opens the mouth. */
  speakPulse(strength = 1) {
    this.mouthPulse = Math.max(this.mouthPulse, C.clamp(strength, 0, 1));
  }

  /** Point the eyes at x,y in -1..1 (screen space). */
  lookAt(x: number, y: number) {
    this.lookTarget.set(C.clamp(x, -1, 1), C.clamp(y, -1, 1));
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    window.removeEventListener("pointermove", this.onPointer);
    this.canvas.removeEventListener("pointerdown", this.onTap);
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      const mat = m.material as THREE.Material | THREE.Material[] | undefined;
      (Array.isArray(mat) ? mat : mat ? [mat] : []).forEach((x) => x.dispose());
    });
    this.composer.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss(); // free the WebGL context right away (phones allow only a few)
    this.canvas.remove();
  }

  // ---------- building ----------

  private build() {
    this.scene.add(this.root);
    this.root.add(this.bodyPivot);
    this.bodyPivot.position.y = -1.08;
    this.bodyPivot.add(this.body);
    this.body.position.y = 1.08;
    this.body.add(this.head);
    this.head.position.y = -0.36;  // neck pivot
    const headInner = new THREE.Group();
    headInner.position.y = 0.36;
    headInner.name = "headInner";
    this.head.add(headInner);

    this.buildBody();
    this.buildFace(headInner);
    this.buildBrain(headInner);
    this.buildShadow();
    this.buildProps();
  }

  private skin() {
    return new THREE.MeshPhysicalMaterial({
      color: "#f6c7a6", roughness: 0.62, sheen: 0.5, sheenColor: new THREE.Color("#ffd2c2"), sheenRoughness: 0.6,
      clearcoat: 0.08, envMapIntensity: 0.45,
    });
  }

  private buildBody() {
    const skin = this.skin();
    const tee = new THREE.MeshPhysicalMaterial({ color: "#17171a", roughness: 0.85, sheen: 1, sheenColor: new THREE.Color("#4a4a55"), sheenRoughness: 0.8 });
    const shorts = new THREE.MeshPhysicalMaterial({ color: "#2c2c33", roughness: 0.8, sheen: 0.6, sheenColor: new THREE.Color("#55556a") });
    const shoe = new THREE.MeshPhysicalMaterial({ color: LIME, roughness: 0.45, clearcoat: 0.5 });
    const sole = new THREE.MeshStandardMaterial({ color: "#f5f5f0", roughness: 0.7 });

    // Torso + neck
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.34, 0.24, 12, 32), tee);
    torso.position.y = -0.7;
    torso.scale.set(1, 1, 0.82);
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.18, 24), skin);
    neck.position.y = -0.37;
    // Lime dot logo on the tee
    const logo = new THREE.Mesh(new THREE.CircleGeometry(0.055, 32), new THREE.MeshStandardMaterial({ color: LIME, emissive: LIME, emissiveIntensity: 0.25, roughness: 0.5 }));
    logo.position.set(0.12, -0.56, 0.282);
    logo.rotation.y = 0.18;
    this.body.add(torso, neck, logo);

    // Arms: shoulder pivots, upper arm + mitten hand.
    for (const s of [-1, 1]) {
      const sh = new THREE.Group();
      sh.position.set(s * 0.36, -0.5, 0.02);
      const sleeve = new THREE.Mesh(new THREE.SphereGeometry(0.15, 24, 16), tee);
      sleeve.scale.set(1, 0.85, 0.95);
      const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.085, 0.24, 8, 20), skin);
      arm.position.y = -0.2;
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.105, 24, 18), skin);
      hand.position.y = -0.4;
      hand.scale.set(1, 1.05, 0.9);
      const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.035, 0.05, 6, 10), skin);
      thumb.position.set(-s * 0.07, -0.36, 0.05);
      thumb.rotation.z = s * 0.7;
      sh.add(sleeve, arm, hand, thumb);
      this.body.add(sh);
      this.arms.push(sh);
    }

    // Hips, legs and shoes stay planted (on root, not squashed).
    const hips = new THREE.Mesh(new THREE.CapsuleGeometry(0.3, 0.06, 10, 32), shorts);
    hips.scale.set(1.05, 0.7, 0.85);
    hips.position.y = -1.04;
    this.root.add(hips);
    for (const s of [-1, 1]) {
      const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.135, 0.14, 0.12, 24), shorts);
      cuff.position.set(s * 0.16, -1.13, 0);
      this.root.add(cuff);
      const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.1, 0.2, 8, 16), skin);
      leg.position.set(s * 0.17, -1.26, 0);
      const shoeM = new THREE.Mesh(new THREE.SphereGeometry(0.16, 28, 18), shoe);
      shoeM.scale.set(1, 0.62, 1.4);
      shoeM.position.set(s * 0.18, -1.45, 0.06);
      const soleM = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.04, 28), sole);
      soleM.scale.set(1, 1, 1.42);
      soleM.position.set(s * 0.18, -1.53, 0.06);
      this.root.add(leg, shoeM, soleM);
    }
  }

  private buildFace(h: THREE.Group) {
    const skin = this.skin();
    const face = new THREE.Mesh(new THREE.SphereGeometry(0.6, 64, 48), skin);
    face.scale.set(1.08, 0.92, 1.0);
    face.position.set(0, -0.02, 0.02);
    h.add(face);
    for (const s of [-1, 1]) {
      const ear = new THREE.Mesh(new THREE.SphereGeometry(0.11, 20, 14), skin);
      ear.scale.set(0.55, 1, 0.8);
      ear.position.set(s * 0.64, -0.04, -0.02);
      h.add(ear);
    }

    const eyeMat = new THREE.MeshPhysicalMaterial({ color: "#241a1a", roughness: 0.1, clearcoat: 1, clearcoatRoughness: 0.05 });
    const hiMat = new THREE.MeshBasicMaterial({ color: "#ffffff" });
    for (const s of [-1, 1]) {
      const g = new THREE.Group();
      g.position.set(s * 0.23, -0.06, 0.58);
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.075, 32, 24), eyeMat);
      eye.scale.set(1, 1.28, 0.55);
      const hi = new THREE.Mesh(new THREE.SphereGeometry(0.022, 16, 12), hiMat);
      hi.position.set(-0.022, 0.04, 0.04);
      const hi2 = new THREE.Mesh(new THREE.SphereGeometry(0.01, 12, 8), hiMat);
      hi2.position.set(0.025, -0.03, 0.04);
      g.add(eye, hi, hi2);
      h.add(g);
      this.eyes.push(g);

      const brow = new THREE.Mesh(new THREE.CapsuleGeometry(0.022, 0.1, 6, 12), new THREE.MeshStandardMaterial({ color: "#6b4232", roughness: 0.7 }));
      brow.rotation.z = Math.PI / 2;
      brow.position.set(s * 0.23, 0.06, 0.585);
      h.add(brow);
      this.brows.push(brow);
    }

    const mouthMat = new THREE.MeshStandardMaterial({ color: "#7a3b33", roughness: 0.6 });
    this.smile = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.014, 10, 32, Math.PI), mouthMat);
    this.smile.position.set(0, -0.23, 0.585);
    h.add(this.smile);

    this.openMouth = new THREE.Group();
    this.openMouth.position.set(0, -0.25, 0.565);
    const hole = new THREE.Mesh(new THREE.SphereGeometry(1, 28, 20), new THREE.MeshPhysicalMaterial({ color: "#5a1f22", roughness: 0.45 }));
    const tongue = new THREE.Mesh(new THREE.SphereGeometry(0.5, 20, 14), new THREE.MeshStandardMaterial({ color: "#ff8a9a", roughness: 0.5 }));
    tongue.position.set(0, -0.45, 0.35);
    tongue.scale.set(1, 0.6, 0.6);
    hole.add(tongue);
    this.openMouth.add(hole);
    h.add(this.openMouth);

    this.cheekMat = new THREE.MeshBasicMaterial({ color: "#ff9fae", transparent: true, opacity: 0.5, depthWrite: false });
    for (const s of [-1, 1]) {
      const ch = new THREE.Mesh(new THREE.CircleGeometry(0.075, 28), this.cheekMat);
      const nrm = new THREE.Vector3(s * 0.62, -0.28, 0.73).normalize();
      ch.position.set(nrm.x * 0.6 * 1.08 * 1.01, -0.02 + nrm.y * 0.6 * 0.92, 0.02 + nrm.z * 0.6 * 1.01);
      ch.lookAt(ch.position.clone().add(nrm));
      ch.scale.set(1.3, 0.8, 1);
      h.add(ch);
    }
  }

  private brainPoint(dir: THREE.Vector3, lift = 1.0) {
    const n = dir.clone().normalize();
    return new THREE.Vector3(n.x * BRAIN_S.x, n.y * BRAIN_S.y * underSquash(n.y), n.z * BRAIN_S.z).multiplyScalar(lift).add(BRAIN_C);
  }

  private buildBrain(h: THREE.Group) {
    const geo = new THREE.SphereGeometry(1, 448, 336);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const fold = new Float32Array(pos.count);
    const colors = new Float32Array(pos.count * 3);
    const n = new THREE.Vector3();
    const deep = new THREE.Color("#7d2340");
    const mid = new THREE.Color("#dc7391");
    const light = new THREE.Color("#ffb9ca");
    const tmp = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      n.fromBufferAttribute(pos, i).normalize();
      // Gyri: evenly spaced winding stripes of a domain-warped noise field
      // (sin of noise gives parallel, worm-like folds of equal width, like a
      // real cortex), with rounded crowns and narrow deep sulci.
      const qx = n.x + 0.32 * noise3(n.x * 1.4 + 5.2, n.y * 1.4, n.z * 1.4);
      const qy = n.y + 0.32 * noise3(n.x * 1.4 - 7.1, n.y * 1.4 + 2.3, n.z * 1.4 + 9.4);
      const qz = n.z + 0.32 * noise3(n.x * 1.4 + 3.3, n.y * 1.4 - 8.8, n.z * 1.4 - 1.7);
      const v = noise3(qx * 1.5, qy * 1.8, qz * 1.5) + 0.3 * noise3(qx * 3.1 + 3, qy * 3.5, qz * 3.1);
      const g = 0.5 + 0.5 * Math.sin(v * 18.0);
      const crown = 1 - (1 - g) ** 3; // rounded gyri, smooth U-shaped sulci (no aliasing)
      const under = 1 - smooth(-0.85, -0.5, n.y);
      const amt = 1 - under * 0.9;
      const fissure = Math.exp(-((n.x / 0.045) ** 2)) * smooth(0.05, 0.4, n.y);
      const r = 1 + 0.085 * (crown - 0.75) * amt - 0.17 * fissure;
      pos.setXYZ(i, n.x * r, n.y * r * underSquash(n.y), n.z * r); // flatter underside sits on the forehead, clear of the brows
      const valley = Math.max(1 - smooth(0.0, 0.25, g), fissure);
      fold[i] = crown * amt * (1 - fissure);
      tmp.copy(mid).lerp(light, smooth(0.6, 1.0, g) * 0.75).lerp(deep, valley * 0.9);
      colors.set([tmp.r, tmp.g, tmp.b], i * 3);
    }
    geo.setAttribute("aFold", new THREE.BufferAttribute(fold, 1));
    geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();

    this.brainMat = new THREE.MeshPhysicalMaterial({
      vertexColors: true, roughness: 0.42, clearcoat: 0.6, clearcoatRoughness: 0.28,
      sheen: 0.3, sheenColor: new THREE.Color("#ffd0dc"), sheenRoughness: 0.5, envMapIntensity: 0.35,
    });
    this.brainMat.onBeforeCompile = (shader) => {
      shader.uniforms.uWave = this.foldUniforms.uWave;
      shader.uniforms.uGlow = this.foldUniforms.uGlow;
      shader.vertexShader = "attribute float aFold;\nvarying float vFold;\nvarying vec3 vObj;\n" +
        shader.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\nvFold = aFold;\nvObj = position;");
      shader.fragmentShader = "uniform float uWave;\nuniform float uGlow;\nvarying float vFold;\nvarying vec3 vObj;\n" +
        shader.fragmentShader.replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
          float wv = 0.5 + 0.5 * sin(vObj.x * 5.0 + vObj.y * 2.5 - uWave * 7.0);
          totalEmissiveRadiance += vec3(0.95, 1.0, 0.7) * uGlow * pow(wv, 5.0) * smoothstep(0.2, 0.8, vFold) * 0.55;
          float rimF = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 3.0);
          totalEmissiveRadiance += vec3(1.0, 0.62, 0.72) * rimF * 0.22 * vFold;`);
    };
    const brain = new THREE.Mesh(geo, this.brainMat);
    brain.position.copy(BRAIN_C);
    brain.scale.copy(BRAIN_S);
    h.add(brain);

    // Glass bubble over the brain: clear in the middle, iridescent at the edge.
    const glass = new THREE.ShaderMaterial({
      uniforms: this.glassUniforms,
      transparent: true, depthWrite: false,
      vertexShader: `varying vec3 vN; varying vec3 vV;
        void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = -mv.xyz; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform float uTime; varying vec3 vN; varying vec3 vV;
        void main() {
          float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.4);
          vec3 irid = 0.5 + 0.5 * cos(6.2831 * (f * 1.4 + uTime * 0.04 + vec3(0.0, 0.33, 0.67)));
          vec3 col = mix(vec3(1.0), irid, 0.55) * (0.7 + f * 0.9);
          float spec = pow(max(dot(normalize(vN), normalize(vec3(-0.45, 0.6, 0.65))), 0.0), 60.0);
          gl_FragColor = vec4(col + spec * 1.5, clamp(f * 0.7 + 0.03 + spec, 0.0, 1.0));
          #include <colorspace_fragment>
        }`,
    });
    const dome = new THREE.Mesh(new THREE.SphereGeometry(1, 96, 64, 0, Math.PI * 2, 0, Math.PI * 0.62), glass);
    dome.position.copy(BRAIN_C);
    dome.scale.set(BRAIN_S.x * 1.07, BRAIN_S.y * 1.08, BRAIN_S.z * 1.08);
    dome.renderOrder = 2;
    dome.layers.set(FX_LAYER);
    h.add(dome);

    this.innerLight = new THREE.PointLight("#fff2c0", 0.6, 2.6, 2);
    this.innerLight.position.copy(BRAIN_C).add(new THREE.Vector3(0, 0.1, 0.4));
    h.add(this.innerLight);

    // Neurons: glowing nodes on the brain, joined by light threads.
    const dirs = [
      [0.05, 1, 0.15], [-0.55, 0.75, 0.45], [0.6, 0.7, 0.4], [-0.25, 0.45, 0.9], [0.3, 0.4, 0.88],
      [-0.85, 0.3, 0.2], [0.88, 0.25, 0.15], [-0.4, 0.9, -0.3], [0.45, 0.85, -0.25],
    ].map(([x, y, z]) => new THREE.Vector3(x, y, z).normalize());
    const links: [number, number][] = [[0, 1], [0, 2], [1, 3], [2, 4], [3, 4], [1, 5], [2, 6], [0, 7], [0, 8], [5, 3], [6, 4]];
    this.wireMat = new THREE.MeshStandardMaterial({ color: "#ffe9a8", emissive: SPARK, emissiveIntensity: 0.9, roughness: 0.3, transparent: true, opacity: 0.95 });
    const pulseMat = new THREE.MeshBasicMaterial({ color: "#fffbe6" });
    for (const [a, b] of links) {
      const pts: THREE.Vector3[] = [];
      for (let k = 0; k <= 10; k++) {
        const d = dirs[a].clone().lerp(dirs[b], k / 10).normalize();
        const wob = Math.sin(k / 10 * Math.PI) * 0.06;
        d.x += noise3(a + k * 0.3, b, 1.7) * wob; d.normalize();
        pts.push(this.brainPoint(d, 1.035));
      }
      const curve = new THREE.CatmullRomCurve3(pts);
      h.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 64, 0.016, 10, false), this.wireMat));
      const pulse = new THREE.Mesh(new THREE.SphereGeometry(0.03, 12, 10), pulseMat);
      h.add(pulse);
      this.neurons.push({ curve, pulse, speed: 0.35 + Math.random() * 0.3, offset: Math.random() });
    }
    dirs.forEach((d, i) => {
      const mat = new THREE.MeshStandardMaterial({ color: "#ffe7a0", emissive: i % 3 === 0 ? LIME : SPARK, emissiveIntensity: 1.2, roughness: 0.35 });
      this.nodeMats.push(mat);
      const node = new THREE.Mesh(new THREE.IcosahedronGeometry(i === 0 ? 0.1 : 0.075, 4), mat);
      node.position.copy(this.brainPoint(d, 1.045));
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: i % 3 === 0 ? LIME : SPARK, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.8 }));
      halo.scale.setScalar(0.45);
      halo.layers.set(FX_LAYER);
      node.add(halo);
      this.halos.push(halo);
      h.add(node);
      if (i === 0) this.crown = node;
    });
    this.ring = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.007, 8, 48), new THREE.MeshBasicMaterial({ color: LIME, transparent: true, opacity: 0, depthWrite: false }));
    this.crown.add(this.ring);
  }

  private buildShadow() {
    this.shadow = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.1), new THREE.MeshBasicMaterial({ map: radialTexture("rgba(0,0,0,0.4)"), transparent: true, depthWrite: false }));
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.position.y = -1.56;
    this.scene.add(this.shadow);
  }

  private buildProps() {
    const face = coinTexture();
    const gold = new THREE.MeshStandardMaterial({ color: "#f2c12e", metalness: 1, roughness: 0.28 });
    const coinFace = new THREE.MeshStandardMaterial({ map: face, metalness: 0.6, roughness: 0.35 });
    const coin = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.05, 48), [gold, coinFace, coinFace]);
    coin.rotation.x = Math.PI / 2;
    this.coin = new THREE.Group();
    this.coin.add(coin);
    this.coin.visible = false;
    this.scene.add(this.coin);

    const pts = [[0, 0.32], [0.06, 0.31], [0.1, 0.26], [0.13, 0.14], [0.16, 0.04], [0.24, -0.02], [0.24, -0.04], [0, -0.04]]
      .map(([x, y]) => new THREE.Vector2(x, y));
    const bellBody = new THREE.Mesh(new THREE.LatheGeometry(pts, 40), new THREE.MeshStandardMaterial({ color: LIME, metalness: 0.5, roughness: 0.3, side: THREE.DoubleSide }));
    bellBody.position.y = -0.3;
    const clapper = new THREE.Mesh(new THREE.SphereGeometry(0.05, 16, 12), new THREE.MeshStandardMaterial({ color: "#3d4a12", metalness: 0.5, roughness: 0.4 }));
    clapper.position.y = -0.37;
    this.bell = new THREE.Group();
    this.bell.add(bellBody, clapper);
    this.bell.visible = false;
    this.scene.add(this.bell);

    this.bulbMat = new THREE.MeshStandardMaterial({ color: "#fff6c2", emissive: "#ffe86b", emissiveIntensity: 1.5, roughness: 0.2, transparent: true, opacity: 0.95 });
    const glass = new THREE.Mesh(new THREE.SphereGeometry(0.17, 28, 20), this.bulbMat);
    glass.scale.y = 1.12;
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.12, 20), new THREE.MeshStandardMaterial({ color: "#9a9a9a", metalness: 1, roughness: 0.35 }));
    base.position.y = -0.22;
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: "#ffe86b", transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    halo.scale.setScalar(0.9);
    halo.layers.set(FX_LAYER);
    this.bulb = new THREE.Group();
    this.bulb.add(glass, base, halo);
    this.bulb.visible = false;
    this.scene.add(this.bulb);

    this.question = new THREE.Sprite(new THREE.SpriteMaterial({ map: textTexture("?", "#cdf564"), transparent: true, depthWrite: false }));
    this.question.visible = false;
    this.question.layers.set(FX_LAYER);
    this.scene.add(this.question);

    const dotMat = new THREE.MeshBasicMaterial({ color: LIME });
    for (let i = 0; i < 3; i++) this.thinkDots.add(new THREE.Mesh(new THREE.SphereGeometry(0.045 - i * 0.008, 12, 8), dotMat));
    this.thinkDots.visible = false;
    this.scene.add(this.thinkDots);
  }

  // ---------- animation ----------

  private basePose(): Pose {
    return {
      rootY: 0, squash: 0, rotX: 0, rotY: 0, rotZ: 0, armL: -0.22, armR: 0.22, armFwd: 0,
      eyeOpen: 1, eyeWide: 1, browY: 0, browL: 0, browR: 0, mouthOpen: 0, mouthW: 1, frown: 0,
      glow: 0.8, foldGlow: 0, lookX: 0, lookY: 0, cheeks: 0.5,
    };
  }

  private statePose(t: number): Pose {
    const p = this.basePose();
    switch (this.state) {
      case "idle":
        p.rootY = Math.sin(t * 1.8) * 0.025;
        p.squash = Math.sin(t * 1.8) * 0.012;
        p.rotZ = Math.sin(t * 0.9) * 0.05;
        p.rotY = Math.sin(t * 0.45) * 0.08;
        p.armL += Math.sin(t * 1.8) * 0.05;
        p.armR -= Math.sin(t * 1.8 + 0.4) * 0.05;
        p.glow = 0.8 + Math.sin(t * 2) * 0.2;
        break;
      case "listening":
        p.rootY = Math.sin(t * 2.4) * 0.012;
        p.rotX = 0.14; p.rotZ = 0.14;
        p.eyeWide = 1.15; p.browY = 0.04;
        p.armL = -0.12; p.armR = 0.12;
        p.glow = 1.8 + Math.sin(t * 9) * 0.5;
        p.foldGlow = 0.25;
        break;
      case "thinking":
        p.rootY = Math.sin(t * 1.2) * 0.015;
        p.rotZ = -0.12 + Math.sin(t * 0.8) * 0.05;
        p.rotY = Math.sin(t * 0.6) * 0.14;
        p.lookX = 0.6; p.lookY = 0.75;
        p.browR = 0.25; p.browY = 0.015;
        p.armR = 2.3; p.armFwd = -1.1;
        p.mouthW = 0.6;
        p.glow = 1.6 + Math.sin(t * 5) * 0.4;
        p.foldGlow = 0.9;
        break;
      case "talking": {
        const proc = Math.max(0, noise3(t * 7, 0.5, 0.5)) * 1.6;
        p.mouthOpen = Math.max(this.mouthPulse, proc * 0.7);
        p.rootY = Math.sin(t * 2.2) * 0.02;
        p.rotX = Math.sin(t * 3.1) * 0.06;
        p.rotY = Math.sin(t * 1.3) * 0.12;
        p.armL = -0.3 - Math.max(0, Math.sin(t * 2.6)) * 0.55;
        p.armR = 0.3 + Math.max(0, Math.sin(t * 2.6 + 2)) * 0.55;
        p.armFwd = -0.3;
        p.browY = p.mouthOpen * 0.03;
        p.glow = 1.0 + p.mouthOpen * 1.2;
        p.foldGlow = 0.15 + p.mouthOpen * 0.3;
        break;
      }
      case "sleeping":
        p.squash = Math.sin(t * 1.1) * 0.03;
        p.rotZ = 0.22; p.rotX = 0.16;
        p.eyeOpen = 0.08; p.browY = -0.02;
        p.armL = -0.08; p.armR = 0.08;
        p.glow = 0.15 + Math.sin(t * 1.1) * 0.08;
        p.cheeks = 0.7;
        break;
      case "sad":
        p.rootY = -0.02 + Math.sin(t * 1.2) * 0.01;
        p.rotX = 0.22; p.rotZ = -0.06;
        p.eyeOpen = 0.75; p.lookY = -0.6;
        p.browL = 0.3; p.browR = -0.3;
        p.frown = 1;
        p.armL = -0.05; p.armR = 0.05;
        p.glow = 0.3;
        p.cheeks = 0.2;
        break;
    }
    return p;
  }

  private applyAction(p: Pose, r: Running) {
    const k = r.t / r.dur;
    const env = bump(k);
    const top = HEAD_TOP;
    switch (r.name) {
      case "hello":
        p.armR = C.lerp(p.armR, 2.6 + Math.sin(r.t * 16) * 0.35, smooth(0, 0.15, k) * (1 - smooth(0.85, 1, k)));
        p.rotZ += -0.14 * env; p.rootY += Math.abs(Math.sin(r.t * 5)) * 0.07 * env;
        p.eyeOpen *= 1 - 0.35 * env; p.mouthOpen = Math.max(p.mouthOpen, 0.3 * env); p.cheeks = 0.8;
        break;
      case "filed": {
        const j = smooth(0.05, 0.5, k) * (1 - smooth(0.5, 0.9, k));
        p.rootY += Math.sin(Math.PI * C.clamp((k - 0.1) / 0.75, 0, 1)) * 0.5;
        p.squash += k < 0.12 ? 0.1 * (k / 0.12) : k > 0.85 ? 0.12 * bump((k - 0.85) / 0.15) : -0.06 * j;
        p.armL = -2.4 * j - 0.22; p.armR = 2.4 * j + 0.22;
        p.eyeOpen *= 1 - 0.4 * env; p.mouthOpen = Math.max(p.mouthOpen, 0.5 * env); p.glow += 1.4 * env;
        break;
      }
      case "expense":
        p.lookY = Math.max(p.lookY, 0.9 * env); p.lookX = 0.3 * env;
        p.rotX -= 0.15 * env; p.armR = C.lerp(p.armR, 1.6, env); p.mouthW = 0.6; p.mouthOpen = Math.max(p.mouthOpen, 0.35 * env);
        this.coin.visible = k < 0.98;
        this.coin.position.set(0.6 * k + 0.35, top - 0.3 + 1.2 * k - 0.4 * k * k, 0.7);
        this.coin.rotation.set(0, r.t * 14, 0);
        this.coin.scale.setScalar(smooth(0, 0.12, k) * (1 - smooth(0.75, 1, k)) + 0.001);
        break;
      case "income": {
        const fall = C.clamp(k / 0.55, 0, 1);
        this.coin.visible = k < 0.6;
        this.coin.position.set(0, top + 0.9 - fall * fall * 0.95, 0.1);
        this.coin.rotation.set(0, r.t * 10, 0);
        this.coin.scale.setScalar(1 - smooth(0.45, 0.6, k) + 0.001);
        const after = smooth(0.55, 0.7, k) * (1 - smooth(0.85, 1, k));
        p.rootY += 0.25 * after; p.glow += 3 * after; p.foldGlow = Math.max(p.foldGlow, 0.9 * after);
        p.lookY = 0.8 * (1 - smooth(0.55, 0.65, k)); p.eyeWide = 1.2;
        p.mouthOpen = Math.max(p.mouthOpen, 0.45 * after); p.cheeks = 0.9;
        if (Math.abs(k - 0.58) < 0.012) this.burst(new THREE.Vector3(0, top, 0.2), 14, [new THREE.Color("#f6c945"), LIME]);
        break;
      }
      case "reminder":
        this.bell.visible = k < 0.98;
        this.bell.position.set(0, top + 0.5 + Math.sin(r.t * 3) * 0.03, 0.2);
        this.bell.rotation.z = Math.sin(r.t * 22) * 0.45 * (1 - k);
        this.bell.scale.setScalar(smooth(0, 0.1, k) * (1 - smooth(0.85, 1, k)) + 0.001);
        p.rotZ += Math.sin(r.t * 20) * 0.05 * env;
        p.armL = -2.6 * env - 0.22 * (1 - env); p.armR = 2.6 * env + 0.22 * (1 - env);
        p.eyeWide = 1.2; p.browY = 0.05 * env; p.mouthOpen = Math.max(p.mouthOpen, 0.4 * env); p.mouthW = 0.7; p.glow += 1.8 * env;
        break;
      case "remember": {
        this.bulb.visible = k < 0.98;
        this.bulb.position.set(0, top + 0.55 + Math.sin(r.t * 4) * 0.04, 0.2);
        const s = smooth(0, 0.14, k) * (1 - smooth(0.85, 1, k));
        this.bulb.scale.setScalar(s * (1 + 0.15 * bump(k / 0.25)) + 0.001);
        this.bulbMat.emissiveIntensity = 1 + 2 * bump(k / 0.3);
        p.eyeWide = 1.25; p.browY = 0.05 * env; p.lookY = 0.5 * env;
        p.mouthOpen = Math.max(p.mouthOpen, 0.4 * env); p.mouthW = 0.65;
        p.foldGlow = Math.max(p.foldGlow, 1.2 * env); p.glow += 2 * env; p.rootY += 0.1 * bump(k / 0.3);
        p.armR = C.lerp(p.armR, 2.7, env); p.armFwd = -0.4 * env;
        break;
      }
      case "dontKnow": {
        this.question.visible = k < 0.98;
        this.question.position.set(0.75, top + 0.3 + Math.sin(r.t * 4) * 0.06, 0.3);
        this.question.scale.setScalar(0.6 * smooth(0, 0.12, k) * (1 - smooth(0.85, 1, k)) + 0.001);
        p.armL = C.lerp(p.armL, -1.5, env); p.armR = C.lerp(p.armR, 1.5, env); p.armFwd = -0.6 * env;
        p.rootY += 0.05 * bump(k / 0.3); p.rotZ += 0.2 * env;
        p.browL = -0.2 * env; p.browR = 0.3 * env; p.browY = 0.04 * env;
        p.mouthOpen = Math.max(p.mouthOpen, 0.25 * env); p.mouthW = 0.5; p.lookX = -0.5 * env;
        break;
      }
      case "celebrate":
        p.rootY += Math.sin(Math.PI * k) * 0.65;
        p.rotY += Math.PI * 2 * C.smoothstep(k, 0.1, 0.8);
        p.armL = -2.8 * env - 0.22; p.armR = 2.8 * env + 0.22;
        p.eyeOpen *= 1 - 0.45 * env; p.mouthOpen = Math.max(p.mouthOpen, 0.6 * env);
        p.glow += 2.5 * env; p.foldGlow = Math.max(p.foldGlow, env); p.cheeks = 0.9;
        break;
      case "nod":
        p.rotX += Math.sin(k * Math.PI * 4) * 0.2 * env; p.eyeOpen *= 1 - 0.25 * env;
        break;
      case "no":
        p.rotY += Math.sin(k * Math.PI * 5) * 0.38 * env; p.browL = 0.2 * env; p.browR = -0.2 * env;
        p.frown = Math.max(p.frown, env); p.mouthW = 0.7;
        break;
      case "tap":
        p.squash += 0.16 * bump(k) * Math.cos(k * 9);
        p.eyeOpen *= 1 - 0.8 * bump(k); p.cheeks = 0.95; p.mouthOpen = Math.max(p.mouthOpen, 0.35 * bump(k));
        p.glow += bump(k) * 1.5;
        break;
    }
  }

  private update(dt: number) {
    this.time += dt;
    const t = this.time;
    const target = this.statePose(t);

    this.coin.visible = this.bell.visible = this.bulb.visible = this.question.visible = false;
    for (const r of this.actions) { r.t += dt; this.applyAction(target, r); }
    this.actions = this.actions.filter((r) => r.t < r.dur);

    this.look.lerp(this.lookTarget, 1 - Math.exp(-6 * dt));
    target.lookX = C.clamp(target.lookX + this.look.x * 0.8, -1, 1);
    target.lookY = C.clamp(target.lookY + this.look.y * 0.8, -1, 1);
    target.rotY += this.look.x * 0.3;
    target.rotX -= this.look.y * 0.14;

    const c = this.cur as unknown as Record<string, number>;
    const tg = target as unknown as Record<string, number>;
    const fast = 1 - Math.exp(-12 * dt);
    for (const key in tg) c[key] += (tg[key] - c[key]) * fast;
    if (Math.abs(this.cur.rotY) > Math.PI) this.cur.rotY = target.rotY;

    const p = this.cur;
    this.root.position.y = p.rootY;
    this.bodyPivot.scale.set(1 + p.squash * 0.6, 1 - p.squash, 1 + p.squash * 0.6);
    this.body.rotation.set(p.rotX * 0.25, p.rotY * 0.45, p.rotZ * 0.3);
    this.head.rotation.set(p.rotX * 0.85, p.rotY * 0.6, p.rotZ * 0.8);
    this.arms[0].rotation.set(p.armFwd * 0.3, 0, p.armL);
    this.arms[1].rotation.set(p.armFwd, 0, p.armR);

    // Blink
    this.nextBlink -= dt;
    if (this.nextBlink <= 0 && this.state !== "sleeping") { this.blinkT = 0; this.nextBlink = 2 + Math.random() * 3.5; }
    let blink = 1;
    if (this.blinkT >= 0) { this.blinkT += dt; blink = 1 - bump(this.blinkT / 0.16) * 0.92; if (this.blinkT > 0.16) this.blinkT = -1; }
    this.eyes.forEach((e, i) => {
      const s = i === 0 ? -1 : 1;
      e.scale.set(p.eyeWide, Math.max(0.06, p.eyeOpen * blink * p.eyeWide), 1);
      e.position.set(s * 0.23 + p.lookX * 0.03, -0.06 + p.lookY * 0.025, 0.58);
    });
    this.brows[0].position.y = 0.06 + p.browY; this.brows[0].rotation.z = Math.PI / 2 + p.browL;
    this.brows[1].position.y = 0.06 + p.browY; this.brows[1].rotation.z = Math.PI / 2 - p.browR;

    // Mouth
    this.mouthPulse = Math.max(0, this.mouthPulse - dt * 5);
    const open = p.mouthOpen;
    this.openMouth.visible = open > 0.06;
    this.smile.visible = !this.openMouth.visible;
    this.openMouth.scale.set(0.07 * p.mouthW, 0.012 + open * 0.08, 0.035);
    this.smile.rotation.z = C.lerp(Math.PI, 0, p.frown);
    this.smile.position.y = -0.23 - p.frown * 0.03;
    this.smile.scale.set(p.mouthW, 1, 1);
    this.cheekMat.opacity = p.cheeks;

    // Neurons: nodes breathe, sparks travel faster when he's busy.
    const g = Math.max(0.05, p.glow);
    this.nodeMats.forEach((m, i) => { m.emissiveIntensity = g * 1.4 * (0.8 + 0.35 * Math.sin(t * 3 + i * 1.7)); });
    this.halos.forEach((h, i) => {
      h.material.opacity = C.clamp(g * 0.22 * (0.75 + 0.25 * Math.sin(t * 3 + i * 1.7)), 0, 0.45);
      h.scale.setScalar(0.2 + g * 0.04);
    });
    this.wireMat.emissiveIntensity = 0.4 + g * 0.9;
    this.innerLight.intensity = 0.2 + g * 0.5;
    const busy = this.state === "thinking" || this.state === "listening" || this.state === "talking" ? 2.4 : this.state === "sleeping" ? 0.25 : 1;
    for (const nr of this.neurons) {
      const u = (t * nr.speed * busy + nr.offset) % 1;
      nr.pulse.position.copy(nr.curve.getPointAt(u));
      nr.pulse.scale.setScalar(C.clamp(g, 0.2, 1.6) * bump(u) + 0.001);
    }
    const ringMat = this.ring.material as THREE.MeshBasicMaterial;
    if (this.state === "listening") {
      const ph = (t * 1.3) % 1;
      this.ring.scale.setScalar(1 + ph * 3.5);
      ringMat.opacity = 0.85 * (1 - ph);
      this.ring.quaternion.copy(this.crown.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(this.camera.quaternion));
    } else ringMat.opacity = 0;

    this.foldUniforms.uWave.value = t;
    this.glassUniforms.uTime.value = t;
    this.foldUniforms.uGlow.value = Math.max(0, p.foldGlow);

    this.thinkDots.visible = this.state === "thinking";
    if (this.thinkDots.visible) {
      this.thinkDots.children.forEach((d, i) => {
        const a = t * 2.2 - i * 0.55;
        d.position.set(Math.cos(a) * 0.85, HEAD_TOP + 0.25 + Math.sin(a * 2) * 0.05 + p.rootY, Math.sin(a) * 0.5 + 0.1);
      });
    }

    if (this.state === "sleeping") {
      this.nextZ -= dt;
      if (this.nextZ <= 0) {
        this.nextZ = 1.1;
        const z = new THREE.Sprite(new THREE.SpriteMaterial({ map: textTexture("z", "#cdf564"), transparent: true, depthWrite: false }));
        z.position.set(0.7, HEAD_TOP - 0.2, 0.4);
        z.layers.set(FX_LAYER);
        this.scene.add(z);
        this.floaters.push({ obj: z, vel: new THREE.Vector3(0.25, 0.45, 0), life: 0, max: 2.6, grow: 0.5, spin: 0 });
      }
    }

    for (const f of this.floaters) {
      f.life += dt;
      f.obj.position.addScaledVector(f.vel, dt);
      if (f.spin) { f.vel.y -= 2.2 * dt; f.obj.rotation.x += f.spin * dt; f.obj.rotation.y += f.spin * dt; }
      const k = f.life / f.max;
      if (f.obj instanceof THREE.Sprite) {
        const s = 0.18 + f.grow * k;
        f.obj.scale.set(s, s, 1);
        f.obj.material.opacity = 1 - k;
      } else {
        ((f.obj as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = 1 - k * k;
      }
    }
    for (const f of this.floaters.filter((x) => x.life >= x.max)) {
      this.scene.remove(f.obj);
      const m = f.obj as THREE.Mesh;
      (m.material as THREE.Material).dispose();
      if (f.obj instanceof THREE.Sprite) f.obj.material.map?.dispose();
      else m.geometry.dispose();
    }
    this.floaters = this.floaters.filter((x) => x.life < x.max);

    const h = Math.max(0, p.rootY);
    this.shadow.scale.setScalar(1 - h * 0.5);
    (this.shadow.material as THREE.MeshBasicMaterial).opacity = 1 - h * 0.9;
  }

  private burst(at: THREE.Vector3, count: number, colors: THREE.Color[]) {
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(new THREE.OctahedronGeometry(0.035 + Math.random() * 0.03), new THREE.MeshBasicMaterial({ color: colors[i % colors.length], transparent: true, depthWrite: false }));
      m.position.copy(at);
      const a = Math.random() * Math.PI * 2;
      const v = new THREE.Vector3(Math.cos(a) * (0.6 + Math.random()), 1.2 + Math.random() * 1.6, Math.sin(a) * 0.6 + 0.4);
      this.scene.add(m);
      this.floaters.push({ obj: m, vel: v, life: 0, max: 0.9 + Math.random() * 0.6, grow: 0, spin: 6 + Math.random() * 6 });
    }
  }

  private loop = () => {
    this.raf = requestAnimationFrame(this.loop);
    const dt = Math.min(this.clock.getDelta(), 1 / 20);
    this.update(dt);
    this.aoCamera.copy(this.camera);
    this.aoCamera.layers.set(0);
    this.composer.render(dt);
  };

  private resize() {
    const w = this.container.clientWidth || 1;
    const h = this.container.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    const pr = this.renderer.getPixelRatio();
    this.composer.setPixelRatio(pr);
    this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    // Frame feet to props above the head; back off on narrow screens.
    const dist = 8.7 / Math.min(1, Math.max(0.6, (w / h) / 0.85));
    this.camera.position.set(0, 0.45, dist);
    this.camera.lookAt(0, 0.1, 0);
    this.camera.updateProjectionMatrix();
  }

  private onPointer = (e: PointerEvent) => {
    const r = this.canvas.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * 2 - 1;
    const y = -(((e.clientY - r.top) / r.height) * 2 - 1);
    this.lookAt(x * 0.8, y * 0.6);
  };

  private onTap = (e: PointerEvent) => {
    const r = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -(((e.clientY - r.top) / r.height) * 2 - 1));
    this.raycaster.setFromCamera(ndc, this.camera);
    if (this.raycaster.intersectObject(this.root, true).length) {
      this.play("tap");
      this.container.dispatchEvent(new CustomEvent("mokh-tap", { bubbles: true }));
    }
  };
}

/** A background colour that comes out exactly as `css` after Neutral tone mapping,
 *  so Mokh's box blends into the card behind it (white would otherwise turn grey). */
function untonemapped(css: string): THREE.Color {
  const neutral = (v: number) => {
    const x = v - (v < 0.08 ? v - 6.25 * v * v : 0.04);
    if (x < 0.76) return x;
    const d = 0.24, np = 1 - (d * d) / (x + d - 0.76);
    return np; // grey input: desaturation keeps it grey
  };
  const solve = (target: number) => {
    if (target <= 0) return 0;
    let lo = 0, hi = 64;
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      if (neutral(mid) < target) lo = mid; else hi = mid;
    }
    return hi;
  };
  const c = new THREE.Color(css); // linear
  return new THREE.Color(solve(Math.min(c.r, 0.999)), solve(Math.min(c.g, 0.999)), solve(Math.min(c.b, 0.999)));
}

function textTexture(text: string, color: string): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  g.fillStyle = color;
  g.font = `800 96px "Inter Tight", "Arial Black", sans-serif`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(text, 64, 70);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function coinTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  g.fillStyle = "#f6c945"; g.beginPath(); g.arc(64, 64, 64, 0, Math.PI * 2); g.fill();
  g.strokeStyle = "rgba(122,82,0,0.5)"; g.lineWidth = 6; g.beginPath(); g.arc(64, 64, 52, 0, Math.PI * 2); g.stroke();
  g.fillStyle = "#7a5200";
  g.font = `800 40px "Inter Tight", "Arial Black", sans-serif`;
  g.textAlign = "center"; g.textBaseline = "middle";
  g.fillText("TND", 64, 68);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function radialTexture(inner: string): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, inner);
  grd.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

function glowTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, "rgba(255,255,255,1)");
  grd.addColorStop(0.25, "rgba(255,255,255,0.55)");
  grd.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

function backdropTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 512; c.height = 512;
  const g = c.getContext("2d")!;
  const grd = g.createRadialGradient(256, 330, 20, 256, 300, 420);
  grd.addColorStop(0, "#34303f");
  grd.addColorStop(0.5, "#1c1a22");
  grd.addColorStop(1, "#0e0e11");
  g.fillStyle = grd;
  g.fillRect(0, 0, 512, 512);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
