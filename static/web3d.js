import * as THREE from '/static/vendor/three.module.min.js';

let renderer = null;
let scene = null;
let camera = null;
let animId = null;
let currentConfig = null;
let startTime = 0;
let isPlaying = true;
let isRecording = false;
let dynamicGroup = null;
let spotLight = null;
let rimLight = null;
let floorMesh = null;

const PRESETS = {
  nocturne: {
    label: 'Nocturne Glass & Neon',
    bg: '#060810',
    primary: '#1e293b',
    accent: '#38bdf8',
    floor: '#0b0f19',
    metal: 0.2,
    rough: 0.08,
    clearcoat: 1.0,
    style: 'bottle',
  },
  drop: {
    label: 'Product Drop & Shadows',
    bg: '#d6cfc7',
    primary: '#c84b31',
    accent: '#f59e0b',
    floor: '#bfb6aa',
    metal: 0.1,
    rough: 0.22,
    clearcoat: 0.7,
    style: 'drop',
  },
  kinetic: {
    label: 'Kinetic 3D Monolith',
    bg: '#0c0d14',
    primary: '#f59e0b',
    accent: '#fb7185',
    floor: '#111522',
    metal: 0.85,
    rough: 0.18,
    clearcoat: 0.4,
    style: 'rings',
  },
  chrome: {
    label: 'Precision Watch Gears',
    bg: '#090b10',
    primary: '#cbd5e1',
    accent: '#f59e0b',
    floor: '#0f131d',
    metal: 0.95,
    rough: 0.12,
    clearcoat: 0.8,
    style: 'gears',
  },
};

function makeTextPlate(text, accentColor, isLightBg) {
  const cvs = document.createElement('canvas');
  cvs.width = 1024;
  cvs.height = 256;
  const ctx = cvs.getContext('2d');
  ctx.clearRect(0, 0, cvs.width, cvs.height);
  ctx.font = '800 84px Inter, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = isLightBg ? '#111827' : '#f8fafc';
  ctx.shadowColor = accentColor;
  ctx.shadowBlur = 24;
  ctx.fillText((text || 'MOTION STUDIO').slice(0, 26), 512, 128);
  const tex = new THREE.CanvasTexture(cvs);
  tex.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.DoubleSide });
}

