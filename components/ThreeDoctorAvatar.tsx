'use client';

import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { FACE_RIGS, FaceRig } from '@/lib/doctor-face-rig';
import { BlinkMesh, MouthRig } from '@/lib/doctor-face-mesh';
import { MouthPose, REST_POSE } from '@/lib/lip-sync';

interface ThreeDoctorAvatarProps {
  /** 'desktop' uses the 16:9 clinic portrait; 'phone' uses the 9:16 vertical portrait */
  variant?: 'desktop' | 'phone';
  /** Returns the mouth shape for the sound being heard right now; polled every animation frame */
  getMouthPose?: () => MouthPose;
  /** True while listening attentively */
  isListening?: boolean;
  /** External phone/tablet tilt in normalized -1..1 range (only used on phones/tablets) */
  gyroTilt?: { x: number; y: number };
  /** Extra CSS classes for the container */
  className?: string;
}

/**
 * All geometry is authored in portrait pixels (origin top-left). This shared vertex stage moves the
 * head and chest as one piece, so the mouth and eyelid meshes stay glued to the base portrait.
 */
const VERTEX_SHADER = `
  uniform vec2 uImageSize;
  uniform vec2 uFace;
  uniform float uUnit;
  uniform vec4 uCover;      // scale.xy, offset.xy : portrait px -> clip space
  uniform vec3 uHead;       // shift.xy (px), roll (radians)
  uniform vec2 uTurn;       // parallax shift of the near parts of the face (px)
  uniform float uBreath;
  uniform float uBrow;

  attribute vec2 uvClosed;
  attribute vec2 uvOpen;
  attribute float aShade;

  varying vec2 vUvClosed;
  varying vec2 vUvOpen;
  varying float vShade;

  vec2 toUv(vec2 px) {
    return vec2(px.x / uImageSize.x, 1.0 - px.y / uImageSize.y);
  }

  void main() {
    vUvClosed = toUv(uvClosed);
    vUvOpen = toUv(uvOpen);
    vShade = aShade;

    vec2 q = (position.xy - uFace) / uUnit;

    float r = length(vec2(q.x / 135.0, q.y / 190.0));
    float head = 1.0 - smoothstep(0.95, 1.8, r);
    float depth = 1.0 - smoothstep(0.0, 1.05, r);

    // Roll about the base of the neck, plus a slight turn where nearer features travel further
    vec2 arm = q - vec2(0.0, 170.0);
    vec2 d = head * (uHead.xy + uHead.z * vec2(-arm.y, arm.x)) + depth * uTurn;

    // Eyebrows, above the glasses rim
    float brow = exp(-pow((q.y + 32.0) / 13.0, 2.0)) * (1.0 - smoothstep(60.0, 100.0, abs(q.x)));
    d.y -= brow * uBrow;

    // Shoulders and chest rise with the breath
    float chest = smoothstep(130.0, 280.0, q.y) * (1.0 - smoothstep(430.0, 640.0, q.y)) *
      (1.0 - smoothstep(260.0, 440.0, abs(q.x)));
    d.y -= chest * uBreath * 2.2;

    vec2 px = position.xy + d * uUnit;
    gl_Position = vec4(px * uCover.xy + uCover.zw, 0.0, 1.0);
  }
`;

// The portraits are sampled and written as-is (sRGB in, sRGB out) so they match the original photos
const FRAGMENT_SHADER = `
  uniform sampler2D uTexClosed;
  uniform sampler2D uTexOpen;
  uniform float uOpenBlend;

  varying vec2 vUvClosed;
  varying vec2 vUvOpen;
  varying float vShade;

  void main() {
    vec3 color;
    #if defined(LAYER_SKIN)
      // Both photos are warped onto the same lip contours, so this blend never ghosts
      color = mix(
        texture2D(uTexClosed, vUvClosed).rgb,
        texture2D(uTexOpen, vUvOpen).rgb,
        uOpenBlend * vShade
      );
    #elif defined(LAYER_MOUTH)
      color = texture2D(uTexOpen, vUvOpen).rgb * vShade;
    #else
      color = texture2D(uTexClosed, vUvClosed).rgb;
    #endif
    gl_FragColor = vec4(color, 1.0);
  }
`;

