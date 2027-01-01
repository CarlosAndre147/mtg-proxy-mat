/* The cards the ghost answers with: real ones, that do what the answer does and are legal
 * where they are used. Names, costs and pictures are Scryfall's (26 December 2026).
 *
 * `mana` is what it takes to use it: the whole turn of a Relic of Progenitus, the price of
 * a Blasphemous Act with creatures around. `hits` has a letter for each type it takes:
 * creature, artifact, enchantment, planeswalker (w), land, instant or sorcery (i), or * for
 * anything. `n` is the damage, the -N/-N or how many cards; `up` and `least`, limits of
 * mana value; `each`, that it reaches every opponent; `final`, that nothing it destroys regenerates. `in` has the first letter of the
 * formats of formats.js (IN, below); those of "limited" are common or uncommon, but for the sweepers. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.PlayGhostCards = api;
})(globalThis, function () {
  "use strict";
  // prettier-ignore
  const LIST = [
    // Takes one permanent.
    { name: "Swords to Plowshares", id: "f7e12477-d59f-442b-a678-1be746d0b7be", cost: "{W}", mana: 1, colors: "W", type: "Instant", kind: "spot", does: "exile", hits: "c", in: "cobl" },
    { name: "Path to Exile", id: "22e08a78-55b7-46b0-bd1a-a51548fc1861", cost: "{W}", mana: 1, colors: "W", type: "Instant", kind: "spot", does: "exile", hits: "c", in: "cobsl" },
    { name: "Generous Gift", id: "fc70e127-ffc8-45ed-9ca3-7f9f926ac4d5", cost: "{2}{W}", mana: 3, colors: "W", type: "Instant", kind: "spot", does: "destroy", hits: "caewl", in: "copsl" },
    { name: "Disenchant", id: "7ac43e16-8b14-46f2-877a-600ea918766b", cost: "{1}{W}", mana: 2, colors: "W", type: "Instant", kind: "spot", does: "destroy", hits: "ae", in: "cobpsl" },
    { name: "Fateful Absence", id: "eca8d6f8-c6f1-437c-99e2-4281eae14a6f", cost: "{1}{W}", mana: 2, colors: "W", type: "Instant", kind: "spot", does: "destroy", hits: "cw", in: "cobs" },
    { name: "Rapid Hybridization", id: "ccda5bda-5afd-4548-bd48-12c780bfa68b", cost: "{U}", mana: 1, colors: "U", type: "Instant", kind: "spot", does: "destroy", hits: "c", final: true, in: "cobsl" },
    { name: "Pongify", id: "4131fa63-5afc-4b63-a4b4-f47b4bced87f", cost: "{U}", mana: 1, colors: "U", type: "Instant", kind: "spot", does: "destroy", hits: "c", final: true, in: "cobsl" },
    { name: "Reality Shift", id: "920bb44e-aa7f-4ee9-ab19-30114f55ec9b", cost: "{1}{U}", mana: 2, colors: "U", type: "Instant", kind: "spot", does: "exile", hits: "c", in: "cosl" },
    { name: "Unsubstantiate", id: "2dc0bafd-debc-4b62-9fe0-56b4aad02484", cost: "{1}{U}", mana: 2, colors: "U", type: "Instant", kind: "spot", does: "bounce", hits: "c", in: "cobsl" },
    { name: "Resculpt", id: "5443f46d-03f9-468e-a78d-a059529b1151", cost: "{1}{U}", mana: 2, colors: "U", type: "Instant", kind: "spot", does: "exile", hits: "ca", in: "cobpsl" },
    { name: "Infernal Grasp", id: "f67b323d-0dda-45f8-84b7-d883ce5045a8", cost: "{1}{B}", mana: 2, colors: "B", type: "Instant", kind: "spot", does: "destroy", hits: "c", in: "cobsl" },
    { name: "Go for the Throat", id: "7fdafc6a-a53e-421d-8494-2a34f945d178", cost: "{1}{B}", mana: 2, colors: "B", type: "Instant", kind: "spot", does: "destroy", hits: "c", not: "Artifact", in: "cobpsl" },
    { name: "Murder", id: "1f29d9e4-3100-43cb-9723-7d5c23f89b12", cost: "{1}{B}{B}", mana: 3, colors: "B", type: "Instant", kind: "spot", does: "destroy", hits: "c", in: "cobpsl" },
    { name: "Hero's Downfall", id: "ad2c01d9-8f54-46c0-9dc9-d4d4764ce1c9", cost: "{1}{B}{B}", mana: 3, colors: "B", type: "Instant", kind: "spot", does: "destroy", hits: "cw", in: "cobsl" },
    { name: "Feed the Swarm", id: "2246c098-1071-4cc3-a60a-802406e2827b", cost: "{1}{B}", mana: 2, colors: "B", type: "Sorcery", kind: "spot", does: "destroy", hits: "ce", in: "cobpsl" },
    { name: "Fatal Push", id: "6e9d8fe4-fd9b-4923-92bf-7dd6b8fa02e7", cost: "{B}", mana: 1, colors: "B", type: "Instant", kind: "spot", does: "destroy", hits: "c", up: 2, in: "cobsl" },
    { name: "Cast Down", id: "aba79021-39af-4e74-beb5-f2f508c865b2", cost: "{1}{B}", mana: 2, colors: "B", type: "Instant", kind: "spot", does: "destroy", hits: "c", not: "Legendary", in: "cobpsl" },
    { name: "Diabolic Edict", id: "4eabbed2-1399-4cf1-9eba-b53c56caced4", cost: "{1}{B}", mana: 2, colors: "B", type: "Instant", kind: "spot", does: "sacrifice", hits: "c", in: "copsl" },
    { name: "Chaos Warp", id: "fb8d8106-b9bd-405c-886e-72fc301c65e1", cost: "{2}{R}", mana: 3, colors: "R", type: "Instant", kind: "spot", does: "tuck", hits: "caewl", in: "cob" },
    { name: "Lightning Bolt", id: "7673784e-db4b-43a1-8d55-1bb9fc1e284f", cost: "{R}", mana: 1, colors: "R", type: "Instant", kind: "spot", does: "damage", hits: "cw", n: 3, in: "cobpsl" },
    { name: "Abrade", id: "1add1757-c1f8-448a-b279-c6940fb7ad5f", cost: "{1}{R}", mana: 2, colors: "R", type: "Instant", kind: "spot", does: "destroy", hits: "a", in: "cobpsl" },
    { name: "Vandalblast", id: "71067239-d46f-4201-a91c-6aa4c41fa8b1", cost: "{R}", mana: 1, colors: "R", type: "Sorcery", kind: "spot", does: "destroy", hits: "a", in: "copsl" },
    { name: "Fiery Annihilation", id: "54fe00aa-d284-48f9-b5a2-1bd4c5fa8e58", cost: "{2}{R}", mana: 3, colors: "R", type: "Instant", kind: "spot", does: "damage", hits: "c", n: 5, away: true, in: "cobsl" },
    { name: "Beast Within", id: "400b43aa-c1d2-4435-b863-061f43889422", cost: "{2}{G}", mana: 3, colors: "G", type: "Instant", kind: "spot", does: "destroy", hits: "caewl", in: "cobsl" },
    { name: "Nature's Claim", id: "d24b6640-ef2f-4c92-beb3-afdf78f9c2d5", cost: "{G}", mana: 1, colors: "G", type: "Instant", kind: "spot", does: "destroy", hits: "ae", in: "cobpsl" },
    { name: "Krosan Grip", id: "d3571dee-7b90-4c0c-abc7-59b515ffa129", cost: "{2}{G}", mana: 3, colors: "G", type: "Instant", kind: "spot", does: "destroy", hits: "ae", in: "cobsl" },
    { name: "Return to Nature", id: "7e99f99a-68a1-4f35-853c-794630d313fc", cost: "{1}{G}", mana: 2, colors: "G", type: "Instant", kind: "spot", does: "destroy", hits: "ae", in: "cobpsl" },
    { name: "Anguished Unmaking", id: "407183c6-c962-4f8c-867e-abc309b6c573", cost: "{1}{W}{B}", mana: 3, colors: "WB", type: "Instant", kind: "spot", does: "exile", hits: "caew", in: "cobs" },
    { name: "Despark", id: "2c09f45f-54a5-47b5-afd7-9ac7c05438e7", cost: "{W}{B}", mana: 2, colors: "WB", type: "Instant", kind: "spot", does: "exile", hits: "caew", least: 4, in: "cobsl" },
    { name: "Vindicate", id: "683c4e13-525c-45c9-8832-bfe67965c34e", cost: "{1}{W}{B}", mana: 3, colors: "WB", type: "Sorcery", kind: "spot", does: "destroy", hits: "caewl", in: "cobs" },
    { name: "Mortify", id: "88e85619-3a7d-48c2-b9b0-20718c913696", cost: "{1}{W}{B}", mana: 3, colors: "WB", type: "Instant", kind: "spot", does: "destroy", hits: "ce", in: "cobsl" },
    { name: "Terminate", id: "379ffc67-4142-4ead-a871-0f851523745e", cost: "{B}{R}", mana: 2, colors: "BR", type: "Instant", kind: "spot", does: "destroy", hits: "c", final: true, in: "cobpsl" },
    { name: "Bedevil", id: "985b9779-b8f6-4d7e-9490-5d2b91ee8db2", cost: "{B}{B}{R}", mana: 3, colors: "BR", type: "Instant", kind: "spot", does: "destroy", hits: "caw", in: "cobs" },
    { name: "Assassin's Trophy", id: "aaf258fc-3ba4-4b83-bdbf-10a07e0b6c03", cost: "{B}{G}", mana: 2, colors: "BG", type: "Instant", kind: "spot", does: "destroy", hits: "caewl", in: "cobs" },
    { name: "Putrefy", id: "ad6ed9f1-2014-49e2-91c6-2b55c8d60cdc", cost: "{1}{B}{G}", mana: 3, colors: "BG", type: "Instant", kind: "spot", does: "destroy", hits: "ca", final: true, in: "cobsl" },
    { name: "Lightning Helix", id: "4101e3fe-b0e7-4f0f-b9ac-9b61a4d628b3", cost: "{R}{W}", mana: 2, colors: "WR", type: "Instant", kind: "spot", does: "damage", hits: "cw", n: 3, in: "cobsl" },
    { name: "Abrupt Decay", id: "a8e328c6-3a84-49cf-a1a3-1d1e5373d274", cost: "{B}{G}", mana: 2, colors: "BG", type: "Instant", kind: "spot", does: "destroy", hits: "caew", up: 3, in: "cobs" },
    { name: "Void Rend", id: "2daab74d-d66b-4164-aa19-24e8d5536f7d", cost: "{W}{U}{B}", mana: 3, colors: "WUB", type: "Instant", kind: "spot", does: "destroy", hits: "caew", in: "cobs" },
    { name: "Utter End", id: "1819a0af-0775-431d-9637-13f8f10830f5", cost: "{2}{W}{B}", mana: 4, colors: "WB", type: "Instant", kind: "spot", does: "exile", hits: "caew", in: "cobs" },
    { name: "Baleful Mastery", id: "579e20e7-1395-4a6c-a836-ae3419fc8808", cost: "{3}{B}", mana: 4, colors: "B", type: "Instant", kind: "spot", does: "exile", hits: "cw", in: "cobs" },
    { name: "Scour from Existence", id: "6e47edb2-e43d-479f-a911-e72b67a06c3b", cost: "{7}", mana: 7, colors: "", type: "Instant", kind: "spot", does: "exile", hits: "caewl", in: "copsl" },
    { name: "Introduction to Annihilation", id: "b0bc4682-bcaf-4f51-be0b-9f2851a16e3b", cost: "{5}", mana: 5, colors: "", type: "Sorcery — Lesson", kind: "spot", does: "exile", hits: "caew", in: "cobpsl" },

    // Takes the whole table.
    { name: "Wrath of God", id: "537d2b05-3f52-45d6-8fe3-26282085d0c6", cost: "{2}{W}{W}", mana: 4, colors: "W", type: "Sorcery", kind: "wipe", does: "destroy", hits: "c", final: true, in: "cobsl" },
    { name: "Day of Judgment", id: "96e84bdc-8a9a-4c58-ba8b-9f052fd60069", cost: "{2}{W}{W}", mana: 4, colors: "W", type: "Sorcery", kind: "wipe", does: "destroy", hits: "c", in: "cobsl" },
    { name: "Supreme Verdict", id: "3892f1c5-937e-4ef4-b6f9-e0c0ded070d0", cost: "{1}{W}{W}{U}", mana: 4, colors: "WU", type: "Sorcery", kind: "wipe", does: "destroy", hits: "c", in: "cobsl" },
    { name: "Vanquish the Horde", id: "f392782b-7464-4617-b421-6b5d0e2880fc", cost: "{6}{W}{W}", mana: 4, colors: "W", type: "Sorcery", kind: "wipe", does: "destroy", hits: "c", in: "cobsl" },
    { name: "Austere Command", id: "a31ffc9e-d21b-4a8f-ac67-695e38e09e3b", cost: "{4}{W}{W}", mana: 6, colors: "W", type: "Sorcery", kind: "wipe", does: "destroy", hits: "c", in: "cobsl" },
    { name: "Farewell", id: "114d2180-093b-4838-97ad-badbc8ee50b0", cost: "{4}{W}{W}", mana: 6, colors: "W", type: "Sorcery", kind: "wipe", does: "exile", hits: "cae", grave: true, in: "cobsl" },
    { name: "Sunfall", id: "a560b9a7-4c00-4c0c-b63d-774d3f6b9aa9", cost: "{3}{W}{W}", mana: 5, colors: "W", type: "Sorcery", kind: "wipe", does: "exile", hits: "c", in: "cobsl" },
    { name: "Depopulate", id: "c53c1898-9107-4bf8-b249-d0502fb9596d", cost: "{2}{W}{W}", mana: 4, colors: "W", type: "Sorcery", kind: "wipe", does: "destroy", hits: "c", in: "cobsl" },
    { name: "Damnation", id: "d3c0aac5-b9f1-4446-bfea-3e1dd1cf1f2f", cost: "{2}{B}{B}", mana: 4, colors: "B", type: "Sorcery", kind: "wipe", does: "destroy", hits: "c", final: true, in: "cobsl" },
    { name: "Toxic Deluge", id: "de5afccc-8d42-4bd6-b068-b9ea2361655e", cost: "{2}{B}", mana: 3, colors: "B", type: "Sorcery", kind: "wipe", does: "shrink", hits: "c", n: 5, in: "cobsl" },
    { name: "Crux of Fate", id: "11721b88-2654-482c-b9d4-80e54efdbf63", cost: "{3}{B}{B}", mana: 5, colors: "B", type: "Sorcery", kind: "wipe", does: "destroy", hits: "c", not: "Dragon", in: "cobsl" },
    { name: "Languish", id: "e8701682-5b74-4855-adcf-7a1cf0c8cb41", cost: "{2}{B}{B}", mana: 4, colors: "B", type: "Sorcery", kind: "wipe", does: "shrink", hits: "c", n: 4, in: "cobsl" },
    { name: "Evacuation", id: "b11037bc-e719-461e-a89e-9c026dfd9fd4", cost: "{3}{U}{U}", mana: 5, colors: "U", type: "Instant", kind: "wipe", does: "bounce", hits: "c", in: "cosl" },
    { name: "Cyclonic Rift", id: "dfb7c4b9-f2f4-4d4e-baf2-86551c8150fe", cost: "{1}{U}", mana: 7, colors: "U", type: "Instant", kind: "wipe", does: "bounce", hits: "caew", in: "cobsl" },
    { name: "River's Rebuke", id: "32ae984e-5d1e-4497-9a71-7406f78c09f3", cost: "{4}{U}{U}", mana: 6, colors: "U", type: "Sorcery", kind: "wipe", does: "bounce", hits: "caew", in: "cobsl" },
    { name: "Blasphemous Act", id: "7d4b1d44-126e-4987-9a9f-f0f9627a09cb", cost: "{8}{R}", mana: 4, colors: "R", type: "Sorcery", kind: "wipe", does: "damage", hits: "c", n: 13, in: "cobsl" },
    { name: "Anger of the Gods", id: "f92088c2-74c2-4e63-8a54-83d39f9d6ad6", cost: "{1}{R}{R}", mana: 3, colors: "R", type: "Sorcery", kind: "wipe", does: "damage", hits: "c", n: 3, in: "cobsl" },
    { name: "Pyroclasm", id: "4391b0af-2f26-4a45-9e2a-5bd8e9838107", cost: "{1}{R}", mana: 2, colors: "R", type: "Sorcery", kind: "wipe", does: "damage", hits: "c", n: 2, in: "cobsl" },
    { name: "Chain Reaction", id: "6f34d11e-8452-448f-be4f-838e0ace9904", cost: "{2}{R}{R}", mana: 4, colors: "R", type: "Sorcery", kind: "wipe", does: "damage", hits: "c", n: 5, in: "cosl" },
    { name: "Fiery Cannonade", id: "396f1cdf-712b-4518-a0e8-0039303dccdc", cost: "{2}{R}", mana: 3, colors: "R", type: "Instant", kind: "wipe", does: "damage", hits: "c", n: 2, in: "cobpsl" },
    { name: "Bane of Progress", id: "54c98a43-d358-4bb5-ba65-dff25c2f12ea", cost: "{4}{G}{G}", mana: 6, colors: "G", type: "Creature — Elemental", kind: "wipe", does: "destroy", hits: "ae", in: "col" },
    { name: "Merciless Eviction", id: "1d395707-4e6d-4e2c-b977-d9b8c0c9eb80", cost: "{4}{W}{B}", mana: 6, colors: "WB", type: "Sorcery", kind: "wipe", does: "exile", hits: "c", in: "cosl" },
    { name: "Crypt Rats", id: "96916db2-5121-4ff1-880c-369744f11ecf", cost: "{2}{B}", mana: 6, colors: "B", type: "Creature — Rat", kind: "wipe", does: "damage", hits: "c", n: 3, in: "copsl" },
    { name: "Evincar's Justice", id: "2e0fffc6-4395-441e-95a9-c9cf33af7907", cost: "{2}{B}{B}", mana: 4, colors: "B", type: "Sorcery", kind: "wipe", does: "damage", hits: "c", n: 2, in: "copl" },
    { name: "Breath Weapon", id: "0174e40a-0ef5-4439-91e6-3fc39f482520", cost: "{2}{R}", mana: 3, colors: "R", type: "Instant", kind: "wipe", does: "damage", hits: "c", n: 2, not: "Dragon", in: "cobpl" },
    { name: "Oblivion Stone", id: "f0cd5548-ce7b-493a-8119-62f000839e4d", cost: "{3}", mana: 8, colors: "", type: "Artifact", kind: "wipe", does: "destroy", hits: "caew", in: "cosl" },
    { name: "Nevinyrral's Disk", id: "36fb6ee3-bd54-4e5b-b055-c2c42515c162", cost: "{4}", mana: 5, colors: "", type: "Artifact", kind: "wipe", does: "destroy", hits: "cae", in: "cosl" },
    { name: "All Is Dust", id: "4210c54e-89fd-4971-ab6a-ca8f4e7fe97a", cost: "{7}", mana: 7, colors: "", type: "Kindred Sorcery — Eldrazi", kind: "wipe", does: "sacrifice", hits: "caew", only: "colored", in: "cosl" },

    // Stops a spell.
    { name: "Counterspell", id: "4f616706-ec97-4923-bb1e-11a69fbaa1f8", cost: "{U}{U}", mana: 2, colors: "U", type: "Instant", kind: "counter", hits: "caewi", in: "cobpsl" },
    { name: "Negate", id: "52d58fe4-6070-4022-9cd7-c35a11b44525", cost: "{1}{U}", mana: 2, colors: "U", type: "Instant", kind: "counter", hits: "aewi", in: "cobpsl" },
    { name: "Essence Scatter", id: "32840097-0531-4c43-b6a8-e76c17420b04", cost: "{1}{U}", mana: 2, colors: "U", type: "Instant", kind: "counter", hits: "c", in: "cobpsl" },
    { name: "Arcane Denial", id: "5eb843ef-b223-40d0-a461-54b16d188d0e", cost: "{1}{U}", mana: 2, colors: "U", type: "Instant", kind: "counter", hits: "caewi", in: "copl" },
    { name: "Swan Song", id: "83d0b761-d694-4232-9f40-5bd8c82a05f1", cost: "{U}", mana: 1, colors: "U", type: "Instant", kind: "counter", hits: "ei", in: "cobs" },
    { name: "An Offer You Can't Refuse", id: "a829747f-cf9b-4d81-ba66-9f0630ed4565", cost: "{U}", mana: 1, colors: "U", type: "Instant", kind: "counter", hits: "aewi", in: "cobpsl" },
    { name: "Mana Drain", id: "3c429c40-2389-41e5-8681-4bb274e25eba", cost: "{U}{U}", mana: 2, colors: "U", type: "Instant", kind: "counter", hits: "caewi", in: "co" },
    { name: "Force of Will", id: "89f612d6-7c59-4a7b-a87d-45f789e88ba5", cost: "{3}{U}{U}", mana: 0, colors: "U", type: "Instant", kind: "counter", hits: "caewi", in: "co" },
    { name: "Dissolve", id: "b4fb87ab-8595-459a-a5f2-087296d9b120", cost: "{1}{U}{U}", mana: 3, colors: "U", type: "Instant", kind: "counter", hits: "caewi", in: "copsl" },
    { name: "Cancel", id: "475bff39-220a-4490-9c2e-d311e306a6db", cost: "{1}{U}{U}", mana: 3, colors: "U", type: "Instant", kind: "counter", hits: "caewi", in: "cobpsl" },
    { name: "Spell Pierce", id: "8dd4374f-0301-4b2e-bc99-2cd19568cb3b", cost: "{U}", mana: 1, colors: "U", type: "Instant", kind: "counter", hits: "aewi", in: "cobpsl" },
    { name: "Make Disappear", id: "3f2d6a21-ea77-484b-9e3a-1bd49806f907", cost: "{1}{U}", mana: 2, colors: "U", type: "Instant", kind: "counter", hits: "caewi", in: "cobpsl" },
    { name: "Dovin's Veto", id: "5d6b5054-2224-4f68-9d82-3ed17c5dacc4", cost: "{W}{U}", mana: 2, colors: "WU", type: "Instant", kind: "counter", hits: "aewi", in: "cobsl" },
    { name: "Absorb", id: "21892cbc-1af2-4ea1-8907-cec514b53004", cost: "{W}{U}{U}", mana: 3, colors: "WU", type: "Instant", kind: "counter", hits: "caewi", in: "cobs" },
    { name: "Render Silent", id: "e3f3d6e4-0abe-4042-a7f6-0395683e8582", cost: "{W}{U}{U}", mana: 3, colors: "WU", type: "Instant", kind: "counter", hits: "caewi", in: "cobs" },
    { name: "Undermine", id: "a23735a3-8ec8-48ae-8bd0-3b6b782690c8", cost: "{U}{U}{B}", mana: 3, colors: "UB", type: "Instant", kind: "counter", hits: "caewi", in: "co" },
    { name: "Dismal Failure", id: "35786a7a-faa6-457d-9b92-da560b93a43a", cost: "{2}{U}{U}", mana: 4, colors: "U", type: "Instant", kind: "counter", hits: "caewi", in: "cosl" },
    { name: "Mana Tithe", id: "9ae707d5-d81d-4320-b947-6016dc188898", cost: "{W}", mana: 1, colors: "W", type: "Instant", kind: "counter", hits: "caewi", in: "cobpsl" },
    { name: "Tibalt's Trickery", id: "dd921e27-3e08-438c-bec2-723226d35175", cost: "{1}{R}", mana: 2, colors: "R", type: "Instant", kind: "counter", hits: "caewi", in: "cob" },
    { name: "Mystic Snake", id: "2d4bacd1-b602-4bcc-9aea-1229949a7d20", cost: "{1}{G}{U}{U}", mana: 4, colors: "UG", type: "Creature — Snake", kind: "counter", hits: "caewi", in: "cobs" },
    { name: "Frilled Mystic", id: "5bf655ce-c841-42b2-9578-56ab401bf4de", cost: "{G}{G}{U}{U}", mana: 4, colors: "UG", type: "Creature — Elf Lizard Wizard", kind: "counter", hits: "caewi", in: "cobsl" },
    { name: "Voidslime", id: "87e802b0-52a1-4108-ab4c-cb8ddc27e000", cost: "{G}{U}{U}", mana: 3, colors: "UG", type: "Instant", kind: "counter", hits: "caewi", in: "cobs" },
    { name: "Exclude", id: "014bc5a5-4483-42e9-9c14-1ad229b28eb7", cost: "{2}{U}", mana: 3, colors: "U", type: "Instant", kind: "counter", hits: "c", in: "cobpsl" },

    // Takes cards from the hand.
    { name: "Thoughtseize", id: "b281a308-ab6b-47b6-bec7-632c9aaecede", cost: "{B}", mana: 1, colors: "B", type: "Sorcery", kind: "hand", does: "look", hits: "caewi", n: 1, in: "cobs" },
    { name: "Duress", id: "34c3a894-ee75-4db9-a69f-711bb3cc150a", cost: "{B}", mana: 1, colors: "B", type: "Sorcery", kind: "hand", does: "look", hits: "aewi", n: 1, in: "cobpsl" },
    { name: "Inquisition of Kozilek", id: "17f38740-20fd-4097-90f8-f0c2c2ff7281", cost: "{B}", mana: 1, colors: "B", type: "Sorcery", kind: "hand", does: "look", hits: "caewi", n: 1, up: 3, in: "cobsl" },
    { name: "Divest", id: "4494cb6d-1a99-40b6-96cc-0dc2ddec102f", cost: "{B}", mana: 1, colors: "B", type: "Sorcery", kind: "hand", does: "look", hits: "ca", n: 1, in: "cobpsl" },
    { name: "Mind Rot", id: "833a8604-92d5-443b-9bc0-bd91c973ef07", cost: "{2}{B}", mana: 3, colors: "B", type: "Sorcery", kind: "hand", does: "discard", hits: "*", n: 2, in: "cobpsl" },
    { name: "Hymn to Tourach", id: "3faa8c5e-9e1b-4cee-b322-a033bf33dcbc", cost: "{B}{B}", mana: 2, colors: "B", type: "Sorcery", kind: "hand", does: "random", hits: "*", n: 2, in: "cobpl" },
    { name: "Unnerve", id: "915c3d41-8de6-4289-b1dd-b8fac248df08", cost: "{3}{B}", mana: 4, colors: "B", type: "Sorcery", kind: "hand", does: "discard", hits: "*", n: 2, each: true, in: "copl" },
    { name: "Syphon Mind", id: "be3f418b-25c3-4370-a1de-50e8e88c2ef6", cost: "{3}{B}", mana: 4, colors: "B", type: "Sorcery", kind: "hand", does: "discard", hits: "*", n: 1, each: true, in: "copl" },
    { name: "Burglar Rat", id: "de1c8758-ce3d-49cf-8173-c0eb46f5e7bc", cost: "{1}{B}", mana: 2, colors: "B", type: "Creature — Rat", kind: "hand", does: "discard", hits: "*", n: 1, each: true, in: "cobpsl" },
    { name: "Liliana's Specter", id: "549089f4-1359-49c3-9560-6fe49d1598d0", cost: "{1}{B}{B}", mana: 3, colors: "B", type: "Creature — Specter", kind: "hand", does: "discard", hits: "*", n: 1, each: true, in: "copsl" },
    { name: "Elderfang Disciple", id: "419ade82-9767-405a-a4a0-15f413f9efb0", cost: "{1}{B}", mana: 2, colors: "B", type: "Creature — Elf Cleric", kind: "hand", does: "discard", hits: "*", n: 1, each: true, in: "cobpsl" },
    { name: "Kolaghan's Command", id: "a0dab027-a475-481b-b012-b6a76e21e494", cost: "{1}{B}{R}", mana: 3, colors: "BR", type: "Instant", kind: "hand", does: "discard", hits: "*", n: 1, in: "cobs" },
    { name: "Blightning", id: "ccf0f075-4401-41da-a17f-a209d6a03782", cost: "{1}{B}{R}", mana: 3, colors: "BR", type: "Sorcery", kind: "hand", does: "discard", hits: "*", n: 2, in: "copsl" },
    { name: "Dreams of Steel and Oil", id: "261ac92e-c61a-4c11-aa6a-9ae1cb703e5c", cost: "{B}", mana: 1, colors: "B", type: "Sorcery", kind: "hand", does: "look", hits: "ca", n: 1, away: true, in: "cobsl" },

    // Exiles the graveyard.
    { name: "Soul-Guide Lantern", id: "f4907e7b-d6d5-4e9b-968f-bce34ae4a577", cost: "{1}", mana: 1, colors: "", type: "Artifact", kind: "hate", does: "exile", hits: "*", each: true, in: "cobpsl" },
    { name: "Tormod's Crypt", id: "752bf493-5839-47e8-95f2-6d8201907428", cost: "{0}", mana: 0, colors: "", type: "Artifact", kind: "hate", does: "exile", hits: "*", in: "cobpsl" },
    { name: "Relic of Progenitus", id: "436cd66c-0622-43cd-8748-af4d21a2db3f", cost: "{1}", mana: 2, colors: "", type: "Artifact", kind: "hate", does: "exile", hits: "*", each: true, in: "cobpsl" },
    { name: "Nihil Spellbomb", id: "e5892a23-efae-4731-9b8f-41c87960fe93", cost: "{1}", mana: 1, colors: "B", type: "Artifact", kind: "hate", does: "exile", hits: "*", in: "copsl" },
    { name: "Stone of Erech", id: "bc02e193-df33-4eb1-adc1-b51ee931218a", cost: "{1}", mana: 3, colors: "", type: "Legendary Artifact", kind: "hate", does: "exile", hits: "*", in: "cobsl" },
    { name: "Bojuka Bog", id: "55b5b094-9d2d-4d96-b90c-78fecdae725a", cost: "", mana: 1, colors: "B", type: "Land", kind: "hate", does: "exile", hits: "*", in: "cobpsl" },
    { name: "Rest in Peace", id: "d108c2b1-236e-4b8d-8445-d9749ccc4fea", cost: "{1}{W}", mana: 2, colors: "W", type: "Enchantment", kind: "hate", does: "exile", hits: "*", each: true, in: "cobs" },
    { name: "Angel of Finality", id: "baaabd52-3aa9-4e2f-9369-d4db8b405ba8", cost: "{3}{W}", mana: 4, colors: "W", type: "Creature — Angel", kind: "hate", does: "exile", hits: "*", in: "cobsl" },
    { name: "Scavenger Grounds", id: "9fbe68ba-ffe5-4fe0-ac0a-0b3221e4f395", cost: "", mana: 3, colors: "", type: "Land — Desert", kind: "hate", does: "exile", hits: "*", each: true, in: "cobs" },
    { name: "Rakdos Charm", id: "64b67170-1602-4050-80c0-ade2a6cac211", cost: "{B}{R}", mana: 2, colors: "BR", type: "Instant", kind: "hate", does: "exile", hits: "*", in: "cobsl" },
    { name: "Cling to Dust", id: "52c2de5f-e486-4cfe-9fb6-be0078ce5f93", cost: "{B}", mana: 1, colors: "B", type: "Instant", kind: "hate", does: "exile", hits: "1", in: "cobsl" },
    { name: "Lion Sash", id: "3e1766e9-2fa7-4446-a255-7beea1467ece", cost: "{1}{W}", mana: 2, colors: "W", type: "Artifact Creature — Equipment Cat", kind: "hate", does: "exile", hits: "1", in: "cobs" },
    { name: "Scavenging Ooze", id: "8c504c23-1e9a-411b-9cfe-4180d0c744f6", cost: "{1}{G}", mana: 3, colors: "G", type: "Creature — Ooze", kind: "hate", does: "exile", hits: "1", in: "cobs" },
    { name: "Remorseful Cleric", id: "665a1bd1-db82-4db9-af7d-af161d31a696", cost: "{1}{W}", mana: 2, colors: "W", type: "Creature — Spirit Cleric", kind: "hate", does: "exile", hits: "*", in: "cobs" },
  ];

  const IN = { commander: "c", oathbreaker: "o", brawl: "b", pauper: "p", constructed: "s", limited: "l" };
  const byName = new Map(LIST.map((card) => [card.name, card]));
  const find = (name) => byName.get(name);
  const fits = (card, format, colors) =>
    card.in.includes(IN[format]) && [...card.colors].every((color) => colors.includes(color));
  const picture = (id, size) => `https://cards.scryfall.io/${size}/front/${id[0]}/${id[1]}/${id}.jpg`;
  // The same shape as a card of a deck (cards.js), so the table can show it.
  function defOf(name) {
    const { id, cost, type } = find(name);
    const art = { normal: picture(id, "normal"), large: picture(id, "large") };
    return { key: "ghost:" + id, name, plain: name, cmc: 0, colors: [], faces: [{ name, type, cost, art }] };
  }
  return { LIST, find, fits, defOf };
});
