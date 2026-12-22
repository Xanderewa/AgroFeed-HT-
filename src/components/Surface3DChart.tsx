import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { SensitivitySurfaceData } from '../core/lab3d';

function isSoftwareWebGL(): boolean {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const p = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const s = String(gl.getParameter(p));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(s);
  } catch {
    return true;
  }
}

interface Surface3DChartProps {
  data: SensitivitySurfaceData;
  theme?: 'dark' | 'light';
}

/**
 * Interactive Three.js 3D Cost Surface (Price A × Price B -> Diet Cost/ton).
 * Adapts to Obsidian dark or Clinical light studio background, with
 * emerald-to-brass-to-terracotta height coloring and on-demand rendering.
 */
export default function Surface3DChart({ data, theme = 'dark' }: Surface3DChartProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isDark = theme === 'dark';
    const sw = isSoftwareWebGL();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: !sw, alpha: false });
    } catch {
      return;
    }

    const w = Math.max(container.clientWidth, 280);
    const h = Math.max(container.clientHeight, 260);
    renderer.setSize(w, h);
    renderer.setPixelRatio(sw ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(isDark ? '#0B1115' : '#F0F3F1');

    const camera = new THREE.PerspectiveCamera(34, w / h, 0.1, 60);
    camera.position.set(5.8, 7.8, 7.2);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !sw;
    controls.enablePan = false;
    controls.minDistance = 4.5;
    controls.maxDistance = 18;
    controls.maxPolarAngle = Math.PI * 0.46;
    controls.target.set(0, 0.9, 0);

    scene.add(new THREE.HemisphereLight(isDark ? 0xdbeafe : 0xffffff, isDark ? 0x162228 : 0xc9ccc3, isDark ? 0.95 : 1.0));
    const dir = new THREE.DirectionalLight(0xfff5e2, isDark ? 1.5 : 1.35);
    dir.position.set(6, 9, 5);
    scene.add(dir);

    // Subtle reference grid base
    const grid = new THREE.GridHelper(5.4, 5, isDark ? 0x2e434e : 0x9aa69f, isDark ? 0x1b2830 : 0xd4d8cf);
    grid.position.y = 0;
    scene.add(grid);

    // Build heightfield BufferGeometry from costsPYGPerTon matrix
    const nA = data.factors.length;
    const nB = data.factors.length;
    const spanCost = Math.max(data.maxCost - data.minCost, 1000);
    const size = 5.0;
    const maxH = 2.6;

    const geo = new THREE.PlaneGeometry(size, size, nA - 1, nB - 1);
    geo.rotateX(-Math.PI / 2);

    const pos = geo.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);
    const cLow = new THREE.Color('#1d4d3c');
    const cMid = new THREE.Color('#c9a24b');
    const cHigh = new THREE.Color('#b4483a');
    const tmp = new THREE.Color();

    let baseMarkerPos: THREE.Vector3 | null = null;

    for (let i = 0; i < nA; i++) {
      for (let j = 0; j < nB; j++) {
        const idx = i * nB + j;
        const cost = data.costsPYGPerTon[i][j];
        const t = Math.max(0, Math.min(1, (cost - data.minCost) / spanCost));
        const y = 0.25 + t * maxH;
        pos.setY(idx, y);

        if (t < 0.5) tmp.copy(cLow).lerp(cMid, t * 2);
        else tmp.copy(cMid).lerp(cHigh, (t - 0.5) * 2);
        colors[idx * 3] = tmp.r;
        colors[idx * 3 + 1] = tmp.g;
        colors[idx * 3 + 2] = tmp.b;

        if (Math.abs(data.factors[i] - 1.0) < 0.01 && Math.abs(data.factors[j] - 1.0) < 0.01) {
          baseMarkerPos = new THREE.Vector3(pos.getX(idx), y + 0.14, pos.getZ(idx));
        }
      }
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();

    const surfMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.42,
      metalness: 0.06,
      side: THREE.DoubleSide,
    });
    const surfMesh = new THREE.Mesh(geo, surfMat);
    scene.add(surfMesh);

    // Subtle wireframe overlay for crisp readability
    const wireMat = new THREE.MeshBasicMaterial({
      color: 0x11211b,
      wireframe: true,
      transparent: true,
      opacity: 0.2,
    });
    const wire = new THREE.Mesh(geo, wireMat);
    wire.position.y = 0.012;
    scene.add(wire);

    // Translucent topographic skirt curtains around the 4 edges down to grid y=0
    const skirtPositions: number[] = [];
    const pushQuad = (ax: number, ay: number, az: number, bx: number, by: number, bz: number) => {
      skirtPositions.push(ax, ay, az, bx, by, bz, ax, 0, az);
      skirtPositions.push(bx, by, bz, bx, 0, bz, ax, 0, az);
    };
    for (let j = 0; j < nB - 1; j++) {
      // North edge (i = 0)
      const a0 = j;
      const b0 = j + 1;
      pushQuad(pos.getX(a0), pos.getY(a0), pos.getZ(a0), pos.getX(b0), pos.getY(b0), pos.getZ(b0));
      // South edge (i = nA - 1)
      const a1 = (nA - 1) * nB + j;
      const b1 = (nA - 1) * nB + j + 1;
      pushQuad(pos.getX(a1), pos.getY(a1), pos.getZ(a1), pos.getX(b1), pos.getY(b1), pos.getZ(b1));
    }
    for (let i = 0; i < nA - 1; i++) {
      // West edge (j = 0)
      const a0 = i * nB;
      const b0 = (i + 1) * nB;
      pushQuad(pos.getX(a0), pos.getY(a0), pos.getZ(a0), pos.getX(b0), pos.getY(b0), pos.getZ(b0));
      // East edge (j = nB - 1)
      const a1 = i * nB + (nB - 1);
      const b1 = (i + 1) * nB + (nB - 1);
      pushQuad(pos.getX(a1), pos.getY(a1), pos.getZ(a1), pos.getX(b1), pos.getY(b1), pos.getZ(b1));
    }
    const skirtGeo = new THREE.BufferGeometry();
    skirtGeo.setAttribute('position', new THREE.Float32BufferAttribute(skirtPositions, 3));
    const skirtMat = new THREE.MeshBasicMaterial({
      color: 0x1d4d3c,
      transparent: true,
      opacity: 0.11,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    scene.add(new THREE.Mesh(skirtGeo, skirtMat));

    // Current baseline pin
    let pinGeo: THREE.SphereGeometry | null = null;
    let pinMat: THREE.MeshStandardMaterial | null = null;
    if (baseMarkerPos) {
      pinGeo = new THREE.SphereGeometry(0.14, 16, 16);
      pinMat = new THREE.MeshStandardMaterial({ color: 0x11211b, metalness: 0.3, roughness: 0.25 });
      const pin = new THREE.Mesh(pinGeo, pinMat);
      pin.position.copy(baseMarkerPos);
      scene.add(pin);
    }

    let disposed = false;
    let pending = false;
    const render = () => {
      if (disposed || pending) return;
      pending = true;
      requestAnimationFrame(() => {
        pending = false;
        if (disposed) return;
        controls.update();
        renderer.render(scene, camera);
      });
    };

    controls.addEventListener('change', render);
    const ro = new ResizeObserver(() => {
      if (disposed) return;
      const cw = Math.max(container.clientWidth, 1);
      const ch = Math.max(container.clientHeight, 1);
      camera.aspect = cw / ch;
      camera.updateProjectionMatrix();
      renderer.setSize(cw, ch);
      render();
    });
    ro.observe(container);

    controls.update();
    renderer.render(scene, camera);

    return () => {
      disposed = true;
      ro.disconnect();
      controls.dispose();
      geo.dispose();
      skirtGeo.dispose();
      skirtMat.dispose();
      surfMat.dispose();
      wireMat.dispose();
      pinGeo?.dispose();
      pinMat?.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) container.removeChild(renderer.domElement);
    };
  }, [data]);

  return (
    <div
      ref={mountRef}
      data-testid="surface-3d-canvas"
      className="w-full h-full cursor-grab active:cursor-grabbing touch-none"
      aria-label={`Superficie 3D de sensibilidad de costo entre ${data.ingAName} y ${data.ingBName}`}
    />
  );
}
