/**
 * Realistic modern reclining OB-GYN examination chair station for Room 103 (Gynecology):
 * - Headrest / pillow sits on the +Z (south / LEFT when viewed from the desk).
 * - U-curved front seat edge, knee/calf cradles, footrest, clinician stool, and stainless
 *   rolling Mayo instrument trolley sit on the -Z (north / RIGHT side, facing +Z).
 * - Modeled cleanly after the user's reference medical examination chairs.
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { BODY_SHAPES, SCULPT_HEIGHT } from './DoctorBodyProfiles';
import { ROOM_BACK_X, type SeatSpot } from './hospital-layout';
import type { HospitalMaterials } from './scene-kit';
import { footwear, VISITOR_BUILDS, type VisitorGender } from './visitor-builds';
import { buildPelvicModel } from './pelvic-model';
import { buildUrologyExamModel } from './urology-exam';
import type { VisitorBody } from './VisitorBodyRig';

export const GYN_FORCEPS = 'room-103-forceps';
export const GYN_SHORTS_COLOR = 0x194455;
const hookZ = -11.98;
/** Shared world coordinates for Room 103's examination station (single source of truth). */
export const GYN_STATION = {
  chair: { x: -13.45, z: -10.35 },
  // Facing -Z, the patient's left is the narrow aisle against the west wall.
  stand: { x: -14.18, z: -10.16 },
  change: { x: -ROOM_BACK_X + 0.61, z: hookZ },
  hanger: { x: -ROOM_BACK_X + 0.095, y: 1.27, z: hookZ },
  playerHanger: { x: -ROOM_BACK_X + 0.095, y: 1.27, z: hookZ - 0.55 },
  seatTopY: 0.72,
  backrestTiltRad: 0.62,
  backPivot: { y: 0.68, z: 0.27 },
  // Pad centre in backrest space. The pad itself is counter-rotated to stay level.
  armrest: { x: 0.36, y: 0.296, z: -0.183, width: 0.11, height: 0.052, depth: 0.44 },
  /** Pelvis centre for the reference adult, with seated clearance scaled to the rig. */
  patientPelvis: { x: -13.45, y: 0.888, z: -10.13 },
  /** Clinician hydraulic exam stool tucked close at the foot end (-Z) facing +Z toward the chair. */
  stool: { x: -13.45, z: -10.91 },
  /** Rolling stainless Mayo instrument trolley positioned right beside the doctor's stool. */
  trolley: { x: -12.58, z: -11.06 },
  /** Symmetric knee/calf cradle support centers relative to `chair` (wide & elevated, centered under adult calves). */
  cradleOffset: { x: 0.341, y: 1.071, z: -0.218 },
  cradle: { yaw: 0.48, pitch: 0.14, radius: 0.074, bevel: 0.006, length: 0.34 },
} as const;

export type ExamHook = Readonly<{
  x: number; y: number; z: number; yaw: number;
  name: string; room: '103' | '302'; player: boolean;
}>;

export const EXAM_HOOKS: readonly ExamHook[] = [
  { ...GYN_STATION.hanger, name: 'room-103-trouser-hanger', room: '103', yaw: 0, player: false },
  { ...GYN_STATION.playerHanger, name: 'room-103-player-hanger', room: '103', yaw: 0, player: true },
  // The north partition between the side chair and the supply cabinets faces +Z.
  ...[10.5, 11.16].map((x, i) => ({
    x, y: 1.27, z: -7.505, name: `room-302-hanger-${i + 1}`, room: '302' as const,
    yaw: -Math.PI / 2, player: true,
  })),
];

/** Leave room for the face when turning back toward the headrest. */
export function examView(seat: SeatSpot, pitch: number, eye: THREE.Vector3, yaw: number, privateExam: boolean) {
  const reclined = seat.roomCode === '103';
  const forward = Math.cos(yaw) * (reclined ? 1 : -1);
  const back = THREE.MathUtils.smoothstep(-forward, -0.25, 0.9);
  const lean = privateExam ? THREE.MathUtils.smoothstep(-pitch, 0.48, 1.08) * (1 - back) : 0;
  eye.copy(seat.eye);
  eye.y += (reclined ? 0.25 : 0.17) * back + (reclined ? 0 : 0.28) * lean;
  eye.z += (reclined ? -0.11 : -0.03) * back + (reclined ? -0.37 : 0.18) * lean;
  // Keep the crown of the taller avatar in frame at the downward limit.
  const lift = THREE.MathUtils.smoothstep(-pitch, 0.85, 1.15) * back;
  return pitch + (reclined ? -0.31 : 0.19) * lean + (reclined ? 0.16 : 0.09) * lift;
}

export function buildExamHook(m: HospitalMaterials, hook: ExamHook, floorY: number) {
  const chrome = m.steel;
  const chassisWhite = m.white;
  // Wall peg, trouser bar and two spring clips past the foot of the chair.
  const rack = new THREE.Group();
  rack.name = hook.name;
  rack.position.set(hook.x, floorY + hook.y, hook.z);
  rack.rotation.y = hook.yaw;
  const plate = new THREE.Mesh(new RoundedBoxGeometry(0.024, 0.14, 0.09, 2, 0.01), chassisWhite);
  plate.position.set(-0.084, 0.125, 0);
  const peg = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.12, 12), chrome);
  peg.rotation.z = Math.PI / 2;
  peg.position.set(-0.023, 0.135, 0);
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.021, 12, 8), chrome);
  knob.position.set(0.037, 0.135, 0);
  const wire = new THREE.Mesh(new THREE.TorusGeometry(0.032, 0.005, 8, 18, Math.PI * 1.5), chrome);
  wire.rotation.y = Math.PI / 2;
  wire.position.y = 0.112;
  const stemClip = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.06, 8), chrome);
  stemClip.position.y = 0.055;
  const bar = new THREE.Mesh(new RoundedBoxGeometry(0.03, 0.032, 0.4, 2, 0.008), m.oakPlain);
  bar.position.y = 0.025;
  rack.add(plate, peg, knob, wire, stemClip, bar);
  for (const side of [-1, 1]) {
    const clip = new THREE.Mesh(new RoundedBoxGeometry(0.058, 0.074, 0.04, 2, 0.006), chrome);
    clip.position.set(0, 0.004, side * 0.123);
    rack.add(clip);
  }
  return rack;
}

