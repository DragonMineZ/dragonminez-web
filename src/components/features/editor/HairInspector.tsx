import { useRef, useState, type ReactNode } from 'react';
import { useLanguage } from '../../../i18n';
import type { HairEditorState } from '../../../lib/hair/editorState';
import { BASE_SLOT, SLOTS, type HairStyleSlot } from '../../../lib/hair/faces';
import { HairSegmentOverride, HairStrand, nextJointStyle } from '../../../lib/hair/strand';
import { MIN_SEGMENT_LENGTH, resizeLength, resizeSegments } from '../../../lib/hair/limits';
import { isBaldPreset, presetIds } from '../../../lib/hair/presets';
import { ActionRow, CheckRow, ChoiceRow, ColorRow, InfoRow, NumberRow, StepperRow, type Axis } from './InspectorRows';
import { formatText, Panel, SectionTitle } from './editorUi';

const OFFSET_STEP = 0.05;
const ANGLE_STEP = 1;
const MAX_BEND = 720;
const MAX_TWIST = 360;
const MAX_SEGMENT_SCALE = 4;
const MIXED_EPSILON = 1.0e-4;
const GENERATE_TARGETS: (HairStyleSlot | null)[] = [null, ...SLOTS.filter((slot) => slot !== BASE_SLOT)];

interface HairInspectorProps {
    state: HairEditorState;
    onLimit: () => void;
    className?: string;
    v3?: boolean;
}

function nextSlot(current: HairStyleSlot, excluded: HairStyleSlot): HairStyleSlot {
    let next = current;
    for (let i = 0; i < SLOTS.length; i++) {
        next = SLOTS[(next.index + 1) % SLOTS.length];
        if (next !== excluded) return next;
    }
    return current;
}

function isMixed(values: number[]): boolean {
    return values.some((value) => Math.abs(value - values[0]) > MIXED_EPSILON);
}

