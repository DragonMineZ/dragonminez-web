import { clamp, DEG_TO_RAD, lerp, PIXEL, Quat, RAD_TO_DEG, Vec3 } from './math';
import { BACK, FACES, FRONT, LEFT, RIGHT, SSJ2_SLOT, SSJ3_SLOT, SSJ4_SLOT, SSJ_SLOT, TOP, getStrandBasePosition, mirrorFace, mirrorIndex, type HairFace, type HairStyleSlot } from './faces';
import { CustomHair } from './customHair';
import { HairStrand } from './strand';
import { sanitize, type HairLimits } from './limits';
import { buildGeometry, StrandPose } from './pose';
import type { HairTemplates } from './presets';

const HEAD_HALF = 4.0;
const HEAD_TOP = 8.0;
const HEAD_TOLERANCE = 0.25;
const ROOT_CLEARANCE = 1.0;
const SAMPLE_STEP = 0.5;
const MIN_CHORD = 0.05;
const OUTWARD_BIAS = 0.6;
const HANGING_ELEVATION = -20.0;
const CENTER_BANG_WEIGHT = 1.25;
const BANG_PAIR_TOLERANCE = 0.9;
const RADIAL_LIMIT = 150.0 * DEG_TO_RAD;
const RADIAL_RAMP = 20.0;
const FLIP_STRAIGHTEN = 0.6;
const LONG_STRAND = 6.0;
const HANG_LIMIT = -30.0;
const RISE_MIN = 45.0;
const SNAP_PIVOT = 5.0;
const BANG_RISE_MIN = 45.0;
const FACE_RADIAL_SHARE = 0.4;
const RISEN_LENGTH_CAP = 8.0;
const RISEN_LENGTH_KEEP = 0.5;
const EXPOSURE_DONOR_DISTANCE = 3.5;
const VOLUME_FIRST_ROW = 2;
const COLLISION_STEPS = 6;
const COLLISION_PUSH = 0.35;
const COVER_SKIP = 1.5;
const COVER_RADIUS = 1.0;
const FILLER_LENGTH = 0.75;
const FILLER_MIN_LENGTH = 2.0;
const FILLER_SPREAD = 0.35;
const LACIO_STRAND_LENGTH = 6.0;
const LACIO_SHARE = 0.3;
const LACIO_MIN_STRANDS = 4;
const LACIO_HANG_ELEVATION = -35.0;
const LACIO_LIFT_SCALE = 0.5;
const CURL_MIN_LENGTH = 3.5;
const CURL_FOCUS = 2.5;
const CURL_SKIP = 5.0;
const CURL_RADIAL = 0.7;
const CURL_SIDE_FORWARD = 0.4;
const CURL_ATTEMPTS = 3;
const CURL_RETRY_STEP = 15.0;
const LACIO_FILLER_LENGTH = 0.45;
const LACIO_FILLER_MAX_LENGTH = 5.0;
const LACIO_FILLER_SEGMENT = 1.6;
const LACIO_FILLER_RISE = 0.25;
const LACIO_VOLUME_FIRST_ROW = 1;
const TEMPLATE_BANG_LENGTH = 4.5;
const TEMPLATE_BANG_ELEVATION = -25.0;
const FORELOCK_WIDTH = 0.25;
const FORELOCK_LENGTH = 0.6;
const LOCK_MIN_LENGTH = 5.0;
const LONG_BACK_LENGTH = 9.0;
const LONG_BACK_MIN_STRANDS = 4;
const LOCK_HANG_ELEVATION = -30.0;
const MIN_GENERATED_TAPER = 0.25;
const QUARTER_TURN_DEGREES = 90.0;
const ANGLE_EPSILON = 1.0e-4;
const AXIS_EPSILON = 1.0e-8;
const HORIZONTAL_EPSILON = 1.0e-6;
const OUTWARD_EPSILON = 1.0e-4;
const TO_BLOCKS = 1 / PIXEL;

interface FaceLift {
    targetElevation: number;
    upright: number;
    hanging: number;
}

interface SpikeProfile {
    lifts: FaceLift[];
    curls: [number, number][];
    radial: number;
    straighten: number;
    taper: number;
    lengthScale: number;
    singleBang: boolean;
}

const lift = (targetElevation: number, upright: number, hanging: number): FaceLift => ({ targetElevation, upright, hanging });