function buildScene(cfg) {
  currentConfig = cfg;
  const canvas = document.getElementById('w3d-canvas');
  if (!canvas) return;
  if (!renderer) {
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.15;
    } catch (err) {
      const status = document.getElementById('w3d-status');
      if (status) {
        status.className = 'status-box failed mt-8';
        status.textContent = `ไม่สามารถเปิด WebGL 3D บนเบราว์เซอร์นี้ได้: ${err?.message || err}`;
      }
      return;
    }
  }

  const [w, h] = (cfg.res || '1280x720').split('x').map(Number);
  const scale = Math.min(1, 1280 / Math.max(w, h));
  const rw = Math.round((w * scale) / 2) * 2;
  const rh = Math.round((h * scale) / 2) * 2;
  canvas.style.aspectRatio = `${rw} / ${rh}`;
  renderer.setSize(rw, rh, false);

  scene = new THREE.Scene();
  scene.background = new THREE.Color(cfg.bg);
  scene.fog = new THREE.Fog(cfg.bg, 4.5, 16);

  camera = new THREE.PerspectiveCamera(42, rw / rh, 0.05, 50);
  camera.position.set(0.4, 1.15, 3.3);
  camera.lookAt(0, 0.4, 0);

  const hemi = new THREE.HemisphereLight('#ffffff', cfg.bg, 0.65);
  scene.add(hemi);

  spotLight = new THREE.SpotLight('#fff6e8', 26, 20, Math.PI / 4, 0.45, 1.5);
  spotLight.position.set(2.4, 4.2, 2.8);
  spotLight.castShadow = true;
  spotLight.shadow.mapSize.set(1024, 1024);
  spotLight.shadow.bias = -0.0005;
  scene.add(spotLight);

  rimLight = new THREE.PointLight(cfg.accent, 14, 12, 1.5);
  rimLight.position.set(-2.2, 1.8, -1.6);
  scene.add(rimLight);

  const floorGeo = new THREE.PlaneGeometry(24, 24);
  const floorMat = new THREE.MeshStandardMaterial({
    color: cfg.floor,
    roughness: cfg.style === 'bottle' ? 0.14 : 0.72,
    metalness: cfg.style === 'bottle' ? 0.45 : 0.05,
  });
  floorMesh = new THREE.Mesh(floorGeo, floorMat);
  floorMesh.rotation.x = -Math.PI / 2;
  floorMesh.receiveShadow = true;
  scene.add(floorMesh);

  dynamicGroup = new THREE.Group();
  scene.add(dynamicGroup);

  const heroMat = new THREE.MeshPhysicalMaterial({
    color: cfg.primary,
    metalness: cfg.metal,
    roughness: cfg.rough,
    clearcoat: cfg.clearcoat,
    clearcoatRoughness: 0.06,
    transmission: cfg.style === 'bottle' ? 0.45 : 0,
    thickness: 0.6,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: cfg.accent,
    emissive: cfg.accent,
    emissiveIntensity: 0.8,
    roughness: 0.2,
    metalness: 0.5,
  });

  if (cfg.style === 'bottle') {
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.95, 0.36), heroMat);
    body.position.y = 0.48;
    body.castShadow = true;
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.16, 32), accentMat);
    collar.position.y = 1.03;
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.24, 32), heroMat);
    cap.position.y = 1.24;
    cap.castShadow = true;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.1, 0.015, 16, 80), accentMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.02;
    dynamicGroup.add(body, collar, cap, ring);
  } else if (cfg.style === 'rings') {
    for (let i = 0; i < 4; i++) {
      const r = new THREE.Mesh(
        new THREE.TorusGeometry(0.45 + i * 0.18, 0.035, 24, 80),
        i % 2 === 0 ? heroMat : accentMat
      );
      r.position.y = 0.85;
      r.castShadow = true;
      r.userData.idx = i;
      dynamicGroup.add(r);
    }
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.28, 1), heroMat);
    core.position.y = 0.85;
    core.castShadow = true;
    dynamicGroup.add(core);
  } else if (cfg.style === 'gears') {
    for (let i = 0; i < 5; i++) {
      const g = new THREE.Mesh(
        new THREE.CylinderGeometry(0.32 - i * 0.03, 0.32 - i * 0.03, 0.09, 14),
        i === 2 ? accentMat : heroMat
      );
      g.position.set((i - 2) * 0.48, 0.55 + (i % 2) * 0.18, 0);
      g.rotation.x = Math.PI / 2;
      g.castShadow = true;
      g.userData.idx = i;
      dynamicGroup.add(g);
    }
  } else {
    // drop style
    const sphere = new THREE.Mesh(new THREE.SphereGeometry(0.34, 48, 48), heroMat);
    sphere.position.y = 0.34;
    sphere.castShadow = true;
    sphere.userData.isDrop = true;
    dynamicGroup.add(sphere);
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2;
      const small = new THREE.Mesh(new THREE.SphereGeometry(0.09, 24, 24), i % 3 === 0 ? accentMat : heroMat);
      small.position.set(Math.cos(ang) * 0.9, 0.09, Math.sin(ang) * 0.9);
      small.castShadow = true;
      small.userData.orbit = ang;
      dynamicGroup.add(small);
    }
  }

  // 3D title card floating in space
  const isLightBg = new THREE.Color(cfg.bg).getHSL({ h: 0, s: 0, l: 0 }).l > 0.45;
  const titlePlane = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.65), makeTextPlate(cfg.title, cfg.accent, isLightBg));
  titlePlane.position.set(0, 1.72, -0.5);
  titlePlane.userData.isTitle = true;
  dynamicGroup.add(titlePlane);

  startTime = performance.now();
}

function bounceHeight(t, h0 = 1.4, e = 0.45) {
  if (t < 0) return h0;
  const g = 9.81;
  let t0 = Math.sqrt((2 * h0) / g);
  if (t <= t0) return Math.max(0, h0 - 0.5 * g * t * t);
  let rem = t - t0;
  let v = g * t0 * e;
  for (let b = 0; b < 6; b++) {
    const dur = (2 * v) / g;
    if (dur < 0.02) return 0;
    if (rem <= dur) return Math.max(0, v * rem - 0.5 * g * rem * rem);
    rem -= dur;
    v *= e;
  }
  return 0;
}

