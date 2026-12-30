import { BASE_SLOT, FACES, FRONT, SLOTS, flatIndex, getBaseRotation, mirrorFace, mirrorIndex, STRAND_COUNT, type HairFace, type HairStyleSlot } from './faces';
import { CustomHair, emptyStyleSet, type HairStyleSet } from './customHair';
import { HairStrand } from './strand';
import { createDefaultStrand } from './legacy';
import { DEFAULT_LIMITS, sanitize, type HairLimits } from './limits';
import { fromCode, fromFullSetCode, isFullSetCode, toCode, toFullSetCode } from './codec';
import { defaultPreset, getPreset, presetExists, templates, type RaceShape } from './presets';
import { generate, generateAll } from './generate';
import { normalizeColor } from './colors';
import type { NbtCompound } from './nbt';

const MAX_HISTORY = 64;
const HORN_STRANDS = 4;
// ponytail: Saiyan form colors per slot, from 3.0 HairFormPreview over the saiyan race; null = the slot keeps the hair color
const FORM_COLORS: Record<RaceShape, (string | null)[]> = {
    hair: ['#D61F45', '#FFEDB3', '#9EFE53', '#BE3C48', null],
    horns: [null, null, null, null, null],
    antenna: [null, null, null, null, null],
};

export interface StrandKey {
    face: HairFace;
    index: number;
}

function colorlessTag(style: CustomHair): NbtCompound {
    const tag = style.save();
    tag.remove('gc');
    return tag;
}

function snapshot(styles: HairStyleSet): CustomHair[] {
    return styles.map((style) => style.copy());
}

function keyOf(flat: number): StrandKey {
    let face = FACES[0];
    for (const candidate of FACES) if (flat >= flatIndex(candidate, 0)) face = candidate;
    return { face, index: flat - flatIndex(face, 0) };
}

function mirrorKey(key: StrandKey): StrandKey {
    return { face: mirrorFace(key.face), index: mirrorIndex(key.face, key.index) };
}

function hasOwnColorOtherThan(strand: HairStrand, global: string): boolean {
    const differs = (color: string | null) => color !== null && color !== global;
    if (differs(strand.color) || differs(strand.tipColor)) return true;
    return strand.getOverrides().some((override) => override.index < strand.segments && differs(override.color));
}

export interface EditorLoadResult {
    loaded: boolean;
    fullSet: boolean;
}

export type CheckState = 'checked' | 'unchecked' | 'mixed';

export class HairEditorState {
    readonly styles: HairStyleSet = emptyStyleSet();
    readonly limits: HairLimits = DEFAULT_LIMITS;
    readonly hidden = new Set<number>();
    readonly locked = new Set<number>();

    slot: HairStyleSlot = BASE_SLOT;
    face: HairFace = FRONT;
    shape: RaceShape = 'hair';
    mirror = false;
    hairBase = true;
    bodyVisible = true;
    formPreview = false;
    presetId = 0;
    selectionStartMs = 0;
    version = 0;
    hiddenVersion = 0;
    onLimit: (() => void) | null = null;

    private selection: number[] = [];
    private primary = -1;
    private segment = -1;
    private initialTags: NbtCompound[] = [];
    private initialGlobalColor = '#000000';
    private undoStack: CustomHair[][] = [];
    private redoStack: CustomHair[][] = [];
    private gestureActive = false;
    private clipboard: { key: StrandKey; strand: HairStrand }[] = [];
    private forceDirty = false;
    private readonly listeners = new Set<() => void>();

    constructor() {
        this.resetBaseline();
    }

    subscribe(listener: () => void): () => void {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    }

    getVersion(): number {
        return this.version;
    }

    notify(): void {
        this.version++;
        for (const listener of this.listeners) listener();
    }

    private limitHit(): void {
        this.onLimit?.();
    }