const SSJ_PROFILE: SpikeProfile = {
    lifts: [lift(55, 0.4, 0.45), lift(60, 0.55, 0.15), lift(65, 0.6, 0.75), lift(65, 0.6, 0.75), lift(70, 0.5, 0.75)],
    curls: [[35, NaN], [NaN, NaN], [35, NaN], [35, NaN], [35, NaN]],
    radial: 0.5,
    straighten: 0.7,
    taper: 0.92,
    lengthScale: 1.0,
    singleBang: false,
};

const SSJ2_PROFILE: SpikeProfile = {
    lifts: [lift(65, 0.8, 0.9), lift(60, 0.5, 0.8), lift(65, 0.4, 0.55), lift(65, 0.4, 0.55), lift(70, 0.35, 0.5)],
    curls: [[50, NaN], [25, NaN], [50, 20], [50, 20], [50, 20]],
    radial: 0.4,
    straighten: 0.85,
    taper: 0.88,
    lengthScale: 1.15,
    singleBang: true,
};

const LOCK_FACES: readonly HairFace[] = [BACK, LEFT, RIGHT];

function liftAmount(lifted: FaceLift, elevationDegrees: number): number {
    return elevationDegrees >= 0 ? lifted.upright : lerp(Math.min(1, -elevationDegrees / QUARTER_TURN_DEGREES), lifted.upright, lifted.hanging);
}

function curlTarget(curl: [number, number], face: HairFace, index: number): number {
    const column = index % face.cols;
    const outer = column === 0 || column === face.cols - 1;
    return (Math.floor(index / face.cols) + (outer ? 0 : 1)) % 2 === 0 ? curl[0] : curl[1];
}

export function generateAll(base: CustomHair, limits: HairLimits, templates: HairTemplates): Map<HairStyleSlot, CustomHair> {
    const ssj = spike(base, base, SSJ_PROFILE, SSJ_SLOT, limits);
    return new Map([
        [SSJ_SLOT, ssj],
        [SSJ2_SLOT, spike(ssj, base, SSJ2_PROFILE, SSJ2_SLOT, limits)],
        [SSJ3_SLOT, superSaiyan3(base, limits, templates)],
        [SSJ4_SLOT, superSaiyan4(base, ssj, limits, templates)],
    ]);
}

export function generate(base: CustomHair, slot: HairStyleSlot, limits: HairLimits, templates: HairTemplates): CustomHair {
    if (slot === SSJ_SLOT) return spike(base, base, SSJ_PROFILE, SSJ_SLOT, limits);
    if (slot === SSJ2_SLOT) return spike(spike(base, base, SSJ_PROFILE, SSJ_SLOT, limits), base, SSJ2_PROFILE, SSJ2_SLOT, limits);
    if (slot === SSJ3_SLOT) return superSaiyan3(base, limits, templates);
    if (slot === SSJ4_SLOT) return superSaiyan4(base, spike(base, base, SSJ_PROFILE, SSJ_SLOT, limits), limits, templates);
    return base.copy();
}

function visible(strand: HairStrand | null): strand is HairStrand {
    return !!strand && strand.isVisible();
}

function spike(source: CustomHair, reference: CustomHair, profile: SpikeProfile, slot: HairStyleSlot, limits: HairLimits): CustomHair {
    const out = source.copy();
    const pose = new StrandPose();
    const keptBangs = pickBangs(source, profile, pose);
    const lacio = isLacio(reference, pose);
    for (const face of FACES) {
        for (let index = 0; index < face.maxStrands; index++) {
            const strand = out.getStrand(face, index);
            if (!visible(strand)) continue;
            if (face === FRONT && keptBangs.has(index)) continue;
            const originalDepth = headPenetration(strand, face, index, pose);
            const shape = reference.getStrand(face, index);
            if (lacio && visible(shape) && measure(shape, face, index, pose, new Vec3()) >= CURL_MIN_LENGTH) {
                sharpen(strand, profile);
                const tip = curlTarget(profile.curls[face.ordinal], face, index);
                if (!Number.isNaN(tip)) curlWithCollision(strand, face, index, tip, originalDepth, pose);
                continue;
            }
            reshape(strand, profile);
            liftStrand(strand, face, index, profile, lacio, pose);
            resolveHeadCollision(strand, face, index, originalDepth, pose);
        }
    }
    addFillers(source, out, pose, lacio);
    return finish(out, source, slot, limits);
}