export interface GynecologyStationResult {
  group: THREE.Group;
  dispose: () => void;
}

/** Prevent opposite thighs from pulling the inseam across the open exam pose. */
export function fitExamTrousers(body: VisitorBody, gender: VisitorGender): () => void {
  const pants = body.root.children.filter((object): object is THREE.SkinnedMesh => object instanceof THREE.SkinnedMesh)[3];
  const original = pants.geometry;
  const geometry = original.clone();
  const position = geometry.getAttribute('position');
  const indices = geometry.getAttribute('skinIndex');
  const weights = geometry.getAttribute('skinWeight');
  const thighs = body.thighs.map(thigh => pants.skeleton.bones.indexOf(thigh));
  const scale = VISITOR_BUILDS[gender].height / SCULPT_HEIGHT;
  const crotch = VISITOR_BUILDS[gender].pelvis.crotchY;
  for (let i = 0; i < position.count; i++) {
    const y = position.getY(i) / scale;
    if (y <= 0.57 || y >= crotch) continue;
    const side = position.getX(i) < 0 ? 0 : 1;
    for (let c = 0; c < 4; c++) {
      if (indices.getComponent(i, c) !== thighs[1 - side]) continue;
      const transfer = weights.getComponent(i, c) * (1 - THREE.MathUtils.smoothstep(y, 0.67, crotch));
      for (let k = 0; k < 4; k++) {
        if (indices.getComponent(i, k) !== thighs[side]) continue;
        weights.setComponent(i, k, weights.getComponent(i, k) + transfer);
        weights.setComponent(i, c, weights.getComponent(i, c) - transfer);
        break;
      }
    }
  }
  pants.geometry = geometry;
  return () => { pants.geometry = original; geometry.dispose(); };
}

/** Keep the rig's welded trouser seat and skin weights. Separate the fabric and
 * skin at a complete ring so the two surfaces share every vertex at the hem. */