function stepFrame(elapsedSec) {
  if (!scene || !camera || !dynamicGroup || !currentConfig) return;
  const dur = currentConfig.duration || 8;
  const t = (elapsedSec % dur);
  const p = t / dur;

  // Camera smooth orbit + push-in across shots
  const shotAngle = p < 0.35 ? -0.4 + p * 1.2 : p < 0.7 ? 0.1 + (p - 0.35) * 1.4 : 0.6 - (p - 0.7) * 0.6;
  const dist = p < 0.35 ? 3.5 - p * 1.8 : p < 0.7 ? 2.4 : 2.9;
  camera.position.set(Math.sin(shotAngle) * dist, 0.95 + Math.sin(p * Math.PI) * 0.35, Math.cos(shotAngle) * dist);
  camera.lookAt(0, 0.65, 0);

  // Animate hero objects
  dynamicGroup.children.forEach((ch) => {
    if (ch.userData.isDrop) {
      ch.position.y = 0.34 + bounceHeight(t, 1.4, 0.46);
      ch.rotation.y = t * 1.2;
    } else if (ch.userData.orbit !== undefined) {
      const ang = ch.userData.orbit + t * 0.6;
      ch.position.x = Math.cos(ang) * (0.85 + 0.15 * Math.sin(t * 2));
      ch.position.z = Math.sin(ang) * (0.85 + 0.15 * Math.sin(t * 2));
    } else if (ch.userData.idx !== undefined && currentConfig.style === 'rings') {
      const k = ch.userData.idx;
      ch.rotation.x = t * (0.6 + k * 0.25);
      ch.rotation.y = t * (0.4 - k * 0.2);
    } else if (ch.userData.idx !== undefined && currentConfig.style === 'gears') {
      const k = ch.userData.idx;
      ch.rotation.y = (k % 2 === 0 ? 1 : -1) * t * 1.4;
      ch.position.y = 0.55 + (k % 2) * 0.18 + Math.max(0, 1 - t * 1.8) * (k + 1) * 0.25;
    } else if (ch.userData.isTitle) {
      const fadeIn = Math.min(1, Math.max(0, (t - dur * 0.55) / 0.6));
      ch.material.opacity = fadeIn;
      ch.position.y = 1.68 + (1 - fadeIn) * 0.18;
    }
  });

  if (currentConfig.style === 'bottle') {
    dynamicGroup.rotation.y = t * 0.35;
  }

  rimLight.intensity = 12 + Math.sin(t * 4) * 3;
  renderer.render(scene, camera);
}

function loop() {
  animId = requestAnimationFrame(loop);
  if (isPlaying) {
    stepFrame((performance.now() - startTime) / 1000);
  }
}

function synthAudioStream(durationSec) {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  const ctx = new AudioCtx();
  const dest = ctx.createMediaStreamDestination();
  const master = ctx.createGain();
  master.gain.value = 0.28;
  master.connect(dest);

  const now = ctx.currentTime;
  const notes = [146.83, 220.0, 293.66, 329.63, 440.0]; // D3 A3 D4 E4 A4
  const step = 0.5;
  for (let t = 0; t < durationSec; t += step) {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = t % 2 === 0 ? 'triangle' : 'sine';
    osc.frequency.value = notes[Math.floor(t / step) % notes.length];
    g.gain.setValueAtTime(0.001, now + t);
    g.gain.exponentialRampToValueAtTime(0.35, now + t + 0.04);
    g.gain.exponentialRampToValueAtTime(0.001, now + t + 0.45);
    osc.connect(g);
    g.connect(master);
    osc.start(now + t);
    osc.stop(now + t + 0.48);
  }
  return { ctx, stream: dest.stream };
}

