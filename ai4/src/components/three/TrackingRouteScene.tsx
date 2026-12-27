import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  createFloorGridTexture,
  createFuturisticTruck,
  detectSoftwareWebGL,
  disposeSceneResources,
  isWebGLAvailable,
  scheduleAfterDraw,
} from './threeUtils';

interface TrackingRouteSceneProps {
  progress: number; // 0..1
  cityLabel: string;
  statusLabel: string;
}

export function TrackingRouteScene({ progress, cityLabel, statusLabel }: TrackingRouteSceneProps) {
  const mountRef = useRef<HTMLDivElement>(null);
  const progressRef = useRef(progress);
  progressRef.current = progress;
  const [fallback, setFallback] = useState(false);

  useEffect(() => {
    if (!isWebGLAvailable() || !mountRef.current) {
      setFallback(true);
      return;
    }

    const container = mountRef.current;
    const isSoftwareGl = detectSoftwareWebGL();
    const width = Math.max(container.clientWidth, 320);
    const height = Math.max(container.clientHeight, 280);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x080b14);
    scene.fog = new THREE.FogExp2(0x080b14, 0.036);

    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 100);
    camera.position.set(0, 6.2, 10.5);
    camera.lookAt(0, 0.5, 0);

    const renderer = new THREE.WebGLRenderer({ antialias: !isSoftwareGl, powerPreference: 'high-performance' });
    renderer.setSize(width, height);
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmrem.dispose();

    scene.add(new THREE.HemisphereLight(0x93c5fd, 0x0f172a, 0.9));
    const key = new THREE.DirectionalLight(0xfef3c7, 2.0);
    key.position.set(5, 10, 6);
    scene.add(key);

    const gridTex = createFloorGridTexture();
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(36, 26),
      new THREE.MeshStandardMaterial({ map: gridTex, color: 0xffffff, roughness: 0.78, metalness: 0.2 }),
    );
    floor.rotation.x = -Math.PI / 2;
    scene.add(floor);

    const routeCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-7.2, 0.06, 2.2),
      new THREE.Vector3(-3.0, 0.06, -1.5),
      new THREE.Vector3(2.2, 0.06, 1.4),
      new THREE.Vector3(7.0, 0.06, -1.8),
    ]);

    const roadTube = new THREE.Mesh(
      new THREE.TubeGeometry(routeCurve, 48, 0.36, 8, false),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.85, metalness: 0.2 }),
    );
    roadTube.scale.y = 0.14;
    scene.add(roadTube);

    const glowingTrack = new THREE.Mesh(
      new THREE.TubeGeometry(routeCurve, 48, 0.045, 6, false),
      new THREE.MeshBasicMaterial({ color: 0x06b6d4 }),
    );
    glowingTrack.position.y = 0.08;
    scene.add(glowingTrack);

    // Hub origin & destination beacons
    const makeBeacon = (pos: THREE.Vector3, color: number) => {
      const g = new THREE.Group();
      const base = new THREE.Mesh(
        new THREE.CylinderGeometry(0.45, 0.55, 0.16, 16),
        new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.4, metalness: 0.7 }),
      );
      base.position.y = 0.08;
      const pin = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.32),
        new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.9, roughness: 0.2 }),
      );
      pin.position.y = 0.92;
      g.add(base, pin);
      g.position.copy(pos);
      scene.add(g);
      return pin;
    };

    const startPin = makeBeacon(new THREE.Vector3(-7.2, 0, 2.2), 0x8b5cf6);
    const endPin = makeBeacon(new THREE.Vector3(7.0, 0, -1.8), 0x22c55e);

    const { group: truck, wheels } = createFuturisticTruck();
    truck.scale.setScalar(0.62);
    scene.add(truck);

    const _pos = new THREE.Vector3();
    const _tan = new THREE.Vector3();
    let displayProgress = 0.15;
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

      const target = Math.max(0.05, Math.min(0.95, progressRef.current));
      displayProgress = THREE.MathUtils.lerp(displayProgress, target, 1 - Math.exp(-3.0 * (isSoftwareGl ? 0.12 : dt)));
      const wobble = Math.sin(t * 0.45) * 0.015;
      const u = Math.max(0.02, Math.min(0.98, displayProgress + wobble));

      routeCurve.getPointAt(u, _pos);
      routeCurve.getTangentAt(u, _tan);
      truck.position.set(_pos.x, 0, _pos.z);
      truck.rotation.y = Math.atan2(_tan.x, _tan.z);
      wheels.forEach((w) => {
        w.rotation.x += dt * 3.2;
      });

      startPin.rotation.y = t * 1.1;
      endPin.rotation.y = -t * 1.4;
      endPin.position.y = 0.92 + Math.sin(t * 2.2) * 0.1;

      renderer.render(scene, camera);
      if (isSoftwareGl) scheduleAfterDraw(renderer, tick, (id) => { frameId = id; });
      else frameId = requestAnimationFrame(tick);
    };

    tick();

    const ro = new ResizeObserver(() => {
      if (!mountRef.current || disposed) return;
      const w = Math.max(mountRef.current.clientWidth, 320);
      const h = Math.max(mountRef.current.clientHeight, 280);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    ro.observe(container);

    return () => {
      disposed = true;
      ro.disconnect();
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      envTex.dispose();
      gridTex.dispose();
      disposeSceneResources(scene, renderer);
    };
  }, []);

  if (fallback) {
    return (
      <div className="flex h-[320px] items-center justify-center rounded-xl border border-slate-800 bg-[#0B1020] text-sm text-slate-400">
        Route tracking active for {cityLabel} · {statusLabel}
      </div>
    );
  }

  return (
    <div className="relative h-[340px] w-full overflow-hidden rounded-xl border border-slate-800/80 bg-[#080B14]">
      <div ref={mountRef} data-testid="tracking-3d-canvas" className="h-full w-full" aria-label={`3D shipment route to ${cityLabel}`} />
      <div className="pointer-events-none absolute top-4 left-4 right-4 flex items-center justify-between text-xs">
        <span className="rounded-md bg-[#080B14]/85 border border-slate-800 px-2.5 py-1 text-slate-200">
          Origin Fulfillment Hub → {cityLabel}
        </span>
        <span className="rounded-md bg-[#080B14]/85 border border-slate-800 px-2.5 py-1 text-cyan-300 tabular-nums">
          {Math.round(progress * 100)}% route · {statusLabel}
        </span>
      </div>
    </div>
  );
}