function superSaiyan3(base: CustomHair, limits: HairLimits, templates: HairTemplates): CustomHair {
    const pose = new StrandPose();
    const out = (hasLongBack(base, pose) ? templates.longSsj3 : templates.defaultSsj3).copy();
    const chord = new Vec3();
    for (let index = 1; index < FRONT.maxStrands - 1; index++) {
        const bang = base.getStrand(FRONT, index);
        if (!visible(bang)) continue;
        const length = measure(bang, FRONT, index, pose, chord);
        if (length < TEMPLATE_BANG_LENGTH || elevation(chord) > TEMPLATE_BANG_ELEVATION) continue;
        const forelock = bang.copy();
        forelock.setWidth(FORELOCK_WIDTH);
        forelock.setDepth(FORELOCK_WIDTH);
        forelock.setLength(bang.length * FORELOCK_LENGTH);
        out.setStrand(FRONT, index, forelock);
    }
    return finish(out, base, SSJ3_SLOT, limits);
}

function superSaiyan4(base: CustomHair, ssj: CustomHair, limits: HairLimits, templates: HairTemplates): CustomHair {
    const out = base.copy();
    for (const face of FACES) {
        for (let index = 0; index < face.maxStrands; index++) {
            const filler = ssj.getStrand(face, index);
            if (!visible(base.getStrand(face, index)) && visible(filler)) out.setStrand(face, index, filler);
        }
    }
    const template = templates.defaultSsj4;
    const pose = new StrandPose();
    const chord = new Vec3();
    for (const face of LOCK_FACES) {
        for (let index = 0; index < face.maxStrands; index++) {
            const lock = template.getStrand(face, index);
            if (!isLock(lock, face, index, pose)) continue;
            const otherFace = mirrorFace(face);
            const otherIndex = mirrorIndex(face, index);
            if (!isLock(template.getStrand(otherFace, otherIndex), otherFace, otherIndex, pose)) continue;
            const lockLength = measure(lock!, face, index, pose, chord);
            const current = out.getStrand(face, index);
            const currentLength = visible(current) ? measure(current, face, index, pose, chord) : 0;
            if (currentLength < lockLength) out.setStrand(face, index, lock!);
        }
    }
    return finish(out, base, SSJ4_SLOT, limits);
}

function hasLongBack(base: CustomHair, pose: StrandPose): boolean {
    const chord = new Vec3();
    let total = 0;
    let count = 0;
    for (let index = 0; index < BACK.maxStrands; index++) {
        const strand = base.getStrand(BACK, index);
        if (!visible(strand)) continue;
        total += measure(strand, BACK, index, pose, chord);
        count++;
    }
    return count >= LONG_BACK_MIN_STRANDS && total / count >= LONG_BACK_LENGTH;
}

function isLock(strand: HairStrand | null, face: HairFace, index: number, pose: StrandPose): boolean {
    if (!visible(strand)) return false;
    const chord = new Vec3();
    if (measure(strand, face, index, pose, chord) < LOCK_MIN_LENGTH) return false;
    if (elevation(chord) <= LOCK_HANG_ELEVATION) return true;
    return elevation(pose.restRotations[pose.segments - 1].transform(up())) <= LOCK_HANG_ELEVATION;
}

function finish(out: CustomHair, base: CustomHair, slot: HairStyleSlot, limits: HairLimits): CustomHair {
    out.setName(base.name);
    out.setGlobalColor(base.globalColor);
    sanitize(out, slot, limits);
    out.markChanged();
    return out;
}

function pickBangs(source: CustomHair, profile: SpikeProfile, pose: StrandPose): Set<number> {
    const candidates: [number, number][] = [];
    const chord = new Vec3();
    for (let index = 0; index < FRONT.maxStrands; index++) {
        const strand = source.getStrand(FRONT, index);
        if (!visible(strand)) continue;
        const length = measure(strand, FRONT, index, pose, chord);
        const angle = elevation(chord);
        if (angle >= HANGING_ELEVATION) continue;
        const center = index > 0 && index < FRONT.maxStrands - 1;
        candidates.push([index, length * -Math.sin(angle * DEG_TO_RAD) * (center ? CENTER_BANG_WEIGHT : 1)]);
    }
    candidates.sort((a, b) => (a[1] !== b[1] ? b[1] - a[1] : a[0] - b[0]));
    const keep = profile.singleBang ? Math.min(1, candidates.length) : Math.floor((candidates.length + 1) / 2);
    const kept = new Set<number>();
    for (let i = 0; i < keep; i++) kept.add(candidates[i][0]);
    if (!profile.singleBang && keep > 0) {
        const last = candidates[keep - 1];
        const partner = FRONT.maxStrands - 1 - last[0];
        for (const candidate of candidates) {
            if (candidate[0] === partner && candidate[1] >= last[1] * BANG_PAIR_TOLERANCE) kept.add(partner);
        }
    }
    return kept;
}

