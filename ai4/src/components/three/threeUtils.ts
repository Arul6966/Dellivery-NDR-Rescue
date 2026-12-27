import * as THREE from 'three';

export function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export function isWebGLAvailable(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return false;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return true;
  } catch {
    return false;
  }
}

export function scheduleAfterDraw(
  renderer: THREE.WebGLRenderer,
  cb: () => void,
  setTimer: (id: number) => void,
): void {
  const gl = renderer.getContext() as WebGL2RenderingContext;
  if (typeof gl.fenceSync === 'function') {
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        setTimer(window.setTimeout(poll, 6));
      } else {
        if (sync) gl.deleteSync(sync);
        setTimer(window.setTimeout(cb, 85));
      }
    };
    setTimer(window.setTimeout(poll, 6));
  } else {
    setTimer(window.setTimeout(cb, 95));
  }
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(size / 2, size / 2, size * 0.08, size / 2, size / 2, size * 0.48);
    grad.addColorStop(0, 'rgba(2, 6, 23, 0.72)');
    grad.addColorStop(0.55, 'rgba(6, 182, 212, 0.14)');
    grad.addColorStop(1, 'rgba(2, 6, 23, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createFloorGridTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#080D1A';
    ctx.fillRect(0, 0, size, size);
    ctx.strokeStyle = 'rgba(139, 92, 246, 0.22)';
    ctx.lineWidth = 1;
    for (let i = 0; i <= size; i += 32) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, size);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(size, i);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(6, 182, 212, 0.35)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(14, 14);
  return tex;
}

/**
 * Composite 10-part futuristic autonomous delivery truck pivoted at bottom-center (y = 0).
 */