/** Silently probe WebGL support without letting Three.js emit console errors when GPU/WebGL is disabled */
function canCreateWebGLContext(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const testCanvas = document.createElement('canvas');
    const gl = testCanvas.getContext('webgl2');
    if (!gl) return false;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return true;
  } catch {
    return false;
  }
}

/** Cover-fit the portrait, keeping the face in frame and never exposing an edge */
function coverFit(rig: FaceRig, width: number, height: number) {
  const [iw, ih] = rig.imageSize;
  // A little overscan hides the borders while the body moves; tiny previews crop in on the face
  const zoom = width < 200 ? rig.thumbnailZoom : 1.03;
  const scale = Math.max(width / iw, height / ih) * zoom;
  const place = (view: number, image: number, focus: number, anchor: number) =>
    Math.min(0, Math.max(view - image * scale, view * anchor - focus * scale));
  const anchorY = width < 200 ? 0.45 : rig.faceAnchorY;
  return {
    scale,
    x: place(width, iw, rig.face[0], 0.5),
    y: place(height, ih, rig.face[1], anchorY),
  };
}

/** Moves a value toward a target at a frame-rate independent speed */
const ease = (from: number, to: number, speed: number, dt: number) =>
  from + (to - from) * (1 - Math.exp(-speed * dt));

/** Slow organic drift in -1..1 */
const drift = (t: number, seed: number) =>
  0.55 * Math.sin(t * 0.43 + seed) +
  0.3 * Math.sin(t * 0.97 + seed * 2.3) +
  0.15 * Math.sin(t * 1.71 + seed * 4.1);

function createFaceAnimator() {
  let time = Math.random() * 20;
  let open = 0;
  let round = 0;
  let fast = 0;
  let slow = 0;
  let talking = 0;
  let nod = 0;
  let brow = 0;
  let tiltX = 0;
  let tiltY = 0;
  let nextBlink = 1.5 + Math.random() * 2;
  let blinkAge = -1;

  return (dt: number, pose: MouthPose, listening: boolean, gyro: { x: number; y: number }) => {
    time += dt;

    // Poses arrive already smoothed and time-aligned; this only takes the edge off frame jitter
    open = ease(open, pose.open, 45, dt);
    round = ease(round, pose.round, 28, dt);

    // Stressed syllables (fast loudness above the running average) drive nods and brows
    fast = ease(fast, pose.energy, 14, dt);
    slow = ease(slow, pose.energy, 1.6, dt);
    const stress = Math.max(0, fast - slow);
    talking = ease(talking, pose.energy > 0.05 ? 1 : 0, pose.energy > 0.05 ? 5 : 1.5, dt);
    nod = ease(nod, stress * 7, 9, dt);
    brow = ease(brow, stress * 3.2 + talking * 0.4, 6, dt);

    tiltX = ease(tiltX, gyro.x, 4.5, dt);
    tiltY = ease(tiltY, gyro.y, 4.5, dt);

    // Blink every few seconds, more often while talking: ~70 ms down, ~130 ms back up
    nextBlink -= dt * (1 + talking * 0.4);
    if (nextBlink <= 0 && blinkAge < 0) {
      blinkAge = 0;
      nextBlink = Math.random() < 0.12 ? 0.3 : 2.4 + Math.random() * 3.2;
    }
    let blink = 0;
    if (blinkAge >= 0) {
      blinkAge += dt;
      blink = blinkAge < 0.07 ? blinkAge / 0.07 : 1 - (blinkAge - 0.07) / 0.13;
      if (blink <= 0 && blinkAge > 0.07) {
        blink = 0;
        blinkAge = -1;
      }
      blink = blink * blink * (3 - 2 * blink);
    }

    const sway = 1 + talking * 1.3;
    const attentiveNod = listening && talking < 0.1 ? Math.max(0, Math.sin(time * 0.9)) ** 12 * 3 : 0;
    return {
      open,
      round,
      blink,
      brow,
      breath: Math.sin(time * 1.5),
      headX: drift(time, 1.3) * 1.8 * sway + tiltX * 5,
      headY: drift(time, 4.7) * 1.1 * sway + nod + attentiveNod + tiltY * 3,
      roll: drift(time, 7.9) * 0.0065 * sway,
      turnX: drift(time * 1.2, 2.2) * 1.5 * sway + tiltX * 5,
      turnY: nod * 0.45 + attentiveNod * 0.4 + tiltY * 3,
    };
  };
}

