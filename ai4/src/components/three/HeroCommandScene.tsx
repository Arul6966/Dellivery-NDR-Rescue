import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  createFloorGridTexture,
  createFuturisticTruck,
  createHoloBox,
  detectSoftwareWebGL,
  disposeSceneResources,
  isWebGLAvailable,
  scheduleAfterDraw,
} from './threeUtils';

interface HeroCommandSceneProps {
  rescuedCount?: number;
  className?: string;
}

export function HeroCommandScene({ rescuedCount = 0, className = '' }: HeroCommandSceneProps) {
  const mountRef = useRef<HTMLDivElement>(null);
  const [fallback, setFallback] = useState(false);
  const [viewMode, setViewMode] = useState<'overview' | 'truck' | 'globe'>('overview');
  const viewModeRef = useRef(viewMode);
  viewModeRef.current = viewMode;

  useEffect(() => {
    if (!isWebGLAvailable() || !mountRef.current) {
      setFallback(true);
      return;
    }

    const container = mountRef.current;
    const isSoftwareGl = detectSoftwareWebGL();
    const width = Math.max(container.clientWidth, 320);
    const height = Math.max(container.clientHeight, 260);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x080b14);
    scene.fog = new THREE.FogExp2(0x080b14, 0.042);

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 120);
    camera.position.set(5.4, 3.1, 6.2);
    camera.lookAt(0, 1.0, 0);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.setSize(width, height);
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setFallback(true);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost, false);

    // Studio Environment Reflection
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmrem.dispose();

    // Balanced warm/cool lighting rig
    const hemi = new THREE.HemisphereLight(0x93c5fd, 0x0f172a, 0.85);
    scene.add(hemi);

    const key = new THREE.DirectionalLight(0xfef3c7, 2.0);
    key.position.set(6, 9, 5);
    if (!isSoftwareGl) {
      key.castShadow = true;
      key.shadow.mapSize.set(1024, 1024);
      key.shadow.camera.near = 1;
      key.shadow.camera.far = 25;
      key.shadow.camera.left = -7;
      key.shadow.camera.right = 7;
      key.shadow.camera.top = 7;
      key.shadow.camera.bottom = -7;
      key.shadow.bias = -0.0005;
    }
    scene.add(key);

    const rim = new THREE.DirectionalLight(0x8b5cf6, 1.4);
    rim.position.set(-6, 4, -5);
    scene.add(rim);

    // Floor Grid Plane
    const gridTex = createFloorGridTexture();
    gridTex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(42, 42),
      new THREE.MeshStandardMaterial({
        map: gridTex,
        color: 0xffffff,
        roughness: 0.72,
        metalness: 0.28,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    // Composite 10-part futuristic delivery truck (front 3/4 view toward viewer & globe)
    const { group: truck, wheels, beacon } = createFuturisticTruck();
    truck.position.set(-1.15, 0, 0.4);
    truck.rotation.y = 0.72;
    scene.add(truck);

    // Rotating 3D Logistics Globe (background right focal balance)
    const globeGroup = new THREE.Group();
    globeGroup.position.set(2.85, 2.15, -2.2);
    const globeWire = new THREE.Mesh(
      new THREE.IcosahedronGeometry(1.55, 2),
      new THREE.MeshBasicMaterial({ color: 0x06b6d4, wireframe: true, transparent: true, opacity: 0.28 }),
    );
    const globeCore = new THREE.Mesh(
      new THREE.SphereGeometry(1.42, 24, 18),
      new THREE.MeshStandardMaterial({
        color: 0x0f172a,
        emissive: 0x1e1b4b,
        emissiveIntensity: 0.55,
        roughness: 0.35,
        metalness: 0.65,
        transparent: true,
        opacity: 0.85,
      }),
    );
    globeGroup.add(globeCore, globeWire);

    // Glowing Hub Markers on Globe
    const hubMat = new THREE.MeshBasicMaterial({ color: 0x22c55e });
    const hubCoords = [
      [0.65, 0.45, 1.32],
      [-0.45, 0.8, 1.26],
      [1.05, -0.35, 1.05],
      [0.15, -0.5, 1.45],
      [-0.85, 0.15, 1.27],
    ];
    const hubs: THREE.Mesh[] = [];
    hubCoords.forEach(([x, y, z]) => {
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 10), hubMat);
      m.position.set(x, y, z);
      globeGroup.add(m);
      hubs.push(m);
    });

    // Orbital AI Route Arcs
    const ringGeo = new THREE.TorusGeometry(1.92, 0.014, 8, 64);
    const ring1 = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0x8b5cf6, transparent: true, opacity: 0.65 }));
    ring1.rotation.x = 1.15;
    ring1.rotation.y = 0.35;
    const ring2 = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0x06b6d4, transparent: true, opacity: 0.45 }));
    ring2.rotation.x = 0.72;
    ring2.rotation.y = -0.8;
    globeGroup.add(ring1, ring2);
    scene.add(globeGroup);

    // Glowing Route Curve connecting Truck to Globe Hub
    const routeCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.35, 1.45, 0.35),
      new THREE.Vector3(0.85, 2.55, -0.45),
      new THREE.Vector3(2.2, 2.35, -1.6),
    ]);
    const routeTube = new THREE.Mesh(
      new THREE.TubeGeometry(routeCurve, 32, 0.022, 8, false),
      new THREE.MeshBasicMaterial({ color: 0x06b6d4, transparent: true, opacity: 0.72 }),
    );
    scene.add(routeTube);

    const pulseDot = new THREE.Mesh(
      new THREE.SphereGeometry(0.09, 12, 12),
      new THREE.MeshBasicMaterial({ color: 0x22c55e }),
    );
    scene.add(pulseDot);

    // Floating Holographic Delivery Boxes (clearly separated from truck hull)
    const holoBoxes: Array<{ mesh: THREE.Group; baseY: number; phase: number; speed: number }> = [];
    const boxPlacements: Array<[number, number, number, number]> = [
      [-3.35, 1.45, -1.0, 0x06b6d4],
      [-2.15, 2.65, -1.7, 0x8b5cf6],
      [0.95, 2.25, 1.0, 0x22c55e],
      [2.15, 0.85, 1.55, 0x8b5cf6],
    ];
    boxPlacements.forEach(([x, y, z, col], idx) => {
      const b = createHoloBox(0.36 + (idx % 2) * 0.08, col);
      b.position.set(x, y, z);
      scene.add(b);
      holoBoxes.push({ mesh: b, baseY: y, phase: idx * 1.4, speed: 0.7 + idx * 0.15 });
    });

    // Subtle Floating Particles
    const particleCount = 120;
    const positions = new Float32Array(particleCount * 3);
    for (let i = 0; i < particleCount; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 18;
      positions[i * 3 + 1] = Math.random() * 6.5 + 0.3;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 14 - 1.5;
    }
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const particles = new THREE.Points(
      pGeo,
      new THREE.PointsMaterial({ color: 0x94a3b8, size: 0.06, transparent: true, opacity: 0.55 }),
    );
    scene.add(particles);

    const _camTarget = new THREE.Vector3();
    const _lookTarget = new THREE.Vector3();
    const _pulsePos = new THREE.Vector3();
    let frameId = 0;
    let disposed = false;
    const startMs = performance.now();
    let lastMs = startMs;

    const animate = () => {
      if (disposed) return;
      const nowMs = performance.now();
      const dt = Math.min((nowMs - lastMs) / 1000, 0.05);
      lastMs = nowMs;
      const t = (nowMs - startMs) / 1000;

      wheels.forEach((w) => {
        w.rotation.x += dt * 1.8;
      });
      beacon.rotation.y += dt * 3;
      globeWire.rotation.y += dt * 0.2;
      globeCore.rotation.y += dt * 0.12;
      ring1.rotation.z += dt * 0.28;
      ring2.rotation.z -= dt * 0.22;

      holoBoxes.forEach((hb) => {
        hb.mesh.position.y = hb.baseY + Math.sin(t * hb.speed + hb.phase) * 0.18;
        hb.mesh.rotation.y += dt * 0.45;
        hb.mesh.rotation.x = Math.sin(t * 0.5 + hb.phase) * 0.16;
      });

      const u = (t * 0.32) % 1;
      routeCurve.getPointAt(u, _pulsePos);
      pulseDot.position.copy(_pulsePos);
      particles.rotation.y = t * 0.015;

      // Smooth exponential camera preset transitions
      const mode = viewModeRef.current;
      if (mode === 'truck') {
        _camTarget.set(1.65, 1.9, 4.15);
        _lookTarget.set(-1.1, 0.95, 0.45);
      } else if (mode === 'globe') {
        _camTarget.set(1.8, 2.75, 2.4);
        _lookTarget.set(2.75, 2.1, -2.2);
      } else {
        _camTarget.set(3.9 + Math.sin(t * 0.18) * 0.4, 2.8, 6.2);
        _lookTarget.set(0.35, 1.05, -0.45);
      }
      const dampAlpha = 1 - Math.exp(-3.2 * (isSoftwareGl ? 0.14 : dt));
      camera.position.lerp(_camTarget, dampAlpha);
      camera.lookAt(_lookTarget);

      renderer.render(scene, camera);

      if (isSoftwareGl) {
        scheduleAfterDraw(renderer, animate, (id) => { frameId = id; });
      } else {
        frameId = requestAnimationFrame(animate);
      }
    };

    animate();

    const ro = new ResizeObserver(() => {
      if (!mountRef.current || disposed) return;
      const w = Math.max(mountRef.current.clientWidth, 320);
      const h = Math.max(mountRef.current.clientHeight, 260);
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
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      envTex.dispose();
      gridTex.dispose();
      disposeSceneResources(scene, renderer);
    };
  }, []);

  if (fallback) {
    return (
      <div className={`relative flex items-center justify-center rounded-xl border border-slate-800 bg-[#0B1020] ${className}`}>
        <div className="text-center px-6">
          <svg className="mx-auto mb-3 h-14 w-14 text-[#06B6D4]" viewBox="0 0 64 64" fill="none" aria-hidden="true">
            <rect x="6" y="18" width="32" height="24" rx="3" stroke="currentColor" strokeWidth="2.5" />
            <path d="M38 26h12l8 10v6H38V26z" stroke="#8B5CF6" strokeWidth="2.5" strokeLinejoin="round" />
            <circle cx="18" cy="44" r="5" stroke="currentColor" strokeWidth="2.5" />
            <circle cx="48" cy="44" r="5" stroke="currentColor" strokeWidth="2.5" />
          </svg>
          <p className="text-sm font-medium text-slate-200">3D Command Preview</p>
          <p className="mt-1 text-xs text-slate-400">WebGL unavailable in this browser; live recovery metrics remain active.</p>
        </div>
      </div>
    );
  }

  return (
    <div className={`relative overflow-hidden rounded-xl border border-slate-800/80 bg-[#080B14] ${className}`}>
      <div
        ref={mountRef}
        data-testid="hero-3d-canvas"
        aria-label="Interactive 3D delivery recovery truck and logistics network"
        className="h-full w-full"
      />
      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between p-4">
        <div className="bg-[#080B14]/75 px-3 py-1.5 rounded-lg border border-slate-800/80">
          <p className="text-xs font-medium text-slate-300 tabular-nums">
            Active Fleet Network · {rescuedCount} rescued shipments
          </p>
        </div>
      </div>
      <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-1 bg-[#101827]/90 border border-slate-700/70 rounded-lg p-1">
        {(['overview', 'truck', 'globe'] as const).map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => setViewMode(m)}
            className={`px-3 py-1 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              viewMode === m
                ? 'bg-[#8B5CF6] text-white'
                : 'text-slate-300 hover:text-white hover:bg-slate-800'
            }`}
          >
            {m === 'overview' ? 'Overview' : m === 'truck' ? 'Focus Truck' : 'India Network'}
          </button>
        ))}
      </div>
    </div>
  );
}