export function fitExamShorts(body: VisitorBody, skin: number, parent: THREE.Object3D, floorY: number, patientGender?: VisitorGender, station?: ExamHook) {
  const gender = patientGender ?? 'female';
  const player = station?.player ?? Boolean(patientGender);
  const scale = VISITOR_BUILDS[gender].height / SCULPT_HEIGHT;
  // VisitorBody batches skin, hair, top, trousers and footwear in that order.
  const [, , , pants, shoes] = body.root.children.filter((o): o is THREE.SkinnedMesh => o instanceof THREE.SkinnedMesh);
  const original = pants.geometry;
  const material = pants.material;
  const geometry = original.clone();
  const position = geometry.getAttribute('position');
  const index = geometry.getIndex()!;
  const rings = new Map<number, number[]>();
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i), b = index.getX(i + 1), c = index.getX(i + 2);
    const height = Math.min(position.getY(a), position.getY(b), position.getY(c)) / scale;
    const ring = rings.get(height) ?? [];
    ring.push(a, b, c);
    rings.set(height, ring);
  }
  const heights = [...rings.keys()].sort((a, b) => b - a);
  geometry.setIndex(heights.flatMap(y => rings.get(y)!));
  // As the trousers come up over the knees, let the skinned legs carry the
  // fabric. Moving the material boundary avoids a second mesh cutting through.
  function dressTo(waistHeight: number) {
    geometry.clearGroups();
    let start = 0;
    for (const y of heights) {
      const count = rings.get(y)!.length;
      const slot = y < waistHeight ? 3 : y >= 0.67 ? 0 : y >= 0.16 ? 1 : 2;
      const last = geometry.groups.at(-1);
      if (last?.materialIndex === slot) last.count += count;
      else geometry.addGroup(start, count, slot);
      start += count;
    }
  }
  const { legX } = BODY_SHAPES[gender];
  const { smoothstep } = THREE.MathUtils;
  const { crotchY } = VISITOR_BUILDS[gender].pelvis;
  const indices = geometry.getAttribute('skinIndex');
  const weights = geometry.getAttribute('skinWeight');
  const thighs = body.thighs.map(thigh => pants.skeleton.bones.indexOf(thigh));
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i) / scale;
    const y = position.getY(i) / scale;
    const z = position.getZ(i) / scale;
    if (y < 0.24) {
      // Taper the trouser break into a soft ankle cuff.
      const centre = Math.sign(x) * legX;
      const taper = smoothstep(y, 0.09, 0.24);
      position.setX(i, (centre + (x - centre) * (0.76 + 0.24 * taper)) * scale);
      position.setZ(i, z * (0.66 + 0.34 * taper) * scale);
    }
    if (y > 0.57 && y < crotchY) {
      // The walking rig blends both legs at the inseam. Keep each exposed
      // thigh on its own bone and let the weights meet again inside the shorts.
      const side = x < 0 ? 0 : 1;
      for (let c = 0; c < 4; c++) {
        if (indices.getComponent(i, c) !== thighs[1 - side]) continue;
        const transfer = weights.getComponent(i, c) * (1 - smoothstep(y, 0.67, crotchY));
        for (let k = 0; k < 4; k++) {
          if (indices.getComponent(i, k) !== thighs[side]) continue;
          weights.setComponent(i, k, weights.getComponent(i, k) + transfer);
          weights.setComponent(i, c, weights.getComponent(i, c) - transfer);
          break;
        }
      }
    }
    if (y < 0.62) continue;
    // Compress the front fold for deep hip flexion. Ease the waistband into
    // the inner curve of the rolled shirt hem, leaving the seat sculpt intact.
    const fold = smoothstep(z, -0.025, 0.07) * smoothstep(y, 0.62, 0.804) * (1 - smoothstep(y, 0.805, 0.9));
    const band = smoothstep(y, 0.88, 0.94) * (1 - smoothstep(y, 0.94, 0.998));
    const radius = ((Math.abs(x) / 0.182) ** 2.3 + (Math.abs(z + 0.0155) / 0.118) ** 2.3) ** (1 / 2.3);
    const fit = band > 0 ? band * (1 / radius - 1) : 0;
    position.setXYZ(i, x * (1 + fit) * scale, (y - 0.038 * fold) * scale,
      (z + (z + 0.0155) * fit - 0.049 * fold) * scale);
  }
  geometry.computeVertexNormals();
  const coveredColor = station?.room === '302' ? GYN_SHORTS_COLOR : skin;
  const cloth = new THREE.MeshStandardMaterial({ color: coveredColor, roughness: 0.88 });
  const bare = new THREE.MeshStandardMaterial({ color: skin, roughness: 0.78 });
  const white = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.95 });
  pants.geometry = geometry;
  pants.material = [cloth, bare, white, Array.isArray(material) ? material[0] : material];
  shoes.visible = false;
  const slippers = body.feet.map((foot, i) => {
    const side = i === 0 ? -1 : 1;
    const sole = footwear(gender, side, false).translate(-side * legX, -0.08, 0);
    // Round the heel into the soft ankle cuff, leaving the toes full length.
    const p = sole.getAttribute('position');
    for (let j = 0; j < p.count; j++) {
      if (p.getZ(j) < 0) p.setZ(j, p.getZ(j) * 0.71);
    }
    sole.computeVertexNormals();
    const slipper = new THREE.Mesh(sole.scale(scale, scale, scale), white);
    foot.add(slipper);
    return slipper;
  });
  // Reuse this patient's original geometry and material in the unposed bind pose.
  // Only the exam outfit owns temporary GPU resources.
  const hanging = new THREE.Mesh(original, material);
  hanging.name = `room-${station?.room ?? '103'}-${player ? 'player-' : ''}trousers`;
  hanging.castShadow = true;
  hanging.rotation.y = (station?.yaw ?? 0) - Math.PI / 2;
  parent.add(hanging);
  const { change } = GYN_STATION;
  const hanger = station ?? (player ? GYN_STATION.playerHanger : GYN_STATION.hanger);
  const waist = (VISITOR_BUILDS[gender].hem + 0.055) * scale;
  const { lerp } = THREE.MathUtils;
  // Play forward to hang up the trousers and in reverse to put them back on.
  function moveTrousers(t: number) {
    const lift = smoothstep(t, 0.36, 0.82);
    const gather = smoothstep(t, 0, 0.36) - lift;
    // Switch to the rig as the gathered fabric reaches the front of the knees.
    hanging.visible = t > 0.49;
    dressTo(hanging.visible ? 0 : lerp(1, 0.61, smoothstep(t, 0, 0.36)));
    const size = body.root.scale;
    hanging.scale.set(size.x * lerp(1.04, 0.90, lift), size.y * (1 - gather * 0.46),
      size.z * lerp(1.06, 0.22, lift));
    const top = lerp(waist * size.y, hanger.y, lift) - gather * 0.34;
    hanging.position.set(lerp(change.x, hanger.x, lift) - gather * 0.14,
      floorY + top - waist * hanging.scale.y, hanger.z);
  }
  moveTrousers(1);

  const armrest = parent.getObjectByName('room-103-armrest-hinge');
  const supports = parent.getObjectByName('room-103-cradle-hinge');
  function foldChair(progress: number) {
    if (player || station?.room === '302') return;
    if (armrest) armrest.rotation.x = 1.45 * smoothstep(progress, 0.08, 0.4);
    if (supports) supports.rotation.x = -1.34 * smoothstep(progress, 0, 0.33);
  }

  function poseChange(t: number) {
    foldChair(t);
    moveTrousers(t);
    const grip = smoothstep(t, 0, 0.11) - smoothstep(t, 0.82, 1);
    const bend = smoothstep(t, 0, 0.36) - smoothstep(t, 0.36, 0.72);
    body.chest.rotation.x = 0.74 * bend;
    body.head.rotation.x = 0.33 * bend;
    for (const i of [0, 1] as const) {
      body.thighs[i].rotation.x = -0.55 * bend;
      body.shins[i].rotation.x = 1.1 * bend;
      body.feet[i].rotation.x = -0.55 * bend;
    }
    body.plantFeet();
    // Solve both arms to the moving waistband in chest space. Keep the elbows
    // outside the torso when the hands pass the hips.
    for (const i of [0, 1] as const) {
      const side = i ? 1 : -1;
      const arm = body.arms[i], forearm = body.forearms[i];
      const palm = new THREE.Vector3(-side * 0.015, -0.262 - 0.09 * BODY_SHAPES.female.handScale, 0.028)
        .applyAxisAngle(new THREE.Vector3(0, 0, 1), side * VISITOR_BUILDS.female.armTilt).multiplyScalar(scale);
      const target = new THREE.Vector3(side * 0.17 * scale, waist, 0);
      body.chest.worldToLocal(hanging.localToWorld(target)).sub(arm.position);
      const upper = forearm.position.length(), lower = palm.length();
      const distance = Math.min(target.length(), upper + lower);
      const along = (distance ** 2 + upper ** 2 - lower ** 2) / (2 * distance);
      const axis = target.clone().normalize();
      const outward = new THREE.Vector3(side * 0.45, -axis.z, axis.y);
      outward.addScaledVector(axis, -axis.dot(outward)).normalize();
      const elbow = axis.multiplyScalar(along).addScaledVector(outward, Math.sqrt(Math.max(0, upper ** 2 - along ** 2)));
      const shoulder = new THREE.Quaternion().setFromUnitVectors(forearm.position.clone().normalize(), elbow.clone().normalize());
      const wrist = new THREE.Quaternion().setFromUnitVectors(palm.normalize(), target.sub(elbow).normalize());
      arm.quaternion.slerp(shoulder, grip);
      forearm.quaternion.slerp(wrist.premultiply(shoulder.invert()), grip);
    }
  }

  let model: ReturnType<typeof buildPelvicModel> | ReturnType<typeof buildUrologyExamModel> | undefined;
  let currentPose: 'covered' | 'standing' | 'exam' = 'covered';
  function setExamPose(pose: typeof currentPose, circumcised: boolean) {
    if (!patientGender || !station || (!player && pose === 'standing')) return;
    if (pose !== currentPose) {
      // Each pose has a different skinned surface. Never reuse a chair fit in the mirror.
      model?.dispose();
      model = undefined;
      currentPose = pose;
      cloth.color.setHex(pose === 'covered' ? coveredColor : skin);
      if (pose !== 'covered') {
        const fit = pose === 'standing' ? 'standing' : station.room === '103' ? 'reclined' : 'supine';
        model = player && pose === 'exam' && patientGender === 'male'
          ? buildUrologyExamModel(body, pants, skin, circumcised, station.room === '103')
          : buildPelvicModel(body, pants, patientGender, skin, fit, circumcised);
        model.alignToSurface();
      }
    }
  }

  function restore() {
    model?.dispose();
    foldChair(0);
    hanging.removeFromParent();
    pants.geometry = original;
    pants.material = material;
    shoes.visible = true;
    for (const slipper of slippers) {
      slipper.removeFromParent();
      slipper.geometry.dispose();
    }
    geometry.dispose();
    cloth.dispose();
    bare.dispose();
    white.dispose();
  }
  return {
    poseChange, foldChair, restore, setExamPose, station,
    get urologyContactTarget() {
      return model && 'contactTarget' in model ? model.contactTarget : undefined;
    },
    get urologyInspectionTarget() {
      return model && 'contactTarget' in model ? model.inspectionTarget : undefined;
    },
    updateUrologyExam(dt: number, contact: boolean) {
      return model && 'contactTarget' in model ? model.update(dt, contact) : false;
    },
  };
}