    loadCode(code: string): EditorLoadResult {
        const trimmed = code.trim();
        if (!trimmed) return { loaded: false, fullSet: false };
        if (isFullSetCode(trimmed)) {
            const set = fromFullSetCode(trimmed);
            if (!set) return { loaded: false, fullSet: true };
            SLOTS.forEach((slot) => {
                sanitize(set[slot.index], slot, this.limits);
                this.styles[slot.index].copyFrom(set[slot.index]);
            });
        } else {
            const single = fromCode(trimmed);
            if (!single) return { loaded: false, fullSet: false };
            sanitize(single, BASE_SLOT, this.limits);
            this.styles.forEach((style, index) => (index === BASE_SLOT.index ? style.copyFrom(single) : style.clear()));
            const color = single.globalColor;
            this.styles.forEach((style) => style.setGlobalColor(color));
        }
        this.presetId = 0;
        this.resetHistory();
        return { loaded: true, fullSet: isFullSetCode(trimmed) };
    }

    loadPreset(presetId: number): void {
        if (!presetExists(presetId)) return;
        SLOTS.forEach((slot) => this.styles[slot.index].copyFrom(getPreset(presetId, slot)));
        this.presetId = presetId;
        this.resetHistory();
    }

    private resetHistory(): void {
        this.clearSelection();
        this.undoStack = [];
        this.redoStack = [];
        this.resetBaseline();
        this.notify();
    }

    markSaved(): void {
        this.resetBaseline();
        this.notify();
    }

    private resetBaseline(): void {
        this.initialTags = this.styles.map(colorlessTag);
        this.initialGlobalColor = this.globalColor();
        this.forceDirty = false;
    }

    style(): CustomHair {
        return this.styles[this.slot.index];
    }

    globalColor(): string {
        return this.styles[BASE_SLOT.index].globalColor;
    }

    setGlobalColor(hex: string | null): void {
        const color = normalizeColor(hex) ?? this.initialGlobalColor;
        for (const style of this.styles) {
            style.setGlobalColor(color);
            style.markChanged();
        }
        this.notify();
    }

    formColor(): string | null {
        return this.formPreview ? FORM_COLORS[this.shape][this.slot.index] : null;
    }

    hasFormColor(): boolean {
        return FORM_COLORS[this.shape][this.slot.index] !== null;
    }

    setFormPreview(value: boolean): void {
        this.formPreview = value;
        this.notify();
    }

    previewColor(): string {
        return this.formColor() ?? this.globalColor();
    }

    isDirty(): boolean {
        if (this.forceDirty || this.globalColor() !== this.initialGlobalColor) return true;
        return this.styles.some((style, index) => !colorlessTag(style).equals(this.initialTags[index]));
    }

    exportStyle(): string {
        return toCode(this.style());
    }

    exportFull(): string {
        return toFullSetCode(this.styles);
    }

    importStyle(code: string): boolean {
        const imported = isFullSetCode(code) ? fromFullSetCode(code)?.[this.slot.index] ?? null : fromCode(code);
        if (!imported) return false;
        sanitize(imported, this.slot, this.limits);
        this.recordStep();
        const color = this.globalColor();
        const previous = this.style().copy();
        this.style().copyFrom(imported);
        keepJointStyles(this.style(), previous);
        this.style().setGlobalColor(color);
        this.presetId = 0;
        this.trimImported([this.style()]);
        this.afterStyleChange();
        return true;
    }

    importFull(code: string): boolean {
        const imported = fromFullSetCode(code);
        if (!imported) return false;
        SLOTS.forEach((slot) => sanitize(imported[slot.index], slot, this.limits));
        this.recordStep();
        SLOTS.forEach((slot) => {
            const target = this.styles[slot.index];
            const previous = target.copy();
            target.copyFrom(imported[slot.index]);
            keepJointStyles(target, previous);
        });
        this.presetId = 0;
        this.trimImported(this.styles);
        this.afterStyleChange();
        return true;
    }

    private trimImported(styles: CustomHair[]): void {
        const max = this.maxStrands();
        if (max <= 0) return;
        let removed = 0;
        for (const style of styles) {
            let kept = 0;
            for (const face of FACES) {
                style.getStrands(face).forEach((strand, index) => {
                    if (!strand.isVisible()) return;
                    if (kept++ < max) return;
                    strand.copyFrom(createDefaultStrand(face, index));
                    removed++;
                });
            }
        }
        if (removed > 0) this.limitHit();
    }

