/** Media consent is an independent, revocable choice, never an access requirement. */
export function isProfileComplete(profile: { display_name?: string | null; lmu_name?: string | null; accepts_danish?: boolean | null; media_consent?: boolean | null }, discordId: unknown, email: string | null | undefined) {
  const address = (email ?? "").trim();
  return !!discordId && !!profile.display_name?.trim() && !!profile.lmu_name?.trim()
    && !!address && !address.endsWith("@no-email.lmudanmark.dk") && profile.accepts_danish === true;
}

export function profileConsentFields(acceptsDanish: boolean, mediaConsent: boolean) {
  if (!acceptsDanish) throw new Error("Du skal bekræfte at du kan læse og skrive dansk.");
  return { accepts_danish: acceptsDanish, media_consent: mediaConsent };
}
