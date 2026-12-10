/** Keep the website record until Discord cleanup succeeds, so failures are retryable. */
export async function removeWithDiscordCleanup(actions: {
  cleanup: () => Promise<void>;
  remove: () => Promise<void>;
  restore?: () => Promise<void>;
}) {
  await actions.cleanup();
  try {
    await actions.remove();
  } catch (error) {
    if (actions.restore) await actions.restore();
    throw error;
  }
}

export function canRemoveTeamMember(actor: string, owner: string, target: string, admin: boolean) {
  return target !== owner && (actor === target || actor === owner || admin);
}