    private afterStyleChange(): void {
        this.enforceStrandLimit();
        this.clampSegmentSelection();
        this.notify();
    }

    maxStrands(): number {
        return this.shape === 'horns' ? HORN_STRANDS : 0;
    }

    private allowsStrands(count: number): boolean {
        const max = this.maxStrands();
        return max <= 0 || count <= max;
    }

    private enforceStrandLimit(): void {
        if (this.styles.every((style) => this.allowsStrands(style.getVisibleStrandCount()))) return;
        const previous = this.undoStack.pop();
        if (previous) previous.forEach((style, index) => this.styles[index].copyFrom(style));
        this.limitHit();
    }

    allowsHairBase(): boolean {
        return this.shape === 'hair';
    }

    showsHairBase(): boolean {
        return this.hairBase && this.allowsHairBase();
    }

    setShape(shape: RaceShape): void {
        if (shape === this.shape) return;
        const pristine = !this.isDirty();
        this.shape = shape;
        if (this.formPreview && !FORM_COLORS[shape].some((color) => color !== null)) this.formPreview = false;
        this.clearSelection();
        this.applyPreset(defaultPreset(shape));
        if (pristine) this.markSaved();
    }

    setSlot(slot: HairStyleSlot): void {
        if (slot === this.slot) return;
        this.slot = slot;
        this.clampSegmentSelection();
        this.restartPulse();
        this.notify();
    }

    setFace(face: HairFace): void {
        this.face = face;
        this.notify();
    }

    get selectedFace(): HairFace | null {
        return this.primary < 0 ? null : keyOf(this.primary).face;
    }

    get selectedIndex(): number {
        return this.primary < 0 ? -1 : keyOf(this.primary).index;
    }

    get selectedSegment(): number {
        return this.segment;
    }

    select(face: HairFace | null, index: number): void {
        if (!face) {
            this.clearSelection();
            return;
        }
        const flat = flatIndex(face, index);
        this.selection = [flat];
        this.primary = flat;
        this.segment = -1;
        this.face = face;
        this.restartPulse();
        this.notify();
    }

    toggleSelection(face: HairFace, index: number): void {
        const flat = flatIndex(face, index);
        if (this.selection.includes(flat)) {
            this.selection = this.selection.filter((other) => other !== flat);
            if (this.primary === flat) {
                this.primary = this.selection.length ? this.selection[this.selection.length - 1] : -1;
                this.segment = -1;
            }
        } else {
            this.selection = [...this.selection, flat];
            this.primary = flat;
            this.segment = -1;
        }
        if (this.selectedFace) this.face = this.selectedFace;
        this.restartPulse();
        this.notify();
    }

    addToSelection(keys: StrandKey[]): number {
        let added = 0;
        for (const key of keys) {
            const flat = flatIndex(key.face, key.index);
            if (this.selection.includes(flat)) continue;
            this.selection = [...this.selection, flat];
            added++;
            if (this.primary < 0) {
                this.primary = flat;
                this.segment = -1;
            }
        }
        if (added > 0 && this.selectedFace) this.face = this.selectedFace;
        this.restartPulse();
        this.notify();
        return added;
    }

    makePrimary(face: HairFace, index: number): void {
        const flat = flatIndex(face, index);
        if (!this.selection.includes(flat)) return;
        if (this.primary !== flat) {
            this.primary = flat;
            this.segment = -1;
        }
        this.face = face;
    }

    selectSegment(segment: number): void {
        this.segment = this.primary < 0 ? -1 : Math.max(-1, segment);
        this.clampSegmentSelection();
        this.restartPulse();
        this.notify();
    }

    clearSelection(): void {
        this.selection = [];
        this.primary = -1;
        this.segment = -1;
        this.notify();
    }