function straighten(strand: HairStrand, factor: number): void {
    strand.setBend(strand.bendX * factor, strand.bendY * factor, strand.bendZ * factor);
    for (const override of strand.getOverrides()) {
        override.setRotation(override.rotationX * factor, override.rotationY * factor, override.rotationZ * factor);
    }
}

function reshape(strand: HairStrand, profile: SpikeProfile): void {
    if (profile.lengthScale !== 1) strand.setLength(strand.length * profile.lengthScale);
    sharpen(strand, profile);
}

function sharpen(strand: HairStrand, profile: SpikeProfile): void {
    if (profile.taper !== 1 && strand.taper > MIN_GENERATED_TAPER) {
        strand.setTaper(Math.max(MIN_GENERATED_TAPER, strand.taper * profile.taper));
    }
}

function liftStrand(strand: HairStrand, face: HairFace, index: number, profile: SpikeProfile, lacio: boolean, pose: StrandPose): void {
    const faceLift = profile.lifts[face.ordinal];
    const chord = new Vec3();
    const length = measureDirection(strand, face, index, pose, chord);
    if (length < 0) return;
    const current = elevation(chord);
    const amount = liftAmount(faceLift, current) * (lacio ? LACIO_LIFT_SCALE : 1);
    let lifted = current >= faceLift.targetElevation ? current : current + amount * (faceLift.targetElevation - current);
    if (!lacio && face === FRONT) {
        lifted = Math.max(lifted, BANG_RISE_MIN);
    } else if (!lacio && length >= LONG_STRAND && lifted > HANG_LIMIT && lifted < RISE_MIN) {
        lifted = lifted >= SNAP_PIVOT ? RISE_MIN : Math.min(current, HANG_LIMIT);
    }
    const radial = profile.radial * clamp((lifted - current) / RADIAL_RAMP, 0, 1);
    const target = liftedDirection(chord, outward(face, pose.root, new Vec3()), lifted, radial);
    straighten(strand, profile.straighten * (1 - FLIP_STRAIGHTEN * clamp((lifted - current) / QUARTER_TURN_DEGREES, 0, 1)));
    if (lifted > 0 && current < 0 && length > RISEN_LENGTH_CAP) {
        strand.setLength(strand.length * (RISEN_LENGTH_CAP + (length - RISEN_LENGTH_CAP) * RISEN_LENGTH_KEEP) / length);
    }
    if (measureDirection(strand, face, index, pose, chord) < 0) return;
    rotateStrand(strand, pose.baseRotation, chord, target);
}

function curlWithCollision(strand: HairStrand, face: HairFace, index: number, tipElevation: number, allowedDepth: number, pose: StrandPose): void {
    const original = strand.copy();
    for (let attempt = 0; attempt < CURL_ATTEMPTS; attempt++) {
        if (!curlStrand(strand, face, index, tipElevation - attempt * CURL_RETRY_STEP, pose)) return;
        if (headPenetration(strand, face, index, pose) <= allowedDepth + HEAD_TOLERANCE) return;
        strand.copyFrom(original);
    }
}

