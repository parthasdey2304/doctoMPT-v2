import * as THREE from 'three';
import { ENTRANCE, type Vec2 } from './hospital-layout';
import { StaticBatch, canvasTexture, meterBox, type HospitalMaterials } from './scene-kit';

const LEAF_WIDTH = ENTRANCE.halfWidth;
const LEAF_HEIGHT = 2.96;
const LEAF_TRAVEL = 2.26;
const OPEN_SECONDS = 1.35;
const CLOSE_SECONDS = 1.9;
const HOLD_SECONDS = 1.4;
const PASSABLE_AT = 0.55;
const HEADER_WIDTH = 9.8;
const CHANNEL_Y = 3.02;

const LED_IDLE = new THREE.Color(0xf59e0b);
const LED_ACTIVE = new THREE.Color(0x22ff66);

/** Zero velocity and acceleration at both ends, like a soft-start door drive. */
const smootherstep = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

/** Motorised bi-parting entrance: two glass leaves hung from a belt-driven header at Z = 15. */
export class SlidingGlassDoor {
  readonly group = new THREE.Group();
  /** Invisible volume over the opening, used for hover and click raycasts. */
  readonly hitTarget: THREE.Mesh;

  private readonly leftLeaf: THREE.Group;
  private readonly rightLeaf: THREE.Group;
  private readonly pulleys: THREE.Mesh[] = [];
  private readonly beltTexture: THREE.CanvasTexture;
  private readonly ledMaterial = new THREE.MeshBasicMaterial({ color: LED_IDLE.clone(), toneMapped: false });
  private progress = 0;
  private holdTimer = 0;

  constructor(private readonly materials: HospitalMaterials) {
    this.beltTexture = this.createBeltTexture();
    const stripes = this.createStripeMaterial();
    this.leftLeaf = this.createLeaf(-1, stripes);
    this.rightLeaf = this.createLeaf(1, stripes);
    this.group.add(this.leftLeaf, this.rightLeaf);
    this.buildHeader();
    this.buildBeltDrive();
    this.buildSensors();

    this.hitTarget = new THREE.Mesh(
      new THREE.BoxGeometry(LEAF_WIDTH * 2, ENTRANCE.height, 0.4),
      new THREE.MeshBasicMaterial({ visible: false }),
    );
    this.hitTarget.position.set(0, ENTRANCE.height / 2, ENTRANCE.z);
    this.group.add(this.hitTarget);
    this.applyPose();
  }

  get openness(): number {
    return smootherstep(this.progress);
  }

  get isPassable(): boolean {
    return this.openness >= PASSABLE_AT;
  }

  /** Opens the doors as if someone had activated the sensor. */
  trigger(holdSeconds = HOLD_SECONDS): void {
    this.holdTimer = Math.max(this.holdTimer, holdSeconds);
  }

  update(dt: number, people: readonly Vec2[]): void {
    const occupied = people.some(
      (p) => Math.abs(p.x) < ENTRANCE.halfWidth + 0.8 && Math.abs(p.z - ENTRANCE.z) < ENTRANCE.sensorRange,
    );
    if (occupied) this.trigger();
    const active = this.holdTimer > 0;
    this.holdTimer = Math.max(0, this.holdTimer - dt);

    const step = active ? dt / OPEN_SECONDS : -dt / CLOSE_SECONDS;
    const next = THREE.MathUtils.clamp(this.progress + step, 0, 1);
    this.ledMaterial.color.lerp(active || next > 0 ? LED_ACTIVE : LED_IDLE, Math.min(1, dt * 10));
    if (next === this.progress) return;
    this.progress = next;
    this.applyPose();
  }

  private applyPose(): void {
    const offset = this.openness * LEAF_TRAVEL;
    this.leftLeaf.position.x = -LEAF_WIDTH / 2 - offset;
    this.rightLeaf.position.x = LEAF_WIDTH / 2 + offset;
    this.beltTexture.offset.x = offset * 10;
    for (const pulley of this.pulleys) pulley.rotation.z = -offset / 0.05;
  }