    hasSelection(): boolean {
        return this.selection.length > 0;
    }

    selectionSize(): number {
        return this.selection.length;
    }

    isMultiSelection(): boolean {
        return this.selection.length > 1;
    }

    isSelected(face: HairFace, index: number): boolean {
        return this.selection.includes(flatIndex(face, index));
    }

    selectedKeys(): StrandKey[] {
        return this.selection.map(keyOf);
    }

    selectionMask(out: Float32Array): Float32Array {
        out.fill(0);
        for (const flat of this.selection) if (flat < STRAND_COUNT) out[flat] = 1;
        return out;
    }

    selectedStrand(): HairStrand | null {
        const face = this.selectedFace;
        return face ? this.style().getStrand(face, this.selectedIndex) : null;
    }

    editableStrands(): HairStrand[] {
        const primary = this.selectedStrand();
        const strands = this.selectedKeys()
            .map((key) => this.style().getStrand(key.face, key.index))
            .filter((strand): strand is HairStrand => !!strand && strand.isVisible() && strand !== primary);
        return primary && primary.isVisible() ? [primary, ...strands] : strands;
    }

    hasEmptySelected(): boolean {
        return this.selectedKeys().some((key) => {
            const strand = this.style().getStrand(key.face, key.index);
            return !!strand && !strand.isVisible();
        });
    }

    isHidden(face: HairFace, index: number): boolean {
        return this.hidden.has(flatIndex(face, index));
    }

    isLocked(face: HairFace, index: number): boolean {
        return this.locked.has(flatIndex(face, index));
    }

    toggleHidden(face: HairFace, index: number): void {
        const flat = flatIndex(face, index);
        if (!this.hidden.delete(flat)) this.hidden.add(flat);
        this.hiddenVersion++;
        this.notify();
    }

    setHiddenSelected(value: boolean): void {
        for (const flat of this.selection) {
            if (value) this.hidden.add(flat);
            else this.hidden.delete(flat);
        }
        this.hiddenVersion++;
        this.notify();
    }

    setLockedSelected(value: boolean): void {
        for (const flat of this.selection) {
            if (value) this.locked.add(flat);
            else this.locked.delete(flat);
        }
        this.notify();
    }

    selectionState(set: Set<number>): CheckState {
        const inSet = this.selection.filter((flat) => set.has(flat)).length;
        return inSet === 0 ? 'unchecked' : inSet === this.selection.length ? 'checked' : 'mixed';
    }

    setMirror(value: boolean): void {
        this.mirror = value;
        this.notify();
    }

    setHairBase(value: boolean): void {
        this.hairBase = value;
        this.notify();
    }

    setBodyVisible(value: boolean): void {
        this.bodyVisible = value;
        this.notify();
    }

    applyPreset(presetId: number): boolean {
        if (!presetExists(presetId)) return false;
        this.recordStep();
        const color = this.globalColor();
        SLOTS.forEach((slot) => {
            const target = this.styles[slot.index];
            const previous = target.copy();
            target.copyFrom(getPreset(presetId, slot));
            keepJointStyles(target, previous);
            target.setGlobalColor(color);
        });
        this.presetId = presetId;
        this.forceDirty = true;
        this.afterStyleChange();
        return true;
    }

    beginGesture(): void {
        if (this.gestureActive) return;
        this.pushHistory();
        this.gestureActive = true;
    }

    endGesture(): void {
        this.gestureActive = false;
    }

    recordStep(): void {
        this.pushHistory();
    }

    private pushHistory(): void {
        this.undoStack.push(snapshot(this.styles));
        while (this.undoStack.length > MAX_HISTORY) this.undoStack.shift();
        this.redoStack = [];
    }

    canUndo(): boolean {
        return this.undoStack.length > 0;
    }

    canRedo(): boolean {
        return this.redoStack.length > 0;
    }

    undo(): boolean {
        const previous = this.undoStack.pop();
        if (!previous) return false;
        this.redoStack.push(snapshot(this.styles));
        previous.forEach((style, index) => this.styles[index].copyFrom(style));
        this.clampSegmentSelection();
        this.notify();
        return true;
    }

