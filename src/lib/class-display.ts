export type ClassDisplayConfig = {
  car_class: string;
  driver_category: string;
  display_name?: string;
};

function fallbackClassName(carClass: string, driverCategory: string | null | undefined): string {
  return [carClass.trim(), driverCategory?.trim()].filter(Boolean).join(" · ");
}

/** Custom class names are presentation-only; car_class/category remain the stable IDs. */
export function classDisplayName(config: ClassDisplayConfig): string {
  const custom = config.display_name?.trim();
  if (custom) return custom;
  return fallbackClassName(config.car_class, config.driver_category);
}

export function classDisplayNameFor(
  configs: ClassDisplayConfig[],
  carClass: string,
  driverCategory: string | null | undefined,
): string {
  const category = driverCategory ?? "";
  const config = configs.find(
    (candidate) => candidate.car_class === carClass && candidate.driver_category === category,
  );
  return config ? classDisplayName(config) : fallbackClassName(carClass, category);
}

export type ClassConfigBounds = ClassDisplayConfig & {
  number_from: number;
  number_to: number;
};

/** Validate league class configs, rejecting duplicate car_class + driver_category pairs. */
export function validateClassConfigs(configs: ClassConfigBounds[]): string | null {
  if (configs.length === 0) return "Tilføj mindst én bilklasse.";
  const seen = new Set<string>();
  for (const c of configs) {
    if (!c.car_class || !c.driver_category) return "Udfyld klasse og kategori.";
    const key = `${c.car_class.trim().toLowerCase()}|${c.driver_category.trim().toLowerCase()}`;
    if (seen.has(key)) {
      return `Klassen ${c.car_class} · ${c.driver_category} er tilføjet mere end én gang. Brug en unik kategori til hver division.`;
    }
    seen.add(key);
    if (
      !Number.isInteger(c.number_from) ||
      !Number.isInteger(c.number_to) ||
      c.number_from < 1 ||
      c.number_to < c.number_from
    )
      return "Ugyldigt nummerinterval.";
  }
  return null;
}
