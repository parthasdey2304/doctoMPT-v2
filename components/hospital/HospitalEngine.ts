import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { MouthPose } from '@/lib/lip-sync';
import {
  CAMERA_ARRIVAL, CAMERA_START, ENTRANCE, ENTRANCE_DOOR_COLLIDER, EYE_HEIGHT,
  FIRST_FLOOR_COLLIDERS, FIRST_FLOOR_Y, PHARMACY_BOUNDS, RECEPTION, ROOMS, SEAT_SPOTS,
  SECOND_FLOOR_COLLIDERS, SECOND_FLOOR_Y, STAIRCASE, STAIRCASE_2F, STAIR_2F_RAMP_COLLIDERS, STAIR_RAMP_COLLIDERS, STATIC_COLLIDERS,
  onStair2FFootprint, onStairFootprint, stair2FElevationAt, stairElevationAt, zoneAt,
  type Collider, type HospitalRoom, type SeatSpot, type TriggerZone, type Vec2,
} from './hospital-layout';
import { CameraGlide, SEAT_SECONDS, STAND_SECONDS, seatPath, standPath } from './ConsultationCamera';
import { BODY_SHAPES, SCULPT_HEIGHT } from './DoctorBodyProfiles';
import type { HospitalDoctor, RoomCode } from './doctors-config';
import { FirstPersonControls, type AutoWalkMode, type MoveKey } from './FirstPersonControls';
import { FloorGuidePath } from './FloorGuidePath';
import { GazeCalloutTracker, RECEPTIONIST_GAZE_TARGET, type GazeTarget, type GazeZone } from './gaze-callout';
import { EXAM_HOOKS, examView, fitExamShorts, fitExamTrousers, GYN_FORCEPS, seatGynPatient, type ExamHook } from './gynecology-chair';
import type { DoctorRig3D } from './DoctorRig3D';
import { readHospitalView, saveHospitalView } from './hospital-dev-view';
import { PlayerPortrait } from './PlayerPortrait';
import { RoomMirror } from './RoomMirror';
import type { RoomCurtain } from './RoomCurtain';
import { NurseCast } from './NurseCast';
import { PharmacistPatrol } from './PharmacistPatrol';
import { SlidingGlassDoor } from './SlidingGlassDoor';
import { StaffCast, type StaffTarget } from './StaffCast';
import { VisitorBody } from './VisitorBodyRig';
import { VisitorCrowd } from './VisitorCrowd';
import { buildClinicWings, type FloorPerson, type RoomDoor } from './build-clinic-wings';
import { buildExterior } from './build-exterior';
import { buildFirstFloor } from './build-first-floor';
import { buildSecondFloor } from './build-second-floor';
import { addLights } from './build-lights';
import { buildLobby } from './build-lobby';
import { createMaterials, disposeScene } from './scene-kit';
import { UROLOGY_BEDSIDE_TRAY, UROLOGY_DESK_GEL, UROLOGY_DESK_JAR, UrologySpecimenDelivery } from './UrologySpecimenDelivery';

export type HospitalPhase = 'outside' | 'entering' | 'inside';

export interface HospitalFrame {
  player: Vec2;
  floor: 0 | 1 | 2;
  floorY: number;
  yaw: number;
  visitors: readonly (Vec2 & { floor: 0 | 1 | 2 })[];
  /** Door centre in CSS pixels, or null when it is behind the camera. */
  doorAnchor: { x: number; y: number } | null;
}

export interface LockedDoorPrompt {
  room: HospitalRoom;
  reason: 'privacy' | 'checkin';
}

export interface HospitalCallbacks {
  onReady: () => void;
  onResumeCheckIn?: () => void;
  onError: () => void;
  onPhase: (phase: HospitalPhase) => void;
  onZone: (zone: TriggerZone | null) => void;
  /** The player has just walked into, or out of, a specialist room. */
  onEnterRoom?: (doctor: HospitalDoctor) => void;
  onLeaveRoom?: (roomCode: RoomCode) => void;
  onDoorHover: (hovering: boolean) => void;
  /** Fires when Valorant-style mouse-look mode toggles on/off. */
  onLookModeChange?: (active: boolean) => void;
  /** The entrance camera glide has just finished in front of reception. */
  onArrive: () => void;
  /** Staff member the player is pointing at or standing next to. */
  onStaffTarget: (target: StaffTarget | null) => void;
  onOpenReception: () => void;
  /** The camera has settled into the patient's seat. */
  onOpenConsultation: (doctor: HospitalDoctor) => void;
  /** Player stared at or right-clicked a female doctor's, receptionist's, or nurse's chest or lower torso/back. */
  onCollectionPrompt?: (shown: boolean) => void;
  onUrologyReassurance?: () => void;
  onGazeCallout?: (target: GazeTarget, zone: GazeZone, isTouch?: boolean) => void;
  /** Unoccupied sofa, chair, or exam bed within reach of the player. */
  onSeatPrompt?: (seat: SeatSpot | null) => void;
  onHangerPrompt?: (label: string | null) => void;
  /** Fires when the player enters or clicks a busy doctor's chamber so the nurse asks them to wait outside. */
  onDoctorBusy?: (doctor: HospitalDoctor) => void;
  /** Fires when the player approaches a locked doctor door before checking in at Reception. */
  onCheckInBlocked?: (doctor: HospitalDoctor) => void;
  /** Fires when the player stands outside a locked room door (can unlock with Q). */
  onLockedDoorPrompt?: (prompt: LockedDoorPrompt | null) => void;
  /** Fires whenever the player sits down on a seat/bed or stands back up. */
  onPlayerSeatChange?: (seat: SeatSpot | null) => void;
  onFrame: (frame: HospitalFrame) => void;
}

// Match crisp desktop visuals while keeping pixel fill-rate snappy (phone stays 1.25 max; laptop starts 1.25 & adapts smoothly).
const MAX_DPR = 1.25;
const MIN_DPR = 0.85;
const ENTER_SECONDS = 5.2;
const CLICK_RANGE_INSIDE = 8;

interface Walk {
  path: THREE.CatmullRomCurve3;
  fromTarget: THREE.Vector3;
  elapsed: number;
  duration: number;
}

const toVector = (p: { x: number; y: number; z: number }) => new THREE.Vector3(p.x, p.y, p.z);

export class HospitalEngine {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(64, 1, 0.08, 260);
  private readonly controls: FirstPersonControls;
  private readonly entrance: SlidingGlassDoor;
  private readonly roomDoors: RoomDoor[];
  private readonly curtains: RoomCurtain[];
  private readonly curtainByCode = new Map<RoomCode, RoomCurtain>();
  private readonly roomByCode = new Map<RoomCode, HospitalRoom>();
  private readonly swivelChairs = new Map<string, THREE.Group>();
  private readonly groundPeople: Vec2[] = [];
  private readonly doorPeople: FloorPerson[] = [];
  private readonly player3D: FloorPerson = { x: 0, z: 0, y: 0 };
  private readonly nurses: NurseCast;
  private readonly crowd: VisitorCrowd;
  private readonly staff: StaffCast;
  private readonly chairDelivery?: UrologySpecimenDelivery;
  private readonly urologySpecimenDelivery?: UrologySpecimenDelivery;
  private readonly pharmacist: DoctorRig3D;
  private readonly pharmacyPacket: THREE.Group;
  private readonly pharmacistPatrol1: PharmacistPatrol;
  private readonly pharmacist2: DoctorRig3D;
  private readonly pharmacy2Packet: THREE.Group;
  private readonly pharmacistPatrol2: PharmacistPatrol;
  private readonly guide = new FloorGuidePath(this.scene);
  private readonly environment: THREE.WebGLRenderTarget;
  private readonly raycaster = new THREE.Raycaster();
  private readonly gazeTracker = new GazeCalloutTracker();
  private readonly gazeDir = new THREE.Vector3();
  private readonly seatEyeVec = new THREE.Vector3();
  private readonly busyTargets = new Map<RoomCode, THREE.Vector3>();
  private readonly frameColliders: Collider[] = [];
  private readonly lastExamState = new Map<RoomCode, boolean>();
  private readonly frameInfo: HospitalFrame = {
    player: { x: 0, z: 0 },
    floor: 0,
    floorY: 0,
    yaw: 0,
    visitors: [],
    doorAnchor: null,
  };
  private warmUpRaf = 0;
  private readonly resizeObserver: ResizeObserver;
  private readonly anchor = new THREE.Vector3();
  private phase: HospitalPhase = 'outside';
  private floor: 0 | 1 | 2 = 0;
  private onStairs = false;
  private onStairs2F = false;
  private zone: TriggerZone | null = null;
  private activeRoom: HospitalRoom | null = null;
  private walk: Walk | null = null;
  private glide: CameraGlide | null = null;
  private consultingRoom: HospitalRoom | null = null;
  private nearbySeat: SeatSpot | null = null;
  private activeSeat: SeatSpot | null = null;
  private lockedDoorPrompt: LockedDoorPrompt | null = null;
  private readonly forcedEntryRooms = new Set<RoomCode>();
  private checkedIn = false;
  private checkInBlockCooldown = 0;
  private staffTarget: StaffTarget | null = null;
  private hovering = false;
  private inputLocked = false;
  private patientGender: 'male' | 'female' = 'female';
  private readonly portrait = new PlayerPortrait();
  private readonly circumcised = Math.random() < 0.5;
  private adultPlayer = false;
  private collectionPrompt = false;

