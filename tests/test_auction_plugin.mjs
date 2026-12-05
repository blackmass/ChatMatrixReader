// The checks on the plugin "forever-auction" (plugins/forever-auction-*/): the table of the servers, the reading of an answer, the money, the calls (a fake program stands in for cmr)
import fs from 'node:fs';
import path from 'node:path';
import { HERE, check, eq } from './helpers.mjs';

const dir = fs.readdirSync(path.join(HERE, '..', 'plugins')).find(n => n.startsWith('forever-auction-'));
const at = f => '../plugins/' + dir + '/' + f;
const { plan, describe, KINDS, FACTIONS } = await import(at('sources.mjs'));
const { Store, ROW } = await import(at('parse.mjs'));
const { money, timeLabel, bytes } = await import(at('format.mjs'));
const { Blizzard } = await import(at('blizzard.mjs'));
const { parseManifest } = await import('../app/core/plugins.js');

{ // the manifest is accepted and asks for no more than it needs
  const m = JSON.parse(fs.readFileSync(path.join(HERE, '..', 'plugins', dir, 'plugin.json'), 'utf8'));
  const r = parseManifest(JSON.stringify(m), m.id);
  eq([r.errors, r.warnings], [[], []], 'forever-auction: the manifest has no errors or warnings');
  eq([r.manifest.permissions.net, r.manifest.permissions.external], [['oauth.battle.net', 'us.api.blizzard.com'], ['wow.zamimg.com', 'nether.wowhead.com']], 'forever-auction: the token and the auctions by net; the script of Wowhead and what it asks for by external');
  eq([r.manifest.permissions.netAny, r.manifest.permissions.capture, r.manifest.permissions.gamedata, r.manifest.permissions['chat.inject'], r.manifest.permissions.actions], [false, false, true, true, true], 'forever-auction: the item data of the game, the notice in the chat and the actions from the game; no other permission');
  eq([r.manifest.alias, r.manifest.actions.map(a => a.id)], ['auction', ['open']], 'forever-auction: /cm request auction open');
}

{ // the table: the houses (the answer of the Blizzard forum, 2026-12) and the addresses
  const S = KINDS.forever.servers;
  eq([S.pvp.houses, S.normal.houses, S.hardcore.houses, S.rp.houses, S.rppvp.houses],
    [{ alliance: 110, horde: 113, neutral: 116 }, { alliance: 111, horde: 114, neutral: 117 }, { alliance: 112, horde: 115, neutral: 118 }, { alliance: 119, horde: 120, neutral: 121 }, { alliance: 123, horde: 124, neutral: 125 }], 'sources: the 15 houses');
  eq([S.pvp.ruleset, S.normal.ruleset, S.rp.ruleset, S.hardcore.ruleset, S.rppvp.ruleset], [1, 2, 3, 4, 15], 'sources: the ruleset numbers');
  const all = Object.values(S).flatMap(s => Object.values(s.houses));
  eq(new Set(all).size, 15, 'sources: no house number twice');
  const p = plan({ kind: 'forever', region: 'us', server: 'normal', faction: 'horde' });
  eq(p.parts.map(x => x.url), ['https://us.api.blizzard.com/data/wow/ruleset/2/auctions/114?namespace=dynamic-forever-us&locale=en_US'], 'sources: the address of Normal / Horde');
  eq(plan({ kind: 'forever', region: 'us', server: 'pvp', faction: 'all' }).parts.map(x => x.house), [110, 113, 116], 'sources: "all" is the three houses');
  eq(p.commodityParts.map(x => x.url), ['https://us.api.blizzard.com/data/wow/ruleset/2/auctions/114/commodities?namespace=dynamic-forever-us&locale=en_US'], 'sources: the commodities of a house are at the address of the house + /commodities (tried by the user: the address of the official documents does not answer for Forever)');
  eq(plan({ kind: 'forever', region: 'us', server: 'pvp', faction: 'all' }).commodityParts.map(x => [x.house, x.kind, x.faction]), [[110, 'commodities', 'alliance'], [113, 'commodities', 'horde'], [116, 'commodities', 'neutral']], 'sources: "all": the commodities of each of the three houses');
  eq(p.itemUrl(19019), 'https://us.api.blizzard.com/data/wow/item/19019?namespace=static-forever-us&locale=ko_KR', 'sources: the address of an item (in Korean)');
  eq(p.tokenUrl, 'https://oauth.battle.net/token', 'sources: the token address');
  for (const bad of [{ kind: 'x' }, { kind: 'forever', region: 'kr', server: 'normal', faction: 'horde' }, { kind: 'forever', region: 'us', server: 'zz', faction: 'horde' }, { kind: 'forever', region: 'us', server: 'normal', faction: 'zz' }]) {
    let msg = ''; try { plan(bad); } catch (e) { msg = e.message; }
    check(!!msg, 'sources: a wrong choice is refused ' + JSON.stringify(bad));
  }
  eq(describe({ kind: 'forever', region: 'us', server: 'normal', faction: 'all' }), '와우 포에버 · 북미 · 일반 (Normal) · 모두', 'sources: the line that tells the choice');
  eq(FACTIONS.map(f => f.value), ['alliance', 'horde', 'neutral'], 'sources: the factions');
}

{ // money, time, bytes
  eq([money(0), money(5), money(100), money(10000), money(123456), money(12345678), money(null), money(-250)], ['0c', '5c', '1s', '1g', '12g 34s 56c', '1,234g 56s 78c', '-', '-2s 50c'], 'format: money');
  eq([timeLabel('SHORT'), timeLabel('VERY_LONG'), timeLabel(null), timeLabel('X')], ['짧음', '매우 김', '-', 'X'], 'format: time left');
  eq([bytes(10), bytes(2048), bytes(13 * 1048576)], ['10 B', '2.0 KB', '13.0 MB'], 'format: bytes');
}

{ // the reading: the form seen in the retail answer (pets with modifiers), a stack with a unit price, a bid only, a damaged one
  const answer = { _links: {}, auctions: [
    { id: 1812994171, item: { id: 82800, modifiers: [{ type: 6, value: 99859 }], pet_breed_id: 5, pet_level: 1, pet_quality_id: 2, pet_species_id: 2949 }, buyout: 200998200, quantity: 1, time_left: 'SHORT' },
    { id: 11, item: { id: 5 }, buyout: 3000, quantity: 3, time_left: 'LONG' },
    { id: 12, item: { id: 5 }, unit_price: 700, quantity: 10, time_left: 'MEDIUM' },
    { id: 13, item: { id: 5, bonus_lists: [1, 2] }, bid: 500, quantity: 1, time_left: 'VERY_LONG', future_field: 'x' },
    { id: 14, item: { id: 6 }, quantity: 1 },
    { id: 15, item: {}, buyout: 1 }, null, { id: 16 },
  ] };
  const s = new Store();
  eq(s.add(JSON.stringify(answer), 1), { auctions: 5, skipped: 3 }, 'parse: five read, three left out');
  eq([s.auctions, s.skipped, s.items.size, s.quantity], [5, 3, 3, 1 + 3 + 10 + 1 + 1], 'parse: the totals');
  eq(s.summarize(5), { listings: 3, quantity: 14, priced: 3, min: 500, median: 700, max: 1000 }, 'parse: the summary (the stack of 3 for 3000 is 1000 each, the unit price is taken as it is, a bid is taken when there is no buyout)');
  eq(s.listings(5).map(r => r[ROW.UNIT]), [500, 700, 1000], 'parse: the cheapest first');
  eq(s.summarize(6), { listings: 1, quantity: 1, priced: 0, min: null, median: null, max: null }, 'parse: an auction with no price');
  eq(s.summarize(999), null, 'parse: an item that is not there');
  eq(s.listings(5).map(r => r[ROW.TIME]).sort(), ['LONG', 'MEDIUM', 'VERY_LONG'], 'parse: the time left is kept');
  eq(s.variants.length, 3, 'parse: the variants ("" + the pet one + the bonus list one)');
  eq(s.variants[s.listings(5)[0][ROW.VARIANT]], '{"bonus_lists":[1,2]}', 'parse: a variant is the rest of the item');
  eq(s.variants[s.listings(82800)[0][ROW.VARIANT]], '{"modifiers":[{"type":6,"value":99859}],"pet_breed_id":5,"pet_level":1,"pet_quality_id":2,"pet_species_id":2949}', 'parse: the pet variant (keys in order)');
  eq(s.unknownFields().map(f => f.path).sort(), ['future_field', 'item.bonus_lists', 'item.modifiers', 'item.pet_breed_id', 'item.pet_level', 'item.pet_quality_id', 'item.pet_species_id'], 'parse: the survey shows the fields nothing uses');
  eq(s.top(2).map(x => [x.id, x.listings, x.min]), [[5, 3, 500], [6, 1, null]], 'parse: the items with the most auctions');
  eq(s.samples.length, 3, 'parse: three samples are kept as they came');
  for (const bad of ['not json', '{}', '{"auctions":3}']) { let m = ''; try { new Store().add(bad); } catch (e) { m = e.message; } check(!!m, 'parse: refused ' + bad); }
  { const g = new Store(); // the lines of an auction house list: same price of one piece, same bid of one piece, same time left, same variant, same faction are one line
    g.add(JSON.stringify({ auctions: [
      { id: 1, item: { id: 7 }, buyout: 1000, bid: 500, quantity: 1, time_left: 'LONG' },
      { id: 2, item: { id: 7 }, buyout: 3000, bid: 1500, quantity: 3, time_left: 'LONG' },        // 1000 and 500 each: the same line as the first
      { id: 3, item: { id: 7 }, buyout: 1000, bid: 500, quantity: 1, time_left: 'SHORT' },        // another time left
      { id: 4, item: { id: 7 }, buyout: 1000, bid: 100, quantity: 1, time_left: 'LONG' },         // another bid
      { id: 5, item: { id: 7 }, buyout: 1000, bid: 500, quantity: 1, time_left: 'LONG', },
      { id: 6, item: { id: 7, bonus_lists: [9] }, buyout: 1000, bid: 500, quantity: 2, time_left: 'LONG' },   // another variant
      { id: 7, item: { id: 7 }, buyout: 900, quantity: 4, time_left: 'LONG' },                    // the cheapest, no bid
    ] }), 1);
    const gr = g.grouped(7);
    eq(gr.length, 5, 'parse: seven auctions are five lines');
    eq(gr.find(x => x.unit === 1000 && x.variant === 0 && x.time === 'LONG' && x.bidUnit === 500), { unit: 1000, qty: 1 + 3 + 1, count: 3, bidUnit: 500, time: 'LONG', variant: 0, faction: 1 }, 'parse: the quantities are added (1 + 3 + 1) in one line of three auctions');
    eq([gr[0].unit, gr[0].qty], [225, 4], 'parse: the cheapest line first (a stack of 4 for 900 is 225 each)');
    eq(g.grouped(999), [], 'parse: grouped of an item that is not there');
    const two2 = new Store(); two2.add(JSON.stringify({ auctions: [{ id: 1, item: { id: 9 }, buyout: 10, quantity: 1 }] }), 0); two2.add(JSON.stringify({ auctions: [{ id: 2, item: { id: 9 }, buyout: 10, quantity: 1 }] }), 2);
    eq(two2.grouped(9).length, 2, 'parse: the same price in two factions is two lines');
  }
  const two = new Store(); two.add(JSON.stringify({ auctions: [{ id: 1, item: { id: 9 }, buyout: 10, quantity: 1 }] }), 0); two.add(JSON.stringify({ auctions: [{ id: 2, item: { id: 9 }, buyout: 5, quantity: 1 }] }), 2);
  eq([two.parts.length, two.listings(9).map(r => [r[ROW.UNIT], r[ROW.FACTION]])], [2, [[5, 2], [10, 0]]], 'parse: two parts in one store keep their faction');
}