export function createFuturisticTruck(): { group: THREE.Group; wheels: THREE.Mesh[]; beacon: THREE.Mesh } {
  const group = new THREE.Group();
  const wheels: THREE.Mesh[] = [];

  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.28,
    metalness: 0.55,
  });
  const chassisMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.65,
    metalness: 0.7,
  });
  const accentViolet = new THREE.MeshStandardMaterial({
    color: 0x8b5cf6,
    emissive: 0x6d28d9,
    emissiveIntensity: 0.9,
    roughness: 0.25,
    metalness: 0.3,
  });
  const accentCyan = new THREE.MeshStandardMaterial({
    color: 0x06b6d4,
    emissive: 0x0891b2,
    emissiveIntensity: 1.2,
    roughness: 0.2,
    metalness: 0.2,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x0ea5e9,
    roughness: 0.08,
    metalness: 0.15,
    clearcoat: 1.0,
    transparent: true,
    opacity: 0.78,
  });
  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x111827,
    roughness: 0.88,
    metalness: 0.1,
  });
  const rimMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    roughness: 0.2,
    metalness: 0.92,
  });

  // 1. Lower Chassis Frame
  const chassis = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.22, 3.65), chassisMat);
  chassis.position.set(0, 0.36, 0);
  chassis.castShadow = true;
  group.add(chassis);

  // 2. Main Cargo Container (rear)
  const cargo = new THREE.Mesh(new THREE.BoxGeometry(1.48, 1.32, 2.35), bodyMat);
  cargo.position.set(0, 1.12, -0.58);
  cargo.castShadow = true;
  cargo.receiveShadow = true;
  group.add(cargo);

  // 3. Glowing AI Seam Strips on Cargo Sides
  const sideSeamGeo = new THREE.BoxGeometry(1.52, 0.07, 2.15);
  const sideSeam = new THREE.Mesh(sideSeamGeo, accentViolet);
  sideSeam.position.set(0, 0.96, -0.58);
  group.add(sideSeam);

  // 4. Aerodynamic Front Cab (ExtrudeGeometry with bevel)
  const cabShape = new THREE.Shape();
  cabShape.moveTo(-0.55, 0);
  cabShape.lineTo(0.65, 0);
  cabShape.lineTo(0.7, 0.42);
  cabShape.lineTo(0.28, 1.05);
  cabShape.lineTo(-0.55, 1.05);
  cabShape.closePath();

  const cabGeo = new THREE.ExtrudeGeometry(cabShape, {
    depth: 1.36,
    bevelEnabled: true,
    bevelThickness: 0.06,
    bevelSize: 0.05,
    bevelSegments: 2,
  });
  cabGeo.center();
  const cab = new THREE.Mesh(cabGeo, bodyMat);
  cab.rotation.y = -Math.PI / 2;
  cab.position.set(0, 0.98, 1.16);
  cab.castShadow = true;
  group.add(cab);

  // 5. Wrap-around Tinted Windshield (positioned proud of cab slope)
  const windshield = new THREE.Mesh(
    new THREE.BoxGeometry(1.32, 0.52, 0.16),
    new THREE.MeshPhysicalMaterial({
      color: 0x0b1220,
      emissive: 0x0ea5e9,
      emissiveIntensity: 0.32,
      roughness: 0.08,
      metalness: 0.45,
      clearcoat: 1.0,
    }),
  );
  windshield.position.set(0, 1.24, 1.56);
  windshield.rotation.x = -0.58;
  group.add(windshield);

  // Front dark obsidian grille & cyan LED headlight bar
  const grille = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.36, 0.14), chassisMat);
  grille.position.set(0, 0.66, 1.85);
  group.add(grille);

  const headlightBar = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.08, 0.16), accentCyan);
  headlightBar.position.set(0, 0.78, 1.86);
  group.add(headlightBar);

  // Side aerodynamic mirror pods
  const mirrorGeo = new THREE.BoxGeometry(0.16, 0.14, 0.1);
  const mirrorL = new THREE.Mesh(mirrorGeo, chassisMat);
  mirrorL.position.set(-0.82, 1.14, 1.48);
  const mirrorR = new THREE.Mesh(mirrorGeo, chassisMat);
  mirrorR.position.set(0.82, 1.14, 1.48);
  group.add(mirrorL, mirrorR);

  // 7. Rear Tail Light Bar
  const tailBar = new THREE.Mesh(
    new THREE.BoxGeometry(1.38, 0.09, 0.09),
    new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xdc2626, emissiveIntensity: 1.35, roughness: 0.3 }),
  );
  tailBar.position.set(0, 0.66, -1.78);
  group.add(tailBar);

  // 8. Roof Autonomous LiDAR Sensor Pod
  const roofPod = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.26, 0.18, 16), chassisMat);
  roofPod.position.set(0, 1.62, 0.96);
  group.add(roofPod);

  const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.08, 16), accentCyan);
  beacon.position.set(0, 1.74, 0.96);
  group.add(beacon);

  // Lower side skirts & violet energy rail
  const railGeo = new THREE.BoxGeometry(1.52, 0.06, 1.85);
  const rail = new THREE.Mesh(railGeo, accentCyan);
  rail.position.set(0, 0.42, 0);
  group.add(rail);

  // 9. Side Cargo Cooling Fins
  const finGeo = new THREE.BoxGeometry(1.5, 0.06, 0.55);
  for (let i = 0; i < 3; i++) {
    const fin = new THREE.Mesh(finGeo, chassisMat);
    fin.position.set(0, 1.62, -1.1 + i * 0.65);
    group.add(fin);
  }

  // Keep glassMat reference used cleanly
  void glassMat;

  // 10. Four Composite Wheels (Tire + Metallic Rim)
  const wheelGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.24, 20);
  wheelGeo.rotateZ(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(0.18, 0.18, 0.26, 12);
  rimGeo.rotateZ(Math.PI / 2);

  const wheelPositions: Array<[number, number, number]> = [
    [-0.72, 0.32, 1.06],
    [0.72, 0.32, 1.06],
    [-0.72, 0.32, -1.04],
    [0.72, 0.32, -1.04],
  ];
  wheelPositions.forEach(([x, y, z]) => {
    const tire = new THREE.Mesh(wheelGeo, tireMat);
    tire.position.set(x, y, z);
    tire.castShadow = true;
    const rim = new THREE.Mesh(rimGeo, rimMat);
    tire.add(rim);
    group.add(tire);
    wheels.push(tire);
  });

  // Soft Contact Shadow Disc
  const shadowPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(2.6, 4.9),
    new THREE.MeshBasicMaterial({
      map: createContactShadowTexture(),
      transparent: true,
      depthWrite: false,
      opacity: 0.72,
    }),
  );
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.y = 0.02;
  group.add(shadowPlane);

  return { group, wheels, beacon };
}

export function createHoloBox(size = 0.42, color = 0x06b6d4): THREE.Group {
  const g = new THREE.Group();
  const inner = new THREE.Mesh(
    new THREE.BoxGeometry(size, size, size),
    new THREE.MeshStandardMaterial({
      color,
      emissive: color,
      emissiveIntensity: 0.45,
      transparent: true,
      opacity: 0.28,
      roughness: 0.15,
      metalness: 0.3,
    }),
  );
  const edges = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(size * 1.04, size * 1.04, size * 1.04)),
    new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.85 }),
  );
  g.add(inner, edges);
  return g;
}

export function disposeSceneResources(scene: THREE.Scene, renderer: THREE.WebGLRenderer): void {
  scene.traverse((obj) => {
    if ((obj as THREE.Mesh).geometry) {
      (obj as THREE.Mesh).geometry.dispose();
    }
    const mat = (obj as THREE.Mesh).material;
    if (mat) {
      if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
      else mat.dispose();
    }
  });
  renderer.dispose();
}