  answerCollection(ready: boolean) {
    if (this.playerExamPose() === 'exam' && this.activeSeat?.roomCode === '302') {
      this.urologySpecimenDelivery?.answer(ready);
    }
  }
  private readonly mirrors = ROOMS.filter(room => room.code === '103' || room.code === '302')
    .map(room => new RoomMirror(room));
  private playerBodyGender: 'male' | 'female' = 'female';
  private playerBody: VisitorBody | null = null;
  private playerBodyBuiltKey: string | null = null;
  private hangerPrompt: string | null = null;
  private playerOutfit?: ReturnType<typeof fitExamShorts>;
  private restoreExamTrousers?: () => void;
  private disposed = false;
  private lastTime = 0;
  private tickCount = 0;
  private lastHoverX = NaN;
  private lastHoverZ = NaN;
  private lastHoverYaw = NaN;
  private lastPointerX = NaN;
  private lastPointerY = NaN;
  private viewportW = 1;
  private viewportH = 1;
  private targetDpr = 1;
  private activeDpr = 1;
  private frameEmaMs = 16.6;
  private adaptCooldown = 45;

  constructor(private readonly canvas: HTMLCanvasElement, private readonly callbacks: HospitalCallbacks) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    let texturesReady = false;
    let warmedUp = false;
    const finishReady = () => {
      if (this.disposed || !texturesReady || !warmedUp) return;
      this.renderer.setAnimationLoop(this.tick);
      callbacks.onReady();
    };
    const manager = new THREE.LoadingManager(() => {
      texturesReady = true;
      finishReady();
    });
    const loader = new THREE.TextureLoader(manager);
    const materials = createMaterials(loader, this.renderer.capabilities.getMaxAnisotropy());

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const studio = new RoomEnvironment();
    this.environment = pmrem.fromScene(studio, 0.04);
    studio.dispose();
    pmrem.dispose();
    this.scene.environment = this.environment.texture;
    this.scene.environmentIntensity = 0.5;

    addLights(this.scene);
    buildExterior(this.scene, materials);
    const { receptionist } = buildLobby(this.scene, materials);
    for (const mirror of this.mirrors) this.scene.add(mirror.group);
    const groundWing = buildClinicWings(this.scene, materials);
    const firstFloor = buildFirstFloor(this.scene, materials);
    this.pharmacist = firstFloor.pharmacist;
    this.pharmacyPacket = firstFloor.pharmacyPacket;
    this.pharmacistPatrol1 = new PharmacistPatrol(this.pharmacist, 0.8, 104729);
    const secondFloor = buildSecondFloor(this.scene, materials);
    this.pharmacist2 = secondFloor.pharmacist2;
    this.pharmacy2Packet = secondFloor.pharmacy2Packet;
    this.pharmacistPatrol2 = new PharmacistPatrol(this.pharmacist2, 2.1, 224737);
    this.roomDoors = [...groundWing.doors, ...firstFloor.doors];
    this.curtains = [...groundWing.curtains, ...firstFloor.curtains];
    for (const curtain of this.curtains) this.curtainByCode.set(curtain.roomCode, curtain);
    for (const room of ROOMS) this.roomByCode.set(room.code, room);
    this.nurses = new NurseCast(this.scene, this.curtains);
    for (const [code, chair] of groundWing.swivelChairs) this.swivelChairs.set(code, chair);
    for (const [code, chair] of firstFloor.swivelChairs) this.swivelChairs.set(code, chair);
    this.staff = new StaffCast(this.scene, receptionist, [...groundWing.doctors, ...firstFloor.doctors]);
    const specimenJar = this.scene.getObjectByName(UROLOGY_DESK_JAR);
    const bedsideTray = this.scene.getObjectByName(UROLOGY_BEDSIDE_TRAY);
    const examGel = this.scene.getObjectByName(UROLOGY_DESK_GEL);
    if (specimenJar && examGel && bedsideTray && this.nurses.urologyAssistant) {
      this.urologySpecimenDelivery = new UrologySpecimenDelivery(specimenJar, examGel, bedsideTray, this.scene.getObjectByName('room-302-water'));
    }
    const chairJar = this.scene.getObjectByName(UROLOGY_DESK_JAR.replace('302', '103'));
    const chairGel = this.scene.getObjectByName(UROLOGY_DESK_GEL.replace('302', '103'));
    const chairTray = this.scene.getObjectByName(UROLOGY_BEDSIDE_TRAY.replace('302', '103'));
    if (chairJar && chairGel && chairTray && this.nurses.chairAssistant) {
      this.chairDelivery = new UrologySpecimenDelivery(chairJar, chairGel, chairTray,
        this.scene.getObjectByName('room-103-water'), true);
    }
    this.entrance = new SlidingGlassDoor(materials);
    this.staff.doctorRig('103')?.gynExam?.setTool(this.scene.getObjectByName(GYN_FORCEPS));
    this.scene.add(this.entrance.group);
    const view = readHospitalView();
    const seat = view && SEAT_SPOTS.find(spot => spot.id === view.seat && spot.floor === view.floor);
    const room = view && ROOMS.find(r => r.code === zoneAt(view, view.floor * FIRST_FLOOR_Y)?.id);
    this.crowd = new VisitorCrowd(this.scene, seat?.roomCode ?? room?.code, seat?.id);

    this.controls = new FirstPersonControls(canvas, {
      onSelect: this.handleClick,
      onPrimaryClick: (ndc) => {
        if (this.phase === 'outside' && this.isIdle && this.hitsEntrance(ndc)) {
          this.enter();
          return true;
        }
        return false;
      },
      onLookModeChange: (active) => this.callbacks.onLookModeChange?.(active),
    });
    this.controls.position.x = CAMERA_START.position.x;
    this.controls.position.z = CAMERA_START.position.z;
    this.controls.lookAt(toVector(CAMERA_START.position), toVector(CAMERA_START.target));

    if (view) {
      this.floor = view.floor;
      this.onStairs = view.stairs === 1 && onStairFootprint(view);
      this.onStairs2F = view.stairs === 2 && onStair2FFootprint(view);
      this.controls.position.x = view.x;
      this.controls.position.z = view.z;
      this.updateElevation(view);
      this.setPlayerBodyGender(view.avatar);
      this.setPatientGender(view.avatar);
      if (view.checkedIn === true) {
        this.setCheckedIn(true);
        callbacks.onResumeCheckIn?.();
      }
      const hook = EXAM_HOOKS.find(h => h.player && h.room === room?.code && h.name === view.hook);
      if (hook && room) {
        this.curtainByCode.get(hook.room)?.closeForChanging();
        const body = this.ensurePlayerBody(room.code === '103' && seat?.kind === 'bed', room.floorY);
        this.playerOutfit = fitExamShorts(body, this.playerColors.skin, this.scene, room.floorY, view.avatar, hook);
      }
      if (seat) this.sitOn(seat);
      this.controls.yaw = view.yaw;
      this.controls.pitch = view.pitch;
      this.controls.applyTo(this.camera);
      if (seat) this.camera.position.copy(this.seatEyeVec);
      this.setPhase(view.floor || view.z < ENTRANCE.z ? 'inside' : 'outside');
    }
    if (process.env.NODE_ENV === 'development') window.addEventListener('pagehide', this.saveView);