/** Solve in metres relative to the chair, with +Z pointing towards the feet
 * (the patient's root turns 180 degrees in the room). Only run on entry. */
export function seatGynPatient(body: VisitorBody, gender: VisitorGender, floorY: number) {
  const { chair, patientPelvis, seatTopY, armrest, backPivot, backrestTiltRad: tilt, cradle, cradleOffset } = GYN_STATION;
  const { root, pelvis, chest } = body;
  const build = VISITOR_BUILDS[gender];
  const scale = build.height / SCULPT_HEIGHT;
  const size = root.scale.x * scale;
  root.position.set(patientPelvis.x, floorY + seatTopY, patientPelvis.z);
  root.rotation.set(0, Math.PI, 0, 'YXZ');
  // Taller rigs meet the cradles with less hip flexion and need a little more seat clearance.
  pelvis.position.set(0, patientPelvis.y - seatTopY + 0.027 * (root.scale.y - 1), 0);
  pelvis.rotation.set(-tilt, 0, 0);
  chest.rotation.set(0, 0, 0);

  const padTop = backPivot.y + armrest.y * Math.cos(tilt) - armrest.z * Math.sin(tilt) + armrest.height / 2;
  const padZ = backPivot.z + armrest.y * Math.sin(tilt) + armrest.z * Math.cos(tilt);
  const origin = new THREE.Vector3(0, seatTopY + pelvis.position.y * root.scale.y, chair.z - patientPelvis.z);
  const joint = (p: THREE.Vector3) => p.clone().applyQuaternion(pelvis.quaternion).multiplyScalar(root.scale.y).add(origin);
  for (const i of [0, 1] as const) {
    const side = i === 0 ? -1 : 1;
    const arm = body.arms[i], forearm = body.forearms[i];
    const shoulder = joint(arm.position.clone().add(chest.position));
    // Leave the fingertips just inside the rounded front edge. Solve the
    // lateral reach from the actual upper arm length, including its bind tilt.
    const dy = padTop + 0.0363 * size - shoulder.y;
    const dz = -padZ + armrest.depth / 2 - 0.025 - 0.414 * size - shoulder.z;
    const reach = forearm.position.length() * root.scale.x;
    const dx = side * Math.sqrt(Math.max(0, reach ** 2 - dy ** 2 - dz ** 2));
    const upper = new THREE.Vector3(dx, dy, dz).applyQuaternion(pelvis.quaternion.clone().invert());
    arm.quaternion.setFromUnitVectors(forearm.position.clone().normalize(), upper.normalize());
    const yaw = Math.atan2(side * armrest.x - shoulder.x - dx, 0.33 * size);
    // Undo the sculpt's outward arm tilt and lay the little-finger edge flat.
    forearm.quaternion.setFromEuler(new THREE.Euler(-Math.PI / 2 + 0.0062, yaw, -side * build.armTilt, 'YXZ'))
      .premultiply(pelvis.quaternion.clone().multiply(arm.quaternion).invert());

    // Intersect the calf support line with a sphere of radius hip-to-knee.
    // The shin then follows the channel regardless of the patient's height.
    const thigh = body.thighs[i], shin = body.shins[i];
    const hip = joint(thigh.position);
    const channel = new THREE.Quaternion().setFromEuler(new THREE.Euler(cradle.pitch, side * cradle.yaw, 0, 'YXZ'));
    const centre = new THREE.Vector3(side * cradleOffset.x, cradleOffset.y, -cradleOffset.z);
    const knee = hip.clone().sub(centre).applyQuaternion(channel.clone().invert());
    // Common tangent to the back of the calf and the narrower slipper heel.
    const height = 0.08145 * size - (cradle.radius - cradle.bevel);
    const length = shin.position.length() * root.scale.y;
    const advance = Math.sqrt(Math.max(0, length ** 2 - knee.x ** 2 - (knee.y - height) ** 2));
    knee.set(0, height, knee.z + advance).applyQuaternion(channel).add(centre).sub(hip);
    const thighRotation = new THREE.Quaternion().setFromEuler(new THREE.Euler(
      -Math.PI / 2 - Math.asin(knee.y / length), Math.atan2(knee.x, knee.z), 0, 'YXZ',
    ));
    thigh.quaternion.copy(pelvis.quaternion).invert().multiply(thighRotation);
    shin.rotation.set(0.064 - Math.PI / 2, 0, 0);
    shin.quaternion.premultiply(channel).premultiply(thighRotation.invert());
    body.feet[i].rotation.set(-0.06, 0, 0);
  }
  // Blend the solved, size-specific pose through a seated turn to a planted stance.
  const seatedY = pelvis.position.y;
  const limbs = [...body.thighs, ...body.shins, ...body.feet, ...body.arms, ...body.forearms];
  const seated = limbs.map(bone => bone.quaternion.clone());
  const bent = limbs.map((_, i) => new THREE.Quaternion().setFromEuler(
    new THREE.Euler(i < 2 ? -1.45 : i < 4 ? 1.45 : i < 6 ? 0 : -0.28, 0, 0),
  ));
  const neutral = new THREE.Quaternion();
  return (progress: number) => {
    const { smoothstep, lerp } = THREE.MathUtils;
    const turn = smoothstep(progress, 0.08, 0.76);
    const sitUp = smoothstep(progress, 0, 0.5);
    const rise = smoothstep(progress, 0.52, 1);
    const slide = smoothstep(progress, 0.24, 1);
    const { stand } = GYN_STATION;
    root.rotation.y = Math.PI + turn * Math.PI / 2;
    root.position.set(lerp(patientPelvis.x, stand.x, slide), floorY + seatTopY * (1 - slide),
      lerp(patientPelvis.z, stand.z, slide));
    pelvis.rotation.x = -tilt * (1 - sitUp);
    limbs.forEach((bone, i) => bone.quaternion.copy(seated[i]).slerp(bent[i], sitUp).slerp(neutral, rise));
    body.plantFeet();
    const hipY = lerp(seatTopY + seatedY * root.scale.y, pelvis.position.y * root.scale.y, rise ** 2);
    pelvis.position.y = (floorY + hipY - root.position.y) / root.scale.y;
    body.head.rotation.x = 0.18 * (1 - sitUp);
  };
}