  private createLeaf(side: -1 | 1, stripes: THREE.Material): THREE.Group {
    const m = this.materials;
    const leaf = new THREE.Group();
    leaf.position.set((side * LEAF_WIDTH) / 2, 0, ENTRANCE.leafZ);
    const batch = new StaticBatch();
    const noShadow = { cast: false };
    const stile = 0.08;
    const depth = 0.055;
    const innerX = (LEAF_WIDTH - stile) / 2;

    batch.box(m.frame, stile, LEAF_HEIGHT, depth, -innerX, 0.02, 0, noShadow);
    batch.box(m.frame, stile, LEAF_HEIGHT, depth, innerX, 0.02, 0, noShadow);
    batch.box(m.frame, LEAF_WIDTH - stile * 2, 0.14, depth, 0, 0.02, 0, noShadow);
    batch.box(m.frame, LEAF_WIDTH - stile * 2, 0.1, depth, 0, LEAF_HEIGHT - 0.08, 0, noShadow);

    // Pull handles on both faces, next to the meeting stile.
    const handleX = -side * (innerX - 0.13);
    const bar = new THREE.CylinderGeometry(0.016, 0.016, 1.1, 12);
    const post = new THREE.CylinderGeometry(0.011, 0.011, 0.07, 8);
    for (const face of [-1, 1]) {
      batch.add(m.steel, bar, handleX, 1.2, face * 0.075, noShadow);
      for (const y of [0.78, 1.62]) {
        batch.add(m.steel, post, handleX, y, face * 0.04, { ...noShadow, rotX: Math.PI / 2 });
      }
    }

    // Trolleys that run in the header track.
    for (const x of [-0.8, 0.8]) {
      batch.box(m.steel, 0.16, 0.12, 0.03, x, LEAF_HEIGHT + 0.01, 0, noShadow);
    }
    batch.flush(leaf);

    const pane = new THREE.Mesh(
      meterBox(LEAF_WIDTH - stile * 2, LEAF_HEIGHT - 0.24, 0.012),
      this.createLeafGlass(),
    );
    pane.position.y = 0.16 + (LEAF_HEIGHT - 0.24) / 2;
    leaf.add(pane);

    const stripeGeometry = new THREE.PlaneGeometry(LEAF_WIDTH - stile * 2 - 0.04, 0.075);
    for (const y of [1.0, 1.52]) {
      const stripe = new THREE.Mesh(stripeGeometry, stripes);
      stripe.position.set(0, y, 0.01);
      stripe.renderOrder = 2;
      leaf.add(stripe);
    }
    return leaf;
  }

  private createLeafGlass(): THREE.MeshPhysicalMaterial {
    // Alpha glass rather than `transmission`, which needs a second full scene pass every frame.
    return new THREE.MeshPhysicalMaterial({
      color: 0xcfe6e6, transparent: true, opacity: 0.17, roughness: 0.03, metalness: 0,
      ior: 1.52, clearcoat: 1, clearcoatRoughness: 0.02, envMapIntensity: 1.6, depthWrite: false,
    });
  }

  private createStripeMaterial(): THREE.MeshBasicMaterial {
    const map = canvasTexture(1024, 32, (ctx, w, h) => {
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      for (let x = 0; x < w; x += 12) ctx.fillRect(x, 0, 8, h);
    });
    return new THREE.MeshBasicMaterial({
      map, transparent: true, opacity: 0.62, depthWrite: false, side: THREE.DoubleSide,
    });
  }

  private createBeltTexture(): THREE.CanvasTexture {
    const texture = canvasTexture(64, 16, (ctx, w, h) => {
      ctx.fillStyle = '#1b1d20';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#767d84';
      ctx.fillRect(0, 0, w / 2, h);
    });
    texture.wrapS = THREE.RepeatWrapping;
    texture.repeat.set(10, 1);
    return texture;
  }

