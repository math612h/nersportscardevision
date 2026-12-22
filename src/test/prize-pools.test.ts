import { describe, expect, it } from "vitest";
import { groupedPrizePools, movePrize, prizeCount, prizePools, withPrizePools, type PrizePool } from "../lib/prize-pools";

const pools: PrizePool[] = [
  { id: "a", sponsor_id: "s1", sponsor_name: "Sponsor A", podium: [{ text: "Rat", position: 1 }, { text: "Pedaler", position: 3 }], raffle: ["Handsker"] },
  { id: "b", sponsor_id: "s2", sponsor_name: "Sponsor B", podium: [{ text: "Gavekort", position: 2 }], raffle: [] },
];
describe("sponsorpuljer", () => {
  it("bevarer eksisterende præmier og deres oprindelige placeringer", () => {
    const settings = { podium_prizes: ["Rat", "", "Pedaler"], raffle_prizes: ["Handsker"] };
    expect(prizePools(settings)[0]?.podium).toEqual([{text:"Rat",position:1},{text:"",position:2},{text:"Pedaler",position:3}]);
    expect(prizeCount(settings)).toBe(3);
  });
  it("bevarer P1/P2/P3 på tværs af sponsorer og rækkefølge", () => {
    const settings = withPrizePools({}, [...pools].reverse());
    expect(settings.podium_prizes).toEqual(["Rat", "Gavekort", "Pedaler"]);
    expect(prizeCount(settings)).toBe(4);
  });
  it("flytter en podiepræmie uden at ændre dens placering eller andre præmier", () => {
    const moved = movePrize(pools, "a", "b", "podium", 1);
    expect(moved[0]?.podium).toEqual([{text:"Rat",position:1}]);
    expect(moved[1]?.podium).toEqual([{text:"Gavekort",position:2},{text:"Pedaler",position:3}]);
    expect(pools[0]?.podium).toHaveLength(2);
  });
  it("flytter en lodtrækningspræmie til den valgte pulje", () => {
    const moved = movePrize(pools, "a", "b", "raffle", 0);
    expect(moved[0]?.raffle).toEqual([]);
    expect(moved[1]?.raffle).toEqual(["Handsker"]);
  });
  it("viser ikke gamle præmier igen når alle puljer er slettet", () => {
    expect(prizeCount({ prize_pools: [], podium_prizes: ["Gammel"] })).toBe(0);
  });
  it("samler samme sponsors præmier under én overskrift uden at nulstille placeringer", () => {
    const groups = groupedPrizePools({ prize_pools: [...pools, { id: "c", sponsor_id: "s1", sponsor_name: "Sponsor A", podium: [{text:"Sæde",position:4}], raffle:["T-shirt"] }] }, [{id:"s1",name:"Sponsor A"}]);
    expect(groups).toHaveLength(2);
    expect(groups[0]).toEqual({ id:"s1", name:"Sponsor A", podium:[{text:"Rat",position:1},{text:"Pedaler",position:3},{text:"Sæde",position:4}], raffle:["Handsker","T-shirt"] });
  });
  it("bevarer præmiepuljen når sponsoren ikke længere findes i listen", () => {
    expect(groupedPrizePools({prize_pools:pools}, [])[0]?.name).toBe("Sponsor A");
    expect(groupedPrizePools({prize_pools:pools}, [])[0]?.podium).toEqual(pools[0]?.podium);
  });
});

it("bevarer placeringer, når en præmie fjernes fra en sponsorpulje", () => {
  const settings = withPrizePools({}, pools.map((p) => p.id === "a" ? { ...p, podium: p.podium.filter((prize) => prize.position !== 1) } : p));
  expect(settings.podium_prizes).toEqual(["", "Gavekort", "Pedaler"]);
  expect(prizePools(settings).flatMap((p) => p.podium).map((p) => p.position).sort()).toEqual([2,3]);
});