function curlStrand(strand: HairStrand, face: HairFace, index: number, tipElevation: number, pose: StrandPose): boolean {
    const segments = strand.segments;
    if (segments < 2) return false;
    buildGeometry(strand, face, index, pose);
    const tip = pose.restRotations[segments - 1].transform(up());
    if (elevation(tip) >= tipElevation - CURL_SKIP) return false;
    const target = liftedDirection(tip, curlOutward(face, pose.root, new Vec3()), tipElevation, CURL_RADIAL);
    let remaining = 0;
    for (let k = 1; k < segments; k++) remaining += curlWeight(k, segments);
    const tangent = new Vec3();
    const axis = new Vec3();
    const frame = new Quat();
    const euler = new Vec3();
    for (let k = 1; k < segments; k++) {
        const weight = curlWeight(k, segments);
        const fraction = weight / remaining;
        remaining -= weight;
        buildGeometry(strand, face, index, pose);
        pose.restRotations[k].transform(tangent.set(0, 1, 0));
        const angle = Math.acos(clamp(tangent.dot(target), -1, 1));
        tangent.cross(target, axis);
        if (angle < ANGLE_EPSILON || axis.lengthSquared() < AXIS_EPSILON) continue;
        pose.restRotations[k].invert(frame).transform(axis.normalize());
        const override = strand.getOrCreateOverride(k);
        new Quat()
            .rotateX(override.rotationX * DEG_TO_RAD)
            .rotateY(override.rotationY * DEG_TO_RAD)
            .rotateZ(override.rotationZ * DEG_TO_RAD)
            .rotateAxis(angle * fraction, axis.x, axis.y, axis.z)
            .getEulerAnglesXYZ(euler);
        override.setRotation(euler.x * RAD_TO_DEG, euler.y * RAD_TO_DEG, euler.z * RAD_TO_DEG);
    }
    return true;
}

function curlWeight(joint: number, segments: number): number {
    return Math.pow(joint / (segments - 1), CURL_FOCUS);
}

function curlOutward(face: HairFace, rootBlocks: Vec3, out: Vec3): Vec3 {
    if (face !== FRONT) return outward(face, rootBlocks, out);
    return out.set(Math.sign(rootBlocks.x), 0, -CURL_SIDE_FORWARD).normalize();
}

function isLacio(hair: CustomHair, pose: StrandPose): boolean {
    let count = 0;
    let hanging = 0;
    for (const face of FACES) {
        for (let index = 0; index < face.maxStrands; index++) {
            const strand = hair.getStrand(face, index);
            if (!visible(strand)) continue;
            count++;
            if (isLongHanging(strand, face, index, pose)) hanging++;
        }
    }
    return hanging >= LACIO_MIN_STRANDS && hanging >= count * LACIO_SHARE;
}

function isLongHanging(strand: HairStrand, face: HairFace, index: number, pose: StrandPose): boolean {
    const chord = new Vec3();
    if (measure(strand, face, index, pose, chord) < LACIO_STRAND_LENGTH) return false;
    if (elevation(chord) <= LACIO_HANG_ELEVATION) return true;
    return pose.segments > 0 && elevation(pose.restRotations[pose.segments - 1].transform(up())) <= LACIO_HANG_ELEVATION;
}

function resolveHeadCollision(strand: HairStrand, face: HairFace, index: number, allowedDepth: number, pose: StrandPose): void {
    const chord = new Vec3();
    const escape = new Vec3();
    const target = new Vec3();
    for (let step = 0; step < COLLISION_STEPS; step++) {
        if (headPenetration(strand, face, index, pose) <= allowedDepth + HEAD_TOLERANCE) return;
        if (measureDirection(strand, face, index, pose, chord) < 0) return;
        outward(face, pose.root, escape).addXYZ(0, 1, 0).normalize();
        slerp(chord, escape, COLLISION_PUSH, target);
        rotateStrand(strand, pose.baseRotation, chord, target);
    }
}

interface CoverSample {
    face: HairFace;
    index: number;
    position: Vec3;
    radius: number;
}

// ponytail: 3.0 runs this in float32; a filler between two mirrored slots can land on the other side here (checked against 3.0 on all presets: base strands match, fillers differ only by such mirror ties)
function addFillers(source: CustomHair, out: CustomHair, pose: StrandPose, lacio: boolean): void {
    const before = coverSamples(source, pose);
    const after = coverSamples(out, pose);
    const exposed: { donor: CoverSample; face: HairFace; index: number }[] = [];
    for (const face of FACES) {
        for (let index = 0; index < face.maxStrands; index++) {
            if (visible(source.getStrand(face, index))) continue;
            const point = getStrandBasePosition(face, index);
            const donor = nearestCover(before, point);
            if (!donor || nearestCover(after, point)) continue;
            if (getStrandBasePosition(donor.face, donor.index).distance(point) > EXPOSURE_DONOR_DISTANCE) continue;
            exposed.push({ donor, face, index });
        }
    }
    for (const entry of exposed) placeFiller(out, entry.face, entry.index, entry.donor.face, entry.donor.index, lacio, pose);

    for (const face of LOCK_FACES) {
        for (let row = lacio ? LACIO_VOLUME_FIRST_ROW : VOLUME_FIRST_ROW; row < face.rows; row++) {
            for (let col = 0; col < face.cols; col++) {
                const index = row * face.cols + col;
                if (visible(out.getStrand(face, index))) continue;
                if (!lacio && getStrandBasePosition(face, index).z <= 0) continue;
                const upper = index - face.cols;
                if (!visible(source.getStrand(face, upper))) continue;
                placeFiller(out, face, index, face, upper, lacio, pose);
            }
        }
    }
}