/** Fallback without WebGL: the portrait plus a mouth patch that fades with the real speech pose */
function mount2D(container: HTMLElement, rig: FaceRig, getPose: () => MouthPose) {
  const canvas = document.createElement('canvas');
  canvas.style.cssText = 'width:100%;height:100%;display:block';
  container.replaceChildren(canvas);
  const ctx = canvas.getContext('2d');
  if (!ctx) return () => {};

  const closed = new Image();
  const opened = new Image();
  closed.src = rig.closedUrl;
  opened.src = rig.openUrl;

  let raf = 0;
  const draw = () => {
    raf = requestAnimationFrame(draw);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    if (!closed.complete || !closed.naturalWidth) return;

    const fit = coverFit(rig, w, h);
    const k = fit.scale * dpr;
    ctx.setTransform(k, 0, 0, k, fit.x * dpr, fit.y * dpr);
    ctx.drawImage(closed, 0, 0);
    const open = Math.min(1, getPose().open * 1.4);
    if (open > 0.02 && opened.complete && opened.naturalWidth) {
      const [x0, y0, x1, y1] = rig.mouthBounds;
      ctx.save();
      ctx.beginPath();
      ctx.ellipse((x0 + x1) / 2, (y0 + y1) / 2, (x1 - x0) / 2, (y1 - y0) / 2, 0, 0, Math.PI * 2);
      ctx.clip();
      ctx.globalAlpha = open;
      ctx.drawImage(opened, 0, 0);
      ctx.restore();
    }
  };
  raf = requestAnimationFrame(draw);
  return () => cancelAnimationFrame(raf);
}