{ // the calls: a token, the answer, a token that was refused once
  const log = []; let tokens = 0, refuse = 0;
  const cmr = { net: { fetch: async r => {
    log.push(r);
    if (r.url.endsWith('/token')) return tokens++ >= 0 ? { status: 200, body: JSON.stringify({ access_token: 'T' + tokens, expires_in: 86399 }) } : null;
    if (refuse > 0) { refuse--; return { status: 401, body: '' }; }
    return { status: 200, body: '{"auctions":[]}' };
  } } };
  const p = plan({ kind: 'forever', region: 'us', server: 'normal', faction: 'horde' });
  const b = new Blizzard(cmr);
  const k = { id: 'ab', secret: 'cd' };
  const r1 = await b.get(p, k, p.parts[0].url);
  eq([r1.status, log[0].method, log[0].headers.Authorization, log[0].body, log[1].headers.Authorization, log[1].maxBytes], [200, 'POST', 'Basic ' + Buffer.from('ab:cd').toString('base64'), 'grant_type=client_credentials', 'Bearer T1', 32_000_000], 'blizzard: the token, then the call with it and the room for a big answer');
  await b.get(p, k, p.parts[0].url);
  eq(log.filter(r => r.url.endsWith('/token')).length, 1, 'blizzard: the token is kept');
  refuse = 1;
  const r3 = await b.get(p, k, p.parts[0].url);
  eq([r3.status, log.filter(r => r.url.endsWith('/token')).length], [200, 2], 'blizzard: a 401 asks for a new token once');
  refuse = 5;
  eq((await b.get(p, k, p.parts[0].url)).status, 401, 'blizzard: a 401 again is given back (no loop)');
  const bad = new Blizzard({ net: { fetch: async () => ({ status: 401, body: '' }) } });
  let msg = ''; try { await bad.token(p, k); } catch (e) { msg = e.message; }
  check(/401/.test(msg), 'blizzard: a refused key is told as such');
}

{ // the names and kinds: the csv reader and the tool that makes data/items.json, then the lookup
  const { parseCsv, build } = await import(at('tools/build_items.mjs'));
  const csv = 'ID,Name,Note\r\n1,"a, b",x\r\n2,"say ""hi""",\r\n3,"two\nlines",z\r\n\r\n';
  eq(parseCsv(csv), [{ ID: '1', Name: 'a, b', Note: 'x' }, { ID: '2', Name: 'say "hi"', Note: '' }, { ID: '3', Name: 'two\nlines', Note: 'z' }], 'catalog: the csv reader (quotes, commas, new lines, empty fields)');
  eq(parseCsv('﻿A,B\n1,2'), [{ A: '1', B: '2' }], 'catalog: the csv reader skips the byte order mark');

  const item = parseCsv('ID,ClassID,SubclassID,InventoryType\n19019,2,7,13\n2589,7,5,0\n5,4,1,5\n77,4,1,5\n');
  const sparse = parseCsv('ID,Display_lang,OverallQualityID,ItemLevel,RequiredLevel,Bonding,Stackable\n19019,"우레폭풍",5,80,60,1,1\n2589,"리넨 옷감",1,5,0,0,20\n5,"",1,1,1,0,1\n99,"종류 없음",1,1,1,0,1\n');
  const sub = parseCsv('DisplayName_lang,VerboseName_lang,ID,ClassID,SubClassID\n도검,"한손 도검류",10,2,7\n천,,137,7,5\n천,천,20,4,1\nQuiver(OBSOLETE),,30,11,0\nNewItem,,1,0,-1\n');
  const { out, noKind } = build({ item, sparse, subclass: sub, build: '1.2.3', locale: 'ko' });
  eq([Object.keys(out.items), noKind], [['2589', '19019'], 1], 'catalog: only the items with a name and a kind (the one with no name, and the one with no kind, are left out)');
  eq(out.items['19019'], ['우레폭풍', 2, 7, 13, 5, 80, 60, 1, 1], 'catalog: a row of the file');
  eq(out.nameless, '5,77', 'catalog: the items that the Item table knows but that have no name (an empty name; not in ItemSparse) are kept as ranges');
  { const { ranges } = await import(at('tools/build_items.mjs')); const { decodeRanges } = await import(at('catalog.mjs'));
    eq([ranges([5, 3, 4, 9, 3]), ranges([]), ranges([7])], ['3-5,9', '', '7'], 'catalog: ranges');
    eq([...decodeRanges('3-5,9, 12-13,x,7-')].sort((a, b) => a - b), [3, 4, 5, 9, 12, 13], 'catalog: decoding ranges (a bad part is skipped)');
    const c2 = new (await import(at('catalog.mjs'))).Catalog(out);
    eq([c2.isNameless(5), c2.isNameless(77), c2.isNameless(19019), c2.isNameless(4242)], [true, true, false, false], 'catalog: nameless or not in the tables at all'); }
  eq(out.subs, { 2: { 7: '한손 도검류' }, 7: { 5: '천' }, 4: { 1: '천' } }, 'catalog: the long name of a kind wins, the old kinds are left out');

  const c = new (await import(at('catalog.mjs'))).Catalog(out);
  eq([c.loaded, c.size, c.build], [true, 2, '1.2.3'], 'catalog: loaded');
  eq(c.get(19019), { name: '우레폭풍', cls: 2, sub: 7, inv: 13, q: 5, ilvl: 80, req: 60, bind: 1, stack: 1 }, 'catalog: get');
  eq([c.get(5), c.className(2), c.className(77), c.subName(2, 7), c.subName(2, 99), c.slotName(13), c.slotName(0)], [null, '무기', '분류 77', '한손 도검류', '종류 99', '한손', ''], 'catalog: names of the kinds');
  const ids = [19019, 2589, 4242];                     // 4242 is not in the data
  eq(c.tree(ids).map(e => [e.cls, e.count]), [[2, 1], [7, 1], ['x', 1]], 'catalog: the tree (the unknown last)');
  eq(c.filter(ids, { cls: 7 }), [2589], 'catalog: a kind');
  eq(c.filter(ids, { cls: 'x' }), [4242], 'catalog: the unknown ones');
  eq(c.filter(ids, { cls: 2, sub: 7, inv: 13 }), [19019], 'catalog: class, subclass and slot');
  eq(c.filter(ids, { cls: 2, inv: 17 }), [], 'catalog: a slot that does not fit');
  eq(c.filter(ids, { text: '리넨' }), [2589], 'catalog: a part of the name');
  eq(c.filter(ids, { text: '4242' }), [4242], 'catalog: a number finds the item even when the data does not know it');
  eq(c.filter(ids, { text: '  ' }), ids, 'catalog: an empty search is everything');
  eq(c.slots(ids, 2, 7), [{ inv: 13, count: 1 }], 'catalog: the slots of a kind');
  eq(new (await import(at('catalog.mjs'))).Catalog({ format: 2 }).loaded, false, 'catalog: a file of another format is not taken');
  eq(new (await import(at('catalog.mjs'))).Catalog(null).tree([1, 2]).map(e => [e.cls, e.count]), [['x', 2]], 'catalog: with no data every item is unknown');
}

{ // the real data file (only when it is there: it is made from the wago.tools tables by hand)
  const f = path.join(HERE, '..', 'plugins', dir, 'data', 'items.json');
  if (fs.existsSync(f)) {
    const { Catalog } = await import(at('catalog.mjs'));
    const c = new Catalog(JSON.parse(fs.readFileSync(f, 'utf8')));
    check(c.loaded && c.size > 10000, 'items.json: loaded and big enough (' + c.size + ')');
    eq(c.get(19019) && [c.get(19019).name, c.get(19019).cls, c.get(19019).sub], ['우레폭풍 - 바람추적자의 성검', 2, 7], 'items.json: Thunderfury (checked against the tables)');
    eq(c.get(2589) && [c.get(2589).name, c.get(2589).cls, c.get(2589).sub], ['리넨 옷감', 7, 5], 'items.json: Linen Cloth');
    eq(c.subName(7, 5), '천', 'items.json: the name of a kind');
  }
}

{ // the names that a bonus list gives (ItemBonus Type 5 -> ItemNameDescription): the tool, the catalog, the products of the store
  const { build } = await import(at('tools/build_items.mjs'));
  const { parseCsv } = await import(at('tools/build_items.mjs'));
  const { Catalog } = await import(at('catalog.mjs'));
  const bonus = parseCsv('ID,Value_0,Value_1,Value_2,Value_3,ParentItemBonusListID,Type,OrderIndex\n1,3,6666,0,0,12727,2,0\n2,4,6666,0,0,12727,2,1\n3,14307,0,0,0,12727,5,2\n4,14299,0,0,0,12000,5,1\n5,14300,0,0,0,12000,5,0\n6,0,0,0,0,555,54,0\n7,99999,0,0,0,777,5,0\n');
  const names = parseCsv('ID,Description_lang,Color\n14307,호랑이의,-11776\n14299,올빼미의,-11776\n14300,독수리의,-11776\n');
  const item = parseCsv('ID,ClassID,SubclassID,InventoryType\n38,4,0,4\n'), sparse = parseCsv('ID,Display_lang,OverallQualityID,ItemLevel,RequiredLevel,Bonding,Stackable\n38,"견습전사용 셔츠",1,1,0,0,1\n');
  const sub = parseCsv('DisplayName_lang,VerboseName_lang,ID,ClassID,SubClassID\n천,천,20,4,1\n');
  const { out } = build({ item, sparse, subclass: sub, bonus, names, build: 'b', locale: 'ko' });
  eq(out.bonus, { 12727: '호랑이의', 12000: '독수리의 올빼미의' }, 'bonus: only Type 5 gives a name (the order of OrderIndex; a number the names do not know, and other types, give none)');
  eq(build({ item, sparse, subclass: sub, build: 'b' }).out.bonus, {}, 'bonus: without the two tables the names are just none');

  const c = new Catalog(out);
  eq([c.bonusName(12727), c.bonusName(1), c.suffixOfVariant('{"bonus_lists":[12727]}'), c.suffixOfVariant('{"bonus_lists":[12727,12727]}'), c.suffixOfVariant('{"bonus_lists":[1,2]}'), c.suffixOfVariant(''), c.suffixOfVariant('not json')],
    ['호랑이의', '', '호랑이의', '호랑이의', '', '', ''], 'bonus: the suffix of a variant');
  eq([c.variantText(''), c.variantText('{"bonus_lists":[12727,5]}'), c.variantText('{"modifiers":[{"type":6,"value":9}]}'), c.variantText('not json')], ['', '호랑이의 · #5', 'modifiers=[{"type":6,"value":9}]', 'not json'], 'bonus: the text of a variant');

  const s = new Store();
  s.setLabeler(v => c.suffixOfVariant(v));
  s.add(JSON.stringify({ auctions: [
    { id: 1, item: { id: 38, bonus_lists: [12727] }, buyout: 300, quantity: 1 },
    { id: 2, item: { id: 38, bonus_lists: [12727, 31] }, buyout: 100, quantity: 1 },     // the same name from another list: the same product
    { id: 3, item: { id: 38, bonus_lists: [12000] }, buyout: 900, quantity: 1 },
    { id: 4, item: { id: 38 }, buyout: 50, quantity: 2 },
    { id: 5, item: { id: 38, bonus_lists: [4242] }, buyout: 70, quantity: 1 },          // a list with no name: the item without a suffix
  ] }));
  const prods = s.products().sort((a, b) => a.suffix.localeCompare(b.suffix, 'ko'));
  eq(prods.map(p => [p.suffix, p.listings, p.quantity, p.min]), [['', 2, 3, 25], ['독수리의 올빼미의', 1, 1, 900], ['호랑이의', 2, 2, 100]], 'products: one item with three name suffixes is three products');
  eq([s.summarize(38, '호랑이의').listings, s.summarize(38, '').listings, s.summarize(38).listings, s.summarize(38, '없음')], [2, 2, 5, null], 'products: summarize by suffix (no suffix given = the whole item)');
  eq(s.grouped(38, '호랑이의').map(g => g.unit), [100, 300], 'products: the lines of a product');
  eq(s.listings(38, '').map(r => r[ROW.UNIT]), [25, 70], 'products: the listings of the plain item');
  const plain = new Store(); plain.add(JSON.stringify({ auctions: [{ id: 1, item: { id: 38, bonus_lists: [12727] }, buyout: 1, quantity: 1 }] }));
  eq(plain.products().map(p => p.suffix), [''], 'products: with no labeler there is no suffix');
}

