import type { ServerKey } from './league-servers';
/** Each scheduled server has its own audio, chat and moderation room. */
export const briefingRoomName = (divisionId: string, server: ServerKey) => `briefing-${divisionId}-${server}`;