    redo(): boolean {
        const next = this.redoStack.pop();
        if (!next) return false;
        this.undoStack.push(snapshot(this.styles));
        next.forEach((style, index) => this.styles[index].copyFrom(style));
        this.afterStyleChange();
        return true;
    }

    modifySelected(action: (strand: HairStrand) => void): void {
        this.modify(this.selectedKeys(), action, false);
    }

    modifyEditable(action: (strand: HairStrand) => void): void {
        this.modify(this.selectedKeys(), action, true);
    }

    modify(keys: StrandKey[], action: (strand: HairStrand) => void, visibleOnly: boolean): void {
        const touched: { key: StrandKey; wasVisible: boolean }[] = [];
        for (const key of keys) {
            const strand = this.style().getStrand(key.face, key.index);
            if (!strand || (visibleOnly && !strand.isVisible())) continue;
            touched.push({ key, wasVisible: strand.isVisible() });
            const mirrored = this.mirrorTarget(key);
            if (mirrored) touched.push({ key: mirrorKey(key), wasVisible: mirrored.isVisible() });
            action(strand);
            this.propagateMirror(key);
        }
        if (!this.allowsStrands(this.style().getVisibleStrandCount())) {
            for (const entry of touched) {
                if (!entry.wasVisible) this.style().getStrand(entry.key.face, entry.key.index)?.copyFrom(createDefaultStrand(entry.key.face, entry.key.index));
            }
            this.limitHit();
        }
        this.clampSegmentSelection();
        this.style().markChanged();
        this.notify();
    }

    private mirrorTarget(key: StrandKey): HairStrand | null {
        if (!this.mirror) return null;
        const mirrored = mirrorKey(key);
        if (mirrored.face === key.face && mirrored.index === key.index) return null;
        if (this.isSelected(mirrored.face, mirrored.index)) return null;
        return this.style().getStrand(mirrored.face, mirrored.index);
    }

    propagateMirror(key: StrandKey): void {
        const target = this.mirrorTarget(key);
        const source = this.style().getStrand(key.face, key.index);
        if (!target || !source) return;
        target.copyFrom(source);
        target.mirror();
    }

    propagateMirrorOfSelection(): void {
        for (const key of this.selectedKeys()) this.propagateMirror(key);
    }

    copyStrand(): void {
        const entries = this.selectedKeys()
            .map((key) => ({ key, strand: this.style().getStrand(key.face, key.index) }))
            .filter((entry): entry is { key: StrandKey; strand: HairStrand } => !!entry.strand && entry.strand.isVisible())
            .map((entry) => ({ key: entry.key, strand: entry.strand.copy() }));
        if (entries.length === 0) return;
        this.clipboard = entries;
        this.notify();
    }

    hasStrandClipboard(): boolean {
        return this.clipboard.length > 0;
    }

    canPaste(): boolean {
        return this.clipboard.length > 0 && (this.clipboard.length > 1 || this.hasSelection());
    }

    pasteStrand(): void {
        if (!this.canPaste()) return;
        this.recordStep();
        if (this.clipboard.length === 1) {
            const source = this.clipboard[0].strand;
            this.modifySelected((strand) => strand.copyFrom(source));
            return;
        }
        this.selection = this.clipboard.map((entry) => flatIndex(entry.key.face, entry.key.index));
        this.primary = this.selection[0];
        this.segment = -1;
        for (const entry of this.clipboard) this.modify([entry.key], (strand) => strand.copyFrom(entry.strand), false);
    }

    addStrandToSelectedSlot(): void {
        if (!this.hasSelection()) return;
        this.recordStep();
        this.modifySelected((strand) => strand.makeVisibleWithDefaults());
    }

    clearSelectedStrand(): void {
        if (!this.hasSelection()) return;
        this.recordStep();
        for (const key of this.selectedKeys()) this.modify([key], (strand) => strand.copyFrom(createDefaultStrand(key.face, key.index)), false);
        this.selectSegment(-1);
    }