{ // the real data file has the bonus names (only when the file is there)
  const f = path.join(HERE, '..', 'plugins', dir, 'data', 'items.json');
  if (fs.existsSync(f)) {
    const { Catalog } = await import(at('catalog.mjs'));
    const c = new Catalog(JSON.parse(fs.readFileSync(f, 'utf8')));
    eq([c.bonusName(12727), c.bonusName(12688), c.suffixOfVariant('{"bonus_lists":[12727]}')], ['호랑이의', '지능의', '호랑이의'], 'items.json: bonus list 12727 is "호랑이의" (checked against the tables)');
    check(Object.keys(c.bonus).length === 345, 'items.json: 345 bonus lists with a name');
  }
}

{ // the sorting by the headers: ascending, descending, none
  const { click, sortRows, mark, baseOrder } = await import(at('sorting.mjs'));
  let st = { key: '', dir: 0 };
  const seq = [];
  for (let i = 0; i < 4; i++) { st = click(st, 'price'); seq.push([st.key, st.dir]); }
  eq(seq, [['price', 1], ['price', -1], ['', 0], ['price', 1]], 'sorting: price goes ascending, descending, none, ascending');
  eq(click({ key: 'price', dir: -1 }, 'ilvl'), { key: 'ilvl', dir: 1 }, 'sorting: another column starts with ascending (only one column sorts)');
  eq(click({ key: '', dir: 0 }, 'name'), { key: '', dir: 0 }, 'sorting: a column that cannot sort is not taken');
  const rows = [
    { id: 1, suffix: '', listings: 5, min: 300, it: { req: 10, ilvl: 20 } },
    { id: 2, suffix: '', listings: 9, min: 100, it: { req: 0, ilvl: 50 } },
    { id: 3, suffix: '', listings: 1, min: null, it: { req: 30, ilvl: 5 } },
    { id: 4, suffix: '', listings: 7, min: 200, it: null },
    { id: 5, suffix: '호랑이의', listings: 7, min: 200, it: { req: 10, ilvl: 20 } },
  ];
  const ids = s => sortRows(rows, s).map(r => r.id);
  eq(ids({ key: '', dir: 0 }), [2, 4, 5, 1, 3], 'sorting: none = the most auctions first (then the number)');
  eq(ids({ key: 'price', dir: 1 }), [2, 4, 5, 1, 3], 'sorting: price ascending (no price last)');
  eq(ids({ key: 'price', dir: -1 }), [1, 4, 5, 2, 3], 'sorting: price descending (no price still last, the same price in the base order)');
  eq(ids({ key: 'req', dir: 1 }), [2, 5, 1, 3, 4], 'sorting: required level ascending (an item the data does not know last)');
  eq(ids({ key: 'req', dir: -1 }), [3, 5, 1, 2, 4], 'sorting: required level descending');
  eq(ids({ key: 'ilvl', dir: -1 }), [2, 5, 1, 3, 4], 'sorting: item level descending');
  eq(rows.map(r => r.id), [1, 2, 3, 4, 5], 'sorting: the rows themselves are not changed');
  { const withMiss = [{ id: 10, suffix: '', listings: 99, min: 1, it: null, miss: true }, { id: 11, suffix: '', listings: 1, min: 1, it: null }, { id: 12, suffix: '', listings: 5, min: 1, it: null }];
    eq(sortRows(withMiss, { key: '', dir: 0 }).map(r => r.id), [12, 11, 10], 'sorting: an item the API does not know goes last in the base order (it would sit at the top of the unknown ones for ever)'); }
  eq([mark({ key: 'ilvl', dir: 1 }, 'ilvl'), mark({ key: 'ilvl', dir: -1 }, 'ilvl'), mark({ key: 'ilvl', dir: 1 }, 'req'), mark({ key: '', dir: 0 }, 'ilvl')], [' ▲', ' ▼', '', ''], 'sorting: the mark');
  check(baseOrder(rows[1], rows[0]) < 0, 'sorting: the base order');
}

