import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  detectSoftwareWebGL,
  disposeSceneResources,
  isWebGLAvailable,
  scheduleAfterDraw,
} from './threeUtils';

interface AiNeuralSceneProps {
  active?: boolean;
  height?: number;
}

export function AiNeuralScene({ active = false, height = 180 }: AiNeuralSceneProps) {
  const mountRef = useRef<HTMLDivElement>(null);
  const activeRef = useRef(active);
  activeRef.current = active;
  const [fallback, setFallback] = useState(false);

  useEffect(() => {
    if (!isWebGLAvailable() || !mountRef.current) {
      setFallback(true);
      return;
    }

    const container = mountRef.current;
    const isSoftwareGl = detectSoftwareWebGL();
    const width = Math.max(container.clientWidth, 240);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x090e1a);

    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 60);
    camera.position.set(0, 0.2, 5.2);

    const renderer = new THREE.WebGLRenderer({ antialias: !isSoftwareGl, powerPreference: 'high-performance' });
    renderer.setSize(width, height);
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const net = new THREE.Group();
    const nodeGeo = new THREE.SphereGeometry(0.11, 14, 14);
    const violetMat = new THREE.MeshBasicMaterial({ color: 0x8b5cf6 });
    const cyanMat = new THREE.MeshBasicMaterial({ color: 0x06b6d4 });
    const nodes: THREE.Vector3[] = [];
    const layers = [-2.0, -0.7, 0.7, 2.0];
    const counts = [3, 5, 5, 3];

    layers.forEach((x, li) => {
      const c = counts[li];
      for (let i = 0; i < c; i++) {
        const y = (i - (c - 1) / 2) * 0.58;
        const z = Math.sin(li * 1.4 + i) * 0.35;
        const mesh = new THREE.Mesh(nodeGeo, (li + i) % 2 === 0 ? violetMat : cyanMat);
        mesh.position.set(x, y, z);
        net.add(mesh);
        nodes.push(mesh.position);
      }
    });

    // Connect adjacent layers
    const linePts: number[] = [];
    let offsetA = 0;
    for (let li = 0; li < layers.length - 1; li++) {
      const countA = counts[li];
      const countB = counts[li + 1];
      const offsetB = offsetA + countA;
      for (let a = 0; a < countA; a++) {
        for (let b = 0; b < countB; b++) {
          linePts.push(
            nodes[offsetA + a].x, nodes[offsetA + a].y, nodes[offsetA + a].z,
            nodes[offsetB + b].x, nodes[offsetB + b].y, nodes[offsetB + b].z,
          );
        }
      }
      offsetA += countA;
    }
    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(linePts, 3));
    net.add(new THREE.LineSegments(lineGeo, new THREE.LineBasicMaterial({ color: 0x475569, transparent: true, opacity: 0.45 })));
    scene.add(net);

    const scanRing = new THREE.Mesh(
      new THREE.TorusGeometry(1.75, 0.02, 8, 48),
      new THREE.MeshBasicMaterial({ color: 0x06b6d4, transparent: true, opacity: 0.65 }),
    );
    scene.add(scanRing);

    let frameId = 0;
    let disposed = false;
    const startMs = performance.now();
    let lastMs = startMs;

    const tick = () => {
      if (disposed) return;
      const nowMs = performance.now();
      const dt = Math.min((nowMs - lastMs) / 1000, 0.05);
      lastMs = nowMs;
      const t = (nowMs - startMs) / 1000;
      const speed = activeRef.current ? 1.8 : 0.4;
      net.rotation.y = Math.sin(t * 0.45) * 0.35;
      net.rotation.x = Math.cos(t * 0.3) * 0.12;
      scanRing.rotation.z += dt * speed;
      scanRing.rotation.x = Math.PI * 0.4 + Math.sin(t * 0.8) * 0.2;
      renderer.render(scene, camera);

      if (isSoftwareGl) scheduleAfterDraw(renderer, tick, (id) => { frameId = id; });
      else frameId = requestAnimationFrame(tick);
    };
    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      disposeSceneResources(scene, renderer);
    };
  }, [height]);

  if (fallback) {
    return (
      <div className="flex items-center justify-center rounded-lg border border-slate-800 bg-[#090E1A] text-xs text-slate-400" style={{ height }}>
        AI Decision Graph
      </div>
    );
  }

  return <div ref={mountRef} className="w-full overflow-hidden rounded-lg border border-slate-800/80 bg-[#090E1A]" style={{ height }} />;
}
