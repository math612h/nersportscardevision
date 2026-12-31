import { describe, expect, it } from "vitest";
import { shareStandingsScope } from "@/lib/share-standings-scope";
import { aggregateStandings } from "@/lib/league-standings";

const division = (id: string, points: number, published = true) => ({
  id, name: id, settings: { completed: true, results_published: published, results: [{
    user_id: "driver", driver_name: "Kører", car_number: 1, car_class: "LMGT3",
    driver_category: "Am", class_position: 1, points, penalty_points: 2,
  }] },
});

describe("resultatbilledets afdelingsvalg", () => {
  const divisions = [division("Spa", 25), division("Le Mans", 18), division("Kladde", 40, false)];

  it("viser kun den valgte afdeling uden drop-runder, med dens kategori og strafpoint", () => {
    const scope = shareStandingsScope(divisions, true, "Spa", 2);
    const rows = aggregateStandings(scope.completed, [], scope.drop);
    expect(scope.completed.map(d => d.id)).toEqual(["Spa"]);
    expect(scope.subtitle).toBe("Spa");
    expect(scope.drop).toBe(0);
    expect(rows[0]?.total).toBe(23);
    expect(rows[0]?.driver_category).toBe("Am");
  });

  it("skifter resultaterne, når en anden afdeling vælges", () => {
    const scope = shareStandingsScope(divisions, true, "Le Mans", 0);
    expect(aggregateStandings(scope.completed, [], scope.drop)[0]?.total).toBe(16);
    expect(scope.subtitle).toBe("Le Mans");
  });

  it("vælger seneste offentliggjorte afdeling som standard og tilbyder aldrig kladder", () => {
    const scope = shareStandingsScope(divisions, true, "", 0);
    expect(scope.available.map(d => d.id)).toEqual(["Spa", "Le Mans"]);
    expect(scope.selected?.id).toBe("Le Mans");
    expect(shareStandingsScope(divisions, true, "Kladde", 0).selected?.id).toBe("Le Mans");
  });

  it("bevarer den samlede stilling og drop-regler i almindelige serier", () => {
    const scope = shareStandingsScope(divisions, false, "Spa", 1);
    expect(scope.completed.map(d => d.id)).toEqual(["Spa", "Le Mans"]);
    expect(scope.drop).toBe(1);
    expect(scope.subtitle).toBe("Efter Le Mans · 2 afd.");
    expect(aggregateStandings(scope.completed, [], scope.drop)[0]?.total).toBe(21);
  });

  it("giver ingen resultater, når ingen afdelinger er offentliggjort", () => {
    const scope = shareStandingsScope([division("Kladde", 40, false)], true, "", 0);
    expect(scope.completed).toEqual([]);
    expect(scope.selected).toBeUndefined();
  });
});