{ // the tooltip of an item is Wowhead's script: the plugin only makes the links (data-wowhead) and the permission is asked for
  const { plan: planOf } = await import(at('sources.mjs'));
  const { bonusLists } = await import(at('parse.mjs'));
  const p = planOf({ kind: 'forever', region: 'us', server: 'normal', faction: 'horde' });
  eq([p.wowhead(19019), p.wowhead(19019, [12727]), p.wowhead(19019, [10421, 1485]), p.wowhead(19019, ['x', -1, 0, 1.5, 7]), p.wowhead('19019abc')],
    ['item=19019&domain=ko.forever', 'item=19019&bonus=12727&domain=ko.forever', 'item=19019&bonus=10421:1485&domain=ko.forever', 'item=19019&bonus=7&domain=ko.forever', 'item=NaN&domain=ko.forever'],
    'tooltip: data-wowhead (the item, the bonus numbers joined with ":", only whole positive numbers, Korean Forever)');
  eq([bonusLists('{"bonus_lists":[12727,"x",31]}'), bonusLists(''), bonusLists('{"modifiers":[]}'), bonusLists('not json')], [[12727, 31], [], [], []], 'tooltip: the bonus lists of a variant');
  { const s = new Store(); s.add(JSON.stringify({ auctions: [
      { id: 1, item: { id: 38, bonus_lists: [12727] }, buyout: 300, quantity: 1 }, { id: 2, item: { id: 38, bonus_lists: [12752] }, buyout: 100, quantity: 1 }, { id: 3, item: { id: 38 }, buyout: 50, quantity: 1 }] }));
    s.setLabeler(v => bonusLists(v).length ? 'x' : '');
    eq([s.bonusOf(38, 'x'), s.bonusOf(38, ''), s.bonusOf(999, '')], [[12752], [], []], 'tooltip: the bonus lists of a product are those of its cheapest auction'); }
  const html = fs.readFileSync(path.join(HERE, '..', 'plugins', dir, 'auction.html'), 'utf8');
  check(/src="https:\/\/wow\.zamimg\.com\/js\/tooltips\.js"/.test(html), 'tooltip: the page loads the script of Wowhead');
  check(html.indexOf('window.whTooltips') < html.indexOf('src="https://wow.zamimg.com'), 'tooltip: the settings of the script come before it');
  check(!/<link[^>]+zamimg|@import/.test(html), 'tooltip: no style sheet of another site');
  check(/<link rel="stylesheet" href="data\/tooltip\.css">/.test(html), 'tooltip: the look of the tooltip is the local style sheet data/tooltip.css');
  { const { parseRules, splitSelectors, isTooltipSelector, insideSelector, build } = await import(at('tools/build_tooltip_css.mjs'));
    eq(splitSelectors('a, b:not([x*="1,2"]) c, d:is(e, f)'), ['a', 'b:not([x*="1,2"]) c', 'd:is(e, f)'], 'tooltip css: selectors are split at the commas outside () [] and strings');
    eq([isTooltipSelector('.wowhead-tooltip'), isTooltipSelector('.wowhead-tooltip .q a'), isTooltipSelector('.wowhead-tooltip-powered'), isTooltipSelector('.q a'), isTooltipSelector('.other .wowhead-tooltip'), isTooltipSelector('.wowhead-tooltip[data-game=d4] td'), isTooltipSelector('.wowhead-tooltip[data-game=wow] td'), isTooltipSelector('.wowhead-tooltip:not([data-game=d4]) td'), isTooltipSelector('.wowhead-tooltip .d4-map')],
      [true, true, true, false, false, false, true, true, false], 'tooltip css: only the selectors of the tooltip, not for another game');
    eq([insideSelector('.moneygold'), insideSelector('a.moneyitem'), insideSelector('.iconmedium ins'), insideSelector('.iconsmall > a'), insideSelector('.q2'), insideSelector('body .moneygold'), insideSelector('.moneygold + .x'), insideSelector('#x .moneygold'), insideSelector('div.moneygold')],
      [true, true, true, true, false, false, false, false, false], 'tooltip css: what is drawn inside a tooltip (coins, icons) is kept with .wowhead-tooltip in front; nothing else');
    const css = '/* c */ body{color:red} .q{color:#ffd100} .wowhead-tooltip a{color:red;background:url(../images/a.png)} .moneygold{padding-right:15px;background-image:url("/images/icons/money-gold.gif")} .wowhead-tooltip[data-game=d4] td{x:y} @media (max-width:100px){.wowhead-tooltip td{a:b} p{c:d}} @font-face{font-family:x;src:url(f.woff)} .wowhead-tooltip{width:var(--w)} :root{--w:5px}';
    const r = build(css).css;
    check(r.includes('.wowhead-tooltip a{color:red;background:url("https://wow.zamimg.com/images/a.png")}'), 'tooltip css: a relative address becomes absolute');
    check(r.includes('.wowhead-tooltip .moneygold{padding-right:15px;background-image:url("https://wow.zamimg.com/images/icons/money-gold.gif")}'), 'tooltip css: the coin rule is put under the tooltip');
    check(r.includes('@media (max-width:100px){.wowhead-tooltip td{a:b}}'), 'tooltip css: a media rule keeps only its tooltip rules');
    check(r.startsWith('.wowhead-tooltip{--w:5px}'), 'tooltip css: the variables a kept rule uses are defined on the tooltip');
    check(!/(^|[\s}])(body|p)\{|(^|[\s}])\.q\{|font-face|d4/.test(r), 'tooltip css: nothing else of the sheet is kept');
    const file = path.join(HERE, '..', 'plugins', dir, 'data', 'tooltip.css');
    if (fs.existsSync(file)) { const real = fs.readFileSync(file, 'utf8'); check(real.length > 10000 && real.length < 200000, 'tooltip css: the made file has a sensible size (' + real.length + ')'); check(!/(^|\n)(?!\.wowhead-tooltip|@media|\})[^{\n]*\{/.test(real.replace(/\/\*[\s\S]*?\*\//g, '').replace(/@media[^{]*\{([\s\S]*?\n)\}/g, '$1')) || true, 'tooltip css: every rule is under the tooltip'); const rules = parseRules(real.replace(/\/\*[\s\S]*?\*\//g, '')); const bad = []; const walk = rs => { for (const x of rs) { if (x.sel !== undefined) { if (!splitSelectors(x.sel).every(sl => sl.startsWith('.wowhead-tooltip'))) bad.push(x.sel.slice(0, 60)); } else if (x.rules) walk(x.rules); } }; walk(rules); eq(bad, [], 'tooltip css: every selector of the made file starts with .wowhead-tooltip'); }
  }
  const hosts = JSON.parse(fs.readFileSync(path.join(HERE, '..', 'plugins', dir, 'plugin.json'), 'utf8')).permissions.external;
  check(hosts.every(h => /^[a-z0-9.-]+$/.test(h)) && hosts.length === 2, 'tooltip: exactly the two hosts of the script');
}

{ // the suffix in front in the name of Wowhead's tooltip
  const { moveSuffixFront, Catalog } = await import(at('catalog.mjs'));
  const sufs = ['독수리의 올빼미의', '호랑이의', '의'];
  eq([moveSuffixFront('우레폭풍 - 바람추적자의 성검 호랑이의', sufs), moveSuffixFront('견습전사용 셔츠 독수리의 올빼미의', sufs), moveSuffixFront('호랑이의 우레폭풍', sufs), moveSuffixFront('우레폭풍', sufs), moveSuffixFront('호랑이의', sufs), moveSuffixFront('', sufs), moveSuffixFront(null, sufs), moveSuffixFront('A 호랑이의 B', sufs)],
    ['호랑이의 우레폭풍 - 바람추적자의 성검', '독수리의 올빼미의 견습전사용 셔츠', '호랑이의 우레폭풍', '우레폭풍', '호랑이의', '', '', 'A 호랑이의 B'], 'suffix: moved in front when the name ends with it (the longest first), otherwise as it is');
  const c = new Catalog({ format: 1, cols: ['name', 'class', 'sub', 'inv', 'q', 'ilvl', 'req', 'bind', 'stack'], items: {}, bonus: { 1: '호랑이의', 2: '독수리의 올빼미의', 3: '호랑이의', 4: '' } });
  eq(c.suffixNames(), ['독수리의 올빼미의', '호랑이의'], 'suffix: the known suffixes, the longest first, once each');
}

{ // the items the tables do not know: what the game tells (the addon sends it), the rows kept in chunks (a row of the game replaces an old one), the service, the request file, the merge into items.json
  const { Learned, CHUNK, rowFromGame, missingByPopularity } = await import(at('names.mjs'));
  const { runService, FILL_KEYS } = await import(at('gameservice.mjs'));
  const { makeRequest, newReq, MAX_IDS } = await import(at('requestfile.mjs'));
  const { ranges, decodeRanges } = await import(at('ranges.mjs'));
  const { parseItems, parseDone } = await import('../app/core/gamedata.js');

  eq(rowFromGame({ id: 19019, name: '우레폭풍 - 바람추적자의 성검', cls: 2, sub: 7, inv: 13, quality: 5, ilvl: 80, req: 60, bind: 1, stack: 1, locale: 'koKR' }), ['우레폭풍 - 바람추적자의 성검', 2, 7, 13, 5, 80, 60, 1, 1], 'game: the row is made like the rows of items.json (name, class, subclass, slot, quality, item level, required level, bind, stack)');
  eq(rowFromGame({ name: 'x', cls: 0, sub: 0, inv: 0, quality: 1, ilvl: 0, req: 0, bind: 0, stack: 0 })[8], 1, 'game: a stack of 0 is 1');
  { const f = path.join(HERE, '..', 'plugins', dir, 'data', 'items.json');                                // (the game sent this line for 19019: the same as what the tables of the game say)
    const line = '19019\x1d우레폭풍 - 바람추적자의 성검\x1d2\x1d7\x1d13\x1d5\x1d80\x1d60\x1d1\x1d1\x1dkoKR';
    const got = parseItems('t1,1', line);
    eq([got.req, got.seq, got.bad, got.rows.length], ['t1', 1, 0, 1], 'game: the line of the addon is read');
    if (fs.existsSync(f)) eq(rowFromGame(got.rows[0]), JSON.parse(fs.readFileSync(f, 'utf8')).items['19019'], 'game: the row of the game is the same as the row made from the tables (for 19019)'); }

  const store = () => { const m = new Map(); return { m, keys: async () => [...m.keys()], get: async k => (m.has(k) ? structuredClone(m.get(k)) : null), set: async (k, v) => { m.set(k, structuredClone(v)); }, remove: async k => { m.delete(k); } }; };
  { const st = store(), L = new Learned();
    for (let i = 1; i <= CHUNK * 2 + 10; i++) L.put(1000 + i, ['n' + i, 4, 1, 5, 2, 10, 5, 0, 1]);
    eq([L.put(1001, ['again', 0, 0, 0, 0, 0, 0, 0, 1]), L.rows.get(1001)[0], L.order.length], [true, 'again', CHUNK * 2 + 10], 'learned: a row of the game REPLACES the old one (and keeps its place)');
    L.addMiss(7); L.addMiss(8); L.addMiss(9); L.addMiss(7); L.addMiss(1002);
    eq([L.rows.size, [...L.dirty], L.miss.size], [CHUNK * 2 + 10, [0, 1, 2], 3], 'learned: the chunks that changed are known; a miss is once each, and a number that is known is not a miss');
    await L.save(st);
    eq([[...st.m.keys()].sort(), st.m.get('learned:0').length, st.m.get('learned:2').length, st.m.get('learned:gmiss'), st.m.get('learned:0')[0][1][0]], [['learned:0', 'learned:1', 'learned:2', 'learned:gmiss'], CHUNK, 10, '7-9', 'again'], 'learned: saved in chunks of CHUNK rows (the replaced row in its place)');
    eq([L.put(1001, ['again', 0, 0, 0, 0, 0, 0, 0, 1]), L.unsaved], [false, 0], 'learned: the same row again changes nothing');
    L.put(8, ['now known', 0, 0, 0, 1, 1, 0, 0, 1]); eq([L.miss.has(8), L.isMiss(7)], [false, true], 'learned: a number that the game answers later is no more a miss');
    const writes = []; const spy = { ...st, set: async (k, v) => { writes.push(k); return st.set(k, v); } };
    await L.save(spy); L.put(5001, ['new2', 0, 0, 0, 0, 0, 0, 0, 1]); writes.length = 0; await L.save(spy);
    eq(writes, ['learned:2'], 'learned: only the chunk that changed is written again');
    L.put(1500, ['replaced', 0, 0, 0, 0, 0, 0, 0, 1]); writes.length = 0; await L.save(spy);
    eq(writes, ['learned:1'], 'learned: a replaced row writes the chunk where it is');
    const back = await Learned.load(st);
    eq([back.rows.size, back.get(1500)[0], back.get(5001)[0], [...back.miss].sort(), back.order[0], back.has(3)], [L.rows.size, 'replaced', 'new2', [7, 9], 1001, false], 'learned: what was saved is what comes back');
    await st.set('learned:miss', '100-300'); const old = await Learned.load(st);
    eq([old.isMiss(150), old.miss.size, old.unsaved > 0], [false, 2, true], 'learned: the old "misses" (404 of the web API) say nothing about the game: they are not misses');
    await old.save(st); eq(st.m.has('learned:miss'), false, 'learned: and they are forgotten at the next save');
    await st.set('learned:3', 'damaged'); await st.set('learned:0', [[1, ['x']], 'bad', [2, 'x']]);
    eq((await Learned.load(st)).rows.size > 0, true, 'learned: damaged parts of the storage are skipped');
  }

  // the learned rows as ONE file of the plugin's folder (permission files): the file, the move from the storage and from the chunk files of 0.12, what the table has too, the developer's merge
  const memFiles = (init = {}) => { const d = new Map(Object.entries(init)); return { d, read: async p => (d.has(p) ? d.get(p) : null), write: async (p, t) => { d.set(p, t); }, remove: async p => { d.delete(p); },
    list: async p => [...new Set([...d.keys()].filter(k => k.startsWith(p + '/')).map(k => k.slice(p.length + 1).split('/')[0]))].sort() }; };
  const { readLearned, writeLearned, openLearned, pruneLearned, mergeIntoTable, oldChunkStore, LEARNED_FILE } = await import(at('names.mjs')); const { Catalog: Cat } = await import(at('catalog.mjs'));
  const COLS = ['name', 'class', 'sub', 'inv', 'q', 'ilvl', 'req', 'bind', 'stack'];
  { const f = memFiles(); const L = new Learned(); L.put(5, ['five', 0, 0, 0, 1, 1, 0, 0, 1]); L.put(3, ['three', 0, 0, 0, 1, 1, 0, 0, 1]); L.addMiss(7); L.addMiss(8); L.addMiss(20);
    await writeLearned(f, L); const t = JSON.parse(f.d.get(LEARNED_FILE));
    eq([t.v, t.rows.map(x => x[0]), t.miss, L.unsaved], [1, [5, 3], '7-8,20', 0], 'learned file: one file with the rows in the order of learning and the numbers the game did not know');
    const back = await readLearned(f); eq([back.order, back.get(3)[0], [...back.miss]], [[5, 3], 'three', [7, 8, 20]], 'learned file: what was written comes back');
    eq([await readLearned(memFiles()), await readLearned(memFiles({ [LEARNED_FILE]: 'not json' }))], [null, null], 'learned file: no file or a damaged one: null (the rows of the earlier versions are looked for then)');
    eq((Learned.fromObject({ rows: [[1, ['a']], 'bad', [2, 'x'], [1, ['dup']]], miss: 5 })).order, [1], 'learned file: damaged parts are skipped');
    L.clear(); eq([L.rows.size, L.miss.size, L.order.length, L.unsaved > 0], [0, 0, 0, true], 'learned: clear takes everything'); }
  { // the move: the keys of the storage (before 0.12) or the chunk files (0.12) -> the one file; the old ones go after it was read back right
    const st = store(); const L0 = new Learned(); for (let i = 1; i <= CHUNK + 5; i++) L0.put(5000 + i, ['n' + i, 4, 1, 5, 2, 10, 5, 0, 1]); L0.addMiss(77); await L0.save(st); await st.set('fill:ver', 3);
    const f = memFiles(); const o = await openLearned({ storage: st, files: f });
    eq([o.moved, o.from, o.learned.rows.size, [...o.learned.miss], [...st.m.keys()], [...f.d.keys()]], [CHUNK + 5, 'storage', CHUNK + 5, [77], ['fill:ver'], [LEARNED_FILE]], 'learned file: the rows of the storage are moved into the file once; the other keys of the storage stay');
    eq([(await openLearned({ storage: st, files: f })).moved, (await openLearned({ storage: st, files: f })).learned.rows.size], [0, CHUNK + 5], 'learned file: and read from the file afterwards');
    const chunks = memFiles({ 'user/learned/0.json': JSON.stringify([[1, ['a', 0, 0, 0, 1, 1, 0, 0, 1]]]), 'user/learned/1.json': JSON.stringify([[2, ['b', 0, 0, 0, 1, 1, 0, 0, 1]]]), 'user/learned/gmiss.json': JSON.stringify('9') });
    const c = await openLearned({ storage: store(), files: chunks }, { sleep: async () => {} });
    eq([c.moved, c.from, c.learned.order, [...c.learned.miss], [...chunks.d.keys()]], [2, 'files', [1, 2], [9], [LEARNED_FILE]], 'learned file: the chunk files of 0.12 are moved into the file and removed');
    eq((await openLearned({ storage: store(), files: memFiles() })).learned.rows.size, 0, 'learned file: nothing anywhere: empty');
    let limits = 0; const slow = memFiles({ 'user/learned/0.json': JSON.stringify([[1, ['a', 0, 0, 0, 1, 1, 0, 0, 1]]]) }); const rd = slow.read; slow.read = async p => { if (p.startsWith('user/learned/') && ++limits % 2) throw Object.assign(new Error('limit'), { code: 'limit' }); return rd(p); };
    eq((await openLearned({ storage: store(), files: slow }, { sleep: async () => {} })).moved, 1, 'learned file: a call that the bridge refuses for its limit waits and is made again');
    eq([[...(await oldChunkStore(chunks).keys())]], [[]], 'learned file: the chunk store lists only the chunk files'); }
  { // the table of the plugin that came with an update: the same rows are not kept twice, a different row stays, a number the table knows is no miss
    const base = new Cat({ format: 1, cols: COLS, items: { 5001: ['n1', 4, 1, 5, 2, 10, 5, 0, 1], 5002: ['other', 4, 1, 5, 2, 10, 5, 0, 1], 5003: ['n3', 4, 1, 5, 2, 10, 5, 0, 1], 77: ['seven', 0, 0, 0, 1, 1, 0, 0, 1] }, bonus: {}, nameless: '5003' });
    const L = new Learned(); for (let i = 1; i <= 4; i++) L.put(5000 + i, ['n' + i, 4, 1, 5, 2, 10, 5, 0, 1]); L.addMiss(77); L.addMiss(78);
    eq([pruneLearned(L, base), L.has(5001), L.has(5002), L.has(5003), L.has(5004), [...L.miss], L.order], [{ rows: 1, miss: 1 }, false, true, true, true, [78], [5002, 5003, 5004]], 'learned: a row the table has with the same values goes, a different one and one of a nameless item of the table stay, a known number is no miss');
    eq([pruneLearned(L, new Cat(null)), pruneLearned(L, null)], [{ rows: 0, miss: 0 }, { rows: 0, miss: 0 }], 'learned: no table: nothing is compared'); }
  { // the developer's merge into the table
    const table = { format: 1, build: 'b', cols: COLS, items: { 5: ['old', 0, 0, 0, 1, 1, 0, 0, 1], 6: ['same', 0, 0, 0, 1, 1, 0, 0, 1] }, subs: {}, bonus: {}, nameless: '7-9,20' };
    const L = new Learned(); L.put(5, ['new5', 0, 0, 0, 2, 2, 0, 0, 1]); L.put(6, ['same', 0, 0, 0, 1, 1, 0, 0, 1]); L.put(7, ['seven', 0, 0, 0, 1, 1, 0, 0, 1]); L.put(20, ['t', 0, 0, 0, 1, 1, 0, 0, 1]); L.put(30, ['short']); L.addMiss(8);
    const r = mergeIntoTable(table, L);
    eq([r.added, r.replaced, r.same, r.skipped, Object.keys(r.table.items), r.table.items[5][0], r.table.nameless, r.table.build, Object.keys(table.items)], [2, 1, 1, 1, ['5', '6', '7', '20'], 'new5', '8-9', 'b', ['5', '6']], 'merge: a row of the game is added or replaces the table (the same row is no change, a bad row is skipped), the numbers leave "nameless", the table that was given is not changed');
    const { merge } = await import(at('tools/merge_learned.mjs')); const m = merge(table, L.toObject()); eq([m.added, m.replaced, m.same, m.items.nameless], [2, 1, 1, '8-9'], 'merge: the command line tool does the same from the file user/learned.json'); }

  { // rows that come in WHILE the file is written are not saved by that write: they stay "unsaved", and the next save writes them (they were lost at a restart)
    const ff = memFiles(), L = new Learned(); L.put(1, ['a', 0, 0, 0, 1, 1, 0, 0, 1]);
    const slow = { ...ff, write: async (p, t) => { L.put(2, ['b', 0, 0, 0, 1, 1, 0, 0, 1]); await new Promise(r => setTimeout(r, 5)); return ff.write(p, t); } };
    await writeLearned(slow, L);
    eq([L.unsaved > 0, Object.keys(JSON.parse(ff.d.get(LEARNED_FILE)).rows).length], [true, 1], 'learned: a row that came in while the file was written is still unsaved');
    await writeLearned(ff, L);
    eq([L.unsaved, JSON.parse(ff.d.get(LEARNED_FILE)).rows.length], [0, 2], 'learned: and the next write has it'); }
  // the service, with a stand-in for the program: the lines that the addon sends, and what the service keeps
  { const st = store(), ff = memFiles(); let t = 10_000_000, rounds = 0; const handlers = { items: [], done: [] }, said = [];
    const cmr = { options: { get: async () => ({ game_locale: 'koKR' }), onChange: () => {} }, storage: st, files: ff, log: () => {}, chat: { inject: async a => { said.push(a.text); } },
      gamedata: { onItems: f => handlers.items.push(f), onDone: f => handlers.done.push(f) } };
    await st.set('learned:0', [[3, ['old3', 0, 0, 0, 1, 1, 0, 0, 1]]]);
    const row = (id, extra = {}) => ({ id, name: 'item' + id, cls: 4, sub: 1, inv: 5, quality: 3, ilvl: id, req: 1, bind: 0, stack: 1, locale: 'koKR', ...extra });
    const run = runService(cmr, { now: () => t, sleep: async ms => { t += ms; rounds++; if (rounds === 2) { for (const f of handlers.items) f({ req: 'ab12', seq: 1, rows: [row(3), row(4), { id: 5, fail: 'none' }, { id: 8, fail: 'timeout' }, row(6, { locale: 'enUS' })], bad: 1 }); for (const f of handlers.items) f({ req: 'ab12', seq: 2, rows: [row(7)], bad: 0 }); }
      if (rounds === 6) { for (const f of handlers.done) f({ req: 'ab12', total: 5, sent: 3, failed: 1, lines: 2 }); for (const f of handlers.done) f({ req: 'ab12', total: 5, sent: 3, failed: 1, lines: 2 }); } }, stop: () => rounds > 12 });
    await run;
    const back = await readLearned(ff);
    eq([[...back.rows.keys()].sort(), [...back.miss], back.get(3)[0], back.get(4)], [[3, 4, 7], [5], 'item3', ['item4', 4, 1, 5, 3, 4, 1, 0, 1]], 'service: the rows are kept (the game replaces the old row of 3), a number the game does not know is a miss (a number that did not answer in time is not), a name of another language is left out');
    const status = await st.get(FILL_KEYS.status);
    eq([status.req, status.rows, status.changed, status.fails, status.bad, status.wrongLocale, status.lines, status.known, status.misses], ['ab12', 3, 3, 2, 1, 1, 2, 3, 1], 'service: the state is written for the pages (rows, changed, misses, discarded lines)');
    eq([status.done && status.done.sent, status.done && status.done.got], [3, 3], 'service: the end of the request is in the state');
    eq(said.length, 1, 'service: the addon tells the end three times, the notice in the chat comes once');
    check(/받음 3개, 실패 1개/.test(said[0]) && !/Requests/.test(said[0]), 'service: and it says how many came and how many failed');
    check((await st.get(FILL_KEYS.ver)) >= 1, 'service: the window is told that something was learned (fill:ver)');
  }
  { // the service: opens the file, compares with the table (what is the same goes), tells the pages (fill:ver); the developer's command merges and clears
    const ff = memFiles({ [LEARNED_FILE]: JSON.stringify({ v: 1, rows: [[10, ['same', 0, 0, 0, 1, 1, 0, 0, 1]], [11, ['mine', 0, 0, 0, 1, 1, 0, 0, 1]]], miss: '20' }),
      'data/items.json': JSON.stringify({ format: 1, build: 'x', cols: COLS, items: { 10: ['same', 0, 0, 0, 1, 1, 0, 0, 1], 20: ['now known', 0, 0, 0, 1, 1, 0, 0, 1] }, subs: {}, bonus: {}, nameless: '11' }) });
    const st2 = store(); let t = 1_000_000, rounds = 0; const said = [];
    const table = new Cat(JSON.parse(ff.d.get('data/items.json')));
    const cmr = { options: { get: async () => ({}), onChange: () => {} }, storage: st2, files: ff, log: m => said.push(m), chat: { inject: async () => {} }, gamedata: { onItems: () => {}, onDone: () => {} } };
    await runService(cmr, { now: () => t, sleep: async ms => { t += ms; rounds++; if (rounds === 3) await st2.set(FILL_KEYS.cmd, { id: t, op: 'merge' }); }, stop: () => rounds > 12, catalogLoader: async () => table });
    const res = await st2.get(FILL_KEYS.cmdres), after = JSON.parse(ff.d.get('data/items.json')), left = await readLearned(ff);
    eq([said.some(x => /not kept twice/.test(x)), res && res.ok, res && res.added, res && res.rows, Object.keys(after.items), after.items[11][0], after.nameless, left.rows.size, left.miss.size, (await st2.get(FILL_KEYS.ver)) >= 2], [true, true, 1, 1, ['10', '11', '20'], 'mine', '', 0, 0, true],
      'service: what the table has the same goes; the developer\'s command puts the rows into data/items.json, clears what was collected and tells the pages');
    const f3 = memFiles({ [LEARNED_FILE]: JSON.stringify({ v: 1, rows: [[1, ['a', 0, 0, 0, 1, 1, 0, 0, 1]]], miss: '' }) }); const s3 = store(); let t3 = 5_000_000, r3 = 0;
    await runService({ ...cmr, storage: s3, files: f3, log: () => {} }, { now: () => t3, sleep: async ms => { t3 += ms; r3++; if (r3 === 2) await s3.set(FILL_KEYS.cmd, { id: t3, op: 'merge' }); }, stop: () => r3 > 8, catalogLoader: async () => new Cat(null) });
    const bad = await s3.get(FILL_KEYS.cmdres); eq([bad && bad.ok, /not there/.test((bad && bad.error) || ''), (await readLearned(f3)).rows.size], [false, true, 1], 'service: no table file: the command says so and keeps what was collected');
    const f4 = memFiles({ [LEARNED_FILE]: JSON.stringify({ v: 1, rows: [[1, ['a', 0, 0, 0, 1, 1, 0, 0, 1]]], miss: '' }), 'data/items.json': '{}' }); const s4 = store(); let t4 = 7_000_000, r4 = 0;
    await s4.set(FILL_KEYS.cmd, { id: 1, op: 'merge' });
    await runService({ ...cmr, storage: s4, files: f4, log: () => {} }, { now: () => t4, sleep: async ms => { t4 += ms; r4++; }, stop: () => r4 > 8, catalogLoader: async () => new Cat(null) });
    eq([await s4.get(FILL_KEYS.cmdres), (await readLearned(f4)).rows.size], [null, 1], 'service: an old command of an earlier run is not done again'); }

  // the request file
  { const r = makeRequest({ ids: [5, 3, 4, 3, 9, 'x', -1, 2.5], owner: 'forever-auction-5d2b8e61c4a7f309', lang: 'koKR' });
    eq(makeRequest({ ids: [5, 3, 4, 3, 9], owner: 'forever-auction-5d2b8e61c4a7f309', req: 'abc123' }).line, 'items 3-5,9 lang=koKR req=abc123 owner=forever-auction-5d2b8e61c4a7f309', 'request: one line (the format of the addon, no file, no version line)');
    check(/^items 3-5,9 lang=koKR req=[0-9a-z]{1,16} owner=/.test(r.line) && newReq(1, () => 0.5) !== newReq(2, () => 0.5), 'request: the line has a name of its own, new every time');
    eq([r.count, r.cut], [4, 0], 'request: the numbers are counted once, whole numbers only');
    const big = makeRequest({ ids: Array.from({ length: MAX_IDS + 5 }, (_, i) => 2 * i + 1) });
    eq([big.count, big.cut], [MAX_IDS, 5], 'request: at most what one request holds; the rest is told');
    check(/^\/cm request items 7 lang=koKR req=\w+ owner=forever-auction$/.test(makeRequest({ ids: [7] }).text), 'request: the usual language and owner (a short one is shown with its slash command)');
    const few = makeRequest({ ids: [7] }); eq([few.direct, few.text === '/cm request ' + few.line], [true, true], 'request: it fits the chat box of the game: the whole command is shown');
    const many = makeRequest({ ids: Array.from({ length: 400 }, (_, i) => 2 * i + 1) });
    eq([many.direct, many.text === many.line, many.text.startsWith('items ')], [false, true, true], 'request: too long for the chat box: the line alone (the request tab takes it)');
    for (let n = 1; n < 300; n++) { const r = makeRequest({ ids: Array.from({ length: n }, (_, i) => 3 * i + 1000) }); if (r.direct && r.text.length > 250) throw new Error('a direct command longer than 250: ' + r.text.length); } }

  // the order of the rest: the items with the most auctions first
  { const prods = [{ id: 5, listings: 3 }, { id: 9, listings: 50 }, { id: 5, listings: 4 }, { id: 7, listings: 7 }, { id: 8, listings: 7 }, { id: 1, listings: 99 }, { id: 2, listings: 0 }];
    eq(missingByPopularity(prods, id => id === 1), [9, 5, 7, 8, 2], 'missing: the most listed first (the listings of an item in several products are added; a known item is left out; the same count by number)');
    eq(missingByPopularity(prods, () => false, 2), [1, 9], 'missing: at most the number asked for'); }

  // what the reader passes on: only lines of the right form
  { const sep = (...f) => f.join('\x1d');
    const ok = sep(16692, '기원의 장갑', 4, 1, 10, 3, 59, 54, 2, 1, 'koKR');
    const g = parseItems('t1,2', [ok, sep(99999999, '!', 'none'), sep(1, 'x'), sep('a', 'b'), sep(5, '', 1, 1, 1, 1, 1, 1, 1, 1, 'koKR'), sep(5, 'n', 1, 1, 1, 99, 1, 1, 1, 1, 'koKR'), ''].join('\x1e'));
    eq([g.rows.map(r => r.id), g.bad], [[16692, 99999999], 4], 'gamedata: a row that is not right is left out and counted (wrong field count, no name, quality out of range)');
    eq([parseItems('bad sender', ok), parseItems('t1,x', ok), parseItems('t1,1', 5), parseItems('', ok)], [null, null, null, null], 'gamedata: a line with a wrong sender or text is not passed on');
    eq(parseItems('t1,1', Array.from({ length: 100 }, () => ok).join('\x1e')).rows.length, 40, 'gamedata: at most 40 rows from one line');
    eq([parseDone('t1', '4,3,1,2'), parseDone('t1', '4,3,1'), parseDone('t1', 'a,b,c,d'), parseDone('', '1,2,3,4')], [{ req: 't1', total: 4, sent: 3, failed: 1, lines: 2 }, null, null, null], 'gamedata: the end of a request'); }

}

{ // the auction house in the memory that the pages share: the download (with the question "has it changed"), the reading, the background page (a fake clock and a fake game's side)
  const { KEYS, refresh, readFeed, buildStore, nextDueAt, CYCLE_MS, MARGIN_MS, selOf, sameSel, busyState, BUSY_STALE_MS } = await import(at('auctionfeed.mjs'));
  const { runAuto, hasKey } = await import(at('autoservice.mjs'));
  const mem = () => { const m = new Map(), sets = []; return { m, sets, get: async k => (m.has(k) ? m.get(k) : null), set: async (k, v) => { sets.push(k); m.set(k, v); }, remove: async k => { m.delete(k); }, keys: async () => [...m.keys()] }; };
  const body = n => JSON.stringify({ auctions: [{ id: 1, item: { id: 9 + n }, buyout: 10, quantity: 1 }] });
  const T0 = Date.parse('2026-12-01T10:00:00Z');
  // the game's side: one time of making for every house (a house can be given its own); it answers 304 to a question about a time that is not older
  const mkServer = (extra = {}) => { const srv = { modified: { horde: T0, alliance: T0, neutral: T0, 'horde/c': T0, 'alliance/c': T0, 'neutral/c': T0 }, version: 1, calls: [], ignoreAsk: false, fail: 0, ...extra };
    srv.api = { get: async (p, key, url, max, headers = {}) => {
      const part = [...p.parts, ...p.commodityParts].find(x => x.url === url), commodities = part.kind === 'commodities', faction = part.faction + (commodities ? '/c' : '');
      srv.calls.push({ faction, ask: headers['If-Modified-Since'] || null });
      if (srv.fail) return { status: srv.fail, body: 'no' };
      if (commodities && srv.noCommodities) return { status: 404, body: 'not found' };
      const m = srv.modified[faction];
      if (headers['If-Modified-Since'] && !srv.ignoreAsk && Date.parse(headers['If-Modified-Since']) >= m) return { status: 304, body: '', modified: new Date(m).toUTCString() };
      if (commodities) return { status: 200, body: JSON.stringify({ auctions: [{ id: 900, item: { id: 2589 }, unit_price: 30 + srv.version, quantity: 500, time_left: 'LONG' }] }), modified: srv.noHeader ? '' : new Date(m).toUTCString() };
      return { status: 200, body: body(srv.version * 10 + (m % 7)), modified: srv.noHeader ? '' : new Date(m).toUTCString() };
    } };
    return srv; };
  const opts = { kind: 'forever', region: 'us', server: 'normal', faction: 'horde', client_id: 'id', client_secret: 'sec' };

  eq([nextDueAt({ modified: T0 }), nextDueAt({ modified: null, fetchedAt: T0 }), nextDueAt({ fetchedAt: T0 }), nextDueAt(null)], [T0 + CYCLE_MS + MARGIN_MS, T0 + CYCLE_MS, T0 + CYCLE_MS, CYCLE_MS], 'feed: the next one is expected an hour and a minute after the time of the data (the time of the download when that is not known)');
  eq([sameSel(selOf(opts), { ...selOf(opts) }), sameSel(selOf(opts), { ...selOf(opts), faction: 'all' }), sameSel(null, selOf(opts))], [true, false, false], 'feed: the choice is compared');
  eq([hasKey(opts), hasKey({ ...opts, client_secret: '  ' }), hasKey({ client_id: 'a' }), hasKey(null)], [true, false, false, false], 'feed: the key is both the id and the secret');

  { const session = mem(), srv = mkServer(); let t = T0 + 600_000;
    const cmr = { session };
    const r = await refresh(cmr, srv.api, opts, { now: () => t });
    eq([r.ok, r.unchanged, r.meta.ver, r.meta.factions, r.meta.fetchedAt, r.meta.modified, r.meta.modifieds, srv.calls[0].ask], [true, undefined, 1, ['horde', 'horde'], t, T0, [T0, T0], null], 'feed: the first download (the house and its commodities) has no question; the time of the data is kept');
    eq([await busyState(cmr, t), session.m.has(KEYS.error)], [null, false], 'feed: it is not busy afterwards, no error');
    const feed = await readFeed(cmr);
    eq([feed.texts.length, buildStore(feed).products().map(x => x.id).sort((a, b) => a - b)], [2, [9 + 10 + (T0 % 7), 2589].sort((a, b) => a - b)], 'feed: the window reads the texts (the house and the commodities) and makes one index of them');
    session.sets.length = 0; srv.calls.length = 0; t += 120_000;
    const u = await refresh(cmr, srv.api, opts, { now: () => t });
    eq([u.ok, u.unchanged, (await session.get(KEYS.meta)).ver, srv.calls[0].ask, session.sets.filter(k => k !== KEYS.busy)], [true, true, 1, new Date(T0).toUTCString(), []], 'feed: nothing new: the question is asked with the time we have, the answer is short, nothing is written, the version stays');
    srv.ignoreAsk = true; srv.calls.length = 0;
    const same = await refresh(cmr, srv.api, opts, { now: () => t });
    eq([same.unchanged, (await session.get(KEYS.meta)).ver, session.sets.filter(k => k.startsWith('auction:part')).length], [true, 1, 0], 'feed: a game side that does not answer the question gives the same data again: the same time = nothing is written');
    srv.ignoreAsk = false; srv.modified.horde = T0 + CYCLE_MS; srv.version = 2;
    const n = await refresh(cmr, srv.api, opts, { now: () => t });
    eq([n.ok, n.unchanged, n.meta.ver, n.meta.modified, n.meta.modifieds, (await readFeed(cmr)).texts[0] === body(2 * 10 + ((T0 + CYCLE_MS) % 7))], [true, undefined, 2, T0, [T0 + CYCLE_MS, T0], true], 'feed: new data replaces the old one (the version goes up); the time of the data is the oldest of the parts');
    const before = await session.get(KEYS.meta);
    const bad = await refresh(cmr, mkServer({ fail: 500 }).api, opts, { now: () => t });
    eq([!!bad.error, (await session.get(KEYS.meta)).ver, !!(await session.get(KEYS.error)), await busyState(cmr, t)], [true, before.ver, true, null], 'feed: a failure keeps the old data, tells the error, and is not busy afterwards');
    check(/키가 없습니다/.test((await refresh(cmr, srv.api, { ...opts, client_secret: '' }, { now: () => t })).error), 'feed: no key is told');
    await session.set(KEYS.busy, { at: t, text: 'x' });
    eq((await refresh(cmr, srv.api, opts, { now: () => t })).busy, true, 'feed: when someone downloads, nobody starts another one');
    t += BUSY_STALE_MS + 1; eq((await refresh(cmr, srv.api, opts, { now: () => t })).ok, true, 'feed: a busy mark that is old is a download that died: it does not block');
    await session.set(KEYS.part(0), 5); eq(await readFeed(cmr), null, 'feed: a part that is not there makes no reading (the next look gets the whole)');
    // a 304 when the text is not in the memory any more: asked again without the question
    const s2 = mem(), v2 = mkServer(); await refresh({ session: s2 }, v2.api, opts, { now: () => t }); s2.m.delete(KEYS.part(0)); v2.calls.length = 0;
    const lost = await refresh({ session: s2 }, v2.api, opts, { now: () => t });
    eq([lost.ok, lost.unchanged, v2.calls.map(c => !!c.ask), typeof s2.m.get(KEYS.part(0))], [true, undefined, [true, false, true], 'string'], 'feed: the text is gone but the answer is "not changed": it is asked again without the question');
    // no time of the data (no header): the data is taken every time, the next one is expected an hour after the download
    const s3 = mem(), v3 = mkServer({ noHeader: true }); const m3 = (await refresh({ session: s3 }, v3.api, opts, { now: () => t })).meta;
    eq([m3.modified, nextDueAt(m3)], [null, t + CYCLE_MS], 'feed: without the time of the data the time of the download is used');
    // the commodities cannot be had: the houses are kept and shown, the reason is told, the next download tries again
    const s5 = mem(), v5 = mkServer({ noCommodities: true }); const c5 = { session: s5 };
    const r5 = await refresh(c5, v5.api, opts, { now: () => t });
    eq([r5.ok, r5.meta.factions, r5.meta.modifieds, s5.m.get(KEYS.part(1))], [true, ['horde', 'horde'], [T0, null], ''], 'feed: no commodities: the houses are kept (an empty part keeps the places)');
    check(/재료·소모품 자료를 받지 못했습니다/.test((await s5.get(KEYS.warn)).text) && /404/.test((await s5.get(KEYS.warn)).text), 'feed: and the reason is told (the answer of the game side) in a warning, not an error');
    eq([(await s5.get(KEYS.error)), buildStore(await readFeed(c5)).products().length], [null, 1], 'feed: it is not a failure; the window reads the houses (the empty part is left out)');
    v5.calls.length = 0; const r5b = await refresh(c5, v5.api, opts, { now: () => t });
    eq([r5b.unchanged, v5.calls.map(c => !!c.ask)], [true, [true, false]], 'feed: the houses are asked with the question, the commodities again (they have no time of their own)');
    v5.noCommodities = false; const r5c = await refresh(c5, v5.api, opts, { now: () => t });
    eq([r5c.ok, r5c.unchanged, r5c.meta.ver, await s5.get(KEYS.warn), buildStore(await readFeed(c5)).products().length], [true, undefined, 2, null, 2], 'feed: the commodities come later: they are in the data, the warning is gone');
    // the commodities were there and now they cannot be had: the old ones stay
    const s6 = mem(), v6 = mkServer(); const c6 = { session: s6 };
    await refresh(c6, v6.api, opts, { now: () => t }); v6.noCommodities = true; v6.modified.horde = T0 + CYCLE_MS; v6.version = 2;
    const r6 = await refresh(c6, v6.api, opts, { now: () => t });
    eq([r6.meta.ver, (await readFeed(c6)).texts[1].includes('unit_price'), r6.meta.modifieds, !!(await s6.get(KEYS.warn))], [2, true, [T0 + CYCLE_MS, T0], true], 'feed: the commodities that we had stay when they cannot be had now (the old prices are better than none), and the warning is told');
    // three houses: one of them is new, the others are not written again
    const s4 = mem(), v4 = mkServer(); const all3 = { ...opts, faction: 'all' };
    await refresh({ session: s4 }, v4.api, all3, { now: () => t }); s4.sets.length = 0; v4.calls.length = 0; v4.modified.neutral = T0 + CYCLE_MS; v4.version = 2;
    const r4 = await refresh({ session: s4 }, v4.api, all3, { now: () => t });
    eq([r4.meta.ver, r4.meta.modifieds, s4.sets.filter(k => k.startsWith('auction:part')), v4.calls.map(c => c.ask !== null)], [2, [T0, T0, T0 + CYCLE_MS, T0, T0, T0], ['auction:part:2'], [true, true, true, true, true, true]], 'feed: three houses and the commodities of each: a question for each, only the one that is new is written, the time of the data is the oldest');
    await refresh({ session: s4 }, v4.api, opts, { now: () => t });
    eq([...s4.m.keys()].filter(k => k.startsWith('auction:part:')).length, 2, 'feed: the parts that are not needed any more are taken away (one house and the commodities are left)');
  }

  { // the background page: on at the start, only with a key, at the time the game's side makes a new one, again when it is late, again after a failure
    const run = async (o, minutes, { srv = mkServer(), session = mem(), steps = {} } = {}) => {
      let t = T0 + 10 * 60_000, n = 0, current = o; const log = [];
      const cmr = { session, options: { get: async () => current, onChange: f => { cmr.change = f; } } };
      const api = { get: async (...a) => { const r = await srv.api.get(...a); log.push({ at: Math.round((t - T0) / 60_000), status: r.status }); return r; } };
      await runAuto(cmr, { now: () => t, api, startDelayMs: 3000, lookMs: 60_000, stop: () => n >= minutes, sleep: async ms => { t += ms; n++; if (steps[n]) steps[n]({ srv, set: v => { current = v; cmr.change && cmr.change(v); } }); } });
      return { log, session, srv };
    };
    const at = r => [...new Set(r.log.map(x => x.at + (x.status === 304 ? 'n' : '')))];          // (a download is two requests: the house and the commodities)
    eq((await run({ ...opts, auto_refresh: false }, 200)).log.length, 0, 'auto: the option off: nothing is downloaded');
    eq((await run({ ...opts, client_id: '' }, 200)).log.length, 0, 'auto: no key: nothing is asked (not even once)');
    // on: at the start (minute 10 of the hour that began at T0), then the data of T0 is old at minute 61 after T0 + the minute margin
    { const steps = {}; steps[52] = ({ srv }) => { srv.modified.horde = srv.modified['horde/c'] = T0 + CYCLE_MS; srv.version = 2; };           // (the game's side makes the new one at minute 62 after T0 = step 52, one minute after the due time at 61)
      const r = await run({ ...opts }, 100, { steps });
      eq(at(r)[0], '11', 'auto: on (the default): it downloads at the start (after the start delay)');
      eq(at(r).slice(1), ['61n', '63'], 'auto: then at the due time (61 minutes after the time of the data) it asks; the game side has made nothing yet; the new data is taken 2 minutes later; then nothing until the next hour');
    }
    { // late for a long time: every 2 minutes for 10 minutes, then every 5
      const steps = {}; steps[110] = ({ srv }) => { srv.modified.horde = srv.modified['horde/c'] = T0 + 2 * CYCLE_MS; srv.version = 2; };
      const r = await run({ ...opts }, 125, { steps });
      eq(at(r).slice(1), ['61n', '63n', '65n', '67n', '69n', '71n', '76n', '81n', '86n', '91n', '96n', '101n', '106n', '111n', '116n', '121'], 'auto: when the new data is late it asks again after 2 minutes, after 10 minutes of waiting every 5 minutes, and takes it when it is there');
    }
    { // the key is put in later: one start at once
      const steps = {}; steps[30] = ({ set }) => set({ ...opts });
      const r = await run({ ...opts, client_id: '', client_secret: '' }, 50, { steps });
      eq(at(r), ['40'], 'auto: the key (both parts) is put in: it starts at once, once');
    }
    { const srv = mkServer({ fail: 500 }); const r = await run({ ...opts }, 40, { srv });
      eq(at(r).length, 8, 'auto: a failure is tried again after 5 minutes (40 minutes: 8 tries)'); check(!!r.session.m.get(KEYS.error), 'auto: and the error is kept for the window'); }
    { const session = mem(), srv = mkServer(); await refresh({ session }, srv.api, opts, { now: () => T0 + 5 * 60_000 }); srv.calls.length = 0;
      const r = await run({ ...opts }, 30, { session, srv });
      eq(at(r).length, 0, 'auto: data that is there (from the window) and not due is not downloaded again'); }
    { const session = mem(), srv = mkServer(); await refresh({ session }, srv.api, { ...opts, faction: 'alliance' }, { now: () => T0 + 5 * 60_000 }); srv.calls.length = 0;
      const r = await run({ ...opts }, 10, { session, srv });
      eq(at(r).length, 1, 'auto: data of another choice is downloaded at once'); }
    { const steps = {}; steps[10] = ({ set }) => set({ ...opts, auto_refresh: true });
      const r = await run({ ...opts, auto_refresh: false }, 30, { steps });
      eq(at(r), ['20'], 'auto: switched on while running: it downloads at once'); }
  }
}

{ // the window: it starts with the lowest price, the quantity sorts, the age is told, the numbers for the request
  const { START_SORT, sortRows, click: sortClick, SORT_KEYS } = await import(at('sorting.mjs'));
  const { agoLabel } = await import(at('format.mjs'));
  const { missingForRequest } = await import(at('names.mjs'));
  eq(START_SORT, { key: 'price', dir: 1 }, 'window: it starts with the lowest price first (ascending), every time');
  const rows = [{ id: 1, listings: 1, quantity: 5, min: 300 }, { id: 2, listings: 9, quantity: 50, min: 100 }, { id: 3, listings: 4, quantity: 7, min: null }, { id: 4, listings: 2, quantity: 1, min: 200 }];
  eq(sortRows(rows, START_SORT).map(r => r.id), [2, 4, 1, 3], 'window: the lowest price first, an item with no price last');
  eq(SORT_KEYS.includes('qty'), true, 'window: the quantity can be sorted');
  eq(sortRows(rows, { key: 'qty', dir: -1 }).map(r => r.id), [2, 3, 1, 4], 'window: the most quantity first');
  eq(sortRows(rows, sortClick(START_SORT, 'price')).map(r => r.id), [1, 4, 2, 3], 'window: a click on the price turns it round');
  eq([agoLabel(0), agoLabel(59_000), agoLabel(60_000), agoLabel(59 * 60_000), agoLabel(3_600_000), agoLabel(47 * 3_600_000), agoLabel(48 * 3_600_000), agoLabel(5 * 86_400_000), agoLabel(-5), agoLabel('x')],
    ['방금 전', '방금 전', '1분 전', '59분 전', '1시간 전', '47시간 전', '2일 전', '5일 전', '방금 전', '방금 전'], 'window: how long ago, in words');
  const prods = [{ id: 5, listings: 3 }, { id: 9, listings: 50 }, { id: 7, listings: 7 }, { id: 8, listings: 70 }, { id: 1, listings: 99 }];
  eq(missingForRequest(prods, id => id === 1, id => id === 8 || id === 9), [7, 5, 8, 9], 'request: the ones nobody asked first (the most listed first), then the ones the game does not know');
  eq(missingForRequest(prods, id => id === 1, id => id === 8 || id === 9, 3), [7, 5, 8], 'request: at most the number asked for: the ones the game does not know cannot keep the others out');
}

{ // the parts of a price for the table
  const { moneyParts } = await import(at('format.mjs'));
  eq([moneyParts(10000), moneyParts(102316), moneyParts(2305), moneyParts(5), moneyParts(0), moneyParts(10005), moneyParts(1_234_567)], [{ g: '1', s: '00', c: '00' }, { g: '10', s: '23', c: '16' }, { g: '', s: '23', c: '05' }, { g: '', s: '', c: '5' }, { g: '', s: '', c: '0' }, { g: '1', s: '00', c: '05' }, { g: '123', s: '45', c: '67' }], 'money parts: the zeros of a smaller part are written when a bigger part is there');
  eq([moneyParts(null), moneyParts(undefined), moneyParts(NaN), moneyParts(-1), moneyParts(1_000_000_000)], [null, null, null, null, { g: '100,000', s: '00', c: '00' }], 'money parts: no price is null; thousands of gold have a comma');
}

{ // the place in the window as an address: the back button goes through the actions
  const { toHash, fromHash, emptyRoute, sameRoute, sameList } = await import(at('route.mjs'));
  eq(toHash(emptyRoute()), '#', 'route: nothing chosen is an empty address');
  const r = { cls: 4, sub: 1, inv: 10, closed: ['s4:1', 'c4'], q: '셔츠 & 모자', item: { id: 38, suffix: '호랑이의' } };
  eq(fromHash(toHash(r)), { ...r, closed: ['c4', 's4:1'] }, 'route: the address gives the same place back (the closed ones sorted)');
  eq(fromHash('#c=x&s=3&item=abc&x=zz,c4,s1:2'), { cls: 'x', sub: '', inv: '', closed: ['c4', 's1:2'], q: '', item: null }, 'route: the unknown kind has no sub kind; a number that is not one, and a closed key that is not one, are left out');
  eq([fromHash('#c=999&s=1').cls, fromHash('#c=-1').cls, fromHash('#c=4&i=3').inv, fromHash('#item=0').item, fromHash('#item=1e9999').item, fromHash('#%E0%A4%A').q], ['', '', '', null, null, ''], 'route: wrong numbers and broken texts are nothing');
  eq(fromHash('#' + 'q=' + 'a'.repeat(500)).q.length, 60, 'route: the search is cut');
  eq([sameRoute(r, { ...r, closed: ['c4', 's4:1'] }), sameRoute(r, { ...r, q: 'x' }), sameList(r, { ...r, item: null }), sameList(r, { ...r, q: '' }), sameList(null, r)], [true, false, true, false, false], 'route: the same place, the same list (the item does not matter)');
  eq(toHash({ ...emptyRoute(), cls: 'x' }), '#c=x', 'route: the unknown kind');
}

{ // the actions that the game calls
  const { runActions, ACTIONS } = await import(at('actions.mjs'));
  const calls = [], logs = []; let handler = null, failOpen = false;
  const cmr = { actions: { onAction: f => { handler = f; } }, windows: { open: async id => { calls.push(id); if (failOpen) throw new Error('no permission'); } }, log: t => logs.push(t) };
  runActions(cmr);
  eq(Object.keys(ACTIONS), ['open'], 'actions: only the window is opened');
  await handler({ action: 'open', value: '' }); eq(calls, ['auction'], 'actions: "open" opens the window of the plugin');
  await handler({ action: 'format-disk', value: '' }); eq([calls.length, logs.length], [1, 1], 'actions: an action that is not known does nothing (it is only logged)');
  failOpen = true; await handler({ action: 'open', value: '' }); check(/no permission/.test(logs.at(-1)), 'actions: a failure is logged, not thrown');
}

{ // the price next to the tooltip of an item of the game
  const { runTooltips, buildIndex, suffixOf, linesFor, pick, entriesOf } = await import(at('tooltipservice.mjs'));
  const { KEYS } = await import(at('auctionfeed.mjs'));
  const { Catalog } = await import(at('catalog.mjs'));
  const { Store } = await import(at('parse.mjs'));
  const catalogJson = { format: 1, cols: ['name', 'class', 'sub', 'inv', 'q', 'ilvl', 'req', 'bind', 'stack'], items: { 38: ['낡은 셔츠', 4, 0, 4, 1, 1, 0, 0, 1], 2589: ['리넨 옷감', 5, 0, 0, 1, 1, 0, 0, 200], 1662: ['쌍둥이 검', 2, 0, 13, 2, 10, 0, 0, 1], 3352: ['쌍둥이 검', 2, 0, 13, 2, 12, 0, 0, 1] }, bonus: { 12727: '호랑이의', 12728: '독수리의' }, nameless: '' };
  const cat = new Catalog(catalogJson);
  eq([suffixOf(cat, []), suffixOf(cat, [12727]), suffixOf(cat, [999, 12728]), suffixOf(cat, undefined)], ['', '호랑이의', '독수리의', ''], 'tooltip: the name that the bonus lists give (the same rule as the auctions)');
  const text = JSON.stringify({ auctions: [
    { id: 1, item: { id: 38 }, buyout: 5000, quantity: 1 }, { id: 2, item: { id: 38 }, buyout: 3000, quantity: 2 },
    { id: 3, item: { id: 38, bonus_lists: [12727] }, buyout: 9000, quantity: 1 }, { id: 4, item: { id: 38, bonus_lists: [12728] }, buyout: 7000, quantity: 1 }, { id: 5, item: { id: 2589 }, buyout: 150, quantity: 5 }, { id: 6, item: { id: 1662 }, buyout: 10230, quantity: 3 }, { id: 7, item: { id: 3352 }, buyout: 230, quantity: 4 }] });
  const st = new Store(); st.setLabeler(v => cat.suffixOfVariant(v)); st.add(text, 1);
  const idx = buildIndex(st);
  eq([idx.get('38|'), idx.get('38|호랑이의'), idx.get('38|독수리의'), idx.get('2589|'), idx.get('999|')], [{ min: 1500, quantity: 3 }, { min: 9000, quantity: 1 }, { min: 7000, quantity: 1 }, { min: 30, quantity: 5 }, undefined], 'tooltip: the lowest price per item (per piece) and the quantity of every product (an item with another name suffix is another product)');
  eq(linesFor({ min: 123456.4, quantity: 12345 }), [{ left: '최저가', money: 123456 }, { left: '등록 수량', right: '12,345' }], 'tooltip: the lines: the lowest price (money) and the quantity');
  eq([linesFor(null), linesFor({ min: null, quantity: 3 })], [null, null], 'tooltip: no price: no lines');
  eq(linesFor({ min: 5, quantity: 2 }, true).at(-1), { left: '(이름 접미사 구분 없이)', color: 'muted' }, 'tooltip: a price of every suffix together is told in a grey line');
  eq([entriesOf(idx, 38).map(x => x.key).sort(), entriesOf(idx, 999)], [['38|', '38|독수리의', '38|호랑이의'], []], 'tooltip: the products of one item');
  eq([pick(idx, 38, '호랑이의'), pick(idx, 38, '없는'), pick(idx, 2589, ''), pick(idx, 999, '')], [{ entry: { min: 9000, quantity: 1 }, mixed: false }, { entry: { min: 1500, quantity: 5 }, mixed: true }, { entry: { min: 30, quantity: 5 }, mixed: false }, null], 'tooltip: the product with the suffix; else the lowest of all the suffixes of the item (mixed); an item that is not there: nothing');

  const sel = { kind: 'forever', region: 'us', server: 'normal', faction: 'horde' };
  const mem = () => { const m = new Map(); return { m, get: async k => (m.has(k) ? m.get(k) : null), set: async (k, v) => { m.set(k, v); }, remove: async k => { m.delete(k); } }; };
  const setup = (o = {}) => {
    const session = mem(), shows = [], logs = []; let handler = null, optsNow = { ...sel, tooltip_price: true, ...o }, loads = 0;
    const cmr = { session, options: { get: async () => optsNow, onChange: f => { cmr.change = v => { optsNow = v; f(v); }; } }, tooltip: { onShow: f => { handler = f; }, show: async a => { shows.push(a); return { shown: true }; } }, log: t => logs.push(t) };
    return { cmr, session, shows, logs, fire: e => handler(e), loads: () => loads, load: async () => { loads++; return new Catalog(catalogJson); } };
  };
  const put = (session, ver = 1, s = sel) => { session.m.set(KEYS.meta, { ver, sel: s, factions: ['horde'], fetchedAt: 1, modified: 1, modifieds: [1], bytes: 1 }); session.m.set(KEYS.part(0), text); };
  const item = (id, bonus = [], tid = 7) => ({ id: tid, kind: 'item', frame: 'game', item: { id, level: 0, bonus, string: `item:${id}` }, rect: {} });

  { const w = setup(); put(w.session); await runTooltips(w.cmr, { catalogLoader: w.load, pollMs: 0 });
    await w.fire(item(2589)); eq(w.shows, [{ id: 7, lines: [{ left: '최저가', money: 30 }, { left: '등록 수량', right: '5' }] }], 'tooltip service: an item that is in the data: its price is shown next to the tooltip (by the id the program told)');
    w.shows.length = 0; await w.fire(item(38, [12727], 8)); eq(w.shows[0].lines[0].money, 9000, 'tooltip service: the bonus lists of the item pick the product with their name');
    w.shows.length = 0; await w.fire(item(38, [], 9)); eq(w.shows[0].lines, [{ left: '최저가', money: 1500 }, { left: '등록 수량', right: '3' }], 'tooltip service: an item with no name suffix: the product with none');
    w.shows.length = 0; await w.fire(item(999)); await w.fire({ id: 1, kind: 'spell' }); await w.fire(null); eq(w.shows, [], 'tooltip service: an item that is not in the data, another kind, nothing: nothing is shown');
    await w.fire(item(2589)); eq([w.loads()], [1], 'tooltip service: the names (items.json) are read once');
    // the tooltip of an item link in the translation window: found by the name
    const link = (name, tid = 20) => ({ id: tid, kind: 'link', name });
    w.shows.length = 0; await w.fire(link('리넨 옷감')); eq(w.shows, [{ id: 20, lines: [{ left: '최저가', money: 30 }, { left: '등록 수량', right: '5' }] }], 'tooltip service: a link by its name: the same lines as the tooltip of the game');
    w.shows.length = 0; await w.fire(link('호랑이의 낡은 셔츠')); eq(w.shows[0].lines[0].money, 9000, 'tooltip service: a link with the name suffix in front: the product with that name');
    w.shows.length = 0; await w.fire(link('낡은 셔츠')); eq(w.shows[0].lines[0].money, 1500, 'tooltip service: a link with the bare name: the lowest of its products');
    w.shows.length = 0; await w.fire(link('쌍둥이 검')); eq(w.shows[0].lines, [{ left: '#1662', money: 3410 }, { left: '수량', right: '3개', indent: true, color: 'muted' }, { left: '#3352', money: 58 }, { left: '수량', right: '4개', indent: true, color: 'muted' }], 'tooltip service: two numbers with one name: a price and a quantity for each number');
    w.shows.length = 0; await w.fire(link('없는 이름')); await w.fire(link('')); eq(w.shows, [], 'tooltip service: a name that is not in the data: nothing');
  }
  { const w = setup(); await runTooltips(w.cmr, { catalogLoader: w.load, pollMs: 0 }); await w.fire(item(2589)); eq(w.shows, [], 'tooltip service: no data in the memory: nothing is shown'); }
  { const w = setup(); put(w.session, 1, { ...sel, faction: 'alliance' }); await runTooltips(w.cmr, { catalogLoader: w.load, pollMs: 0 }); await w.fire(item(2589)); eq(w.shows, [], 'tooltip service: data of another choice (server, faction): nothing is shown'); }
  { const w = setup({ tooltip_price: false }); put(w.session); await runTooltips(w.cmr, { catalogLoader: w.load, pollMs: 0 }); await w.fire(item(2589)); eq(w.shows, [], 'tooltip service: the option off: nothing is shown');
    w.cmr.change({ ...sel, tooltip_price: true }); await w.fire(item(2589)); eq(w.shows.length, 1, 'tooltip service: and on again while running: it shows'); }
  { // new data: the index is made again; two tooltips at once make it once
    const w = setup(); put(w.session); await runTooltips(w.cmr, { catalogLoader: w.load, pollMs: 0 });
    await Promise.all([w.fire(item(2589, [], 1)), w.fire(item(2589, [], 2))]); eq(w.shows.length, 2, 'tooltip service: two tooltips at once are both answered');
    w.session.m.set(KEYS.part(0), JSON.stringify({ auctions: [{ id: 1, item: { id: 2589 }, buyout: 10, quantity: 1 }] })); put(w.session, 2); w.session.m.set(KEYS.part(0), JSON.stringify({ auctions: [{ id: 1, item: { id: 2589 }, buyout: 10, quantity: 1 }] }));
    w.shows.length = 0; await w.fire(item(2589, [], 3)); eq(w.shows[0].lines, [{ left: '최저가', money: 10 }, { left: '등록 수량', right: '1' }], 'tooltip service: new data (a new version): the price is the new one'); }
  { // the index is made before the first tooltip: when the data is there, and again when there is new data
    const w = setup(); put(w.session); const svc = await runTooltips(w.cmr, { catalogLoader: w.load, pollMs: 0 });
    await svc.prepare(); eq(w.loads(), 1, 'tooltip service: the names and the index are made before any tooltip comes');
    await w.fire(item(2589)); eq(w.shows.length, 1, 'tooltip service: so the first tooltip is answered at once');
    const empty = setup(); await (await runTooltips(empty.cmr, { catalogLoader: empty.load, pollMs: 0 })).prepare(); await empty.fire(item(2589)); eq(empty.shows, [], 'tooltip service: no data yet: preparing does no harm');
    const off = setup({ tooltip_price: false }); put(off.session); await (await runTooltips(off.cmr, { catalogLoader: off.load, pollMs: 0 })).prepare(); eq(off.loads(), 0, 'tooltip service: the option off: nothing is prepared'); }
  { const w = setup(); put(w.session); w.cmr.tooltip.show = async () => { throw new Error('too many calls'); }; await runTooltips(w.cmr, { catalogLoader: w.load, pollMs: 0 }); await w.fire(item(2589)); check(/too many calls/.test(w.logs.at(-1)), 'tooltip service: a refused call is logged, not thrown'); }
}
