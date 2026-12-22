import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { Radar3DMetric } from '../core/lab3d';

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

interface Radar3DChartProps {
  metrics: Radar3DMetric[];
  theme?: 'dark' | 'light';
}

/**
 * Interactive Three.js 3D Nutritional Radar / Prism.
 * Compares formulated nutrient supply directly against the 100% requirement ring.
 */
export default function Radar3DChart({ metrics, theme = 'dark' }: Radar3DChartProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const container = mountRef.current;
    if (!container || metrics.length < 3) return;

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

    const camera = new THREE.PerspectiveCamera(36, w / h, 0.1, 60);
    camera.position.set(0, 4.9, 6.2);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !sw;
    controls.enablePan = false;
    controls.minDistance = 4.2;
    controls.maxDistance = 15;
    controls.maxPolarAngle = Math.PI * 0.48;
    controls.target.set(0, 0.7, 0);

    scene.add(new THREE.HemisphereLight(isDark ? 0xdbeafe : 0xffffff, isDark ? 0x162228 : 0xc7cac1, isDark ? 1.0 : 1.05));
    const dir = new THREE.DirectionalLight(0xfff4df, isDark ? 1.45 : 1.25);
    dir.position.set(5, 8, 6);
    scene.add(dir);

    const disposables: Array<{ dispose: () => void }> = [];
    const n = metrics.length;
    const baseRadius = 2.0; // corresponds to 100% target requirement

    // Reference rings at 50%, 100% (highlighted emerald), and 150%
    [0.5, 1.0, 1.5].forEach((scale) => {
      const rGeo = new THREE.TorusGeometry(baseRadius * scale, scale === 1.0 ? 0.025 : 0.012, 8, 64);
      rGeo.rotateX(Math.PI / 2);
      const rMat = new THREE.MeshBasicMaterial({
        color: scale === 1.0 ? (isDark ? 0x10b981 : 0x0f6e52) : (isDark ? 0x26353f : 0xc5cac0),
        transparent: true,
        opacity: scale === 1.0 ? 0.9 : 0.7,
      });
      disposables.push(rGeo, rMat);
      const ring = new THREE.Mesh(rGeo, rMat);
      ring.position.y = scale === 1.0 ? 0.02 : 0;
      scene.add(ring);
    });

    // Build radial spokes + pillar nodes + 3D prism fan
    const fanVertices: number[] = [0, 0.9, 0];
    const fanIndices: number[] = [];

    metrics.forEach((m, i) => {
      const ang = (i / n) * Math.PI * 2 - Math.PI / 2;
      const rad = baseRadius * m.ratio;
      const x = Math.cos(ang) * rad;
      const z = Math.sin(ang) * rad;
      const height = 0.3 + m.ratio * 1.15;

      // Spoke line
      const spokePts = [
        new THREE.Vector3(0, 0.01, 0),
        new THREE.Vector3(Math.cos(ang) * baseRadius * 1.5, 0.01, Math.sin(ang) * baseRadius * 1.5),
      ];
      const spokeGeo = new THREE.BufferGeometry().setFromPoints(spokePts);
      const spokeMat = new THREE.LineBasicMaterial({ color: 0xbac1b7 });
      disposables.push(spokeGeo, spokeMat);
      scene.add(new THREE.Line(spokeGeo, spokeMat));

      // Vertical nutrient pillar
      const pColor =
        m.status === 'bad' ? 0xb43c32 : m.status === 'warn' ? 0xb79049 : 0x1d4d3c;
      const pillarGeo = new THREE.CylinderGeometry(0.11, 0.13, height, 16);
      const pillarMat = new THREE.MeshStandardMaterial({ color: pColor, roughness: 0.35, metalness: 0.15 });
      disposables.push(pillarGeo, pillarMat);
      const pillar = new THREE.Mesh(pillarGeo, pillarMat);
      pillar.position.set(x, height / 2, z);
      scene.add(pillar);

      // Top sphere vertex
      const sGeo = new THREE.SphereGeometry(0.14, 14, 14);
      const sMat = new THREE.MeshStandardMaterial({ color: pColor, roughness: 0.25, metalness: 0.25 });
      disposables.push(sGeo, sMat);
      const node = new THREE.Mesh(sGeo, sMat);
      node.position.set(x, height, z);
      scene.add(node);

      fanVertices.push(x, height, z);
      const nextIdx = ((i + 1) % n) + 1;
      fanIndices.push(0, i + 1, nextIdx);
    });

    // Translucent polygon cap connecting all nutrients
    const capGeo = new THREE.BufferGeometry();
    capGeo.setAttribute('position', new THREE.Float32BufferAttribute(fanVertices, 3));
    capGeo.setIndex(fanIndices);
    capGeo.computeVertexNormals();
    const capMat = new THREE.MeshStandardMaterial({
      color: 0x1d4d3c,
      transparent: true,
      opacity: 0.24,
      side: THREE.DoubleSide,
      roughness: 0.5,
      depthWrite: false,
    });
    disposables.push(capGeo, capMat);
    scene.add(new THREE.Mesh(capGeo, capMat));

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
      disposables.forEach((d) => d.dispose());
      renderer.dispose();
      if (renderer.domElement.parentNode === container) container.removeChild(renderer.domElement);
    };
  }, [metrics]);

  return (
    <div
      ref={mountRef}
      data-testid="radar-3d-canvas"
      className="w-full h-full cursor-grab active:cursor-grabbing touch-none"
      aria-label="Radar nutricional 3D interactivo comparando aporte contra requerimiento"
    />
  );
}
