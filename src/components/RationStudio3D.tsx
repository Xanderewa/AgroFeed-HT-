import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { CATEGORY_COLORS, HERO_STUDIO_URL } from '../data';
import type { FormulaRow } from '../domain/types';

export type StudioViewMode = 'silos' | 'mezcla' | 'despiece' | 'batida';

interface RationStudio3DProps {
  rows: FormulaRow[];
  viewMode: StudioViewMode;
  selectedId: string | null;
  onSelectRow: (id: string | null) => void;
  compact?: boolean;
  resetSignal?: number;
  theme?: 'dark' | 'light';
}

const _vec3 = new THREE.Vector3();
const _targetPos = new THREE.Vector3();
const _targetLook = new THREE.Vector3();

function detectSoftwareGl(): boolean {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

/** Generate crisp procedural stone texture for the travertine plinth */
function createTravertineTextures(): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
  const size = 256;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const ctx = colorCanvas.getContext('2d')!;
  ctx.fillStyle = '#E0DFD8';
  ctx.fillRect(0, 0, size, size);

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bctx = bumpCanvas.getContext('2d')!;
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, size, size);

  let seed = 4219;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < 420; i++) {
    const y = rand() * size;
    const h = 0.8 + rand() * 3.5;
    const shade = Math.floor(205 + rand() * 28);
    ctx.fillStyle = `rgba(${shade}, ${shade - 2}, ${shade - 8}, 0.25)`;
    ctx.fillRect(0, y, size, h);
    const bShade = Math.floor(110 + rand() * 40);
    bctx.fillStyle = `rgba(${bShade},${bShade},${bShade},0.3)`;
    bctx.fillRect(0, y, size, h);
  }
  for (let i = 0; i < 1800; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 0.5 + rand() * 1.4;
    ctx.fillStyle = rand() > 0.5 ? 'rgba(180,176,168,0.18)' : 'rgba(242,240,234,0.22)';
    ctx.fillRect(x, y, r * 2, r);
  }

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(2, 1);

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(2, 1);
  return { map, bumpMap };
}