    // The map is rendered once and reused: moving doors cast nothing and the staff barely leave their rest pose.
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;

    this.resizeObserver = new ResizeObserver(this.resize);
    this.resizeObserver.observe(canvas.parentElement ?? canvas);
    this.resize();
    // Defer GPU shader compilation and the initial shadow-map bake to the next frame
    // so the loading screen paints immediately and entering the hospital never stutters.
    this.warmUpRaf = requestAnimationFrame(() => {
      this.warmUpRaf = 0;
      if (this.disposed) return;
      const culled: THREE.Object3D[] = [];
      this.scene.traverse((obj) => {
        if (obj.frustumCulled) {
          obj.frustumCulled = false;
          culled.push(obj);
        }
      });
      this.renderer.compile(this.scene, this.camera);
      this.renderer.render(this.scene, this.camera);
      for (let i = 0; i < culled.length; i += 1) {
        culled[i].frustumCulled = true;
      }
      warmedUp = true;
      finishReady();
    });
  }

  /** Opens the entrance and walks the camera from wherever the player stands to reception. */
  enter(): void {
    if (this.phase !== 'outside' || this.walk) return;
    const { x, z } = this.controls.position;
    const from = new THREE.Vector3(x, EYE_HEIGHT, z);
    const points = [from];
    // Line up with the opening first, which also steers around the planter beds.
    if (z > 20) points.push(new THREE.Vector3(x * 0.15, EYE_HEIGHT, 19.4));
    if (z > 17) points.push(new THREE.Vector3(0, EYE_HEIGHT, 16.4));
    points.push(new THREE.Vector3(0, EYE_HEIGHT, 13), toVector(CAMERA_ARRIVAL.position));
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const direction = new THREE.Vector3();
    this.camera.getWorldDirection(direction);
    this.walk = {
      path: new THREE.CatmullRomCurve3(points, false, 'centripetal'),
      fromTarget: from.clone().addScaledVector(direction, 10),
      elapsed: 0,
      duration: reduceMotion ? 0 : ENTER_SECONDS,
    };
    this.syncControls();
    this.entrance.trigger(ENTER_SECONDS);
    this.setPhase('entering');
  }

  /** Shows the packed white-and-green medicine packet on either pharmacy counter (1F or 2F). */
  showPharmacyPacket(visible = true, floor: 1 | 2 = 1): void {
    if (floor === 2) this.pharmacy2Packet.visible = visible;
    else this.pharmacyPacket.visible = visible;
  }

  /** Suspends movement and look while a form or modal is open. */
  setInputLocked(locked: boolean): void {
    this.inputLocked = locked;
    this.syncControls();
  }

  /** Sets patient gender for in-character gaze reactions (defaults to 'female'). */
  setPatientGender(gender: 'male' | 'female'): void {
    this.patientGender = gender;
  }

  /** Unlocks doctor chamber entry automatically once the patient gives their name at Reception. */
  setCheckedIn(checkedIn: boolean): void {
    this.checkedIn = checkedIn;
    if (checkedIn && this.lockedDoorPrompt?.reason === 'checkin') {
      this.lockedDoorPrompt = null;
      this.callbacks.onLockedDoorPrompt?.(null);
    }
  }

  /** Sets the clothed first-person body gender shown when lying on an exam bed (defaults to 'female'). */
  setPlayerBodyGender(gender: 'male' | 'female'): void {
    if (this.playerBodyGender === gender) return;
    this.putPantsOn();
    this.playerBodyGender = gender;
    if (this.activeSeat?.kind === 'bed') this.showPlayerBodyOnBed(this.activeSeat);
    else if (this.activeSeat) this.showPlayerBodySeated(this.activeSeat);
  }

  setAdultPlayer(adult: boolean) {
    this.adultPlayer = adult;
  }

  private playerExamPose(): 'covered' | 'standing' | 'exam' {
    const hook = this.playerOutfit?.station;
    if (!hook || !this.adultPlayer || (this.curtainByCode.get(hook.room)?.currentProgress ?? 0) < 0.99) {
      return 'covered';
    }
    if (hook.room === '302' && this.activeSeat?.roomCode === '302' && this.activeSeat.kind === 'chair') return 'standing';
    if (!this.activeSeat) return this.activeRoom?.code === hook.room ? 'standing' : 'covered';
    return this.activeSeat.kind === 'bed' && this.activeSeat.roomCode === hook.room ? 'exam' : 'covered';
  }

  private nearHanger(): ExamHook | undefined {
    if (!this.isIdle || this.activeSeat || this.phase !== 'inside') return;
    const { x, z } = this.controls.position;
    let nearest: ExamHook | undefined;
    let reach = 1.25;
    for (const hook of EXAM_HOOKS) {
      if (!hook.player || hook.room !== this.activeRoom?.code) continue;
      if (hook.room === '302' && this.crowd.visitors.some(v => v.occupiedUrologyHook === hook.name)) continue;
      const distance = Math.hypot(x - hook.x, z - hook.z);
      if (distance <= reach) {
        nearest = hook;
        reach = distance;
      }
    }
    return nearest;
  }

  private updateHangerPrompt(): void {
    const label = this.nearHanger() ? (this.playerOutfit ? 'Put pants back on' : 'Hang up pants') : null;
    if (label === this.hangerPrompt) return;
    this.hangerPrompt = label;
    this.callbacks.onHangerPrompt?.(label);
  }

  private putPantsOn(): void {
    this.playerOutfit?.restore();
    this.playerOutfit = undefined;
  }

  interactHanger(): boolean {
    const hook = this.nearHanger();
    if (!hook) return false;
    if (this.playerOutfit) {
      this.putPantsOn();
    } else {
      this.curtainByCode.get(hook.room)?.closeForChanging();
      const floorY = this.controls.floorY;
      const body = this.ensurePlayerBody(false, floorY);
      this.playerOutfit = fitExamShorts(body, this.playerColors.skin, this.scene, floorY, this.playerBodyGender, hook);
    }
    this.updateHangerPrompt();
    return true;
  }

  private get playerColors() {
    return this.playerBodyGender === 'female'
      ? { skin: 0xc8926b, hair: 0x1c1412, top: 0x0f766e, bottom: 0x1e293b, shoe: 0xf1f5f9 }
      : { skin: 0xb9825c, hair: 0x1c1512, top: 0x2563eb, bottom: 0x334155, shoe: 0x1e1b18 };
  }

  private ensurePlayerBody(isGyn: boolean, floorY: number): VisitorBody {
    const key = `${this.playerBodyGender}-${isGyn ? 'gyn' : 'std'}`;
    if (this.playerBody && this.playerBodyBuiltKey === key) {
      return this.playerBody;
    }
    const hung = this.playerOutfit?.station;
    if (this.playerBody) {
      this.restoreExamTrousers?.();
      this.restoreExamTrousers = undefined;
      this.putPantsOn();
      this.playerBody.dispose();
      this.playerBody = null;
    }
    const body = new VisitorBody(this.playerBodyGender, this.playerColors, false, 0, true);
    if (hung) this.playerOutfit = fitExamShorts(body, this.playerColors.skin, this.scene, floorY, this.playerBodyGender, hung);
    if (isGyn) {
      seatGynPatient(body, this.playerBodyGender, floorY);
    }
    body.root.visible = false;
    this.scene.add(body.root);
    this.playerBody = body;
    this.playerBodyBuiltKey = key;
    return body;
  }

  private showPlayerBodySeated(seat: SeatSpot): void {
    const body = this.ensurePlayerBody(false, seat.floorY);
    body.head.visible = false;
    // Keep the hips square to the cushion even when the player looks at the doctor off to one side.
    const yaw = seat.kind === 'chair' && seat.eye.x !== seat.anchor.x
      ? Math.sign(seat.eye.x - seat.anchor.x) * Math.PI / 2
      : Math.atan2(seat.lookAt.x - seat.eye.x, seat.lookAt.z - seat.eye.z);
    body.head.rotation.set(0, 0, 0);
    body.root.rotation.order = 'YXZ';
    const center = seat.kind === 'chair' ? seat.anchor : seat.eye;
    const setback = seat.kind === 'chair' ? 0.035 : 0.06;
    body.root.position.set(center.x - Math.sin(yaw) * setback, seat.floorY, center.z - Math.cos(yaw) * setback);
    body.root.rotation.set(0, yaw, 0);
    body.pelvis.rotation.set(0, 0, 0);
    body.chest.rotation.set(0, 0, 0);
    for (const i of [0, 1] as const) {
      const side = i === 0 ? -1 : 1;
      body.arms[i].rotation.set(-0.32, 0, side * 0.14);
      body.forearms[i].rotation.set(-0.72, 0, 0);
    }
    body.sitOnCushion(seat.cushionTop ?? (seat.kind === 'chair' ? 0.50 : 0.48));
    body.pelvis.position.x = 0;
    body.root.visible = true;
  }

  private showPlayerBodyOnBed(seat: SeatSpot): void {
    const room = seat.roomCode ? ROOMS.find((r) => r.code === seat.roomCode) : null;
    if (!room) return;
    const isGyn = room.code === '103';
    const body = this.ensurePlayerBody(isGyn, room.floorY);
    // The bed camera can turn toward the pillow and see the actual avatar.
    body.head.visible = true;
    if (isGyn) {
      if (!this.playerOutfit && !this.restoreExamTrousers) {
        this.restoreExamTrousers = fitExamTrousers(body, this.playerBodyGender);
      }
      body.root.visible = true;
      return;
    }
    body.head.rotation.set(0, 0, 0);
    body.root.rotation.order = 'XYZ';
    body.root.position.set(room.couch.x, room.floorY + 0.81, room.couch.z + 0.8);
    body.root.rotation.set(-Math.PI / 2, 0, 0);
    body.pelvis.rotation.set(0, 0, 0);
    body.chest.rotation.set(0, 0, 0);
    for (const i of [0, 1] as const) {
      const side = i === 0 ? -1 : 1;
      body.thighs[i].rotation.order = 'XYZ';
      body.thighs[i].rotation.set(0, 0, room.code === '302' && this.playerOutfit ? side * 0.14 : 0);
      body.shins[i].rotation.set(0, 0, 0);
      body.feet[i].rotation.set(0.25, 0, 0);
      body.arms[i].rotation.set(0, 0, side * 0.14);
      body.forearms[i].rotation.set(-0.14, 0, 0);
    }
    body.plantFeet();
    body.pelvis.position.x = 0;
    body.root.visible = true;
  }

  /** Floor route strip is disabled across all devices; reserves the assigned room so it stays empty for the player. */
  setWaypoint(roomCode: RoomCode | null): void {
    this.guide.clear();
    this.crowd.setReservedRoom(roomCode);
  }

  /** Live lip-sync; safe to call every frame. The mouth closes by itself once poses stop arriving. */
  setDoctorMouthPose(roomCode: RoomCode, pose: MouthPose): void {
    this.staff.setDoctorMouthPose(roomCode, pose);
  }

  setReceptionistMouthPose(pose: MouthPose): void {
    this.staff.setReceptionistMouthPose(pose);
  }

  /** Room the player is standing in, or null anywhere else. */
  getActiveRoomCode(): RoomCode | null {
    return this.activeRoom?.code ?? null;
  }

  /** Sits the player on a lobby sofa/armchair, consultation chair, or exam bed (closes curtains if on a bed!). */
  private faceRoomDoctor(roomCode: RoomCode, duration: number): void {
    const room = ROOMS.find((r) => r.code === roomCode);
    if (!room) return;
    this.staff.facePlayer(
      {
        id: room.doctor.id,
        kind: 'doctor',
        name: room.doctor.name,
        gender: room.doctor.gender,
        roomCode: room.code,
      },
      duration,
    );
  }

  sitOn(seat: SeatSpot): void {
    if (!this.isIdle || this.activeSeat) return;
    this.activeSeat = seat;
    this.seatEyeVec.set(seat.eye.x, seat.eye.y, seat.eye.z);
    this.controls.position.x = seat.standPos.x;
    this.controls.position.z = seat.standPos.z;
    this.controls.floorY = seat.floorY;
    this.controls.lookAt(
      new THREE.Vector3(seat.eye.x, seat.eye.y, seat.eye.z),
      new THREE.Vector3(seat.lookAt.x, seat.lookAt.y, seat.lookAt.z),
    );
    if (seat.kind === 'bed') {
      this.showPlayerBodyOnBed(seat);
    } else {
      // Show the player's own clothed body on every chair, sofa, and armchair (Ground & First Floor).
      this.showPlayerBodySeated(seat);
      if (seat.kind === 'chair' && seat.roomCode) {
        // Smoothly turn the seated doctor to face the player on the consultation chair.
        this.faceRoomDoctor(seat.roomCode, 1.2);
      }
    }
    this.callbacks.onSeatPrompt?.(null);
    this.callbacks.onPlayerSeatChange?.(seat);
  }

  /** Stands the player back up beside their current seat or exam bed. */
  standUp(): void {
    if (!this.activeSeat) return;
    const standPos = this.activeSeat.standPos;
    this.activeSeat = null;
    this.restoreExamTrousers?.();
    this.restoreExamTrousers = undefined;
    this.playerOutfit?.setExamPose('covered', this.circumcised);
    if (this.playerBody) this.playerBody.root.visible = false;
    this.controls.position.x = standPos.x;
    this.controls.position.z = standPos.z;
    this.callbacks.onPlayerSeatChange?.(null);
  }

  /** True when the player is currently seated or lying on an exam bed. */
  get isPlayerSeated(): boolean {
    return this.activeSeat !== null;
  }

  /** Sits on the nearest unoccupied seat/bed when within reach. */
  interactSeat(): boolean {
    if (this.activeSeat) {
      this.standUp();
      return true;
    }
    if (this.isIdle && this.nearbySeat) {
      this.sitOn(this.nearbySeat);
      return true;
    }
    return false;
  }

  /** Talks to whoever is within reach; bound to the E key. */
  interact(): void {
    if (this.isIdle && this.staff.nearby) this.engage(this.staff.nearby);
  }

  /** True when another patient is currently consulting with or being examined by this doctor. */
  isDoctorBusy(roomCode: RoomCode): boolean {
    return this.crowd.getBusyRooms().has(roomCode);
  }

  /** Animates the room's nurse turning toward the player to ask them to wait outside. */
  nurseSpeak(roomCode: RoomCode, duration = 4.2): void {
    this.nurses.speak(roomCode, duration);
  }

  nurseStopSpeaking(roomCode: RoomCode): void {
    this.nurses.stopSpeaking(roomCode);
  }

  /** Lets the player step inside a privacy-curtained or check-in-gated chamber after pressing Q. */
  unlockLockedDoor(roomCode: RoomCode): void {
    this.forcedEntryRooms.add(roomCode);
    if (this.lockedDoorPrompt?.room.code === roomCode) {
      this.lockedDoorPrompt = null;
      this.callbacks.onLockedDoorPrompt?.(null);
    }
  }

  /** Seats the camera across the desk from the room's doctor, then opens the consultation. */
  consultDoctor(roomCode: RoomCode): void {
    const room = ROOMS.find(({ code }) => code === roomCode);
    if (!room || this.phase !== 'inside' || this.walk || this.consultingRoom) return;
    if (this.isDoctorBusy(roomCode)) {
      this.nurses.speak(roomCode, 4.2);
      this.callbacks.onDoctorBusy?.(room.doctor);
      return;
    }
    this.consultingRoom = room;
    const path = seatPath(room, this.controls.position, this.controls.eyeY);
    this.glide = new CameraGlide(this.controls, path, this.faceOf(room), SEAT_SECONDS, () => {
      this.callbacks.onOpenConsultation(room.doctor);
    });
    this.syncControls();
  }

  /** Stands the player back up in front of the desk and returns movement to them. */
  exitConsultation(): void {
    const room = this.consultingRoom;
    if (!room) return;
    const path = standPath(room, this.camera.position, this.controls.eyeY);
    this.glide = new CameraGlide(this.controls, path, this.faceOf(room), STAND_SECONDS, () => {
      this.consultingRoom = null;
      this.syncControls();
    });
  }

  press(key: MoveKey, down: boolean): void {
    this.controls.press(key, down);
  }

  setJoystick(strafe: number, forward: number): void {
    this.controls.setJoystick(strafe, forward);
  }

  setAutoWalk(mode: AutoWalkMode): void {
    this.controls.setAutoWalk(mode);
  }

  private readonly saveView = () => {
    const { position, yaw, pitch } = this.controls;
    saveHospitalView({
      x: position.x, z: position.z, yaw, pitch, floor: this.floor,
      stairs: this.onStairs ? 1 : this.onStairs2F ? 2 : undefined,
      seat: this.activeSeat?.id, avatar: this.playerBodyGender,
      checkedIn: this.checkedIn, hook: this.playerOutfit?.station?.name,
    });
  };

  dispose(): void {
    if (this.disposed) return;
    if (process.env.NODE_ENV === 'development') {
      window.removeEventListener('pagehide', this.saveView);
      this.saveView();
    }
    this.disposed = true;
    if (this.warmUpRaf) {
      cancelAnimationFrame(this.warmUpRaf);
      this.warmUpRaf = 0;
    }
    this.renderer.setAnimationLoop(null);
    this.resizeObserver.disconnect();
    this.controls.dispose();
    this.guide.clear();
    this.staff.dispose();
    this.pharmacist.dispose();
    this.pharmacist2.dispose();
    this.nurses.dispose();
    this.crowd.dispose();
    this.putPantsOn();
    this.restoreExamTrousers?.();
    this.restoreExamTrousers = undefined;
    this.playerBody?.dispose();
    this.playerBody = null;
    this.portrait.dispose();
    for (const mirror of this.mirrors) mirror.dispose();
    disposeScene(this.scene);
    this.environment.dispose();
    this.renderer.dispose();
  }

  private readonly resize = () => {
    const host = this.canvas.parentElement ?? this.canvas;
    const width = Math.max(1, host.clientWidth);
    const height = Math.max(1, host.clientHeight);
    this.viewportW = width;
    this.viewportH = height;
    const maxDpr = width < 768 ? 1.25 : MAX_DPR;
    this.targetDpr = Math.min(window.devicePixelRatio || 1, maxDpr);
    this.activeDpr = Math.min(this.activeDpr || this.targetDpr, this.targetDpr);
    if (this.activeDpr < MIN_DPR) this.activeDpr = this.targetDpr;
    this.renderer.setPixelRatio(this.activeDpr);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    // Widen the vertical field of view on portrait screens so the entrance still fits.
    this.camera.fov = width < height ? 78 : 64;
    this.camera.updateProjectionMatrix();
  };

  private readonly tick = (time: number) => {
    const rawMs = this.lastTime ? time - this.lastTime : 16.6;
    const dt = Math.min(0.05, rawMs / 1000);
    this.lastTime = time;
    this.tickCount += 1;

    // Gentle adaptive DPR scaler so mid-range laptops stay locked near 60 FPS with zero visible stutter.
    if (rawMs > 4 && rawMs < 120) {
      this.frameEmaMs += (rawMs - this.frameEmaMs) * 0.08;
      if (this.adaptCooldown > 0) {
        this.adaptCooldown -= 1;
      } else if (this.viewportW >= 768) {
        const floorDpr = Math.min(this.targetDpr, MIN_DPR);
        if (this.frameEmaMs > 19.5 && this.activeDpr > floorDpr + 0.02) {
          this.activeDpr = Math.max(floorDpr, this.activeDpr - 0.15);
          this.renderer.setPixelRatio(this.activeDpr);
          this.renderer.setSize(this.viewportW, this.viewportH, false);
          this.adaptCooldown = 50;
        } else if (this.frameEmaMs < 13.5 && this.activeDpr < this.targetDpr - 0.02) {
          this.activeDpr = Math.min(this.targetDpr, this.activeDpr + 0.1);
          this.renderer.setPixelRatio(this.activeDpr);
          this.renderer.setSize(this.viewportW, this.viewportH, false);
          this.adaptCooldown = 90;
        }
      }
    }

    if (this.walk) this.advanceWalk(this.walk, dt);
    else if (this.glide) this.advanceGlide(this.glide, dt);
    else if (this.activeSeat) {
      let pitch = this.controls.pitch;
      if (this.activeSeat.kind === 'bed') {
        pitch = examView(this.activeSeat, pitch, this.seatEyeVec, this.controls.yaw, this.playerExamPose() === 'exam');
      } else if (this.playerBody) {
        // Orbit the neck as the seated player looks around. Looking down should
        // reveal the lap, never the inside of the shirt or the back of the neck.
        this.playerBody.head.getWorldPosition(this.seatEyeVec);
        const reach = 0.105 + 0.09 * THREE.MathUtils.smoothstep(-this.controls.pitch, 0.35, 1.1);
        this.seatEyeVec.x -= Math.sin(this.controls.yaw) * reach;
        this.seatEyeVec.z -= Math.cos(this.controls.yaw) * reach;
        this.seatEyeVec.y += 0.135;
      }
      this.camera.position.lerp(this.seatEyeVec, Math.min(1, dt * 8));
      this.camera.rotation.order = 'YXZ';
      this.camera.rotation.y = this.controls.yaw;
      if (this.activeSeat.kind === 'chair' && this.activeSeat.roomCode) {
        this.faceRoomDoctor(this.activeSeat.roomCode, 0.35);
      }
      this.camera.rotation.x = pitch;
    } else if (!this.consultingRoom) {
      this.controls.update(dt, this.activeColliders());
      this.updateElevation(this.controls.position);
      this.controls.applyTo(this.camera);
    }
    const player = this.controls.position;
    this.player3D.x = player.x;
    this.player3D.z = player.z;
    this.player3D.y = this.controls.floorY;
    this.crowd.update(dt, this.player3D);

    this.groundPeople.length = 0;
    if (this.floor === 0 && !this.onStairs) this.groundPeople.push(player);
    this.doorPeople.length = 0;
    this.doorPeople.push(this.player3D);
    for (let i = 0; i < this.crowd.visitors.length; i += 1) {
      const v = this.crowd.visitors[i];
      if (v.y < 1.2) this.groundPeople.push(v);
      this.doorPeople.push(v);
    }
    this.entrance.update(dt, this.groundPeople);
    if (this.checkInBlockCooldown > 0) {
      this.checkInBlockCooldown = Math.max(0, this.checkInBlockCooldown - dt);
    }
    for (const door of this.roomDoors) {
      const code = door.collider.id.slice(0, 3) as RoomCode;
      const curtain = this.curtainByCode.get(code);
      const privacyLocked = Boolean(curtain && curtain.currentProgress > 0.15);
      const checkInLocked = !this.checkedIn;
      const anyLocked = privacyLocked || checkInLocked;
      if (this.forcedEntryRooms.has(code)) {
        const room = this.roomByCode.get(code);
        const inside = room ? (room.side === -1 ? player.x < room.door.x : player.x > room.door.x) : false;
        const farAway =
          !room ||
          Math.abs((this.player3D.y ?? 0) - room.floorY) > 1.8 ||
          Math.hypot(player.x - room.door.x, player.z - room.door.z) > 3.6;
        if (!anyLocked || (!inside && farAway)) {
          this.forcedEntryRooms.delete(code);
        }
      }
      const unlocked = this.forcedEntryRooms.has(code);
      door.update(
        dt,
        this.doorPeople,
        privacyLocked,
        unlocked ? this.player3D : null,
        checkInLocked && !unlocked ? this.player3D : null,
      );
    }
    this.updateLockedDoorPrompt(this.player3D);

    // Nurses physically walk to the curtain track & pull curtains closed/open; doctors stand at bedside during exams.
    const examRooms = this.crowd.getExamRooms();
    const urologyVisitorOnBed = examRooms.has('302');
    const urologist = this.staff.doctorRig('302');
    const playerOnUrologyBed = this.activeSeat?.kind === 'bed' && this.activeSeat.roomCode === '302';
    const playerInChair = this.activeSeat?.kind === 'bed' && this.activeSeat.roomCode === '103';
    const chairDoctor = this.staff.doctorRig('103');
    const chairNurse = this.nurses.chairAssistant;
    const chairExam = playerInChair && this.playerBodyGender === 'male' && this.adultPlayer &&
      this.playerOutfit?.station?.room === '103' && !examRooms.has('103');
    const supplyRoom = chairExam || (!playerOnUrologyBed && this.chairDelivery?.completed) ? '103' : '302';
    if (this.nurses.supplyRoom !== supplyRoom) {
      this.nurses.setUrologySupplyStop(undefined);
      this.nurses.supplyRoom = supplyRoom;
    }
    if (chairDoctor && chairNurse && this.chairDelivery) {
      chairDoctor.specimenExam = chairExam;
      this.chairDelivery.prepare(dt, chairExam, supplyRoom === '103' && this.nurses.urologySupplyStopReached,
        chairDoctor, chairNurse, chairExam);
      if (supplyRoom === '103') this.nurses.setUrologySupplyStop(this.chairDelivery.nurseStop);
    }
    const urologyNurse = this.nurses.urologyAssistant;
    if (urologist && urologyNurse && this.urologySpecimenDelivery) {
      const staging = !this.activeSeat && this.playerOutfit?.station?.room === '302' && this.activeRoom?.code === '302';
      this.urologySpecimenDelivery.prepare(dt, (playerOnUrologyBed || staging) && !urologyVisitorOnBed,
        this.nurses.urologySupplyStopReached, urologist, urologyNurse, playerOnUrologyBed);
      if (supplyRoom === '302') this.nurses.setUrologySupplyStop(this.urologySpecimenDelivery.nurseStop);
    }
    // An outfit on either exam-room hook means the patient is still changing
    // or awaiting an exam. Keep that room screened until they retrieve it.
    if (this.playerOutfit?.station) examRooms.add(this.playerOutfit.station.room);
    if (this.activeSeat?.kind === 'bed' && this.activeSeat.roomCode) {
      examRooms.add(this.activeSeat.roomCode);
    }
    const busyTargets = this.crowd.getBusyPatientTargets(this.busyTargets);
    this.nurses.update(dt, time / 1000, examRooms, this.camera.position, busyTargets);
    for (const visitor of this.crowd.visitors) {
      visitor.syncExamPrivacy(this.curtainByCode, this.playerOutfit?.station);
    }
    for (let i = 0; i < ROOMS.length; i += 1) {
      const room = ROOMS[i];
      // The clothes hook closes the curtain, but only an occupied bed calls the urologist away.
      const active = room.code === '302'
        ? urologyVisitorOnBed || (playerOnUrologyBed && (this.urologySpecimenDelivery?.canApproachBed ?? true))
        : room.code === '103' && chairExam ? !!this.chairDelivery?.canApproachBed : examRooms.has(room.code);
      if (this.lastExamState.get(room.code) !== active) {
        this.lastExamState.set(room.code, active);
        this.staff.setRoomExamining(room.code, active, room.couch, room.facing);
      }
    }
    this.updateSeatPrompt(player);
    this.guide.update(dt, time / 1000);

    if (this.floor === 0) {
      if (this.phase === 'outside' && player.z < ENTRANCE.z - 0.6) this.setPhase('inside');
      else if (this.phase === 'inside' && player.z > ENTRANCE.z + 0.6) this.setPhase('outside');
    }
    this.updateZone(player);
    this.updateHangerPrompt();
    this.updateHover();
    this.updateGazeCallout(dt);
    this.playerOutfit?.setExamPose(this.playerExamPose(), this.circumcised);
    if (urologist) {
      const ready = playerOnUrologyBed && (this.urologySpecimenDelivery?.isReady ?? true);
      urologist.urologyContactTarget = ready ? this.playerOutfit?.urologyContactTarget : undefined;
      urologist.urologyInspectionTarget = ready ? this.playerOutfit?.urologyInspectionTarget : undefined;
      this.urologySpecimenDelivery?.animate(dt, urologist);
      const prompt = !!urologist.urologyInspectionTarget && !!this.urologySpecimenDelivery?.asking;
      if (prompt !== this.collectionPrompt) {
        this.collectionPrompt = prompt;
        if (prompt) this.controls.exitLookMode();
        this.callbacks.onCollectionPrompt?.(prompt);
      }
      urologist.bedsideFocus = ready && this.activeSeat?.kind === 'bed' && this.activeSeat.roomCode === '302'
        ? this.playerBody?.pelvis ?? null : null;
    }
    if (chairDoctor) {
      const ready = chairExam && this.chairDelivery?.isReady;
      chairDoctor.urologyContactTarget = ready ? this.playerOutfit?.urologyContactTarget : undefined;
      chairDoctor.urologyInspectionTarget = ready ? this.playerOutfit?.urologyInspectionTarget : undefined;
      this.chairDelivery?.animate(dt, chairDoctor);
    }
    chairDoctor?.gynExam?.setPatient(
      chairExam ? null : playerInChair ? this.playerBody?.root ?? null : this.crowd.seatedGynPatient,
    );
    this.staff.update(dt, time / 1000, this.camera.position, busyTargets);
    if (urologist && urologyNurse) this.urologySpecimenDelivery?.updateProps(urologist, urologyNurse);
    if (chairDoctor && chairNurse) this.chairDelivery?.updateProps(chairDoctor, chairNurse);
    if (this.playerOutfit?.updateUrologyExam(dt, (chairExam ? chairDoctor : urologist)?.urologyContact ?? false)) {
      this.callbacks.onUrologyReassurance?.();
    }
    let p1Occupied =
      this.floor === 1 &&
      player.x >= PHARMACY_BOUNDS.minX - 1.0 &&
      player.x <= PHARMACY_BOUNDS.maxX &&
      player.z >= PHARMACY_BOUNDS.minZ - 0.5 &&
      player.z <= PHARMACY_BOUNDS.maxZ + 0.5;
    let p2Occupied =
      this.floor === 2 &&
      player.x >= PHARMACY_BOUNDS.minX - 1.0 &&
      player.x <= PHARMACY_BOUNDS.maxX &&
      player.z >= PHARMACY_BOUNDS.minZ - 0.5 &&
      player.z <= PHARMACY_BOUNDS.maxZ + 0.5;
    const visitors = this.crowd.visitors;
    for (let i = 0; i < visitors.length && !(p1Occupied && p2Occupied); i += 1) {
      const v = visitors[i];
      if (!p1Occupied && v.floor === 1 && (v.isInsidePharmacyZone || (v.activePharmacyTarget === 'pharmacy-counter' && v.x >= 3.5))) {
        p1Occupied = true;
      }
      if (!p2Occupied && v.floor === 2 && (v.isInsidePharmacyZone || (v.activePharmacyTarget === '2f-pharmacy-counter' && v.x >= 3.5))) {
        p2Occupied = true;
      }
    }
    this.pharmacistPatrol1.update(dt, p1Occupied);
    this.pharmacistPatrol2.update(dt, p2Occupied);
    this.pharmacist.update(dt, time / 1000, this.camera.position);
    this.pharmacist2.update(dt, time / 1000, this.camera.position);
    // Keep every seated doctor's swivel chair upper body (seat, backrest, armrests) locked to their facing angle
    // ONLY while the doctor is actually seated in the chair (stays neatly at the desk while walking to/from the bed).
    for (const [code, chair] of this.swivelChairs) {
      const rig = this.staff.doctorRig(code as RoomCode);
      if (rig && rig.isSeatedAtDesk) chair.rotation.y = rig.object.rotation.y;
    }
    for (const mirror of this.mirrors) {
      const reflected = this.activeRoom === mirror.room
        ? this.activeSeat ? this.playerBody : this.ensurePlayerBody(false, mirror.room.floorY)
        : null;
      mirror.update(reflected, this.camera, dt);
    }
    // Mirror updates can rebuild the avatar and place its legs in the standing pose.
    this.playerOutfit?.setExamPose(this.playerExamPose(), this.circumcised);
    this.renderer.render(this.scene, this.camera);
    if (this.activeSeat && this.activeSeat.kind !== 'bed' && this.playerBody && this.controls.pitch < -0.72 && !this.glide) {
      this.portrait.render(this.renderer, this.playerBody, this.playerColors, this.viewportW, this.viewportH);
    }
    const info = this.frameInfo;
    info.player = player;
    info.floor = this.floor;
    info.floorY = this.controls.floorY;
    info.yaw = this.controls.yaw;
    info.visitors = this.crowd.visitors;
    info.doorAnchor = this.projectDoor();
    this.callbacks.onFrame(info);
  };

  private updateElevation(p: Vec2): void {
    const insideRamp1 = onStairFootprint(p);
    const insideRamp2 = onStair2FFootprint(p);

    if (!this.onStairs && !this.onStairs2F) {
      if (insideRamp1) {
        const enteringFromBottom = this.floor === 0 && p.z <= STAIRCASE.startZ + 0.08 && p.z >= STAIRCASE.startZ - 0.9;
        const enteringFromTop = this.floor === 1 && p.z >= STAIRCASE.endZ - 0.08 && p.z <= STAIRCASE.endZ + 0.9;
        if (enteringFromBottom || enteringFromTop) {
          this.onStairs = true;
        }
      } else if (insideRamp2) {
        const entering2FromBottom = this.floor === 1 && p.x <= STAIRCASE_2F.startX + 0.08 && p.x >= STAIRCASE_2F.startX - 0.9;
        const entering2FromTop = this.floor === 2 && p.x >= STAIRCASE_2F.endX - 0.08 && p.x <= STAIRCASE_2F.endX + 0.9;
        if (entering2FromBottom || entering2FromTop) {
          this.onStairs2F = true;
        }
      }
    }

    if (this.onStairs) {
      if (p.z > STAIRCASE.startZ + 0.08) {
        this.onStairs = false;
        this.floor = 0;
        this.controls.floorY = 0;
      } else if (p.z < STAIRCASE.endZ - 0.08) {
        this.onStairs = false;
        this.floor = 1;
        this.controls.floorY = FIRST_FLOOR_Y;
      } else {
        this.controls.floorY = stairElevationAt(p);
        this.floor = this.controls.floorY >= FIRST_FLOOR_Y * 0.55 ? 1 : 0;
      }
    } else if (this.onStairs2F) {
      if (p.x > STAIRCASE_2F.startX + 0.08) {
        this.onStairs2F = false;
        this.floor = 1;
        this.controls.floorY = FIRST_FLOOR_Y;
      } else if (p.x < STAIRCASE_2F.endX - 0.08) {
        this.onStairs2F = false;
        this.floor = 2;
        this.controls.floorY = SECOND_FLOOR_Y;
      } else {
        this.controls.floorY = stair2FElevationAt(p);
        this.floor = this.controls.floorY >= FIRST_FLOOR_Y + FIRST_FLOOR_Y * 0.55 ? 2 : 1;
      }
    } else {
      this.controls.floorY = this.floor === 2 ? SECOND_FLOOR_Y : this.floor === 1 ? FIRST_FLOOR_Y : 0;
    }
  }

  private activeColliders(): Collider[] {
    const out = this.frameColliders;
    out.length = 0;
    if (this.onStairs) {
      for (let i = 0; i < STAIR_RAMP_COLLIDERS.length; i += 1) out.push(STAIR_RAMP_COLLIDERS[i]);
      return out;
    }
    if (this.onStairs2F) {
      for (let i = 0; i < STAIR_2F_RAMP_COLLIDERS.length; i += 1) out.push(STAIR_2F_RAMP_COLLIDERS[i]);
      return out;
    }
    if (this.floor === 2) {
      for (let i = 0; i < SECOND_FLOOR_COLLIDERS.length; i += 1) out.push(SECOND_FLOOR_COLLIDERS[i]);
      return out;
    }
    if (this.floor === 1) {
      for (let i = 0; i < FIRST_FLOOR_COLLIDERS.length; i += 1) out.push(FIRST_FLOOR_COLLIDERS[i]);
      for (let i = 0; i < this.roomDoors.length; i += 1) {
        const door = this.roomDoors[i];
        if (door.collider.floor === 1 && !door.isPassable) out.push(door.collider);
      }
      return out;
    }
    for (let i = 0; i < STATIC_COLLIDERS.length; i += 1) out.push(STATIC_COLLIDERS[i]);
    if (!this.entrance.isPassable) out.push(ENTRANCE_DOOR_COLLIDER);
    for (let i = 0; i < this.roomDoors.length; i += 1) {
      const door = this.roomDoors[i];
      if ((door.collider.floor ?? 0) === 0 && !door.isPassable) out.push(door.collider);
    }
    return out;
  }

  private advanceWalk(walk: Walk, dt: number): void {
    this.entrance.trigger();
    // Wait on the plaza until the leaves have cleared the path.
    if (walk.elapsed === 0 && !this.entrance.isPassable && walk.duration > 0) return;
    walk.elapsed += dt;
    const t = walk.duration === 0 ? 1 : Math.min(1, walk.elapsed / walk.duration);
    const eased = THREE.MathUtils.smootherstep(t, 0, 1);
    const position = walk.path.getPointAt(eased);
    this.controls.position.x = position.x;
    this.controls.position.z = position.z;
    const target = walk.fromTarget.clone().lerp(toVector(CAMERA_ARRIVAL.target), THREE.MathUtils.smoothstep(t, 0, 0.7));
    this.controls.lookAt(position, target);
    this.controls.applyTo(this.camera);
    this.camera.position.y += Math.sin(walk.elapsed * 8.5) * 0.012 * Math.sin(Math.PI * t);
    if (t < 1) return;
    this.walk = null;
    this.syncControls();
    this.setPhase('inside');
    this.callbacks.onArrive();
  }

  private advanceGlide(glide: CameraGlide, dt: number): void {
    if (!glide.advance(dt, this.camera)) return;
    this.glide = null;
    glide.onDone();
  }

  /** True when the player is free to walk and interact. */
  private get isIdle(): boolean {
    return !this.inputLocked && !this.walk && !this.consultingRoom;
  }

  private syncControls(): void {
    this.controls.setEnabled(this.isIdle);
  }

  /** Face of the room's doctor, which both consultation glides keep in frame. */
  private faceOf(room: HospitalRoom): THREE.Vector3 {
    return this.staff.doctorRig(room.code)?.facePosition() ?? new THREE.Vector3(room.doctorSpot.x, 1.6, room.doctorSpot.z);
  }

  private engage(target: StaffTarget): void {
    if (target.kind === 'reception') this.callbacks.onOpenReception();
    else this.consultDoctor(target.room.code);
  }

  private hitsEntrance(ndc: THREE.Vector2): boolean {
    this.raycaster.setFromCamera(ndc, this.camera);
    this.raycaster.far = this.phase === 'inside' ? CLICK_RANGE_INSIDE : 30;
    return this.raycaster.intersectObject(this.entrance.hitTarget, false).length > 0;
  }

  private readonly handleClick = (ndc: THREE.Vector2) => {
    if (!this.isIdle) return;
    this.raycaster.setFromCamera(ndc, this.camera);
    // Right-clicking a chamber nurse's chest or lower torso/back triggers her firm boundary reaction.
    const nurseHit = this.nurses.pickTouchZone(this.raycaster);
    if (nurseHit) {
      this.nurses.speak(nurseHit.roomCode, 4.5);
      this.callbacks.onGazeCallout?.(
        { id: `nurse-${nurseHit.roomCode}`, name: `Nurse · Room ${nurseHit.roomCode}`, gender: 'female', kind: 'nurse', roomCode: nurseHit.roomCode },
        nurseHit.zone,
        true,
      );
      return;
    }
    const target = this.staff.pick(this.controls.position, this.controls.floorY, this.raycaster);
    if (target) {
      // Right-clicking a female doctor's chest or lower torso/back along her spine axis triggers her boundary reaction.
      if (target.kind === 'doctor' && target.room.doctor.gender === 'female') {
        const rig = this.staff.doctorRig(target.room.code);
        const { origin, direction } = this.raycaster.ray;
        const dirLenSq = direction.x * direction.x + direction.z * direction.z;
        if (rig && dirLenSq > 1e-4) {
          const pos = rig.object.position;
          const t = ((pos.x - origin.x) * direction.x + (pos.z - origin.z) * direction.z) / dirLenSq;
          const radial = Math.hypot(origin.x + direction.x * t - pos.x, origin.z + direction.z * t - pos.z);
          if (t >= 0.25 && t <= 8 && radial <= 0.34) {
            const scale = BODY_SHAPES.female.height / SCULPT_HEIGHT;
            const sculptY = (origin.y + direction.y * t - pos.y) / scale;
            const touchZone: GazeZone | null =
              sculptY >= 1.06 && sculptY <= 1.44
                ? 'chest'
                : sculptY >= 0.64 && sculptY < 1.06
                  ? 'lower'
                  : null;
            if (touchZone) {
              const gazeTarget: GazeTarget = {
                id: target.room.doctor.id,
                name: target.room.doctor.name,
                gender: 'female',
                kind: 'doctor',
                roomCode: target.room.doctor.roomCode,
              };
              this.staff.facePlayer(gazeTarget, 5.5);
              this.callbacks.onGazeCallout?.(gazeTarget, touchZone, true);
              return;
            }
          }
        }
      }
      this.engage(target);
      return;
    }
    if (!this.hitsEntrance(ndc)) return;
    if (this.phase === 'outside') this.enter();
    else this.entrance.trigger(3);
  };

  private updateHover(): void {
    const { pointer, position, floorY, yaw } = this.controls;
    const px = pointer ? pointer.x : NaN;
    const py = pointer ? pointer.y : NaN;
    const moved =
      Math.abs(position.x - this.lastHoverX) > 0.08 ||
      Math.abs(position.z - this.lastHoverZ) > 0.08 ||
      Math.abs(yaw - this.lastHoverYaw) > 0.04 ||
      px !== this.lastPointerX ||
      py !== this.lastPointerY;
    if (!moved && this.tickCount % 4 !== 0) return;
    this.lastHoverX = position.x;
    this.lastHoverZ = position.z;
    this.lastHoverYaw = yaw;
    this.lastPointerX = px;
    this.lastPointerY = py;

    if (pointer) this.raycaster.setFromCamera(pointer, this.camera);
    this.staff.aim(position, floorY, pointer && this.raycaster, this.isIdle);
    const { hovered, nearby } = this.staff;
    const target = hovered ?? nearby;
    if (target !== this.staffTarget) {
      this.staffTarget = target;
      this.callbacks.onStaffTarget(target);
    }

    const hovering = this.isIdle && !hovered && pointer !== null && this.hitsEntrance(pointer);
    const cursor = hovering || hovered ? 'pointer' : '';
    if (this.canvas.style.cursor !== cursor) this.canvas.style.cursor = cursor;
    if (hovering === this.hovering) return;
    this.hovering = hovering;
    this.callbacks.onDoorHover(hovering);
  }

  private updateSeatPrompt(player: Vec2): void {
    let closest: SeatSpot | null = null;
    if (this.isIdle && !this.activeSeat && this.phase === 'inside') {
      const occupiedSeats = this.crowd.getOccupiedSeatIds();
      const examRooms = this.crowd.getExamRooms();
      let bestDist = Infinity;
      for (const spot of SEAT_SPOTS) {
        if (spot.floor !== this.floor) continue;
        // Never show "Lie on Exam Bed [E]" when a patient is already occupying that bed/chair!
        if (spot.kind === 'bed' && spot.roomCode && examRooms.has(spot.roomCode)) continue;
        if (occupiedSeats.has(spot.id)) continue;
        const maxReach = spot.kind === 'bed' ? 1.85 : 1.55;
        const d = Math.hypot(player.x - spot.anchor.x, player.z - spot.anchor.z);
        if (d > maxReach || d >= bestDist) continue;
        const taken = this.crowd.visitors.some(
          (v) =>
            v.floor === spot.floor &&
            Math.hypot(v.x - spot.eye.x, v.z - spot.eye.z) < 0.48,
        );
        if (taken) continue;
        bestDist = d;
        closest = spot;
      }
    }
    if (closest === this.nearbySeat) return;
    this.nearbySeat = closest;
    this.callbacks.onSeatPrompt?.(closest);
  }

  private updateLockedDoorPrompt(player: FloorPerson): void {
    let closest: LockedDoorPrompt | null = null;
    if (this.isIdle && !this.activeSeat && this.phase === 'inside') {
      let bestDist = Infinity;
      for (const room of ROOMS) {
        if (this.forcedEntryRooms.has(room.code)) continue;
        const curtain = this.curtainByCode.get(room.code);
        const privacyLocked = Boolean(curtain && curtain.currentProgress > 0.15);
        const checkInLocked = !this.checkedIn;
        if (!privacyLocked && !checkInLocked) continue;
        if (Math.abs((player.y ?? 0) - room.floorY) >= 1.8) continue;
        const inside = room.side === -1 ? player.x < room.door.x : player.x > room.door.x;
        if (inside) continue;
        const d = Math.hypot(player.x - room.door.x, player.z - room.door.z);
        if (d > 2.4 || d >= bestDist) continue;
        bestDist = d;
        closest = { room, reason: privacyLocked ? 'privacy' : 'checkin' };
      }
    }
    if (
      closest?.room.code === this.lockedDoorPrompt?.room.code &&
      closest?.reason === this.lockedDoorPrompt?.reason
    ) {
      return;
    }
    this.lockedDoorPrompt = closest;
    if (closest && closest.reason === 'checkin' && this.checkInBlockCooldown <= 0) {
      this.checkInBlockCooldown = 6;
      this.nurses.blockPlayerAtDoor(closest.room.code, 4.6);
      this.callbacks.onCheckInBlocked?.(closest.room.doctor);
    }
    this.callbacks.onLockedDoorPrompt?.(closest);
  }

  private updateGazeCallout(dt: number): void {
    const enabled = this.patientGender !== 'female' && this.isIdle && !this.activeSeat && this.phase === 'inside';
    let target: GazeTarget | null = null;
    let rig = undefined;

    if (enabled) {
      const room = this.activeRoom;
      if (room?.doctor.gender === 'female' && !this.staff.doctorRig(room.code)?.isExamining) {
        target = {
          id: room.doctor.id,
          name: room.doctor.name,
          gender: 'female',
          kind: 'doctor',
          roomCode: room.doctor.roomCode,
        };
        rig = this.staff.doctorRig(room.code);
      } else if (!room && this.floor === 0) {
        const p = this.controls.position;
        if (Math.hypot(p.x - RECEPTION.receptionist.x, p.z - RECEPTION.receptionist.z) <= 4.6) {
          target = RECEPTIONIST_GAZE_TARGET;
          rig = this.staff.receptionistRig;
        }
      }
    }

    this.camera.getWorldDirection(this.gazeDir);
    const hit = this.gazeTracker.update(
      dt,
      target,
      this.camera.position,
      this.gazeDir,
      rig?.object.position,
      rig?.object.rotation.y ?? 0,
      BODY_SHAPES.female.height / SCULPT_HEIGHT,
      enabled,
    );
    if (hit) {
      this.staff.facePlayer(hit.target, 5.5);
      this.callbacks.onGazeCallout?.(hit.target, hit.zone);
    }
  }

  private projectDoor(): { x: number; y: number } | null {
    if (this.phase !== 'outside') return null;
    // Anchor at the lower doorway mat so the prompt never covers the exterior sign or Reception behind it.
    this.anchor.set(0, 0.55, ENTRANCE.z).project(this.camera);
    if (this.anchor.z > 1) return null;
    return {
      x: ((this.anchor.x + 1) / 2) * this.viewportW,
      y: ((1 - this.anchor.y) / 2) * this.viewportH,
    };
  }

  private updateZone(player: Vec2): void {
    const zone = zoneAt(player, this.controls.floorY);
    if (zone === this.zone) return;
    this.zone = zone;
    this.callbacks.onZone(zone);
    const room = ROOMS.find(({ code }) => code === zone?.id) ?? null;
    if (room === this.activeRoom) return;
    const left = this.activeRoom;
    this.activeRoom = room;
    // Keep whichever room the player is physically inside strictly exclusive to the player
    this.crowd.setPlayerRoom(room?.code ?? null);
    if (left) this.callbacks.onLeaveRoom?.(left.code);
    if (room) this.callbacks.onEnterRoom?.(room.doctor);
  }

  private setPhase(phase: HospitalPhase): void {
    if (phase === this.phase) return;
    this.phase = phase;
    this.callbacks.onPhase(phase);
  }
}

/** Returns null (after reporting the error) when WebGL is unavailable. */
export function createHospitalEngine(canvas: HTMLCanvasElement, callbacks: HospitalCallbacks): HospitalEngine | null {
  try {
    return new HospitalEngine(canvas, callbacks);
  } catch {
    callbacks.onError();
    return null;
  }
}