function placeFiller(out: CustomHair, face: HairFace, index: number, donorFace: HairFace, donorIndex: number, lacio: boolean, pose: StrandPose): void {
    const donor = out.getStrand(donorFace, donorIndex);
    if (!visible(donor)) return;
    const donorDirection = new Vec3();
    if (measureDirection(donor, donorFace, donorIndex, pose, donorDirection) < 0) return;
    const filler = donor.copy();
    filler.clearOverrides();
    filler.setOffset(0, 0, 0);
    if (lacio) {
        const length = clamp(donor.length * LACIO_FILLER_LENGTH, FILLER_MIN_LENGTH, LACIO_FILLER_MAX_LENGTH);
        filler.setBend(0, 0, 0);
        filler.setTwist(0);
        filler.setSegments(Math.max(1, Math.min(donor.segments, Math.round(length / LACIO_FILLER_SEGMENT))));
        filler.setLength(length);
    } else {
        filler.setLength(Math.max(FILLER_MIN_LENGTH, donor.length * FILLER_LENGTH));
    }
    const chord = new Vec3();
    if (measureDirection(filler, face, index, pose, chord) < 0) return;
    const escape = outward(face, pose.root, new Vec3()).addXYZ(0, 1, 0).normalize();
    const target = new Vec3();
    if (lacio) slerp(escape, up(), LACIO_FILLER_RISE, target);
    else slerp(donorDirection, escape, FILLER_SPREAD, target);
    rotateStrand(filler, pose.baseRotation, chord, target);
    resolveHeadCollision(filler, face, index, 0, pose);
    out.setStrand(face, index, filler);
}

function coverSamples(hair: CustomHair, pose: StrandPose): CoverSample[] {
    const samples: CoverSample[] = [];
    const start = new Vec3();
    const end = new Vec3();
    for (const face of FACES) {
        for (let index = 0; index < face.maxStrands; index++) {
            const strand = hair.getStrand(face, index);
            if (!visible(strand)) continue;
            buildGeometry(strand, face, index, pose);
            let arc = 0;
            for (let k = 0; k < pose.segments; k++) {
                start.copy(pose.restStarts[k]).mul(TO_BLOCKS);
                pose.restEnd(k, end).mul(TO_BLOCKS);
                const length = start.distance(end);
                const radius = Math.max(pose.widths[k], pose.depths[k]) * TO_BLOCKS * 0.5;
                const steps = Math.max(1, Math.ceil(length / SAMPLE_STEP));
                for (let s = 0; s <= steps; s++) {
                    const t = s / steps;
                    if (arc + length * t < COVER_SKIP) continue;
                    samples.push({ face, index, position: start.clone().lerp(end, t), radius });
                }
                arc += length;
            }
        }
    }
    return samples;
}

function nearestCover(samples: CoverSample[], point: Vec3): CoverSample | null {
    let best: CoverSample | null = null;
    let bestGap = Number.MAX_VALUE;
    for (const sample of samples) {
        const gap = sample.position.distance(point) - sample.radius;
        if (gap <= COVER_RADIUS && gap < bestGap) {
            bestGap = gap;
            best = sample;
        }
    }
    return best;
}