/** Generate granular feed texture tinted by ingredient category */
function createGrainTexture(hex: string, category: string): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const base = new THREE.Color(hex);

  ctx.fillStyle = hex;
  ctx.fillRect(0, 0, size, size);

  if (category === 'grasa') {
    const grad = ctx.createLinearGradient(0, 0, 0, size);
    grad.addColorStop(0, '#' + base.clone().offsetHSL(0, 0.05, 0.08).getHexString());
    grad.addColorStop(1, '#' + base.clone().offsetHSL(0, 0, -0.06).getHexString());
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  } else {
    let seed = hex.charCodeAt(1) * 97 + category.length * 31;
    const rand = () => {
      seed = (seed * 48271) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    const count = category === 'mineral' || category === 'aa' ? 1400 : category === 'forraj' ? 680 : 900;
    for (let i = 0; i < count; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const lightShift = (rand() - 0.5) * 0.24;
      const c = base.clone().offsetHSL((rand() - 0.5) * 0.03, (rand() - 0.5) * 0.08, lightShift);
      ctx.fillStyle = '#' + c.getHexString();
      if (category === 'forraj') {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(rand() * Math.PI);
        ctx.fillRect(-3.5, -1.2, 7, 2.4);
        ctx.restore();
      } else if (category === 'energetico') {
        ctx.beginPath();
        ctx.ellipse(x, y, 2.6 + rand() * 1.4, 2.0 + rand() * 1.0, rand() * Math.PI, 0, Math.PI * 2);
        ctx.fill();
      } else {
        const s = 1.2 + rand() * 2.0;
        ctx.fillRect(x, y, s, s);
      }
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  return tex;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 6, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(17, 33, 27, 0.34)');
  grad.addColorStop(0.55, 'rgba(17, 33, 27, 0.14)');
  grad.addColorStop(1, 'rgba(17, 33, 27, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  return tex;
}

export default function RationStudio3D({
  rows,
  viewMode,
  selectedId,
  onSelectRow,
  compact = false,
  resetSignal = 0,
  theme = 'dark',
}: RationStudio3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglFailed, setWebglFailed] = useState(false);

  const propsRef = useRef({ rows, viewMode, selectedId, onSelectRow, compact, theme });
  propsRef.current = { rows, viewMode, selectedId, onSelectRow, compact, theme };

  const sceneApiRef = useRef<{
    rebuild: (refitCamera?: boolean) => void;
    resetCamera: () => void;
  } | null>(null);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareGl();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
        alpha: false,
      });
    } catch {
      setWebglFailed(true);
      return;
    }

    const width = Math.max(container.clientWidth, 300);
    const height = Math.max(container.clientHeight, 240);
    renderer.setSize(width, height);
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(renderer.domElement);

    const isDark = (propsRef.current.theme ?? 'dark') === 'dark';
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(isDark ? '#0B1115' : '#ECEEE9');
    const fog = new THREE.Fog(isDark ? '#0B1115' : '#ECEEE9', 30, 75);
    scene.fog = fog;

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    scene.environmentIntensity = isDark ? 0.55 : 0.95;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(34, width / height, 0.1, 80);
    camera.position.set(0, compact ? 3.5 : 3.9, compact ? 10.2 : 10.8);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.enablePan = false;
    controls.minDistance = 4.5;
    controls.maxDistance = 36.0;
    controls.minPolarAngle = Math.PI * 0.16;
    controls.maxPolarAngle = Math.PI * 0.485;
    controls.target.set(0, 1.35, 0);

    // Three-point warm/emerald studio lighting
    const hemi = new THREE.HemisphereLight(
      isDark ? 0xdbe9ef : 0xf6f9fb,
      isDark ? 0x10181d : 0xc7c3b8,
      isDark ? 0.85 : 0.95
    );
    scene.add(hemi);

    const key = new THREE.DirectionalLight(0xfff4df, isDark ? 2.15 : 1.85);
    key.position.set(7, 11, 8);
    if (!isSoftwareGl) {
      key.castShadow = true;
      key.shadow.mapSize.set(1024, 1024);
      key.shadow.camera.near = 2;
      key.shadow.camera.far = 28;
      key.shadow.camera.left = -7;
      key.shadow.camera.right = 7;
      key.shadow.camera.top = 7;
      key.shadow.camera.bottom = -7;
      key.shadow.bias = -0.0005;
      key.shadow.normalBias = 0.02;
    }
    scene.add(key);

    const rim = new THREE.DirectionalLight(isDark ? 0x34d399 : 0xd9e8e3, isDark ? 1.15 : 0.85);
    rim.position.set(-7, 5, -7);
    scene.add(rim);

    // Studio infinite floor + subtle precision ring grid in dark mode
    const floorMat = new THREE.MeshStandardMaterial({
      color: isDark ? 0x0c1318 : 0xe6e8e2,
      roughness: isDark ? 0.65 : 0.92,
      metalness: isDark ? 0.25 : 0.02,
    });
    const floor = new THREE.Mesh(new THREE.CircleGeometry(32, 48), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.01;
    floor.receiveShadow = !isSoftwareGl;
    scene.add(floor);

    // Beveled travertine architectural plinth
    const trav = createTravertineTextures();
    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    trav.map.anisotropy = maxAniso;

    const plinthW = 8.4;
    const plinthD = 2.85;
    const plinthH = 0.34;
    const pShape = new THREE.Shape();
    const r = 0.16;
    const hw = plinthW / 2;
    const hd = plinthD / 2;
    pShape.moveTo(-hw + r, -hd);
    pShape.lineTo(hw - r, -hd);
    pShape.quadraticCurveTo(hw, -hd, hw, -hd + r);
    pShape.lineTo(hw, hd - r);
    pShape.quadraticCurveTo(hw, hd, hw - r, hd);
    pShape.lineTo(-hw + r, hd);
    pShape.quadraticCurveTo(-hw, hd, -hw, hd - r);
    pShape.lineTo(-hw, -hd + r);
    pShape.quadraticCurveTo(-hw, -hd, -hw + r, -hd);

    const plinthGeo = new THREE.ExtrudeGeometry(pShape, {
      depth: plinthH,
      bevelEnabled: true,
      bevelThickness: 0.045,
      bevelSize: 0.045,
      bevelSegments: 3,
    });
    plinthGeo.rotateX(Math.PI / 2);
    const plinthMat = new THREE.MeshStandardMaterial({
      color: isDark ? 0x1a242b : 0xffffff,
      map: trav.map,
      bumpMap: trav.bumpMap,
      bumpScale: 0.016,
      roughness: isDark ? 0.56 : 0.84,
      metalness: isDark ? 0.28 : 0.03,
    });
    const plinth = new THREE.Mesh(plinthGeo, plinthMat);
    plinth.position.y = plinthH + 0.045;
    plinth.receiveShadow = !isSoftwareGl;
    plinth.castShadow = !isSoftwareGl;
    scene.add(plinth);
    const plinthTopY = plinthH + 0.09;

    // Shared PBR studio metals & glass
    const aluminumMat = new THREE.MeshStandardMaterial({
      color: isDark ? 0x9aa8b0 : 0xcbd1cd,
      metalness: 0.9,
      roughness: 0.22,
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: isDark ? 0xd4ad63 : 0xb79049,
      metalness: 0.88,
      roughness: 0.26,
    });
    const brassHighlightMat = new THREE.MeshStandardMaterial({
      color: isDark ? 0x10b981 : 0x1d4d3c,
      metalness: 0.45,
      roughness: 0.3,
    });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0xf6fbf9,
      metalness: 0.04,
      roughness: 0.06,
      transmission: isSoftwareGl ? 0 : 0.82,
      transparent: true,
      opacity: isSoftwareGl ? 0.24 : 0.92,
      ior: 1.48,
      thickness: 0.08,
      depthWrite: false,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
    });
    const contactTex = createContactShadowTexture();
    const contactMat = new THREE.MeshBasicMaterial({
      map: contactTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.85,
    });

    // Dynamic vessels group
    const vesselsGroup = new THREE.Group();
    scene.add(vesselsGroup);
    let hitMeshes: THREE.Mesh[] = [];
    const dynamicDisposables: Array<{ dispose: () => void }> = [];

    // Smooth rendering & pacing
    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let transitionActive = false;
    let lastTime = performance.now();
    let disposed = false;

    const animTargets: Array<{
      obj: THREE.Object3D;
      y: number;
      scaleY?: number;
    }> = [];

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      if (!sync) {
        frameId = window.setTimeout(cb, 40);
        return;
      }
      let polls = 0;
      const poll = () => {
        if (disposed) return;
        polls += 1;
        const status = gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (status === gl.UNSIGNALED && polls < 8) {
          frameId = window.setTimeout(poll, 8);
        } else {
          gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 32);
        }
      };
      frameId = window.setTimeout(poll, 8);
    }

    function stepTransitions(dt: number): boolean {
      let moving = false;
      for (const t of animTargets) {
        const nextY = THREE.MathUtils.damp(t.obj.position.y, t.y, 8, dt);
        if (Math.abs(nextY - t.y) > 0.002) moving = true;
        t.obj.position.y = Math.abs(nextY - t.y) <= 0.002 ? t.y : nextY;
        if (t.scaleY != null) {
          const ns = THREE.MathUtils.damp(t.obj.scale.y, t.scaleY, 8, dt);
          if (Math.abs(ns - t.scaleY) > 0.002) moving = true;
          t.obj.scale.y = Math.abs(ns - t.scaleY) <= 0.002 ? t.scaleY : ns;
        }
      }
      if (transitionActive) {
        camera.position.lerp(_targetPos, 1 - Math.exp(-7 * dt));
        controls.target.lerp(_targetLook, 1 - Math.exp(-7 * dt));
        if (camera.position.distanceTo(_targetPos) < 0.02 && controls.target.distanceTo(_targetLook) < 0.02) {
          camera.position.copy(_targetPos);
          controls.target.copy(_targetLook);
          transitionActive = false;
        } else {
          moving = true;
        }
      }
      return moving;
    }

    function requestRender() {
      if (disposed) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(() => {
        if (disposed) return;
        renderDirty = false;
        const now = performance.now();
        const dt = Math.min((now - lastTime) / 1000, 0.08);
        lastTime = now;
        const moving = stepTransitions(dt);
        controls.update();
        renderer.render(scene, camera);
        const done = () => {
          renderBusy = false;
          if (renderDirty || moving) requestRender();
        };
        if (isSoftwareGl && !moving) afterDraw(done);
        else done();
      });
    }

    function clearVessels() {
      while (vesselsGroup.children.length > 0) {
        vesselsGroup.remove(vesselsGroup.children[0]);
      }
      while (dynamicDisposables.length > 0) {
        dynamicDisposables.pop()?.dispose();
      }
      hitMeshes = [];
      animTargets.length = 0;
    }

    function buildCompositeVessel(params: {
      x: number;
      z: number;
      radius: number;
      height: number;
      fillFraction: number;
      row: FormulaRow;
      isSelected: boolean;
    }) {
      const { x, z, radius, height, fillFraction, row, isSelected } = params;
      const group = new THREE.Group();
      group.position.set(x, plinthTopY, z);

      // Soft contact shadow grounded flush on plinth
      const shadowGeo = new THREE.CircleGeometry(radius * 1.55, 24);
      dynamicDisposables.push(shadowGeo);
      const shadow = new THREE.Mesh(shadowGeo, contactMat);
      shadow.rotation.x = -Math.PI / 2;
      shadow.position.y = 0.012;
      group.add(shadow);

      // Brushed aluminum base flange
      const baseH = 0.16;
      const baseGeo = new THREE.CylinderGeometry(radius * 1.12, radius * 1.18, baseH, 28);
      dynamicDisposables.push(baseGeo);
      const base = new THREE.Mesh(baseGeo, isSelected ? brassHighlightMat : aluminumMat);
      base.position.y = baseH / 2;
      base.castShadow = !isSoftwareGl;
      base.receiveShadow = !isSoftwareGl;
      group.add(base);

      // Flange trim ring
      const trimGeo = new THREE.TorusGeometry(radius * 1.15, 0.022, 10, 32);
      trimGeo.rotateX(Math.PI / 2);
      dynamicDisposables.push(trimGeo);
      const trimLow = new THREE.Mesh(trimGeo, isSelected ? brassMat : aluminumMat);
      trimLow.position.y = baseH + 0.02;
      group.add(trimLow);

      // Inner granular ingredient fill
      const innerMaxH = height - baseH * 2 - 0.06;
      const clampedFill = Math.max(0.06, Math.min(0.96, fillFraction));
      const fillH = innerMaxH * clampedFill;
      const hex = CATEGORY_COLORS[row.category] ?? '#A3A8A4';
      const tex = createGrainTexture(hex, row.category);
      tex.anisotropy = maxAniso;
      dynamicDisposables.push(tex);

      const fillMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: tex,
        roughness: row.category === 'grasa' ? 0.25 : 0.86,
        metalness: row.category === 'mineral' ? 0.12 : 0.02,
      });
      dynamicDisposables.push(fillMat);

      const fillGeo = new THREE.CylinderGeometry(radius * 0.86, radius * 0.86, fillH, 28);
      dynamicDisposables.push(fillGeo);
      const fillMesh = new THREE.Mesh(fillGeo, fillMat);
      fillMesh.position.y = baseH + 0.03 + fillH / 2;
      fillMesh.castShadow = !isSoftwareGl;
      fillMesh.receiveShadow = !isSoftwareGl;
      group.add(fillMesh);

      // Subtle brass measurement collar at fill top level
      const ringGeo = new THREE.TorusGeometry(radius * 1.03, 0.015, 8, 28);
      ringGeo.rotateX(Math.PI / 2);
      dynamicDisposables.push(ringGeo);
      const levelRing = new THREE.Mesh(ringGeo, brassMat);
      levelRing.position.y = baseH + 0.03 + fillH;
      group.add(levelRing);

      // Glass outer cylinder
      const glassGeo = new THREE.CylinderGeometry(radius, radius, innerMaxH + 0.08, 28, 1, true);
      dynamicDisposables.push(glassGeo);
      const glass = new THREE.Mesh(glassGeo, glassMat);
      glass.position.y = baseH + (innerMaxH + 0.08) / 2;
      glass.renderOrder = 3;
      group.add(glass);

      // 4 brass/steel clamping rods
      const rodGeo = new THREE.CylinderGeometry(0.018, 0.018, height - 0.12, 8);
      dynamicDisposables.push(rodGeo);
      for (let i = 0; i < 4; i++) {
        const ang = (i * Math.PI) / 2 + Math.PI / 4;
        const rod = new THREE.Mesh(rodGeo, isSelected ? brassMat : aluminumMat);
        rod.position.set(Math.cos(ang) * radius * 1.09, height / 2, Math.sin(ang) * radius * 1.09);
        group.add(rod);
      }

      // Top machined aluminum cap
      const capGeo = new THREE.CylinderGeometry(radius * 1.12, radius * 1.12, baseH, 28);
      dynamicDisposables.push(capGeo);
      const cap = new THREE.Mesh(capGeo, isSelected ? brassHighlightMat : aluminumMat);
      cap.position.y = height - baseH / 2;
      cap.castShadow = !isSoftwareGl;
      group.add(cap);

      // Top finial knob
      const knobGeo = new THREE.CylinderGeometry(radius * 0.42, radius * 0.48, 0.075, 20);
      dynamicDisposables.push(knobGeo);
      const knob = new THREE.Mesh(knobGeo, brassMat);
      knob.position.y = height + 0.037;
      group.add(knob);

      // Invisible hit proxy for reliable picking
      const proxyGeo = new THREE.CylinderGeometry(radius * 1.22, radius * 1.22, height + 0.15, 12);
      const proxyMat = new THREE.MeshBasicMaterial({ visible: false });
      dynamicDisposables.push(proxyGeo, proxyMat);
      const proxy = new THREE.Mesh(proxyGeo, proxyMat);
      proxy.position.y = height / 2;
      proxy.userData.rowId = row.id;
      hitMeshes.push(proxy);
      group.add(proxy);

      // Subtle selected elevation lift
      animTargets.push({ obj: group, y: plinthTopY + (isSelected ? 0.18 : 0) });
      vesselsGroup.add(group);
    }

    function buildStackedColumn(topRows: FormulaRow[], exploded: boolean, selId: string | null) {
      const radius = 1.02;
      const colGroup = new THREE.Group();
      colGroup.position.set(0, plinthTopY, 0);

      // Ground shadow
      const shGeo = new THREE.CircleGeometry(radius * 1.75, 32);
      dynamicDisposables.push(shGeo);
      const sh = new THREE.Mesh(shGeo, contactMat);
      sh.rotation.x = -Math.PI / 2;
      sh.position.y = 0.012;
      colGroup.add(sh);

      // Central base pedestal
      const baseGeo = new THREE.CylinderGeometry(radius * 1.22, radius * 1.28, 0.22, 36);
      dynamicDisposables.push(baseGeo);
      const base = new THREE.Mesh(baseGeo, aluminumMat);
      base.position.y = 0.11;
      base.castShadow = !isSoftwareGl;
      base.receiveShadow = !isSoftwareGl;
      colGroup.add(base);

      // Sleek central brass axis rod for exploded mode
      const totalPct = topRows.reduce((s, r) => s + r.pct, 0) || 100;
      const stackH = 2.65;
      const gap = exploded ? 0.26 : 0.0;
      const rodH = exploded ? stackH + gap * (topRows.length - 1) + 0.7 : stackH + 0.48;
      const rodGeo = new THREE.CylinderGeometry(0.032, 0.032, rodH, 12);
      dynamicDisposables.push(rodGeo);
      const axisRod = new THREE.Mesh(rodGeo, brassMat);
      axisRod.position.y = 0.22 + rodH / 2;
      colGroup.add(axisRod);

      // Outer glass shell only in 'mezcla' mode
      if (!exploded) {
        const glassGeo = new THREE.CylinderGeometry(radius * 1.06, radius * 1.06, stackH + 0.12, 36, 1, true);
        dynamicDisposables.push(glassGeo);
        const glass = new THREE.Mesh(glassGeo, glassMat);
        glass.position.y = 0.22 + (stackH + 0.12) / 2;
        glass.renderOrder = 3;
        colGroup.add(glass);

        const capGeo = new THREE.CylinderGeometry(radius * 1.18, radius * 1.18, 0.18, 36);
        dynamicDisposables.push(capGeo);
        const cap = new THREE.Mesh(capGeo, aluminumMat);
        cap.position.y = 0.22 + stackH + 0.21;
        cap.castShadow = !isSoftwareGl;
        colGroup.add(cap);
      }

      let curY = 0.24;
      topRows.forEach((row) => {
        const frac = Math.max(row.pct / totalPct, 0.035);
        const segH = Math.max(0.14, frac * stackH);
        const hex = CATEGORY_COLORS[row.category] ?? '#A3A8A4';
        const tex = createGrainTexture(hex, row.category);
        tex.anisotropy = maxAniso;
        dynamicDisposables.push(tex);
        const isSel = selId === row.id;

        const segMat = new THREE.MeshStandardMaterial({
          color: 0xffffff,
          map: tex,
          roughness: row.category === 'grasa' ? 0.26 : 0.84,
          metalness: row.category === 'mineral' ? 0.14 : 0.03,
          emissive: isSel ? new THREE.Color('#1d4d3c') : new THREE.Color(0x000000),
          emissiveIntensity: isSel ? 0.25 : 0,
        });
        dynamicDisposables.push(segMat);

        const segGeo = new THREE.CylinderGeometry(radius * (isSel ? 1.06 : 0.96), radius * (isSel ? 1.06 : 0.96), segH, 32);
        dynamicDisposables.push(segGeo);
        const seg = new THREE.Mesh(segGeo, segMat);
        seg.position.y = curY + segH / 2;
        seg.castShadow = !isSoftwareGl;
        seg.receiveShadow = !isSoftwareGl;
        seg.userData.rowId = row.id;
        hitMeshes.push(seg);
        colGroup.add(seg);

        // Separator brass ring
        const rGeo = new THREE.TorusGeometry(radius * 0.98, 0.014, 8, 36);
        rGeo.rotateX(Math.PI / 2);
        dynamicDisposables.push(rGeo);
        const ring = new THREE.Mesh(rGeo, brassMat);
        ring.position.y = curY + segH;
        colGroup.add(ring);

        curY += segH + gap;
      });

      vesselsGroup.add(colGroup);
    }

    function buildBatchHoppers(topRows: FormulaRow[], selId: string | null) {
      // Proportional industrial weigh-hoppers sized to real kg per 1,000 kg MN batch
      const batchRows = topRows.map((r) => ({
        row: r,
        kg: Math.max(0.5, r.pctMN * 10),
      }));
      const count = batchRows.length;
      const maxKg = Math.max(...batchRows.map((b) => b.kg), 1);
      const span = Math.min(6.7, Math.max(1.4, (count - 1) * 1.18));

      batchRows.forEach(({ row, kg }, idx) => {
        const t = count === 1 ? 0 : idx / (count - 1) - 0.5;
        const x = t * span;
        const z = (idx % 2 === 0 ? 0.24 : -0.22);
        const norm = Math.pow(kg / maxKg, 0.42);
        const topR = 0.28 + norm * 0.28;
        const midR = topR * 0.72;
        const coneH = 0.42 + norm * 0.34;
        const binH = 0.45 + norm * 1.15;
        const legH = 0.34;
        const isSel = selId === row.id;

        const group = new THREE.Group();
        group.position.set(x, plinthTopY, z);

        // Contact shadow
        const shGeo = new THREE.CircleGeometry(topR * 1.45, 24);
        dynamicDisposables.push(shGeo);
        const sh = new THREE.Mesh(shGeo, contactMat);
        sh.rotation.x = -Math.PI / 2;
        sh.position.y = 0.012;
        group.add(sh);

        // Steel ring base & 4 support legs
        const footGeo = new THREE.CylinderGeometry(midR * 0.96, midR * 1.06, 0.08, 24);
        dynamicDisposables.push(footGeo);
        const foot = new THREE.Mesh(footGeo, isSel ? brassHighlightMat : aluminumMat);
        foot.position.y = 0.04;
        foot.castShadow = !isSoftwareGl;
        foot.receiveShadow = !isSoftwareGl;
        group.add(foot);

        const legGeo = new THREE.CylinderGeometry(0.022, 0.022, legH + coneH * 0.52, 8);
        dynamicDisposables.push(legGeo);
        for (let i = 0; i < 4; i++) {
          const ang = (i * Math.PI) / 2 + Math.PI / 4;
          const leg = new THREE.Mesh(legGeo, isSel ? brassMat : aluminumMat);
          leg.position.set(
            Math.cos(ang) * midR * 0.92,
            0.08 + (legH + coneH * 0.52) / 2,
            Math.sin(ang) * midR * 0.92
          );
          leg.castShadow = !isSoftwareGl;
          group.add(leg);
        }

        // Bottom discharge spout valve
        const spoutGeo = new THREE.CylinderGeometry(0.085, 0.068, 0.19, 18);
        dynamicDisposables.push(spoutGeo);
        const spout = new THREE.Mesh(spoutGeo, brassMat);
        spout.position.y = 0.21;
        group.add(spout);

        // Lower discharge cone (hopper funnel)
        const coneGeo = new THREE.CylinderGeometry(topR * 0.92, 0.09, coneH, 28);
        dynamicDisposables.push(coneGeo);
        const cone = new THREE.Mesh(coneGeo, isSel ? brassHighlightMat : aluminumMat);
        cone.position.y = legH + coneH / 2;
        cone.castShadow = !isSoftwareGl;
        cone.receiveShadow = !isSoftwareGl;
        group.add(cone);

        // Granular feed body inside upper hopper bin
        const hex = CATEGORY_COLORS[row.category] ?? '#A3A8A4';
        const tex = createGrainTexture(hex, row.category);
        tex.anisotropy = maxAniso;
        dynamicDisposables.push(tex);
        const fillMat = new THREE.MeshStandardMaterial({
          color: 0xffffff,
          map: tex,
          roughness: row.category === 'grasa' ? 0.26 : 0.86,
          metalness: row.category === 'mineral' ? 0.14 : 0.02,
          emissive: isSel ? new THREE.Color('#1d4d3c') : new THREE.Color(0x000000),
          emissiveIntensity: isSel ? 0.2 : 0,
        });
        dynamicDisposables.push(fillMat);

        const binBaseY = legH + coneH;
        const binGeo = new THREE.CylinderGeometry(topR, topR * 0.92, binH, 28);
        dynamicDisposables.push(binGeo);
        const bin = new THREE.Mesh(binGeo, fillMat);
        bin.position.y = binBaseY + binH / 2;
        bin.castShadow = !isSoftwareGl;
        bin.receiveShadow = !isSoftwareGl;
        group.add(bin);

        // Crowned ingredient mound at top of open hopper
        const moundGeo = new THREE.ConeGeometry(topR * 0.96, 0.18 + norm * 0.16, 28);
        dynamicDisposables.push(moundGeo);
        const mound = new THREE.Mesh(moundGeo, fillMat);
        mound.position.y = binBaseY + binH + (0.18 + norm * 0.16) / 2 - 0.02;
        mound.castShadow = !isSoftwareGl;
        group.add(mound);

        // Brass reinforcing collar rings at waist & rim
        const waistGeo = new THREE.TorusGeometry(topR * 0.95, 0.018, 10, 32);
        waistGeo.rotateX(Math.PI / 2);
        dynamicDisposables.push(waistGeo);
        const waist = new THREE.Mesh(waistGeo, brassMat);
        waist.position.y = binBaseY;
        group.add(waist);

        const rimGeo = new THREE.TorusGeometry(topR * 1.02, 0.022, 10, 32);
        rimGeo.rotateX(Math.PI / 2);
        dynamicDisposables.push(rimGeo);
        const rim = new THREE.Mesh(rimGeo, isSel ? brassMat : aluminumMat);
        rim.position.y = binBaseY + binH;
        group.add(rim);

        // Invisible hit proxy for reliable click/tap selection
        const totalH = binBaseY + binH + 0.34;
        const proxyGeo = new THREE.CylinderGeometry(topR * 1.18, topR * 1.05, totalH, 12);
        const proxyMat = new THREE.MeshBasicMaterial({ visible: false });
        dynamicDisposables.push(proxyGeo, proxyMat);
        const proxy = new THREE.Mesh(proxyGeo, proxyMat);
        proxy.position.y = totalH / 2;
        proxy.userData.rowId = row.id;
        hitMeshes.push(proxy);
        group.add(proxy);

        animTargets.push({ obj: group, y: plinthTopY + (isSelectedOffset(isSel)) });
        vesselsGroup.add(group);
      });
    }

    function isSelectedOffset(isSel: boolean): number {
      return isSel ? 0.16 : 0;
    }

    function computeCameraGoal(mode: StudioViewMode, aspect: number, isCompact: boolean) {
      const vFov = (camera.fov * Math.PI) / 180;
      const tanHalfV = Math.tan(vFov / 2);
      const tanHalfH = tanHalfV * Math.max(aspect, 0.35);

      if (mode === 'despiece') {
        const yMid = 2.7;
        const halfH = 3.05;
        const distV = halfH / tanHalfV;
        const distH = 2.4 / tanHalfH;
        const dist = Math.max(distV, distH) * (isCompact ? 1.12 : 1.18);
        return {
          pos: new THREE.Vector3(0, yMid + 0.9, Math.min(dist, 30)),
          look: new THREE.Vector3(0, yMid - (aspect < 1 ? 0.3 : 0.05), 0),
        };
      }
      if (mode === 'mezcla') {
        const halfH = 2.15;
        const dist = Math.max(halfH / tanHalfV, 2.2 / tanHalfH) * (isCompact ? 1.24 : 1.18);
        return {
          pos: new THREE.Vector3(0, isCompact ? 2.8 : 3.0, Math.min(dist, 24)),
          look: new THREE.Vector3(0, isCompact ? 1.75 : 1.65, 0),
        };
      }
      if (mode === 'batida') {
        const halfW = 4.9;
        const distH = halfW / tanHalfH;
        const distV = 2.85 / tanHalfV;
        const dist = Math.max(isCompact ? 10.2 : 12.2, distH, distV);
        return {
          pos: new THREE.Vector3(
            aspect < 1 ? 0 : 1.1,
            (isCompact ? 3.8 : 4.2) + (aspect < 1 ? Math.min(2.0, (dist - 10.6) * 0.22) : 0),
            Math.min(dist, 34)
          ),
          look: new THREE.Vector3(0, aspect < 1 ? 0.75 : 1.5, 0),
        };
      }
      // Silos arc — ensure full 8.4m travertine plinth + 7 vessels fit horizontally on portrait phones
      const halfW = 4.75;
      const distH = halfW / tanHalfH;
      const distV = 2.35 / tanHalfV;
      const dist = Math.max(isCompact ? 10.2 : 10.8, distH, distV);
      return {
        pos: new THREE.Vector3(
          0,
          (isCompact ? 3.2 : 3.85) + (aspect < 1 ? Math.min(2.2, (dist - 10.8) * 0.25) : 0),
          Math.min(dist, 34)
        ),
        look: new THREE.Vector3(0, aspect < 1 ? 0.75 : 1.35, 0),
      };
    }

    function applyCameraGoal(immediate = false) {
      const goal = computeCameraGoal(propsRef.current.viewMode, camera.aspect, propsRef.current.compact);
      _targetPos.copy(goal.pos);
      _targetLook.copy(goal.look);
      const dist = goal.pos.distanceTo(goal.look);
      fog.near = Math.max(24, dist + 14);
      fog.far = Math.max(58, dist + 44);
      if (immediate) {
        camera.position.copy(goal.pos);
        controls.target.copy(goal.look);
        controls.update();
        transitionActive = false;
      } else {
        transitionActive = true;
      }
    }

    function rebuild(refitCamera = false) {
      clearVessels();
      const { rows: curRows, viewMode: mode, selectedId: sel } = propsRef.current;
      const topRows = curRows.slice(0, 7);
      if (topRows.length === 0) return;

      if (mode === 'silos') {
        const count = topRows.length;
        const maxPct = Math.max(...topRows.map((r) => r.pct), 1);
        const span = Math.min(6.4, (count - 1) * 1.15);
        topRows.forEach((row, idx) => {
          const t = count === 1 ? 0 : idx / (count - 1) - 0.5;
          const x = t * span;
          const z = -Math.abs(t) * 0.45 + 0.12;
          const normalized = Math.pow(Math.max(row.pct, 0.3) / maxPct, 0.52);
          buildCompositeVessel({
            x,
            z,
            radius: count >= 6 ? 0.44 : 0.52,
            height: 2.55,
            fillFraction: normalized * 0.9,
            row,
            isSelected: sel === row.id,
          });
        });
      } else if (mode === 'batida') {
        buildBatchHoppers(topRows, sel);
      } else {
        buildStackedColumn(topRows, mode === 'despiece', sel);
      }
      if (refitCamera) {
        applyCameraGoal(true);
        controls.update();
        renderer.render(scene, camera);
      }
      requestRender();
    }

    function resetCamera() {
      applyCameraGoal(false);
      requestRender();
    }

    sceneApiRef.current = { rebuild, resetCamera };

    // Raycasting on click/tap (ignore orbit drags)
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downX = 0;
    let downY = 0;

    const onPointerDown = (e: PointerEvent) => {
      downX = e.clientX;
      downY = e.clientY;
    };
    const onPointerUp = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 6) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(hitMeshes, false);
      if (hits.length > 0) {
        const id = hits[0].object.userData.rowId as string;
        propsRef.current.onSelectRow(propsRef.current.selectedId === id ? null : id);
      } else {
        propsRef.current.onSelectRow(null);
      }
    };

    const onControlsStart = () => {
      transitionActive = false;
    };
    const onControlsChange = () => {
      requestRender();
    };
    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglFailed(true);
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    controls.addEventListener('start', onControlsStart);
    controls.addEventListener('change', onControlsChange);

    const resizeObs = new ResizeObserver(() => {
      if (disposed) return;
      const w = Math.max(container.clientWidth, 1);
      const h = Math.max(container.clientHeight, 1);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      applyCameraGoal(true);
      requestRender();
    });
    resizeObs.observe(container);

    // Expose safe camera framing test vector sanity
    _vec3.set(0, 0, 0);
    if (!isSoftwareGl) renderer.compile(scene, camera);
    rebuild(true);

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObs.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      controls.dispose();
      clearVessels();
      trav.map.dispose();
      trav.bumpMap.dispose();
      floorMat.dispose();
      floor.geometry.dispose();
      plinthMat.dispose();
      plinthGeo.dispose();
      aluminumMat.dispose();
      brassMat.dispose();
      brassHighlightMat.dispose();
      glassMat.dispose();
      contactTex.dispose();
      contactMat.dispose();
      envTex.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      sceneApiRef.current = null;
    };
  }, [compact, theme]);

  useEffect(() => {
    sceneApiRef.current?.rebuild(false);
  }, [rows, selectedId]);

  useEffect(() => {
    sceneApiRef.current?.rebuild(true);
  }, [viewMode]);

  useEffect(() => {
    if (resetSignal > 0) sceneApiRef.current?.resetCamera();
  }, [resetSignal]);

  if (webglFailed) {
    return (
      <div className="relative w-full h-full bg-[var(--color-studio-bg)] overflow-hidden">
        <img
          src={HERO_STUDIO_URL}
          alt="AgroFeed Studio"
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover"
        />
      </div>
    );
  }

  return (
    <div
      ref={mountRef}
      data-testid="ration-3d-canvas"
      className="w-full h-full cursor-grab active:cursor-grabbing select-none touch-none"
      aria-label="Visualización 3D interactiva de la ración balanceada"
    />
  );
}
