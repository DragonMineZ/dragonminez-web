import { test } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";

// ponytail: the hair lib uses extensionless imports and parameter properties, which node's type stripping rejects; esbuild comes with astro
const esbuild = import.meta.resolve("esbuild");
register("data:text/javascript," + encodeURIComponent(`
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
const { transformSync } = await import(${JSON.stringify(esbuild)});
export async function resolve(specifier, context, next) {
  try { return await next(specifier, context); }
  catch (error) { if (specifier.startsWith(".") && !/[.][a-z]+$/.test(specifier)) return next(specifier + ".ts", context); throw error; }
}
export async function load(url, context, next) {
  if (!url.startsWith("file:") || !url.includes("/src/lib/hair/")) return next(url, context);
  const { code } = transformSync(readFileSync(fileURLToPath(url), "utf8"), { loader: "ts", format: "esm" });
  return { format: "module", source: code, shortCircuit: true };
}`));

const { fromCode, toCode } = await import("../../src/lib/hair/codec.ts");
const { BASE_SLOT, FACES, FRONT, SLOTS, SSJ_SLOT, SSJ4_SLOT } = await import("../../src/lib/hair/faces.ts");
const { DEFAULT_LIMITS } = await import("../../src/lib/hair/limits.ts");
const { getPreset, isBaldPreset, presetIds, templates } = await import("../../src/lib/hair/presets.ts");
const { generate, generateAll } = await import("../../src/lib/hair/generate.ts");
const { HairEditorState } = await import("../../src/lib/hair/editorState.ts");

test("every 3.0 preset decodes into every slot", () => {
  for (const id of [...presetIds("hair"), ...presetIds("horns")]) {
    for (const slot of SLOTS) assert.ok(getPreset(id, slot), `preset ${id} ${slot.name}`);
    if (isBaldPreset(id)) assert.ok(getPreset(id, BASE_SLOT).isEmpty(), `preset ${id}`);
  }
  assert.ok(!templates().defaultSsj3.isEmpty() && !templates().longSsj3.isEmpty() && !templates().defaultSsj4.isEmpty());
});

test("keep color (kc) and keep empty (e) survive a code round trip", () => {
  const hair = getPreset(1, BASE_SLOT);
  const strand = hair.getStrand(FRONT, 1)!;
  strand.setColor("#FF0000");
  strand.keepColor = true;
  const loaded = fromCode(toCode(hair))!;
  assert.equal(loaded.getStrand(FRONT, 1)!.keepColor, true);
  assert.equal(loaded.getStrand(FRONT, 0)!.keepColor, false);

  hair.clear();
  hair.keepEmpty = true;
  assert.equal(fromCode(toCode(hair))!.isKeptEmpty(), true);
});

test("generate from base fills every form and is deterministic", () => {
  for (const id of presetIds("hair").filter((preset) => !isBaldPreset(preset))) {
    const base = getPreset(id, BASE_SLOT);
    const all = generateAll(base, DEFAULT_LIMITS, templates());
    for (const slot of SLOTS.slice(1)) {
      const style = all.get(slot)!;
      assert.ok(!style.isEmpty(), `preset ${id} ${slot.name}`);
      for (const face of FACES) for (const strand of style.getStrands(face)) {
        assert.ok([strand.rotationX, strand.rotationY, strand.rotationZ, strand.bendX, strand.length].every(Number.isFinite), `preset ${id} ${slot.name}`);
      }
    }
    assert.equal(toCode(generate(base, SSJ_SLOT, DEFAULT_LIMITS, templates())), toCode(all.get(SSJ_SLOT)!));
  }
});

test("horns mode loads a horn preset (undoable) and refuses a fifth strand", () => {
  const state = new HairEditorState();
  state.loadPreset(1);
  let limits = 0;
  state.onLimit = () => limits++;
  state.setShape("horns");
  assert.ok(state.styles.every((style) => style.getVisibleStrandCount() <= 4));
  assert.ok(state.undo());
  assert.equal(state.style().getVisibleStrandCount(), getPreset(1, BASE_SLOT).getVisibleStrandCount());
  state.style().clear();
  for (let i = 0; i < 4; i++) state.modify([{ face: FACES[1], index: i }], (strand) => strand.makeVisibleWithDefaults(), false);
  const before = limits;
  state.modify([{ face: FACES[2], index: 0 }], (strand) => strand.makeVisibleWithDefaults(), false);
  assert.equal(state.style().getVisibleStrandCount(), 4);
  assert.equal(limits, before + 1);
});

test("clearing a style marks it kept empty, so SSJ4 no longer falls back", () => {
  const state = new HairEditorState();
  state.loadPreset(1);
  state.setSlot(SSJ4_SLOT);
  state.clearStyle();
  assert.equal(state.style().isKeptEmpty(), true);
  assert.equal(fromCode(state.exportStyle())!.isKeptEmpty(), true);
});

test("importing a big hair into frost demon mode keeps the first 4 strands, like the game", () => {
  const state = new HairEditorState();
  const code = toCode(getPreset(1, BASE_SLOT));
  state.setShape("horns");
  let warned = false;
  state.onLimit = () => { warned = true; };
  assert.ok(state.importStyle(code));
  assert.equal(state.style().getVisibleStrandCount(), 4);
  assert.ok(warned);
});
