import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { people } from "../../src/lib/story.ts";
import * as en from "../../src/i18n/story/en.ts";
import * as es from "../../src/i18n/story/es.ts";
import * as pt from "../../src/i18n/story/pt.ts";

test("the letter is complete in every language and signed by everyone on the page", () => {
  for (const [lang, text] of Object.entries({ en, es, pt })) {
    assert.ok(text.title && text.description && text.letter.heading, lang);
    assert.ok(text.letter.paragraphs.length && text.letter.paragraphs.every(Boolean), `${lang} paragraphs`);
    for (const person of people) assert.ok(text.letter.signoff.includes(person.name), `${lang} signoff: ${person.name}`);
  }
});

test("every person's skin is a 64x64 or 64x32 PNG", () => {
  for (const person of people) {
    const png = readFileSync(new URL(`../../public/story/skins/${person.skin}.png`, import.meta.url));
    assert.equal(png.subarray(1, 4).toString(), "PNG", person.id);
    const [width, height] = [png.readUInt32BE(16), png.readUInt32BE(20)];
    assert.ok(width === 64 && (height === 64 || height === 32), `${person.id}: ${width}x${height}`);
  }
});
