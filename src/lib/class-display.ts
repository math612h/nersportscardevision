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