export function initWeb3DStudio() {
  const applyPreset = (key) => {
    const p = PRESETS[key] || PRESETS.nocturne;
    document.getElementById('w3d-bg').value = p.bg;
    document.getElementById('w3d-primary').value = p.primary;
    document.getElementById('w3d-accent').value = p.accent;
    document.getElementById('w3d-floor').value = p.floor;
    rebuildFromUI();
  };

  const rebuildFromUI = () => {
    const key = document.getElementById('w3d-preset').value;
    const p = PRESETS[key] || PRESETS.nocturne;
    const cfg = {
      ...p,
      title: document.getElementById('w3d-title').value || 'MOTION STUDIO',
      bg: document.getElementById('w3d-bg').value,
      primary: document.getElementById('w3d-primary').value,
      accent: document.getElementById('w3d-accent').value,
      floor: document.getElementById('w3d-floor').value,
      res: document.getElementById('w3d-res').value,
      duration: Number(document.getElementById('w3d-dur').value) || 8,
    };
    buildScene(cfg);
  };

  if (!initWeb3DStudio._bound) {
    initWeb3DStudio._bound = true;
    document.getElementById('w3d-preset')?.addEventListener('change', (e) => applyPreset(e.target.value));
    document.getElementById('w3d-apply')?.addEventListener('click', rebuildFromUI);
    document.getElementById('w3d-toggle')?.addEventListener('click', (e) => {
      isPlaying = !isPlaying;
      e.target.textContent = isPlaying ? '⏸ พัก' : '▶ เล่นต่อ';
    });

    document.getElementById('w3d-export')?.addEventListener('click', async () => {
      if (isRecording) return;
      isRecording = true;
      const status = document.getElementById('w3d-status');
      const dlWrap = document.getElementById('w3d-download-wrap');
      dlWrap.innerHTML = '';
      rebuildFromUI();
      const dur = currentConfig.duration || 8;
      status.className = 'status-box running mt-8';
      status.textContent = `กำลังบันทึกวิดีโอ 30fps (${dur} วินาที)...`;

      try {
        const canvas = document.getElementById('w3d-canvas');
        const vStream = canvas.captureStream(30);
        let audio = null;
        try {
          audio = synthAudioStream(dur);
        } catch (_) {}
        const combined = new MediaStream([
          ...vStream.getVideoTracks(),
          ...(audio ? audio.stream.getAudioTracks() : []),
        ]);

        const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus')
          ? 'video/webm;codecs=vp9,opus'
          : MediaRecorder.isTypeSupported('video/webm;codecs=vp8')
          ? 'video/webm;codecs=vp8'
          : 'video/webm';
        const rec = new MediaRecorder(combined, { mimeType: mime, videoBitsPerSecond: 6_000_000 });
        const chunks = [];
        rec.ondataavailable = (ev) => {
          if (ev.data.size > 0) chunks.push(ev.data);
        };
        rec.onstop = () => {
          if (audio) audio.ctx.close().catch(() => {});
          const blob = new Blob(chunks, { type: mime });
          const url = URL.createObjectURL(blob);
          const mb = (blob.size / 1e6).toFixed(2);
          status.className = 'status-box ok mt-8';
          status.textContent = `✓ บันทึกวิดีโอเสร็จแล้ว (${mb} MB)`;
          dlWrap.innerHTML = `
            <video controls src="${url}" style="width:100%;max-height:260px;border-radius:8px;margin-top:8px;background:#000"></video>
            <a class="btn btn-primary btn-full mt-8" href="${url}" download="motion-studio-${currentConfig.style}.webm" style="display:block;text-align:center;text-decoration:none">⬇ ดาวน์โหลดวิดีโอ (.webm)</a>
          `;
          isRecording = false;
        };

        startTime = performance.now();
        isPlaying = true;
        rec.start(250);
        setTimeout(() => {
          if (rec.state === 'recording') rec.stop();
        }, dur * 1000 + 150);
      } catch (err) {
        status.className = 'status-box failed mt-8';
        status.textContent = `✗ บันทึกไม่สำเร็จ: ${err?.message || err}`;
        isRecording = false;
      }
    });
  }

  if (document.getElementById('w3d-canvas')) {
    applyPreset(document.getElementById('w3d-preset')?.value || 'nocturne');
    if (!animId) loop();
  }
}

window.initWeb3DStudio = initWeb3DStudio;