export default function HairInspector({ state, onLimit, className = '', v3 = false }: HairInspectorProps) {
    const { t } = useLanguage();
    const [copySource, setCopySource] = useState<HairStyleSlot>(SLOTS[1]);
    const [generateTarget, setGenerateTarget] = useState(0);
    const dragStarts = useRef(new Map<HairStrand, number>());
    const tr = (key: string) => t(`editor.${key}`);
    const styleName = (slot: HairStyleSlot) => tr(`style${slot.index}`);

    const editable = state.editableStrands();
    const strand: HairStrand | null = editable[0] ?? null;
    const rows: ReactNode[] = [];
    let key = 0;
    const signature = `${state.slot.index}:${state.selectedFace?.key ?? '-'}:${state.selectedIndex}:${state.selectedSegment}:${state.selectionSize()}`;
    const push = (node: ReactNode) => rows.push(<div key={`${signature}:${key++}`}>{node}</div>);

    const strandNumber = (label: string, axis: Axis, min: number, max: number, step: number, integer: boolean,
                          getter: (strand: HairStrand) => number, setter: (strand: HairStrand, value: number) => void, defaultValue: number) => {
        const clampValue = (value: number) => {
            const clamped = Math.max(min, Math.min(max, value));
            return integer ? Math.round(clamped) : clamped;
        };
        push(
            <NumberRow
                state={state}
                label={label}
                axis={axis}
                min={min}
                max={max}
                step={step}
                integer={integer}
                value={strand ? getter(strand) : defaultValue}
                defaultValue={defaultValue}
                mixed={isMixed(editable.map(getter))}
                mixedLabel={tr('mixed')}
                onLimit={onLimit}
                onChange={(value) => state.modifyEditable((target) => setter(target, value))}
                onRelative={(delta, begin) => {
                    if (begin) dragStarts.current = new Map(editable.map((target) => [target, getter(target)]));
                    state.modifyEditable((target) => setter(target, clampValue((dragStarts.current.get(target) ?? getter(target)) + delta)));
                }}
            />
        );
    };

    const segmentNumber = (label: string, axis: Axis, min: number, max: number, step: number,
                           getter: (override: HairSegmentOverride) => number, setter: (override: HairSegmentOverride, value: number) => void, defaultValue: number) => {
        const segment = state.selectedSegment;
        const read = (target: HairStrand) => {
            const override = target.getOverride(segment);
            return override ? getter(override) : defaultValue;
        };
        push(
            <NumberRow
                state={state}
                label={label}
                axis={axis}
                min={min}
                max={max}
                step={step}
                value={strand ? read(strand) : defaultValue}
                defaultValue={defaultValue}
                mixed={isMixed(editable.filter((target) => segment < target.segments).map(read))}
                mixedLabel={tr('mixed')}
                onLimit={onLimit}
                onChange={(value) => state.modifyEditable((target) => {
                    if (segment >= target.segments) return;
                    const segmentOverride = target.getOrCreateOverride(segment);
                    setter(segmentOverride, value);
                    if (segmentOverride.isIdentity()) target.removeOverride(segmentOverride.index);
                })}
            />
        );
    };

    const strandTitle = state.isMultiSelection()
        ? formatText(tr('strandsSelected'), { count: state.selectionSize() })
        : state.selectedFace ? formatText(tr('strand'), { face: state.selectedFace.key, index: state.selectedIndex + 1 }) : '';

    if (!state.hasSelection()) {
        const slot = state.slot;
        const source = copySource === slot ? nextSlot(slot, slot) : copySource;
        const style = state.style();
        const totalSegments = style.getTotalSegmentCount();
        const maxStrands = state.maxStrands();
        const presetLabel = state.presetId <= 0 ? tr('presetCustom')
            : isBaldPreset(state.presetId) ? tr('presetBald') : formatText(tr('presetNamed'), { id: state.presetId });
        const target = GENERATE_TARGETS[generateTarget];
        push(<SectionTitle>{tr(`section${state.shape === 'horns' ? 'Horns' : state.shape === 'antenna' ? 'Antennae' : 'Hair'}`)}</SectionTitle>);
        push(
            <StepperRow
                label={tr('preset')}
                value={presetLabel}
                onStep={(direction) => {
                    const ids = presetIds(state.shape);
                    const index = ids.indexOf(state.presetId);
                    const next = index < 0 ? (direction > 0 ? 0 : ids.length - 1) : ((index + direction) % ids.length + ids.length) % ids.length;
                    state.applyPreset(ids[next]);
                }}
            />
        );
        push(
            <ColorRow
                state={state}
                label={tr('globalColor')}
                value={state.globalColor()}
                fallback={state.globalColor()}
                autoLabel={tr('colorAuto')}
                onChange={(hex) => state.setGlobalColor(hex)}
            />
        );
        push(<SectionTitle>{styleName(slot)}</SectionTitle>);
        push(<InfoRow tone="text" text={maxStrands > 0
            ? formatText(tr('strandsLimited'), { count: style.getVisibleStrandCount(), max: maxStrands })
            : formatText(tr('strandsInfo'), { count: style.getVisibleStrandCount() })} />);
        push(<InfoRow tone={totalSegments > state.limits.maxTotalSegments ? 'warning' : 'text'} text={formatText(tr('segmentsInfo'), { count: totalSegments, max: state.limits.maxTotalSegments })} />);
        push(<ChoiceRow label={tr('copyFrom')} value={styleName(source)} onNext={() => setCopySource(nextSlot(source, slot))} />);
        push(<ActionRow actions={[
            { label: tr('copyStyle'), onClick: () => state.copyStyleFrom(source) },
            { label: tr('clearStyle'), onClick: () => state.clearStyle() },
        ]} />);
        if (state.shape === 'hair') {
            push(<SectionTitle>{tr('sectionGenerate')}</SectionTitle>);
            push(<InfoRow text={tr('generateInfo')} />);
            push(<ChoiceRow
                label={tr('generateTarget')}
                value={target ? styleName(target) : tr('generateAll')}
                onNext={() => setGenerateTarget((generateTarget + 1) % GENERATE_TARGETS.length)}
                onReset={() => setGenerateTarget(0)}
            />);
            push(<ActionRow actions={[{ label: tr('generate'), onClick: () => state.generateFromBase(target), disabled: !state.canGenerateFromBase() }]} />);
        }
        push(<SectionTitle>{tr('sectionHelp')}</SectionTitle>);
        for (const help of ['helpSelect', 'helpMulti', 'helpBox', 'helpGrow', 'helpRotate', 'helpCurve', 'helpSegments', 'helpRemoveSegment', 'helpOrbit', 'helpBody', 'helpReset', 'helpKeys']) {
            push(<InfoRow text={tr(help)} />);
        }
    } else if (!strand) {
        push(<SectionTitle>{strandTitle}</SectionTitle>);
        push(<InfoRow text={tr('emptySlot')} />);
        push(<ActionRow actions={[
            { label: tr('addStrand'), onClick: () => state.addStrandToSelectedSlot() },
            { label: tr('paste'), onClick: () => state.pasteStrand(), disabled: !state.canPaste() },
        ]} />);
    } else {
        const limits = state.limits;
        const maxOffset = limits.maxRootOffset;
        const maxWidth = limits.maxWidth;
        const maxSegments = limits.maxSegments;
        const maxLength = limits.maxLength;
        const keepState = state.keepColorState();

        push(<SectionTitle>{strandTitle}</SectionTitle>);
        push(<ActionRow actions={[
            { label: tr('copy'), onClick: () => state.copyStrand() },
            { label: tr('paste'), onClick: () => state.pasteStrand(), disabled: !state.canPaste() },
            { label: tr('toAll'), onClick: () => state.copyStrandToOtherStyles() },
            { label: tr('clear'), onClick: () => state.clearSelectedStrand() },
        ]} />);
        if (state.hasEmptySelected()) push(<ActionRow actions={[{ label: tr('addStrand'), onClick: () => state.addStrandToSelectedSlot() }]} />);

        push(<SectionTitle>{tr('sectionTransform')}</SectionTitle>);
        strandNumber(tr('offsetX'), 'x', -maxOffset, maxOffset, OFFSET_STEP, false, (s) => s.offsetX, (s, v) => s.setOffset(v, s.offsetY, s.offsetZ), 0);
        strandNumber(tr('offsetY'), 'y', -maxOffset, maxOffset, OFFSET_STEP, false, (s) => s.offsetY, (s, v) => s.setOffset(s.offsetX, v, s.offsetZ), 0);
        strandNumber(tr('offsetZ'), 'z', -maxOffset, maxOffset, OFFSET_STEP, false, (s) => s.offsetZ, (s, v) => s.setOffset(s.offsetX, s.offsetY, v), 0);
        strandNumber(tr('rotationX'), 'x', -180, 180, ANGLE_STEP, false, (s) => s.rotationX, (s, v) => s.setRotation(v, s.rotationY, s.rotationZ), state.baseRotation(0));
        strandNumber(tr('rotationY'), 'y', -180, 180, ANGLE_STEP, false, (s) => s.rotationY, (s, v) => s.setRotation(s.rotationX, v, s.rotationZ), state.baseRotation(1));
        strandNumber(tr('rotationZ'), 'z', -180, 180, ANGLE_STEP, false, (s) => s.rotationZ, (s, v) => s.setRotation(s.rotationX, s.rotationY, v), state.baseRotation(2));

        push(<SectionTitle>{tr('sectionShape')}</SectionTitle>);
        strandNumber(tr('segments'), null, 1, maxSegments, 1, true, (s) => s.segments, (s, v) => resizeSegments(s, Math.round(v), maxSegments, maxLength), HairStrand.DEFAULT_SEGMENTS);
        strandNumber(tr('length'), null, MIN_SEGMENT_LENGTH, maxLength, 0.1, false, (s) => s.length, (s, v) => resizeLength(s, v, maxSegments, maxLength), HairStrand.DEFAULT_LENGTH);
        strandNumber(tr('falloff'), null, HairStrand.MIN_LENGTH_RATIO, 2, 0.01, false, (s) => s.lengthRatio, (s, v) => s.setLengthRatio(v), 1);
        strandNumber(tr('width'), null, 0.25, maxWidth, OFFSET_STEP, false, (s) => s.width, (s, v) => s.setWidth(v), HairStrand.DEFAULT_WIDTH);
        strandNumber(tr('depth'), null, 0.25, maxWidth, OFFSET_STEP, false, (s) => s.depth, (s, v) => s.setDepth(v), HairStrand.DEFAULT_DEPTH);
        strandNumber(tr('taper'), null, HairStrand.MIN_TAPER, HairStrand.MAX_TAPER, 0.01, false, (s) => s.taper, (s, v) => s.setTaper(v), 1);
        strandNumber(tr('taperCurve'), null, HairStrand.MIN_TAPER_CURVE, HairStrand.MAX_TAPER_CURVE, 0.05, false, (s) => s.taperCurve, (s, v) => s.setTaperCurve(v), 1);
        push(
            <ChoiceRow
                label={tr('joints')}
                value={editable.some((s) => s.jointStyle !== strand.jointStyle) ? tr('mixed') : tr(`joints${strand.jointStyle}`)}
                onNext={() => {
                    state.recordStep();
                    const next = nextJointStyle(strand.jointStyle);
                    state.modifyEditable((s) => s.setJointStyle(next));
                }}
                onReset={() => {
                    state.recordStep();
                    state.modifyEditable((s) => s.setJointStyle('BLOCKS'));
                }}
            />
        );

        push(<SectionTitle>{tr('sectionCurve')}</SectionTitle>);
        strandNumber(tr('bendX'), 'x', -MAX_BEND, MAX_BEND, ANGLE_STEP, false, (s) => s.bendX, (s, v) => s.setBend(v, s.bendY, s.bendZ), 0);
        strandNumber(tr('bendY'), 'y', -MAX_BEND, MAX_BEND, ANGLE_STEP, false, (s) => s.bendY, (s, v) => s.setBend(s.bendX, v, s.bendZ), 0);
        strandNumber(tr('bendZ'), 'z', -MAX_BEND, MAX_BEND, ANGLE_STEP, false, (s) => s.bendZ, (s, v) => s.setBend(s.bendX, s.bendY, v), 0);
        strandNumber(tr('twist'), null, -MAX_TWIST, MAX_TWIST, ANGLE_STEP, false, (s) => s.twist, (s, v) => s.setTwist(v), 0);

        push(<SectionTitle>{tr('sectionColor')}</SectionTitle>);
        push(
            <ColorRow
                state={state}
                label={tr('color')}
                value={strand.color}
                fallback={state.style().globalColor}
                autoLabel={tr('colorAuto')}
                onChange={(hex) => state.modifyEditable((s) => s.setColor(hex))}
            />
        );
        push(
            <ColorRow
                state={state}
                label={tr('tipColor')}
                value={strand.tipColor}
                fallback={strand.color ?? state.style().globalColor}
                autoLabel={tr('colorAuto')}
                onChange={(hex) => state.modifyEditable((s) => s.setTipColor(hex))}
            />
        );
        // 3.0 only: 2.x ignores the flag, so the public 2.x editor doesn't offer it (codes still keep it).
        if (v3) push(
            <CheckRow
                label={tr('keepColor')}
                hint={tr('keepColorHint')}
                state={keepState}
                disabled={!state.canKeepColor()}
                onToggle={() => state.setKeepColor(keepState !== 'checked')}
            />
        );

        if (state.selectedSegment >= 0) {
            const override = strand.getOverride(state.selectedSegment);
            const maxSegmentOffset = HairSegmentOverride.MAX_OFFSET;
            const segment = state.selectedSegment;
            push(<SectionTitle>{formatText(tr('segment'), { index: segment + 1 })}</SectionTitle>);
            push(<ActionRow actions={[{ label: tr('resetSegment'), onClick: () => state.resetSelectedSegment() }]} />);
            segmentNumber(tr('offsetX'), 'x', -maxSegmentOffset, maxSegmentOffset, OFFSET_STEP, (o) => o.offsetX, (o, v) => o.setOffset(v, o.offsetY, o.offsetZ), 0);
            segmentNumber(tr('offsetY'), 'y', -maxSegmentOffset, maxSegmentOffset, OFFSET_STEP, (o) => o.offsetY, (o, v) => o.setOffset(o.offsetX, v, o.offsetZ), 0);
            segmentNumber(tr('offsetZ'), 'z', -maxSegmentOffset, maxSegmentOffset, OFFSET_STEP, (o) => o.offsetZ, (o, v) => o.setOffset(o.offsetX, o.offsetY, v), 0);
            segmentNumber(tr('rotationX'), 'x', -180, 180, ANGLE_STEP, (o) => o.rotationX, (o, v) => o.setRotation(v, o.rotationY, o.rotationZ), 0);
            segmentNumber(tr('rotationY'), 'y', -180, 180, ANGLE_STEP, (o) => o.rotationY, (o, v) => o.setRotation(o.rotationX, v, o.rotationZ), 0);
            segmentNumber(tr('rotationZ'), 'z', -180, 180, ANGLE_STEP, (o) => o.rotationZ, (o, v) => o.setRotation(o.rotationX, o.rotationY, v), 0);
            segmentNumber(tr('lengthScale'), null, HairSegmentOverride.MIN_SCALE, MAX_SEGMENT_SCALE, 0.01, (o) => o.lengthScale, (o, v) => o.setLengthScale(v), 1);
            segmentNumber(tr('widthScale'), null, HairSegmentOverride.MIN_SCALE, MAX_SEGMENT_SCALE, 0.01, (o) => o.widthScale, (o, v) => o.setWidthScale(v), 1);
            segmentNumber(tr('depthScale'), null, HairSegmentOverride.MIN_SCALE, MAX_SEGMENT_SCALE, 0.01, (o) => o.depthScale, (o, v) => o.setDepthScale(v), 1);
            push(
                <ColorRow
                    state={state}
                    label={tr('color')}
                    value={override ? override.color : null}
                    fallback={strand.color ?? state.style().globalColor}
                    autoLabel={tr('colorAuto')}
                    onChange={(hex) => state.modifyEditable((s) => {
                        if (segment >= s.segments) return;
                        const segmentOverride = s.getOrCreateOverride(segment);
                        segmentOverride.setColor(hex);
                        if (segmentOverride.isIdentity()) s.removeOverride(segmentOverride.index);
                    })}
                />
            );
        }
    }

    return (
        <Panel title={tr('inspector')} className={className}>
            <div className="flex-1 min-h-0 overflow-y-auto px-2 pb-3">{rows}</div>
        </Panel>
    );
}
