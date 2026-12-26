import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { MouthPose } from '@/lib/lip-sync';
import {
  CAMERA_ARRIVAL, CAMERA_START, ENTRANCE, ENTRANCE_DOOR_COLLIDER, EYE_HEIGHT,
  FIRST_FLOOR_COLLIDERS, FIRST_FLOOR_Y, RECEPTION, ROOMS, SEAT_SPOTS, STAIRCASE, STAIR_RAMP_COLLIDERS, STATIC_COLLIDERS,
  onStairFootprint, stairElevationAt, zoneAt,
  type Collider, type HospitalRoom, type SeatSpot, type TriggerZone, type Vec2,
} from './hospital-layout';
import { CameraGlide, SEAT_SECONDS, STAND_SECONDS, seatPath, standPath } from './ConsultationCamera';
import { BODY_SHAPES, SCULPT_HEIGHT } from './DoctorBodyProfiles';
import type { HospitalDoctor, RoomCode } from './doctors-config';
import { FirstPersonControls, type MoveKey } from './FirstPersonControls';
import { FloorGuidePath } from './FloorGuidePath';
import { GazeCalloutTracker, RECEPTIONIST_GAZE_TARGET, type GazeTarget, type GazeZone } from './gaze-callout';
import type { RoomCurtain } from './RoomCurtain';
import { NurseCast } from './NurseCast';
import { SlidingGlassDoor } from './SlidingGlassDoor';
import { StaffCast, type StaffTarget } from './StaffCast';
import { VisitorCrowd } from './VisitorCrowd';
import { buildClinicWings, type FloorPerson, type RoomDoor } from './build-clinic-wings';
import { buildExterior } from './build-exterior';
import { buildFirstFloor } from './build-first-floor';
import { addLights } from './build-lights';
import { buildLobby } from './build-lobby';
import { createMaterials, disposeScene } from './scene-kit';

export type HospitalPhase = 'outside' | 'entering' | 'inside';

export interface HospitalFrame {
  player: Vec2;
  floor: 0 | 1;
  floorY: number;
  yaw: number;
  visitors: readonly (Vec2 & { floor: 0 | 1 })[];
  /** Door centre in CSS pixels, or null when it is behind the camera. */
  doorAnchor: { x: number; y: number } | null;
}

export interface HospitalCallbacks {
  onReady: () => void;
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
  /** Player stared at a female doctor's or receptionist's chest or lower torso/back (male patients only). */
  onGazeCallout?: (target: GazeTarget, zone: GazeZone) => void;
  /** Unoccupied sofa, chair, or exam bed within reach of the player. */
  onSeatPrompt?: (seat: SeatSpot | null) => void;
  /** Fires when the player enters or clicks a busy doctor's chamber so the nurse asks them to wait outside. */
  onDoctorBusy?: (doctor: HospitalDoctor) => void;
  /** Fires whenever the player sits down on a seat/bed or stands back up. */
  onPlayerSeatChange?: (seat: SeatSpot | null) => void;
  onFrame: (frame: HospitalFrame) => void;
}

