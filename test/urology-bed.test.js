import { test, expect } from 'bun:test';
import * as THREE from 'three';
import { UrologySpecimenDelivery } from '../components/hospital/UrologySpecimenDelivery';
import { NurseCast } from '../components/hospital/NurseCast';
import { ROOMS } from '../components/hospital/hospital-layout';
import { EXAM_HOOKS, fitExamShorts, seatGynPatient, GYN_STATION } from '../components/hospital/gynecology-chair';
import { VisitorBody } from '../components/hospital/VisitorBodyRig';
import { DoctorRig3D } from '../components/hospital/DoctorRig3D';
for (const [lead, response, chair] of [[0, undefined, true], [0], [900], [900, true], [900, false]])
    test((chair ? 'Room 103' : 'Room 302') + ' supply delivery and cleanup with ' + lead + ' preparation frames, response ' + response, async () => {
        const scene = new THREE.Scene();
        const code = chair ? '103' : '302';
        const room = ROOMS.find(r => r.code === code);
        const colors = { skin: 0xb9825c, hair: 0x191919, top: 0x345678, bottom: 0x171717, shoe: 0xeeeeee };
        const patient = new VisitorBody('male', colors, false, 0, true);
        scene.add(patient.root);
        patient.root.position.set(room.couch.x, room.floorY + 0.81, room.couch.z + 0.8);
        patient.root.rotation.x = -Math.PI / 2;
        patient.thighs.forEach((part, i) => part.rotation.z = i ? 0.14 : -0.14);
        patient.plantFeet();
        const outfit = fitExamShorts(patient, colors.skin, scene, room.floorY, 'male', EXAM_HOOKS.find(h => h.room === code && h.player));
        if (chair) seatGynPatient(patient, 'male', room.floorY);
        outfit.setExamPose('exam', true);
        const doc = new DoctorRig3D(code, 0, { startSeated: true });
        doc.specimenExam = !!chair;
        scene.add(doc.object);
        doc.object.position.set(room.doctorSpot.x, room.floorY, room.doctorSpot.z);
        doc.captureRestPose();
        const jarHome = new THREE.Group();
        jarHome.position.set(room.desk.x + 0.18, room.floorY + 0.76, room.desk.z + 0.07);
        scene.add(jarHome);
        const jar = new THREE.Object3D();
        jar.position.set(0.096, 0.014, -0.112);
        jarHome.add(jar);
        const tray = new THREE.Object3D();
        tray.position.set(room.couch.x + room.facing * 0.79, room.floorY + 0.965, room.couch.z + 0.43);
        if (chair) tray.position.set(-13.03, 0.965, -11.17);
        scene.add(tray);
        const initial = jar.getWorldPosition(new THREE.Vector3());
        const gel = new THREE.Object3D();
        gel.position.set(-0.078, 0.014, 0.095);
        jarHome.add(gel);
        const initialGel = gel.getWorldPosition(new THREE.Vector3());
        const curtain = { roomCode: code, currentProgress: 1, leadingEdgeZ: room.center.z, stepToward() { } };
        const nurses = new NurseCast(scene, [curtain]);
        nurses.supplyRoom = code;
        const nurse = chair ? nurses.chairAssistant : nurses.urologyAssistant;
        const water = new THREE.Object3D();
        water.visible = false;
        water.position.set(room.side * 12.2, room.floorY + 1.015, room.bounds.minZ + 0.215);
        scene.add(water);
        const delivery = new UrologySpecimenDelivery(jar, gel, tray, water, chair);
        let filledAt, washed = false, filled = false, returned = false;
        for (const name of ['sample-fill', 'sample-lid']) {
            const obj = new THREE.Object3D();
            obj.name = name;
            jar.add(obj);
        }
        let placed = -1, sawCarry = false, gelGiven = -1, jarGiven = -1;
        const bed = (await import('../components/hospital/hospital-layout')).SEAT_SPOTS.find(s => s.kind === 'bed' && s.roomCode === code);
        let assistedAt, firstContact = -1, speeches = 0, answered = false, approached = false, checkedRim = false;
        let motionAt, promptAt, flowAt;
        let carriedBack = false, rinsed = false, stored = false;
        for (let i = -lead; i < 2800; i++) {
            if (delivery.stage === "collect") motionAt ??= i / 60;
            if (delivery.asking) promptAt ??= i / 60;
            if (delivery.asking && !answered && response !== undefined) {
                expect(outfit.urologyContactTarget.userData.gel).toBe(1);
                delivery.answer(response);
                answered = true;
            }
            delivery.prepare(1 / 60, true, nurses.urologySupplyStopReached, doc, nurse, i >= 0);
            nurses.setUrologySupplyStop(delivery.nurseStop);
            nurses.update(1 / 60, i / 60, new Set([code]), new THREE.Vector3().copy(bed.eye));
            if (doc.urologyJarReach) {
                if (delivery.phase === 'gel' && gelGiven < 0)
                    gelGiven = i / 60;
                if (delivery.phase === 'jar' && jarGiven < 0)
                    jarGiven = i / 60;
            }
            if (i >= 0 && delivery.canApproachBed && !doc.isExamining)
                doc.setExamining(true, chair ? GYN_STATION.chair : room.couch, room.facing * 0.56, chair ? GYN_STATION.stool : undefined);
            doc.urologyContactTarget = delivery.isReady ? outfit.urologyContactTarget : undefined;
            doc.urologyInspectionTarget = delivery.isReady ? outfit.urologyInspectionTarget : undefined;
            if (delivery.isReady && placed < 0)
                placed = i / 60;
            if (nurse.urologyJarCarry && nurse.urologyOtherSupplyCarry)
                sawCarry = true;
            if (!delivery.canApproachBed)
                doc.setExamining(false);
            delivery.animate(1 / 60, doc);
            doc.update(1 / 60, i / 60);
            delivery.updateProps(doc, nurse);
            if (doc.urologyContact && firstContact < 0)
                firstContact = i / 60;
            if (outfit.updateUrologyExam(1 / 60, doc.urologyContact)) {
                speeches++;
            }
            if (jar.getObjectByName('sample-fill').scale.y === 0.024 && filledAt === undefined)
                filledAt = i / 60;
            washed ||= water.visible;
            if (filled && nurse.urologyJarCarry && nurse.urologyOtherSupplyCarry) carriedBack = true;
            if (carriedBack && jar.getWorldPosition(new THREE.Vector3()).distanceTo(initial) < 1e-5 &&
                gel.getWorldPosition(new THREE.Vector3()).distanceTo(initialGel) < 1e-5 &&
                jar.getObjectByName('sample-fill').visible) stored = true;
            if (delivery.nurseStop === 'sink' && water.visible && nurse.assistBlend > 0.99 && !rinsed) {
                expect(stored).toBe(true);
                expect(nurse.mouthPosition().distanceTo(water.position)).toBeLessThan(0.12);
                rinsed = true;
            }
            if (nurse.assistBlend === 1 && assistedAt === undefined) assistedAt = i / 60;
            approached ||= nurse.assistBlend > 0.95;
            if (delivery.stream.visible && !checkedRim) {
                flowAt = i / 60;
                const rim = delivery.stream.localToWorld(new THREE.Vector3(0, 0.5, 0));
                jar.worldToLocal(rim);
                expect(Math.hypot(rim.x, rim.z)).toBeLessThan(0.03);
                expect(rim.y).toBeGreaterThan(0.076);
                if (response === false) {
                    expect(i / 60 - assistedAt).toBeGreaterThanOrEqual(10);
                    const source = delivery.stream.localToWorld(new THREE.Vector3(0, -0.5, 0));
                    expect(source.distanceTo(nurse.mouthPosition())).toBeLessThan(0.001);
                } else expect(outfit.urologyContactTarget.userData.tilt).toBeGreaterThan(0.4);
                checkedRim = true;
            }
            filled ||= delivery.stream.visible;
            returned ||= washed && doc.isSeatedAtDesk;
        }
        expect({ washed, filled, returned, speeches, sawCarry }).toEqual({ washed: true, filled: true, returned: true, speeches: 1, sawCarry: true });
        expect(gelGiven < jarGiven && jarGiven < placed && placed < firstContact).toBe(true);
        expect(approached).toBe(response === false);
        if (!chair) expect(promptAt - motionAt).toBeCloseTo(6, 1);
        if (response !== false) expect(flowAt - motionAt).toBeCloseTo(20, 1);
        expect(filledAt).toBeGreaterThan(flowAt);
        expect(carriedBack && stored).toBe(true);
        expect(rinsed).toBe(response === false);
        expect(delivery.nurseStop).toBe('home');
        expect(nurses.urologySupplyStopReached).toBe(true);
        expect(water.visible).toBe(false);
        delivery.prepare(0, false, true, doc, nurse);
        expect(jar.getWorldPosition(new THREE.Vector3()).distanceTo(initial)).toBeLessThan(1e-6);
        expect(gel.getWorldPosition(new THREE.Vector3()).distanceTo(initialGel)).toBeLessThan(1e-6);
        expect(jar.getObjectByName('sample-fill').visible).toBe(true);
    });