/** Builds a curved matte-white padded U-channel leg cradle aligned along the calf axis. */
function createLegCradleGeometry(): THREE.ExtrudeGeometry {
  const outer = new THREE.Shape();
  const { radius: rIn, bevel, length } = GYN_STATION.cradle;
  const rOut = rIn + 0.016;
  const segs = 14;
  for (let i = 0; i <= segs; i += 1) {
    const a = -Math.PI * 0.86 + (i / segs) * Math.PI * 0.72;
    const x = Math.cos(a) * rOut;
    const y = Math.sin(a) * rOut;
    if (i === 0) outer.moveTo(x, y);
    else outer.lineTo(x, y);
  }
  for (let i = segs; i >= 0; i -= 1) {
    const a = -Math.PI * 0.86 + (i / segs) * Math.PI * 0.72;
    outer.lineTo(Math.cos(a) * rIn, Math.sin(a) * rIn);
  }
  outer.closePath();
  const geom = new THREE.ExtrudeGeometry(outer, {
    depth: length,
    bevelEnabled: true,
    bevelThickness: 0.014,
    bevelSize: bevel,
    bevelSegments: 2,
  });
  geom.translate(0, 0, -length / 2);
  return geom;
}

/** Builds a compact shortened medical seat cushion ending right under the pelvis,
 * with a shallow U-curve cutout on the -Z front edge so the clinician stool clears cleanly. */
function createSeatCushionGeometry(): THREE.ExtrudeGeometry {
  const s = new THREE.Shape();
  const hw = 0.3;
  const yBack = -0.28; // Maps to +Z = +0.28 (under backrest pivot) after rotateX(-PI/2)
  const yFront = 0.02; // Maps to -Z = -0.02 (front edge, 26 cm shorter) after rotateX(-PI/2)
  const notchHW = 0.12;
  const notchDepth = 0.07;
  // Local XY will rotateX(-PI/2) so +Y in 2D shape becomes -Z (front edge facing doctor stool).
  s.moveTo(-hw + 0.06, yBack);
  s.lineTo(hw - 0.06, yBack);
  s.quadraticCurveTo(hw, yBack, hw, yBack + 0.06);
  s.lineTo(hw, yFront - 0.045);
  s.quadraticCurveTo(hw, yFront, hw - 0.045, yFront);
  s.lineTo(notchHW, yFront);
  s.quadraticCurveTo(notchHW * 0.78, yFront - notchDepth, 0, yFront - notchDepth);
  s.quadraticCurveTo(-notchHW * 0.78, yFront - notchDepth, -notchHW, yFront);
  s.lineTo(-hw + 0.045, yFront);
  s.quadraticCurveTo(-hw, yFront, -hw, yFront - 0.045);
  s.lineTo(-hw, yBack + 0.06);
  s.quadraticCurveTo(-hw, yBack, -hw + 0.06, yBack);

  const geom = new THREE.ExtrudeGeometry(s, {
    depth: 0.1,
    bevelEnabled: true,
    bevelThickness: 0.022,
    bevelSize: 0.02,
    bevelSegments: 3,
  });
  geom.rotateX(-Math.PI / 2);
  return geom;
}