function headPenetration(strand: HairStrand, face: HairFace, index: number, pose: StrandPose): number {
    buildGeometry(strand, face, index, pose);
    const start = new Vec3();
    const end = new Vec3();
    const point = new Vec3();
    let arc = 0;
    let depth = 0;
    for (let k = 0; k < pose.segments; k++) {
        start.copy(pose.restStarts[k]).mul(TO_BLOCKS);
        pose.restEnd(k, end).mul(TO_BLOCKS);
        const length = start.distance(end);
        const steps = Math.max(1, Math.ceil(length / SAMPLE_STEP));
        for (let s = 0; s <= steps; s++) {
            const t = s / steps;
            if (arc + length * t < ROOT_CLEARANCE) continue;
            point.copy(start).lerp(end, t);
            const inside = Math.min(Math.min(HEAD_HALF - Math.abs(point.x), HEAD_HALF - Math.abs(point.z)), Math.min(point.y, HEAD_TOP - point.y));
            depth = Math.max(depth, inside);
        }
        arc += length;
    }
    return depth;
}

function measure(strand: HairStrand, face: HairFace, index: number, pose: StrandPose, chordOut: Vec3): number {
    buildGeometry(strand, face, index, pose);
    chordOut.copy(pose.restTip).sub(pose.root).mul(TO_BLOCKS);
    let length = 0;
    for (let k = 0; k < pose.segments; k++) length += pose.lengths[k];
    return length * TO_BLOCKS;
}

function measureDirection(strand: HairStrand, face: HairFace, index: number, pose: StrandPose, directionOut: Vec3): number {
    const length = measure(strand, face, index, pose, directionOut);
    if (directionOut.length() < MIN_CHORD) return -1;
    directionOut.normalize();
    return length;
}

function elevation(direction: Vec3): number {
    const length = direction.length();
    if (length < HORIZONTAL_EPSILON) return 0;
    return Math.asin(clamp(direction.y / length, -1, 1)) * RAD_TO_DEG;
}

function outward(face: HairFace, rootBlocks: Vec3, out: Vec3): Vec3 {
    out.set(rootBlocks.x, 0, rootBlocks.z).mul(TO_BLOCKS);
    if (out.lengthSquared() < OUTWARD_EPSILON) out.set(0, 0, 1);
    out.normalize();
    if (face === TOP) return out;
    const normal = face === FRONT ? new Vec3(0, 0, -1) : face === BACK ? new Vec3(0, 0, 1) : face === LEFT ? new Vec3(-1, 0, 0) : new Vec3(1, 0, 0);
    return out.mul(FACE_RADIAL_SHARE).add(normal).normalize();
}

function liftedDirection(direction: Vec3, outwardDirection: Vec3, elevationDegrees: number, radial: number): Vec3 {
    const horizontal = new Vec3(direction.x, 0, direction.z);
    const spread = horizontal.length();
    horizontal.add(outwardDirection.clone().mul(OUTWARD_BIAS * Math.max(0, 1 - spread)));
    if (horizontal.lengthSquared() < HORIZONTAL_EPSILON) horizontal.copy(outwardDirection);
    let heading = Math.atan2(horizontal.x, horizontal.z);
    const delta = wrapRadians(Math.atan2(outwardDirection.x, outwardDirection.z) - heading);
    if (Math.abs(delta) < RADIAL_LIMIT) heading += delta * radial;
    const radians = elevationDegrees * DEG_TO_RAD;
    const cos = Math.cos(radians);
    return new Vec3(Math.sin(heading) * cos, Math.sin(radians), Math.cos(heading) * cos).normalize();
}

function wrapRadians(radians: number): number {
    let wrapped = radians % (Math.PI * 2);
    if (wrapped > Math.PI) wrapped -= Math.PI * 2;
    if (wrapped < -Math.PI) wrapped += Math.PI * 2;
    return wrapped;
}

function rotateStrand(strand: HairStrand, baseRotation: Quat, from: Vec3, to: Vec3): void {
    const euler = new Quat().rotationTo(from, to).mul(baseRotation).getEulerAnglesXYZ(new Vec3());
    strand.setRotation(euler.x * RAD_TO_DEG, euler.y * RAD_TO_DEG, euler.z * RAD_TO_DEG);
}

function slerp(from: Vec3, to: Vec3, factor: number, out: Vec3): void {
    const angle = Math.acos(clamp(from.dot(to), -1, 1));
    if (angle < ANGLE_EPSILON) {
        out.copy(from);
        return;
    }
    const sin = Math.sin(angle);
    const a = Math.sin((1 - factor) * angle) / sin;
    const b = Math.sin(factor * angle) / sin;
    out.copy(from).mul(a).add(to.clone().mul(b)).normalize();
}

function up(): Vec3 {
    return new Vec3(0, 1, 0);
}