  /** Brushed header beam with an open channel below it that exposes the rail and belt. */
  private buildHeader(): void {
    const m = this.materials;
    const batch = new StaticBatch();
    const beamBottom = CHANNEL_Y + 0.17;
    batch.box(m.aluminium, HEADER_WIDTH, ENTRANCE.headerMaxY - beamBottom, 0.62, 0, beamBottom, ENTRANCE.z);
    // Panel joints and a shadow line across the beam.
    for (const x of [-1.63, 1.63]) {
      batch.box(m.frame, 0.012, ENTRANCE.headerMaxY - beamBottom, 0.63, x, beamBottom, ENTRANCE.z, { cast: false });
    }
    batch.box(m.frame, HEADER_WIDTH, 0.03, 0.64, 0, beamBottom - 0.01, ENTRANCE.z, { cast: false });
    // Channel back plate and the polished rail the trolleys ride on.
    batch.box(m.black, HEADER_WIDTH, 0.17, 0.04, 0, CHANNEL_Y, ENTRANCE.z + 0.02, { cast: false });
    batch.box(m.steel, HEADER_WIDTH, 0.035, 0.05, 0, CHANNEL_Y + 0.115, ENTRANCE.leafZ, { cast: false });
    for (const x of [-HEADER_WIDTH / 2, HEADER_WIDTH / 2]) {
      batch.box(m.aluminium, 0.05, 0.55, 0.64, x, CHANNEL_Y, ENTRANCE.z);
    }
    // Jambs either side of the opening, and the flush floor guide.
    for (const x of [-ENTRANCE.halfWidth, ENTRANCE.halfWidth]) {
      batch.box(m.frame, 0.12, ENTRANCE.height, 0.14, x, 0, ENTRANCE.z);
    }
    batch.box(m.steel, HEADER_WIDTH, 0.02, 0.05, 0, 0.004, ENTRANCE.leafZ, { cast: false });
    batch.flush(this.group);
  }

  /** Toothed belt, end pulleys and motor/actuator housings, on both faces of the channel. */
  private buildBeltDrive(): void {
    const m = this.materials;
    const beltMaterial = new THREE.MeshBasicMaterial({ map: this.beltTexture });
    const beltGeometry = new THREE.PlaneGeometry(HEADER_WIDTH - 1.1, 0.028);
    const pulleyGeometry = new THREE.CylinderGeometry(0.05, 0.05, 0.03, 6).rotateX(Math.PI / 2);
    const batch = new StaticBatch();
    for (const face of [-1, 1]) {
      const z = face === 1 ? ENTRANCE.z + 0.06 : ENTRANCE.leafZ - 0.06;
      const belt = new THREE.Mesh(beltGeometry, beltMaterial);
      belt.position.set(0, CHANNEL_Y + 0.075, z);
      if (face === -1) belt.rotation.y = Math.PI;
      this.group.add(belt);
      for (const x of [-4.35, 4.35]) {
        const pulley = new THREE.Mesh(pulleyGeometry, m.steel);
        pulley.position.set(x, CHANNEL_Y + 0.075, z);
        this.pulleys.push(pulley);
        this.group.add(pulley);
      }
      // Motor and controller boxes bolted under the beam at one end of the belt.
      batch.box(m.black, 0.5, 0.15, 0.13, 3.75, CHANNEL_Y + 0.01, z + face * 0.05, { cast: false });
      batch.box(m.aluminium, 0.16, 0.11, 0.15, 3.75, CHANNEL_Y + 0.03, z + face * 0.05, { cast: false });
    }
    batch.flush(this.group);
  }

  private buildSensors(): void {
    const batch = new StaticBatch();
    const ledGeometry = new THREE.BoxGeometry(0.34, 0.018, 0.012);
    const lensGeometry = new THREE.SphereGeometry(0.02, 12, 8);
    for (const face of [-1, 1]) {
      const z = ENTRANCE.z + face * 0.35;
      batch.box(this.materials.black, 0.62, 0.1, 0.09, 0, 3.26, z, { cast: false });
      const led = new THREE.Mesh(ledGeometry, this.ledMaterial);
      led.position.set(0, 3.285, z + face * 0.048);
      this.group.add(led);
      for (const x of [-0.24, 0.24]) {
        const lens = new THREE.Mesh(lensGeometry, this.ledMaterial);
        lens.position.set(x, 3.325, z + face * 0.042);
        this.group.add(lens);
      }
    }
    batch.flush(this.group);
  }
}