const MAX_DPR = 1.75;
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
  private readonly nurses: NurseCast;
  private readonly crowd: VisitorCrowd;
  private readonly staff: StaffCast;
  private readonly guide = new FloorGuidePath(this.scene);
  private readonly environment: THREE.WebGLRenderTarget;
  private readonly raycaster = new THREE.Raycaster();
  private readonly gazeTracker = new GazeCalloutTracker();
  private readonly gazeDir = new THREE.Vector3();
  private readonly seatEyeVec = new THREE.Vector3();
  private readonly resizeObserver: ResizeObserver;
  private readonly anchor = new THREE.Vector3();
  private phase: HospitalPhase = 'outside';
  private floor: 0 | 1 = 0;
  private onStairs = false;
  private zone: TriggerZone | null = null;
  private activeRoom: HospitalRoom | null = null;
  private walk: Walk | null = null;
  private glide: CameraGlide | null = null;
  private consultingRoom: HospitalRoom | null = null;
  private nearbySeat: SeatSpot | null = null;
  private activeSeat: SeatSpot | null = null;
  private staffTarget: StaffTarget | null = null;
  private hovering = false;
  private inputLocked = false;
  private patientGender: 'male' | 'female' = 'male';
  private disposed = false;
  private lastTime = 0;

  constructor(private readonly canvas: HTMLCanvasElement, private readonly callbacks: HospitalCallbacks) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    const manager = new THREE.LoadingManager(() => {
      if (!this.disposed) callbacks.onReady();
    });
    const loader = new THREE.TextureLoader(manager);
    const materials = createMaterials(loader);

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
    const groundWing = buildClinicWings(this.scene, materials);
    const firstFloor = buildFirstFloor(this.scene, materials);
    this.roomDoors = [...groundWing.doors, ...firstFloor.doors];
    this.curtains = [...groundWing.curtains, ...firstFloor.curtains];
    this.nurses = new NurseCast(this.scene, this.curtains);
    this.staff = new StaffCast(this.scene, receptionist, [...groundWing.doctors, ...firstFloor.doctors]);
    this.entrance = new SlidingGlassDoor(materials);
    this.scene.add(this.entrance.group);
    this.crowd = new VisitorCrowd(this.scene);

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

    // The map is rendered once and reused: moving doors cast nothing and the staff barely leave their rest pose.
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;

    this.resizeObserver = new ResizeObserver(this.resize);
    this.resizeObserver.observe(canvas.parentElement ?? canvas);
    this.resize();
    this.renderer.setAnimationLoop(this.tick);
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

  /** Suspends movement and look while a form or modal is open. */
  setInputLocked(locked: boolean): void {
    this.inputLocked = locked;
    this.syncControls();
  }

  /** Sets patient gender for in-character gaze reactions (defaults to 'male'). */
  setPatientGender(gender: 'male' | 'female'): void {
    this.patientGender = gender;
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
    this.callbacks.onSeatPrompt?.(null);
    this.callbacks.onPlayerSeatChange?.(seat);
  }

  /** Stands the player back up beside their current seat or exam bed. */
  standUp(): void {
    if (!this.activeSeat) return;
    const standPos = this.activeSeat.standPos;
    this.activeSeat = null;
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

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.renderer.setAnimationLoop(null);
    this.resizeObserver.disconnect();
    this.controls.dispose();
    this.guide.clear();
    this.staff.dispose();
    this.nurses.dispose();
    disposeScene(this.scene);
    this.environment.dispose();
    this.renderer.dispose();
  }

  private readonly resize = () => {
    const host = this.canvas.parentElement ?? this.canvas;
    const width = Math.max(1, host.clientWidth);
    const height = Math.max(1, host.clientHeight);
    const maxDpr = width < 768 ? 1.25 : MAX_DPR;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, maxDpr));
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    // Widen the vertical field of view on portrait screens so the entrance still fits.
    this.camera.fov = width < height ? 78 : 64;
    this.camera.updateProjectionMatrix();
  };

  private readonly tick = (time: number) => {
    const dt = Math.min(0.05, this.lastTime ? (time - this.lastTime) / 1000 : 0.016);
    this.lastTime = time;

    if (this.walk) this.advanceWalk(this.walk, dt);
    else if (this.glide) this.advanceGlide(this.glide, dt);
    else if (this.activeSeat) {
      this.camera.position.lerp(this.seatEyeVec, Math.min(1, dt * 8));
      this.camera.rotation.order = 'YXZ';
      this.camera.rotation.y = this.controls.yaw;
      this.camera.rotation.x = this.controls.pitch;
    } else if (!this.consultingRoom) {
      this.controls.update(dt, this.activeColliders());
      this.updateElevation(this.controls.position);
      this.controls.applyTo(this.camera);
    }
    const player = this.controls.position;
    this.crowd.update(dt, { x: player.x, z: player.z, y: this.controls.floorY });
    const groundVisitors = this.crowd.visitors.filter((v) => v.y < 1.2);
    const groundPeople = this.floor === 0 && !this.onStairs ? [player, ...groundVisitors] : groundVisitors;
    this.entrance.update(dt, groundPeople);
    const player3D: FloorPerson = { x: player.x, z: player.z, y: this.controls.floorY };
    const doorPeople: FloorPerson[] = [player3D, ...this.crowd.visitors];
    for (const door of this.roomDoors) {
      const curtain = this.curtains.find((c) => c.roomCode === door.collider.id.slice(0, 3));
      door.update(dt, doorPeople, Boolean(curtain && curtain.currentProgress > 0.15));
    }

    // Nurses physically walk to the curtain track & pull curtains closed/open; doctors stand at bedside during exams.
    const examRooms = this.crowd.getExamRooms();
    if (this.activeSeat?.kind === 'bed' && this.activeSeat.roomCode) {
      examRooms.add(this.activeSeat.roomCode);
    }
    this.nurses.update(dt, time / 1000, examRooms, this.camera.position);
    for (const room of ROOMS) {
      this.staff.setRoomExamining(room.code, examRooms.has(room.code), room.couch, room.facing);
    }
    this.updateSeatPrompt(player);
    this.guide.update(dt, time / 1000);

    if (this.floor === 0) {
      if (this.phase === 'outside' && player.z < ENTRANCE.z - 0.6) this.setPhase('inside');
      else if (this.phase === 'inside' && player.z > ENTRANCE.z + 0.6) this.setPhase('outside');
    }
    this.updateZone(player);
    this.updateHover();
    this.updateGazeCallout(dt);
    this.staff.update(dt, time / 1000, this.camera.position);
    this.renderer.render(this.scene, this.camera);
    this.callbacks.onFrame({
      player,
      floor: this.floor,
      floorY: this.controls.floorY,
      yaw: this.controls.yaw,
      visitors: this.crowd.visitors,
      doorAnchor: this.projectDoor(),
    });
  };

  private updateElevation(p: Vec2): void {
    const insideRamp = onStairFootprint(p);
    if (!this.onStairs) {
      if (insideRamp) {
        const enteringFromBottom = this.floor === 0 && p.z <= STAIRCASE.startZ + 0.08 && p.z >= STAIRCASE.startZ - 0.9;
        const enteringFromTop = this.floor === 1 && p.z >= STAIRCASE.endZ - 0.08 && p.z <= STAIRCASE.endZ + 0.9;
        if (enteringFromBottom || enteringFromTop) {
          this.onStairs = true;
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
    } else {
      this.controls.floorY = this.floor === 1 ? FIRST_FLOOR_Y : 0;
    }
  }

  private activeColliders(): Collider[] {
    if (this.onStairs) {
      return [...STAIR_RAMP_COLLIDERS];
    }
    if (this.floor === 1) {
      const colliders = [...FIRST_FLOOR_COLLIDERS];
      for (const door of this.roomDoors) {
        if (door.collider.floor === 1 && !door.isPassable) colliders.push(door.collider);
      }
      return colliders;
    }
    const colliders = [...STATIC_COLLIDERS];
    if (!this.entrance.isPassable) colliders.push(ENTRANCE_DOOR_COLLIDER);
    for (const door of this.roomDoors) {
      if ((door.collider.floor ?? 0) === 0 && !door.isPassable) colliders.push(door.collider);
    }
    return colliders;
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
    const target = this.staff.pick(this.controls.position, this.controls.floorY, this.raycaster);
    if (target) this.engage(target);
    else if (!this.hitsEntrance(ndc)) return;
    else if (this.phase === 'outside') this.enter();
    else this.entrance.trigger(3);
  };

  private updateHover(): void {
    const { pointer, position, floorY } = this.controls;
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
      let bestDist = Infinity;
      for (const spot of SEAT_SPOTS) {
        if (spot.floor !== this.floor) continue;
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
    this.anchor.set(0, 1.95, ENTRANCE.z).project(this.camera);
    if (this.anchor.z > 1) return null;
    return {
      x: ((this.anchor.x + 1) / 2) * this.canvas.clientWidth,
      y: ((1 - this.anchor.y) / 2) * this.canvas.clientHeight,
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
