import { describe, expect, it } from "vitest";
import { isProfileComplete, profileConsentFields } from "./profile-completion";
const profile = { display_name: "Kenneth", lmu_name: "Kenneth", accepts_danish: true };
describe("frivilligt mediesamtykke", () => {
  it("giver fuld profiladgang uden eller med tilbagekaldt samtykke", () => {
    expect(isProfileComplete({ ...profile, media_consent: false }, "discord", "driver@example.dk")).toBe(true);
    expect(isProfileComplete({ ...profile, media_consent: true }, "discord", "driver@example.dk")).toBe(true);
    expect(isProfileComplete(profile, "discord", "driver@example.dk")).toBe(true);
  });
  it("gemmer nej og ja uden at påtvinge samtykke", () => {
    expect(profileConsentFields(true, false)).toEqual({ accepts_danish: true, media_consent: false });
    expect(profileConsentFields(true, true)).toEqual({ accepts_danish: true, media_consent: true });
  });
  it("bevarer de øvrige profilkrav", () => {
    expect(isProfileComplete(profile, null, "driver@example.dk")).toBe(false);
    expect(isProfileComplete(profile, "discord", "guest@no-email.lmudanmark.dk")).toBe(false);
    expect(isProfileComplete({ ...profile, accepts_danish: false }, "discord", "driver@example.dk")).toBe(false);
    expect(isProfileComplete({ ...profile, lmu_name: " " }, "discord", "driver@example.dk")).toBe(false);
    expect(() => profileConsentFields(false, false)).toThrow("læse og skrive dansk");
  });
});
