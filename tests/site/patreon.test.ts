import { test } from "node:test";
import assert from "node:assert/strict";
import { pickSupporters, shortName } from "../../src/lib/patreon.ts";

const tier = (id: string, title: string, cents: number) => ({ id, type: "tier", attributes: { title, amount_cents: cents } });
const member = (id: string, name: string, status: string, tiers: string[]) => ({
  id, type: "member",
  attributes: { full_name: name, patron_status: status },
  relationships: { currently_entitled_tiers: { data: tiers.map((t) => ({ id: t })) } },
});

test("names become first name and last initial", () => {
  assert.equal(shortName("Bruno Vargas Soto"), "Bruno S.");
  assert.equal(shortName("  vegeta "), "vegeta");
});

test("only active patrons on the Supporter tier or above are listed, sorted, without duplicates", () => {
  const pages = [{
    data: [
      member("1", "Goku Son", "active_patron", ["sup"]),
      member("2", "Krillin", "active_patron", ["fan"]),
      member("3", "Vegeta Prince", "former_patron", ["elite"]),
      member("4", "Bulma Briefs", "active_patron", ["elite"]),
      member("5", "Goku Son", "active_patron", ["elite"]),
    ],
    included: [tier("fan", "Fan", 100), tier("sup", "Supporter", 500), tier("elite", "Elite", 1500)],
  }];
  assert.deepEqual(pickSupporters(pages), ["Bulma B.", "Goku S."]);
});

test("without a Supporter tier every active patron counts", () => {
  const pages = [{ data: [member("1", "Gohan", "active_patron", [])], included: [] }];
  assert.deepEqual(pickSupporters(pages), ["Gohan"]);
});