export function buildGynecologyStation(
  m: HospitalMaterials,
  floorY = 0,
): GynecologyStationResult {
  const group = new THREE.Group();
  const ownedGeoms: THREE.BufferGeometry[] = [];
  const ownedMats: THREE.Material[] = [];

  const track = <T extends THREE.BufferGeometry>(g: T): T => {
    ownedGeoms.push(g);
    return g;
  };
  const mat = <T extends THREE.Material>(material: T): T => {
    ownedMats.push(material);
    return material;
  };

  // Reference upholstery & hardware materials
  const upholstery = mat(new THREE.MeshStandardMaterial({ color: '#9cb6ea', roughness: 0.4, metalness: 0.04 }));
  const chassisWhite = mat(new THREE.MeshStandardMaterial({ color: '#e5e7eb', roughness: 0.48, metalness: 0.08 }));
  const cradleWhite = mat(new THREE.MeshStandardMaterial({ color: '#f1f5f9', roughness: 0.42, metalness: 0.05 }));
  const darkTrim = mat(new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.65, metalness: 0.1 }));
  const lampGlow = mat(new THREE.MeshStandardMaterial({
    color: '#ffffff',
    emissive: '#fffbeb',
    emissiveIntensity: 1.5,
    roughness: 0.25,
  }));
  const sterileMat = mat(new THREE.MeshStandardMaterial({ color: '#bae6fd', roughness: 0.9 }));
  const gauzeMat = mat(new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.92 }));
  const amberMat = mat(new THREE.MeshStandardMaterial({ color: '#92400e', roughness: 0.28, metalness: 0.05 }));
  const chrome = m.steel;

  for (const hook of EXAM_HOOKS.filter(h => h.room === '103')) {
    const rack = buildExamHook(m, hook, floorY);
    rack.traverse(part => { if (part instanceof THREE.Mesh) track(part.geometry); });
    group.add(rack);
  }

  const chair = new THREE.Group();
  chair.position.set(GYN_STATION.chair.x, floorY, GYN_STATION.chair.z);

  // 1. Compact pedestal base plate with 4 rounded leveling feet resting cleanly on Y = 0
  // Narrowed to 0.46 m wide so the clinician's spread legs and feet clear both sides on the floor.
  const basePlate = new THREE.Mesh(track(new RoundedBoxGeometry(0.46, 0.055, 0.56, 2, 0.02)), chassisWhite);
  basePlate.position.set(0, 0.052, 0.22);
  basePlate.castShadow = true;
  basePlate.receiveShadow = true;
  chair.add(basePlate);

  for (const sx of [-0.18, 0.18]) {
    for (const sz of [0.0, 0.44]) {
      const foot = new THREE.Mesh(track(new THREE.CylinderGeometry(0.055, 0.06, 0.04, 16)), chassisWhite);
      foot.position.set(sx, 0.02, sz);
      chair.add(foot);
      const pad = new THREE.Mesh(track(new THREE.CylinderGeometry(0.05, 0.052, 0.012, 16)), darkTrim);
      pad.position.set(sx, 0.006, sz);
      chair.add(pad);
    }
  }

  // Central hydraulic column + compact under-seat steel frame recessed behind the front edge
  const column = new THREE.Mesh(track(new RoundedBoxGeometry(0.26, 0.48, 0.32, 2, 0.03)), chassisWhite);
  column.position.set(0, 0.31, 0.12);
  column.castShadow = true;
  chair.add(column);

  const subFrame = new THREE.Mesh(track(new RoundedBoxGeometry(0.54, 0.14, 0.28, 2, 0.02)), chassisWhite);
  subFrame.position.set(0, 0.56, 0.14);
  chair.add(subFrame);

  // Stainless steel under-pan tray recessed beneath the shortened seat notch
  const underPan = new THREE.Mesh(track(new THREE.BoxGeometry(0.22, 0.032, 0.14)), chrome);
  underPan.position.set(0, 0.6, 0.02);
  chair.add(underPan);

  // 2. Shortened U-notched periwinkle seat cushion (top surface sits right at Y = 0.72,
  // front bay left completely open without a blocking lower footrest panel).
  const seatMesh = new THREE.Mesh(track(createSeatCushionGeometry()), upholstery);
  seatMesh.position.set(0, 0.6, 0.0);
  seatMesh.castShadow = true;
  seatMesh.receiveShadow = true;
  chair.add(seatMesh);

  // 3. Reclined backrest + rounded headrest / pillow on the +Z (LEFT from desk!) side
  const backPivot = new THREE.Group();
  backPivot.position.set(0, GYN_STATION.backPivot.y, GYN_STATION.backPivot.z);
  backPivot.rotation.x = GYN_STATION.backrestTiltRad;

  const backrest = new THREE.Mesh(track(new RoundedBoxGeometry(0.6, 0.76, 0.105, 3, 0.045)), upholstery);
  backrest.position.set(0, 0.39, 0.04);
  backrest.castShadow = true;
  backrest.receiveShadow = true;
  backPivot.add(backrest);

  const backShell = new THREE.Mesh(track(new RoundedBoxGeometry(0.56, 0.7, 0.04, 2, 0.02)), chassisWhite);
  backShell.position.set(0, 0.38, 0.1);
  backPivot.add(backShell);

  const headrest = new THREE.Mesh(track(new RoundedBoxGeometry(0.36, 0.2, 0.11, 3, 0.048)), upholstery);
  headrest.position.set(0, 0.87, 0.025);
  headrest.castShadow = true;
  backPivot.add(headrest);

  // Padded side armrests mounted cleanly beside the reclined backrest
  const pad = GYN_STATION.armrest;
  for (const side of [-1, 1] as const) {
    const armPad = new THREE.Mesh(track(new RoundedBoxGeometry(pad.width, pad.height, pad.depth, 3, 0.022)), upholstery);
    armPad.position.set(side * pad.x, pad.y, pad.z);
    armPad.rotation.x = -GYN_STATION.backrestTiltRad;
    armPad.castShadow = true;
    // Keep the post attached to the underside of the level pad and bolt it
    // laterally into the reclining backrest.
    const post = new THREE.Mesh(track(new THREE.CylinderGeometry(0.018, 0.02, 0.22, 12)), chrome);
    post.position.set(0, -pad.height / 2 - 0.109, pad.depth / 2 - 0.09);
    const bolt = new THREE.Mesh(track(new THREE.CylinderGeometry(0.018, 0.018, 0.1, 12)), chrome);
    bolt.rotation.z = Math.PI / 2;
    bolt.position.set(-side * 0.05, post.position.y - 0.09, post.position.z);
    armPad.add(post, bolt);
    if (side < 0) {
      const hinge = new THREE.Group();
      hinge.name = 'room-103-armrest-hinge';
      hinge.position.copy(armPad.position);
      const pivot = new THREE.Vector3(0, bolt.position.y, bolt.position.z).applyQuaternion(armPad.quaternion);
      hinge.position.add(pivot);
      armPad.position.copy(pivot).negate();
      hinge.add(armPad);
      backPivot.add(hinge);
    } else {
      backPivot.add(armPad);
    }
  }
  chair.add(backPivot);

  // 4. Swept side-mounted chrome arms + elevated, wide-spread white padded knee/calf cradles
  const cradleGeom = track(createLegCradleGeometry());
  const cradleHinge = new THREE.Group();
  cradleHinge.name = 'room-103-cradle-hinge';
  cradleHinge.position.set(0, 0.58, 0.08);
  const supports = new THREE.Group();
  supports.position.copy(cradleHinge.position).negate();
  cradleHinge.add(supports);
  chair.add(cradleHinge);
  for (const side of [-1, 1] as const) {
    const railClamp = new THREE.Mesh(track(new THREE.BoxGeometry(0.045, 0.08, 0.12)), chrome);
    railClamp.position.set(side * 0.29, 0.58, 0.08);
    chair.add(railClamp);

    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.29, 0.58, 0.08),
      new THREE.Vector3(side * 0.39, 0.72, -0.02),
      new THREE.Vector3(side * 0.38, 0.86, -0.12),
      new THREE.Vector3(side * GYN_STATION.cradleOffset.x, GYN_STATION.cradleOffset.y - 0.104, GYN_STATION.cradleOffset.z),
    ]);
    const armTube = new THREE.Mesh(track(new THREE.TubeGeometry(curve, 18, 0.016, 10, false)), chrome);
    armTube.castShadow = true;
    supports.add(armTube);

    const collar = new THREE.Mesh(track(new THREE.CylinderGeometry(0.026, 0.026, 0.036, 12)), darkTrim);
    collar.position.set(side * GYN_STATION.cradleOffset.x, GYN_STATION.cradleOffset.y - 0.104, GYN_STATION.cradleOffset.z);
    supports.add(collar);

    const cradle = new THREE.Mesh(cradleGeom, cradleWhite);
    cradle.position.set(side * GYN_STATION.cradleOffset.x, GYN_STATION.cradleOffset.y, GYN_STATION.cradleOffset.z);
    cradle.rotation.set(-GYN_STATION.cradle.pitch, -side * GYN_STATION.cradle.yaw, 0, 'YXZ');
    cradle.castShadow = true;
    supports.add(cradle);
  }

  // Side coiled hand-pendant controller + wired dual-pedal foot switch on floor
  const pendant = new THREE.Mesh(track(new RoundedBoxGeometry(0.055, 0.14, 0.028, 2, 0.008)), cradleWhite);
  pendant.position.set(0.32, 0.56, 0.16);
  chair.add(pendant);

  const footSwitch = new THREE.Mesh(track(new RoundedBoxGeometry(0.26, 0.048, 0.16, 2, 0.014)), chassisWhite);
  footSwitch.position.set(0.56, 0.024, -0.38);
  footSwitch.rotation.y = -0.35;
  chair.add(footSwitch);
  for (const px of [-0.065, 0.065]) {
    const pedal = new THREE.Mesh(track(new RoundedBoxGeometry(0.09, 0.022, 0.1, 2, 0.008)), darkTrim);
    pedal.position.set(0.56 + Math.cos(-0.35) * px, 0.05, -0.38 - Math.sin(-0.35) * px);
    pedal.rotation.set(0.14, -0.35, 0);
    chair.add(pedal);
  }

  const cableCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.22, 0.04, 0.04),
    new THREE.Vector3(0.4, 0.012, -0.18),
    new THREE.Vector3(0.52, 0.016, -0.31),
  ]);
  chair.add(new THREE.Mesh(track(new THREE.TubeGeometry(cableCurve, 12, 0.006, 6, false)), darkTrim));

  // 5. Articulated overhead ring examination lamp arching beside the chair
  const lampPost = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.48, 0.0, 0.78),
    new THREE.Vector3(-0.48, 1.55, 0.78),
    new THREE.Vector3(-0.44, 1.98, 0.08),
    new THREE.Vector3(-0.18, 2.04, -0.22),
    new THREE.Vector3(0, 1.84, -0.42),
  ]);
  chair.add(new THREE.Mesh(track(new THREE.TubeGeometry(lampPost, 28, 0.02, 10, false)), chassisWhite));
  const lampBase = new THREE.Mesh(track(new THREE.CylinderGeometry(0.16, 0.18, 0.04, 18)), chassisWhite);
  lampBase.position.set(-0.48, 0.02, 0.78);
  chair.add(lampBase);
  const lampHead = new THREE.Mesh(track(new THREE.TorusGeometry(0.13, 0.022, 10, 24)), chassisWhite);
  lampHead.position.set(0, 1.8, -0.44);
  lampHead.rotation.set(Math.PI / 2 - 0.38, 0, 0);
  chair.add(lampHead);
  const lampRing = new THREE.Mesh(track(new THREE.TorusGeometry(0.118, 0.012, 8, 24)), lampGlow);
  lampRing.position.set(0, 1.785, -0.446);
  lampRing.rotation.set(Math.PI / 2 - 0.38, 0, 0);
  chair.add(lampRing);

  group.add(chair);

  // 6. Separate padded hydraulic clinician exam stool at the foot end (-Z) facing +Z
  const stool = new THREE.Group();
  stool.position.set(GYN_STATION.stool.x, floorY, GYN_STATION.stool.z);
  const stem = new THREE.Mesh(track(new THREE.CylinderGeometry(0.026, 0.03, 0.36, 14)), chrome);
  stem.position.y = 0.25;
  stool.add(stem);
  const cushion = new THREE.Mesh(track(new THREE.CylinderGeometry(0.2, 0.19, 0.075, 24)), upholstery);
  cushion.position.y = 0.455;
  cushion.castShadow = true;
  stool.add(cushion);
  const backBar = new THREE.Mesh(track(new THREE.CapsuleGeometry(0.014, 0.28, 4, 8)), chrome);
  backBar.position.set(0, 0.62, -0.2);
  stool.add(backBar);
  const lumbar = new THREE.Mesh(track(new RoundedBoxGeometry(0.28, 0.14, 0.045, 2, 0.018)), upholstery);
  lumbar.position.set(0, 0.77, -0.19);
  stool.add(lumbar);
  for (let i = 0; i < 5; i += 1) {
    const a = (i * Math.PI * 2) / 5;
    const spoke = new THREE.Mesh(track(new THREE.CapsuleGeometry(0.014, 0.21, 4, 8).rotateX(Math.PI / 2)), chrome);
    spoke.position.set(Math.sin(a) * 0.12, 0.07, Math.cos(a) * 0.12);
    spoke.rotation.y = a;
    const wheel = new THREE.Mesh(track(new THREE.SphereGeometry(0.024, 10, 6)), darkTrim);
    wheel.position.set(Math.sin(a) * 0.22, 0.024, Math.cos(a) * 0.22);
    stool.add(spoke, wheel);
  }
  group.add(stool);

  // 7. Rolling stainless steel Mayo instrument trolley beside the doctor's stool
  const trolley = new THREE.Group();
  trolley.position.set(GYN_STATION.trolley.x, floorY, GYN_STATION.trolley.z);
  const tw = 0.56;
  const td = 0.4;
  const th = 0.84;

  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const leg = new THREE.Mesh(track(new THREE.CylinderGeometry(0.013, 0.013, th - 0.04, 10)), chrome);
      leg.position.set(sx * (tw / 2 - 0.02), th / 2 + 0.02, sz * (td / 2 - 0.02));
      const caster = new THREE.Mesh(track(new THREE.SphereGeometry(0.025, 10, 6)), darkTrim);
      caster.position.set(sx * (tw / 2 - 0.02), 0.025, sz * (td / 2 - 0.02));
      trolley.add(leg, caster);
    }
  }
  const lowerShelf = new THREE.Mesh(track(new THREE.BoxGeometry(tw, 0.022, td)), chrome);
  lowerShelf.position.y = 0.26;
  const topTray = new THREE.Mesh(track(new THREE.BoxGeometry(tw, 0.028, td)), chrome);
  topTray.position.y = th;
  topTray.castShadow = true;
  topTray.receiveShadow = true;
  trolley.add(lowerShelf, topTray);

  // Raised rim rails around the top stainless tray
  for (const sz of [-1, 1]) {
    const rim = new THREE.Mesh(track(new THREE.BoxGeometry(tw + 0.01, 0.032, 0.012)), chrome);
    rim.position.set(0, th + 0.026, sz * (td / 2));
    trolley.add(rim);
  }
  for (const sx of [-1, 1]) {
    const rim = new THREE.Mesh(track(new THREE.BoxGeometry(0.012, 0.032, td)), chrome);
    rim.position.set(sx * (tw / 2), th + 0.026, 0);
    trolley.add(rim);
  }

  // Sterile blue mat & stocked clinical examination instruments on top tray
  const drapeSheet = new THREE.Mesh(track(new THREE.BoxGeometry(0.36, 0.004, 0.28)), sterileMat);
  drapeSheet.position.set(-0.07, th + 0.016, 0);
  trolley.add(drapeSheet);

  // Sterile folded gauze stack + steel cotton jar + amber antiseptic bottle
  const gauzeStack = new THREE.Mesh(track(new RoundedBoxGeometry(0.11, 0.036, 0.09, 1, 0.006)), gauzeMat);
  gauzeStack.position.set(0.18, th + 0.032, 0.09);
  const cottonJar = new THREE.Mesh(track(new THREE.CylinderGeometry(0.042, 0.042, 0.095, 14)), chrome);
  cottonJar.position.set(0.18, th + 0.062, -0.06);
  const jarKnob = new THREE.Mesh(track(new THREE.SphereGeometry(0.012, 8, 6)), chrome);
  jarKnob.position.set(0.18, th + 0.118, -0.06);
  const bottle = new THREE.Mesh(track(new THREE.CylinderGeometry(0.028, 0.03, 0.11, 12)), amberMat);
  bottle.position.set(0.08, th + 0.07, -0.11);
  const bottleCap = new THREE.Mesh(track(new THREE.CylinderGeometry(0.014, 0.014, 0.026, 10)), gauzeMat);
  bottleCap.position.set(0.08, th + 0.135, -0.11);
  trolley.add(gauzeStack, cottonJar, jarKnob, bottle, bottleCap);

  // Clean clinical stainless instruments on the sterile mat (scalpel, scissors, forceps, speculum/retractor)
  const scalpelHandle = new THREE.Mesh(track(new THREE.BoxGeometry(0.012, 0.004, 0.11)), chrome);
  scalpelHandle.position.set(-0.2, th + 0.022, 0.02);
  const scalpelBlade = new THREE.Mesh(track(new THREE.BoxGeometry(0.006, 0.002, 0.036)), chrome);
  scalpelBlade.position.set(-0.2, th + 0.022, 0.09);

  const scissorA = new THREE.Mesh(track(new THREE.BoxGeometry(0.008, 0.004, 0.15)), chrome);
  scissorA.position.set(-0.135, th + 0.022, 0.01);
  scissorA.rotation.y = 0.09;
  const scissorB = new THREE.Mesh(track(new THREE.BoxGeometry(0.008, 0.004, 0.15)), chrome);
  scissorB.position.set(-0.135, th + 0.022, 0.01);
  scissorB.rotation.y = -0.09;
  for (const sx of [-0.016, 0.016]) {
    const ring = new THREE.Mesh(track(new THREE.TorusGeometry(0.014, 0.003, 6, 12).rotateX(Math.PI / 2)), chrome);
    ring.position.set(-0.135 + sx, th + 0.022, -0.068);
    trolley.add(ring);
  }

  // The grip is the animation pivot. Keep the cotton tip clear of the other instruments.
  const forceps = new THREE.Group();
  forceps.name = GYN_FORCEPS;
  forceps.position.set(-0.21, th + 0.03, 0.12);
  forceps.rotation.y = Math.PI / 2;
  for (const side of [-1, 1]) {
    const tine = new THREE.Mesh(track(new THREE.BoxGeometry(0.005, 0.009, 0.17)), chrome);
    tine.position.set(side * 0.006, 0, 0.04);
    tine.rotation.y = side * 0.05;
    forceps.add(tine);
  }
  const cotton = new THREE.Mesh(track(new THREE.SphereGeometry(0.012, 12, 8)), gauzeMat);
  cotton.position.z = 0.125;
  forceps.add(cotton);
  trolley.add(forceps);

  // Metal speculum / retractor silhouette
  const specLower = new THREE.Mesh(track(new THREE.BoxGeometry(0.028, 0.008, 0.1)), chrome);
  specLower.position.set(0.01, th + 0.024, 0.02);
  const specUpper = new THREE.Mesh(track(new THREE.BoxGeometry(0.028, 0.008, 0.1)), chrome);
  specUpper.position.set(0.01, th + 0.042, 0.02);
  specUpper.rotation.x = 0.18;
  const specHandle = new THREE.Mesh(track(new THREE.BoxGeometry(0.024, 0.065, 0.012)), chrome);
  specHandle.position.set(0.01, th + 0.05, -0.03);
  trolley.add(scalpelHandle, scalpelBlade, scissorA, scissorB, specLower, specUpper, specHandle);

  // Lower shelf spare sterile box + gauze rolls
  const spareBox = new THREE.Mesh(track(new RoundedBoxGeometry(0.24, 0.14, 0.18, 1, 0.01)), sterileMat);
  spareBox.position.set(-0.1, 0.34, 0);
  const spareRoll = new THREE.Mesh(track(new THREE.CylinderGeometry(0.05, 0.05, 0.14, 14)), gauzeMat);
  spareRoll.position.set(0.14, 0.34, 0.04);
  trolley.add(spareBox, spareRoll);

  group.add(trolley);

  return {
    group,
    dispose: () => {
      for (const g of ownedGeoms) g.dispose();
      for (const material of ownedMats) material.dispose();
    },
  };
}