function mountWebGL(
  container: HTMLElement,
  rig: FaceRig,
  getPose: () => MouthPose,
  getContext: () => { listening: boolean; gyro: { x: number; y: number } }
) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'default' });
  renderer.setClearColor(0x0f172a);
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.domElement.style.cssText = 'width:100%;height:100%;display:block';
  container.replaceChildren(renderer.domElement);

  const uniforms = {
    uTexClosed: { value: null as THREE.Texture | null },
    uTexOpen: { value: null as THREE.Texture | null },
    uImageSize: { value: new THREE.Vector2(...rig.imageSize) },
    uFace: { value: new THREE.Vector2(...rig.face) },
    uUnit: { value: rig.unit },
    uCover: { value: new THREE.Vector4() },
    uHead: { value: new THREE.Vector3() },
    uTurn: { value: new THREE.Vector2() },
    uBreath: { value: 0 },
    uBrow: { value: 0 },
    uOpenBlend: { value: 0 },
  };
  const layer = (define?: string) =>
    new THREE.ShaderMaterial({
      vertexShader: VERTEX_SHADER,
      fragmentShader: FRAGMENT_SHADER,
      uniforms,
      defines: define ? { [define]: 1 } : {},
      side: THREE.DoubleSide,
      depthTest: false,
      depthWrite: false,
    });

  const mouth = new MouthRig(rig);
  const blinks = rig.eyes.map((eye) => new BlinkMesh(eye));

  const [iw, ih] = rig.imageSize;
  const base = new THREE.PlaneGeometry(iw, ih, 110, 110);
  base.translate(iw / 2, ih / 2, 0);
  base.setAttribute(
    'uvClosed',
    new THREE.Float32BufferAttribute(
      Array.from({ length: base.attributes.position.count }, (_, i) => [
        base.attributes.position.getX(i),
        base.attributes.position.getY(i),
      ]).flat(),
      2
    )
  );

  const scene = new THREE.Scene();
  const camera = new THREE.Camera(); // positions are already in clip space
  const baseMaterial = layer();
  const skinMaterial = layer('LAYER_SKIN');
  const mouthMaterial = layer('LAYER_MOUTH');
  const parts: [THREE.BufferGeometry, THREE.ShaderMaterial][] = [
    [base, baseMaterial],
    ...blinks.map((b): [THREE.BufferGeometry, THREE.ShaderMaterial] => [b.geometry, baseMaterial]),
    [mouth.skin, skinMaterial],
    [mouth.interior, mouthMaterial],
  ];
  parts.forEach(([geometry, material], order) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = order;
    scene.add(mesh);
  });

  let disposed = false;
  let ready = false;
  const textures: THREE.Texture[] = [];
  const loader = new THREE.TextureLoader();
  Promise.all([loader.loadAsync(rig.closedUrl), loader.loadAsync(rig.openUrl)])
    .then((loaded) => {
      if (disposed) {
        loaded.forEach((t) => t.dispose());
        return;
      }
      for (const texture of loaded) {
        texture.colorSpace = THREE.NoColorSpace;
        texture.anisotropy = 4;
        textures.push(texture);
      }
      [uniforms.uTexClosed.value, uniforms.uTexOpen.value] = loaded;
      ready = true;
    })
    .catch((err) => console.error('[Doctor Avatar] Portrait failed to load:', err));

  const resize = () => {
    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h, false);
    const fit = coverFit(rig, w, h);
    uniforms.uCover.value.set(
      (2 * fit.scale) / w,
      (-2 * fit.scale) / h,
      (2 * fit.x) / w - 1,
      1 - (2 * fit.y) / h
    );
  };
  resize();
  const observer = new ResizeObserver(resize);
  observer.observe(container);

  const animateFace = createFaceAnimator();
  let raf = 0;
  let last = performance.now();
  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
    last = now;
    if (!ready) {
      renderer.clear();
      return;
    }

    const { listening, gyro } = getContext();
    const f = animateFace(dt, getPose(), listening, gyro);
    uniforms.uOpenBlend.value = mouth.update(f.open, f.round);
    blinks.forEach((b) => b.update(f.blink));
    uniforms.uHead.value.set(f.headX, f.headY, f.roll);
    uniforms.uTurn.value.set(f.turnX, f.turnY);
    uniforms.uBreath.value = f.breath;
    uniforms.uBrow.value = f.brow;
    renderer.render(scene, camera);
  };
  raf = requestAnimationFrame(frame);

  return () => {
    disposed = true;
    cancelAnimationFrame(raf);
    observer.disconnect();
    parts.forEach(([geometry]) => geometry.dispose());
    [baseMaterial, skinMaterial, mouthMaterial].forEach((m) => m.dispose());
    textures.forEach((t) => t.dispose());
    renderer.dispose();
  };
}

const NO_TILT = { x: 0, y: 0 };

export function ThreeDoctorAvatar({
  variant = 'desktop',
  getMouthPose,
  isListening = false,
  gyroTilt = NO_TILT,
  className = '',
}: ThreeDoctorAvatarProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const latest = useRef({ getMouthPose, isListening, gyroTilt });
  useEffect(() => {
    latest.current = { getMouthPose, isListening, gyroTilt };
  }, [getMouthPose, isListening, gyroTilt]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const rig = FACE_RIGS[variant];
    const getPose = () => latest.current.getMouthPose?.() ?? REST_POSE;
    if (!canCreateWebGLContext()) return mount2D(container, rig, getPose);
    return mountWebGL(container, rig, getPose, () => ({
      listening: latest.current.isListening,
      gyro: variant === 'phone' ? latest.current.gyroTilt : NO_TILT,
    }));
  }, [variant]);

  return (
    <div
      ref={containerRef}
      className={`relative w-full h-full overflow-hidden bg-slate-900 ${className}`}
      role="img"
      aria-label="Dr. DoctoMPT animated portrait"
    />
  );
}