    copyStrandToOtherStyles(): void {
        const keys = this.selectedKeys();
        if (keys.length === 0) return;
        this.recordStep();
        for (const other of SLOTS) {
            if (other === this.slot) continue;
            const target = this.styles[other.index];
            for (const key of keys) {
                const strand = this.style().getStrand(key.face, key.index);
                if (!strand) continue;
                target.setStrand(key.face, key.index, strand);
                const mirrored = mirrorKey(key);
                if (this.mirror && !this.isSelected(mirrored.face, mirrored.index)) {
                    const mirrorStrand = target.getStrand(mirrored.face, mirrored.index);
                    if (mirrorStrand && (mirrored.face !== key.face || mirrored.index !== key.index)) {
                        mirrorStrand.copyFrom(strand);
                        mirrorStrand.mirror();
                    }
                }
            }
        }
        this.afterStyleChange();
    }

    canKeepColor(): boolean {
        const global = this.globalColor();
        return this.editableStrands().some((strand) => hasOwnColorOtherThan(strand, global));
    }

    keepColorState(): CheckState {
        const strands = this.editableStrands();
        const kept = strands.filter((strand) => strand.keepColor).length;
        return kept === 0 ? 'unchecked' : kept === strands.length ? 'checked' : 'mixed';
    }

    setKeepColor(keep: boolean): void {
        const global = this.globalColor();
        this.recordStep();
        this.modifyEditable((strand) => {
            if (!keep || hasOwnColorOtherThan(strand, global)) strand.keepColor = keep;
        });
    }

    copyStyleFrom(source: HairStyleSlot): void {
        if (source === this.slot) return;
        this.recordStep();
        this.style().copyFrom(this.styles[source.index]);
        this.afterStyleChange();
    }

    clearStyle(): void {
        this.recordStep();
        this.style().clear();
        this.style().keepEmpty = true;
        this.style().markChanged();
        this.selectSegment(-1);
    }

    canGenerateFromBase(): boolean {
        return !this.styles[BASE_SLOT.index].isEmpty();
    }

    generateFromBase(target: HairStyleSlot | null): boolean {
        const base = this.styles[BASE_SLOT.index];
        if (base.isEmpty() || target === BASE_SLOT) return false;
        this.recordStep();
        const color = this.globalColor();
        const generated = target ? new Map([[target, generate(base, target, this.limits, templates())]]) : generateAll(base, this.limits, templates());
        for (const [slot, hair] of generated) {
            const style = this.styles[slot.index];
            const previous = style.copy();
            style.copyFrom(hair);
            keepJointStyles(style, previous);
            style.setGlobalColor(color);
        }
        this.slot = target ?? SLOTS[1];
        this.afterStyleChange();
        return true;
    }

    resetSelectedSegment(): void {
        const segment = this.segment;
        if (segment < 0) return;
        this.recordStep();
        this.modifyEditable((strand) => strand.removeOverride(segment));
    }

    baseRotation(axis: number): number {
        const face = this.selectedFace;
        return face ? getBaseRotation(face)[axis] : 0;
    }

    clampSegmentSelection(): void {
        const strand = this.selectedStrand();
        if (!strand || !strand.isVisible()) {
            this.segment = -1;
            return;
        }
        if (this.segment >= strand.segments) this.segment = strand.segments - 1;
    }

    restartPulse(): void {
        this.selectionStartMs = performance.now();
    }

    nonEmptySlots(): boolean[] {
        return this.styles.map((style) => !style.isEmpty());
    }
}

function keepJointStyles(target: CustomHair, previous: CustomHair): void {
    for (const face of FACES) {
        for (let index = 0; index < face.maxStrands; index++) {
            const before = previous.getStrand(face, index);
            const after = target.getStrand(face, index);
            if (!before || !after || !before.isVisible() || !after.isVisible()) continue;
            if (before.jointStyle !== 'BLOCKS') after.setJointStyle(before.jointStyle);
        }
    }
    target.markChanged();
}
