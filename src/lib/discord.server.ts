// Server-only Discord helpers. Never import from client code.

const DISCORD_API = "https://discord.com/api/v10";
let cachedBotUserId: string | null = null;

function getEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Mangler env-variabel: ${name}`);
  return v;
}

function b64urlEncode(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function b64urlDecode(s: string): Uint8Array {
  const pad = s.length % 4 === 0 ? "" : "=".repeat(4 - (s.length % 4));
  const b = atob(s.replace(/-/g, "+").replace(/_/g, "/") + pad);
  const out = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
  return out;
}

async function hmac(secret: string, msg: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(msg));
  return new Uint8Array(sig);
}

function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a[i] ^ b[i];
  return r === 0;
}

// State payloads:
//   link:<userId>:<nonce>:<exp>     — known user linking Discord
//   login::<nonce>:<exp>            — anonymous login/signup via Discord
export type DiscordStateMode = "link" | "login";

export async function signDiscordState(mode: DiscordStateMode, userId: string | null): Promise<string> {
  const nonce = b64urlEncode(crypto.getRandomValues(new Uint8Array(12)));
  const exp = Date.now() + 10 * 60 * 1000;
  const payload = `${mode}:${userId ?? ""}:${nonce}:${exp}`;
  const sig = await hmac(getEnv("DISCORD_CLIENT_SECRET"), payload);
  return b64urlEncode(new TextEncoder().encode(payload)) + "." + b64urlEncode(sig);
}

export async function verifyDiscordState(token: string): Promise<{ mode: DiscordStateMode; userId: string | null } | null> {
  const [p, s] = token.split(".");
  if (!p || !s) return null;
  let payload: string;
  try {
    payload = new TextDecoder().decode(b64urlDecode(p));
  } catch {
    return null;
  }
  const expected = await hmac(getEnv("DISCORD_CLIENT_SECRET"), payload);
  if (!timingSafeEqual(expected, b64urlDecode(s))) return null;
  const parts = payload.split(":");
  if (parts.length < 4) return null;
  const [mode, userId, , expStr] = parts;
  const exp = Number(expStr);
  if ((mode !== "link" && mode !== "login") || !Number.isFinite(exp) || exp < Date.now()) return null;
  return { mode: mode as DiscordStateMode, userId: userId || null };
}

// Produktion peger altid på hoveddomænet (også ved www.), mens preview- og
// lokal-hosts bruger deres egen origin, så Discord-login kan testes der.
// Kræver at previewets callback-URL er registreret i Discord-appen.
export function resolveDiscordOrigin(requestUrl: string): string {
  try {
    const u = new URL(requestUrl);
    const h = u.hostname;
    if (
      h === "localhost" ||
      h.endsWith(".lovable.app") ||
      h.endsWith(".lovableproject.com") ||
      h.endsWith(".lovableproject-dev.com")
    ) {
      return u.origin;
    }
  } catch {}
  return "https://lmudanmark.dk";
}

export function getDiscordRedirectUri(origin: string): string {
  return `${origin}/api/public/discord/callback`;
}

export function buildDiscordAuthUrl(state: string, origin: string): string {
  const params = new URLSearchParams({
    client_id: getEnv("DISCORD_CLIENT_ID"),
    redirect_uri: getDiscordRedirectUri(origin),
    response_type: "code",
    scope: "identify email",
    state,
    prompt: "consent",
  });
  return `https://discord.com/oauth2/authorize?${params.toString()}`;
}

export function buildDiscordAvatarUrl(discordUserId: string, avatarHash: string | null | undefined): string | null {
  if (!avatarHash) return null;
  const ext = avatarHash.startsWith("a_") ? "gif" : "png";
  return `https://cdn.discordapp.com/avatars/${discordUserId}/${avatarHash}.${ext}?size=128`;
}

export async function fetchDiscordGuildMember(discordUserId: string): Promise<{
  nick: string | null;
  user: { id: string; username: string; global_name?: string | null; avatar?: string | null } | null;
} | null> {
  const guildId = getEnv("DISCORD_GUILD_ID");
  const res = await fetch(
    `${DISCORD_API}/guilds/${guildId}/members/${discordUserId}`,
    { headers: { Authorization: `Bot ${getEnv("DISCORD_BOT_TOKEN")}` } },
  );
  if (!res.ok) return null;
  const data = (await res.json()) as {
    nick?: string | null;
    user?: { id: string; username: string; global_name?: string | null; avatar?: string | null };
  };
  return {
    nick: data.nick ?? null,
    user: data.user ?? null,
  };
}

export async function fetchDiscordUserAvatar(discordUserId: string): Promise<string | null> {
  const res = await fetch(`${DISCORD_API}/users/${discordUserId}`, {
    headers: { Authorization: `Bot ${getEnv("DISCORD_BOT_TOKEN")}` },
  });
  if (!res.ok) return null;
  const u = (await res.json()) as { id: string; avatar?: string | null };
  return buildDiscordAvatarUrl(u.id, u.avatar ?? null);
}

export async function exchangeDiscordCode(code: string, origin: string): Promise<{
  discord_user_id: string;
  discord_username: string;
  discord_server_nickname: string | null;
  discord_email: string | null;
  discord_email_verified: boolean;
  discord_avatar_url: string | null;
}> {
  const tokenRes = await fetch(`${DISCORD_API}/oauth2/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: getEnv("DISCORD_CLIENT_ID"),
      client_secret: getEnv("DISCORD_CLIENT_SECRET"),
      grant_type: "authorization_code",
      code,
      redirect_uri: getDiscordRedirectUri(origin),
    }),
  });
  if (!tokenRes.ok) {
    const t = await tokenRes.text();
    throw new Error(`Discord token-udveksling fejlede: ${tokenRes.status} ${t}`);
  }
  const tokenData = (await tokenRes.json()) as { access_token: string };

  const meRes = await fetch(`${DISCORD_API}/users/@me`, {
    headers: { Authorization: `Bearer ${tokenData.access_token}` },
  });
  if (!meRes.ok) {
    const t = await meRes.text();
    throw new Error(`Kunne ikke hente Discord-bruger: ${meRes.status} ${t}`);
  }
  const me = (await meRes.json()) as {
    id: string;
    username: string;
    global_name?: string | null;
    email?: string | null;
    verified?: boolean;
    avatar?: string | null;
  };

  // Also fetch guild member to get the server nickname (per-server profile name)
  const member = await fetchDiscordGuildMember(me.id);
  const serverNickname = member?.nick ?? null;

  return {
    discord_user_id: me.id,
    discord_username: me.global_name || me.username,
    discord_server_nickname: serverNickname,
    discord_email: me.email ?? null,
    discord_email_verified: !!me.verified,
    discord_avatar_url: buildDiscordAvatarUrl(me.id, me.avatar ?? null),
  };
}

export async function addGuildRole(discordUserId: string, roleId: string): Promise<{ ok: boolean; status: number; message?: string }> {
  const guildId = getEnv("DISCORD_GUILD_ID");
  const res = await fetch(
    `${DISCORD_API}/guilds/${guildId}/members/${discordUserId}/roles/${roleId}`,
    {
      method: "PUT",
      headers: {
        Authorization: `Bot ${getEnv("DISCORD_BOT_TOKEN")}`,
        "Content-Length": "0",
      },
    },
  );
  if (res.status === 204) return { ok: true, status: 204 };
  const text = await res.text().catch(() => "");
  return { ok: false, status: res.status, message: text };
}

export async function setGuildMemberNickname(
  discordUserId: string,
  nickname: string,
): Promise<{ ok: boolean; status: number; message?: string }> {
  const guildId = getEnv("DISCORD_GUILD_ID");
  const res = await fetch(
    `${DISCORD_API}/guilds/${guildId}/members/${discordUserId}`,
    {
      method: "PATCH",
      headers: {
        Authorization: `Bot ${getEnv("DISCORD_BOT_TOKEN")}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ nick: nickname.slice(0, 32) }),
    },
  );
  if (res.status === 200 || res.status === 204) return { ok: true, status: res.status };
  const text = await res.text().catch(() => "");
  return { ok: false, status: res.status, message: text };
}

export async function removeGuildRole(discordUserId: string, roleId: string): Promise<{ ok: boolean; status: number; message?: string }> {
  const guildId = getEnv("DISCORD_GUILD_ID");
  const url = `${DISCORD_API}/guilds/${guildId}/members/${discordUserId}/roles/${roleId}`;
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await fetch(url, {
      method: "DELETE",
      headers: { Authorization: `Bot ${getEnv("DISCORD_BOT_TOKEN")}` },
    });
    if (res.status === 204 || res.status === 404) return { ok: true, status: res.status };
    if (res.status === 429) {
      let retryMs = 1000;
      try {
        const j = (await res.clone().json()) as { retry_after?: number };
        if (typeof j.retry_after === "number") retryMs = Math.ceil(j.retry_after * 1000) + 250;
      } catch {
        const h = res.headers.get("retry-after");
        if (h) retryMs = Math.ceil(parseFloat(h) * 1000) + 250;
      }
      await new Promise((r) => setTimeout(r, Math.min(retryMs, 10_000)));
      continue;
    }
    const text = await res.text().catch(() => "");
    return { ok: false, status: res.status, message: text };
  }
  return { ok: false, status: 429, message: "Rate limited efter flere forsøg" };
}

export async function isUserInGuild(discordUserId: string): Promise<{ inGuild: boolean; status: number; message?: string }> {
  const guildId = getEnv("DISCORD_GUILD_ID");
  const res = await fetch(
    `${DISCORD_API}/guilds/${guildId}/members/${discordUserId}`,
    { headers: { Authorization: `Bot ${getEnv("DISCORD_BOT_TOKEN")}` } },
  );
  if (res.status === 200) return { inGuild: true, status: 200 };
  if (res.status === 404) return { inGuild: false, status: 404 };
  const text = await res.text().catch(() => "");
  return { inGuild: false, status: res.status, message: text };
}

export type DiscordComponent = Record<string, unknown>;

export async function sendDiscordDM(
  discordUserId: string,
  content: string,
  components?: DiscordComponent[],
): Promise<{ ok: boolean; status: number; message?: string; channelId?: string; messageId?: string }> {
  const botToken = getEnv("DISCORD_BOT_TOKEN");
  const dmRes = await fetch(`${DISCORD_API}/users/@me/channels`, {
    method: "POST",
    headers: { Authorization: `Bot ${botToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ recipient_id: discordUserId }),
  });
  if (!dmRes.ok) {
    const text = await dmRes.text().catch(() => "");
    return { ok: false, status: dmRes.status, message: `DM-kanal kunne ikke åbnes: ${text}` };
  }
  const dm = (await dmRes.json()) as { id: string };

  const body: Record<string, unknown> = {
    content: content.slice(0, 1900),
    allowed_mentions: { parse: [] },
  };
  if (components && components.length > 0) body.components = components;

  const msgRes = await fetch(`${DISCORD_API}/channels/${dm.id}/messages`, {
    method: "POST",
    headers: { Authorization: `Bot ${botToken}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (msgRes.status === 200 || msgRes.status === 201) {
    let messageId: string | undefined;
    try {
      const json = (await msgRes.json()) as { id?: string };
      messageId = json?.id;
    } catch (_) {}
    return { ok: true, status: msgRes.status, channelId: dm.id, messageId };
  }
  const text = await msgRes.text().catch(() => "");
  return { ok: false, status: msgRes.status, message: text };
}

export async function editDiscordMessage(
  channelId: string,
  messageId: string,
  content: string,
  components?: DiscordComponent[],
): Promise<{ ok: boolean; status: number; message?: string }> {
  const botToken = getEnv("DISCORD_BOT_TOKEN");
  const body: Record<string, unknown> = {
    content: content.slice(0, 1900),
    allowed_mentions: { parse: [] },
    components: components ?? [],
  };
  const res = await fetch(`${DISCORD_API}/channels/${channelId}/messages/${messageId}`, {
    method: "PATCH",
    headers: { Authorization: `Bot ${botToken}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (res.status === 200) return { ok: true, status: 200 };
  const text = await res.text().catch(() => "");
  return { ok: false, status: res.status, message: text };
}

// Verify Discord interaction signature (ed25519). Returns true if valid.
export async function verifyDiscordInteractionSignature(
  signatureHex: string,
  timestamp: string,
  rawBody: string,
): Promise<boolean> {
  const publicKeyHex = process.env.DISCORD_PUBLIC_KEY;
  if (!publicKeyHex || !signatureHex || !timestamp) return false;
  try {
    const hexToBytes = (h: string) => {
      const out = new Uint8Array(h.length / 2);
      for (let i = 0; i < out.length; i++) out[i] = parseInt(h.substr(i * 2, 2), 16);
      return out;
    };
    const key = await crypto.subtle.importKey(
      "raw",
      hexToBytes(publicKeyHex),
      { name: "Ed25519" } as unknown as AlgorithmIdentifier,
      false,
      ["verify"],
    );
    const data = new TextEncoder().encode(timestamp + rawBody);
    return await crypto.subtle.verify(
      { name: "Ed25519" } as unknown as AlgorithmIdentifier,
      key,
      hexToBytes(signatureHex),
      data,
    );
  } catch {
    return false;
  }
}

/** Find role/user IDs and @everyone/@here written directly in the message text,
 *  so Discord actually pings them instead of rendering a silent mention. */
export function deriveMentionsFromContent(content: string): {
  parse: string[];
  roles: string[];
  users: string[];
} {
  const roles = Array.from(content.matchAll(/<@&(\d+)>/g), (m) => m[1]!);
  const users = Array.from(content.matchAll(/<@!?(\d+)>/g), (m) => m[1]!);
  const parse: string[] = [];
  if (/@(?:everyone|here)\b/.test(content)) parse.push("everyone");
  return { parse, roles: Array.from(new Set(roles)), users: Array.from(new Set(users)) };
}

function buildDiscordTopLevelContent(content: string, roleIds: string[]): string {
  const existingRoles = new Set(deriveMentionsFromContent(content).roles);
  const missingRoleTags = roleIds
    .filter((roleId) => !existingRoles.has(roleId))
    .map((roleId) => `<@&${roleId}>`);
  return missingRoleTags.length > 0
    ? `${missingRoleTags.join(" ")}\n\n${content}`
    : content;
}

type DiscordCreatedMessage = {
  id?: string;
  content?: string;
  flags?: number;
  mention_roles?: string[];
  edited_timestamp?: string | null;
  webhook_id?: string;
  application_id?: string;
  author?: {
    id?: string;
    username?: string;
    bot?: boolean;
  };
};

async function validateDiscordCreatedMessage(
  response: DiscordCreatedMessage,
  requestedRoleIds: string[],
  expectedBotUserId: string,
): Promise<string | null> {
  const acknowledgedRoles = new Set(response.mention_roles ?? []);
  const missingRoles = requestedRoleIds.filter((roleId) => !acknowledgedRoles.has(roleId));
  if (missingRoles.length > 0) {
    return `Discord modtog beskeden, men mention_roles mangler rolle-ID: ${missingRoles.join(", ")}.`;
  }
  if (response.flags !== 0) {
    return `Discord returnerede uventede message flags (${String(response.flags)}); forventede 0.`;
  }
  if (response.webhook_id) {
    return `Discord-beskeden blev sendt som webhook (${response.webhook_id}) og ikke direkte af LMU Danmark-botten.`;
  }
  if (response.author?.id !== expectedBotUserId || response.author.bot !== true) {
    return `Discord-beskedens afsender matcher ikke LMU Danmark-botten (forventet ${expectedBotUserId}, modtog ${response.author?.id ?? "ukendt"}).`;
  }
  if (response.edited_timestamp) {
    return `Discord returnerede beskeden som redigeret (${response.edited_timestamp}); rolle-pinget skal være med ved oprettelsen.`;
  }
  return null;
}

function logDiscordMessageExchange(
  channelId: string,
  requestBody: string,
  status: number,
  response: unknown,
): void {
  console.info("[Discord message POST request]", JSON.stringify({ channelId, bodyLength: requestBody.length }));
  const id = (response as { id?: unknown } | null)?.id;
  console.info("[Discord message POST response]", JSON.stringify({ status, messageId: typeof id === "string" ? id : null }));
}

async function ensureDiscordRolesMentionable(roleIds: string[], botToken: string): Promise<void> {
  if (roleIds.length === 0) return;

  const guildId = getEnv("DISCORD_GUILD_ID");
  const rolesRes = await fetch(`${DISCORD_API}/guilds/${guildId}/roles`, {
    headers: { Authorization: `Bot ${botToken}` },
  });
  if (!rolesRes.ok) {
    const text = await rolesRes.text().catch(() => "");
    console.warn(`[Discord] Kunne ikke kontrollere Discord-roller (${rolesRes.status}): ${text}`);
    return;
  }

  const guildRoles = (await rolesRes.json()) as Array<{
    id: string;
    name: string;
    mentionable: boolean;
  }>;
  const roleMap = new Map(guildRoles.map((role) => [role.id, role]));

  for (const roleId of roleIds) {
    const role = roleMap.get(roleId);
    if (!role || role.mentionable) continue;

    const updateRes = await fetch(`${DISCORD_API}/guilds/${guildId}/roles/${roleId}`, {
      method: "PATCH",
      headers: {
        Authorization: `Bot ${botToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ mentionable: true }),
    });
    if (!updateRes.ok) {
      const text = await updateRes.text().catch(() => "");
      // Beskeden må aldrig droppes, fordi rollen ikke kan gøres nævnbar.
      console.warn(
        `[Discord] Kunne ikke gøre rollen “${role.name}” nævnbar (${updateRes.status}: ${text}). Sender beskeden alligevel.`,
      );
    }
  }
}

export async function sendDiscordChannelMessage(
  channelId: string,
  content: string,
  roleMentions?: string[],
): Promise<{ ok: boolean; status: number; message?: string; messageId?: string }> {
  const botToken = getEnv("DISCORD_BOT_TOKEN");
  const derived = deriveMentionsFromContent(content);
  const roles = Array.from(new Set([...(roleMentions ?? []), ...derived.roles]));
  await ensureDiscordRolesMentionable(roles, botToken);
  const topLevelContent = buildDiscordTopLevelContent(content, roles);
  const allowedMentions = {
    parse: derived.parse,
    roles,
    users: derived.users,
  };
  const requestBody = JSON.stringify({
    content: topLevelContent.slice(0, 1900),
    allowed_mentions: allowedMentions,
    flags: 0,
  });

  const msgRes = await fetch(`${DISCORD_API}/channels/${channelId}/messages`, {
    method: "POST",
    headers: {
      Authorization: `Bot ${botToken}`,
      "Content-Type": "application/json",
    },
    body: requestBody,
  });
  const responseText = await msgRes.text().catch(() => "");
  let responseObject: DiscordCreatedMessage | { raw: string };
  try {
    responseObject = JSON.parse(responseText) as DiscordCreatedMessage;
  } catch {
    responseObject = { raw: responseText };
  }
  logDiscordMessageExchange(channelId, requestBody, msgRes.status, responseObject);
  if (msgRes.status === 200 || msgRes.status === 201) {
    const json = responseObject as DiscordCreatedMessage;
    const validationError = await validateDiscordCreatedMessage(json, roles, await getBotUserId());
    if (validationError) return { ok: false, status: 502, message: validationError, messageId: json.id };
    return { ok: true, status: msgRes.status, messageId: json.id };
  }
  return { ok: false, status: msgRes.status, message: responseText };
}

export async function sendDiscordChannelRichMessage(
  channelId: string,
  opts: {
    content?: string;
    embeds?: Array<Record<string, unknown>>;
    userMentions?: string[];
    roleMentions?: string[];
  },
): Promise<{ ok: boolean; status: number; message?: string; messageId?: string }> {
  const botToken = getEnv("DISCORD_BOT_TOKEN");
  const originalContent = opts.content ?? "";
  const derived = deriveMentionsFromContent(originalContent);
  const roles = Array.from(new Set([...(opts.roleMentions ?? []), ...derived.roles]));
  await ensureDiscordRolesMentionable(roles, botToken);
  const topLevelContent = buildDiscordTopLevelContent(originalContent, roles);
  const body: Record<string, unknown> = {
    allowed_mentions: {
      parse: derived.parse,
      users: Array.from(new Set([...(opts.userMentions ?? []), ...derived.users])),
      roles,
    },
    flags: 0,
  };

  if (topLevelContent) body.content = topLevelContent.slice(0, 1900);
  if (opts.embeds) body.embeds = opts.embeds;
  const requestBody = JSON.stringify(body);
  const msgRes = await fetch(`${DISCORD_API}/channels/${channelId}/messages`, {
    method: "POST",
    headers: { Authorization: `Bot ${botToken}`, "Content-Type": "application/json" },
    body: requestBody,
  });
  const responseText = await msgRes.text().catch(() => "");
  let responseObject: DiscordCreatedMessage | { raw: string };
  try {
    responseObject = JSON.parse(responseText) as DiscordCreatedMessage;
  } catch {
    responseObject = { raw: responseText };
  }
  logDiscordMessageExchange(channelId, requestBody, msgRes.status, responseObject);
  if (msgRes.status === 200 || msgRes.status === 201) {
    const json = responseObject as DiscordCreatedMessage;
    const validationError = await validateDiscordCreatedMessage(json, roles, await getBotUserId());
    if (validationError) return { ok: false, status: 502, message: validationError, messageId: json.id };
    return { ok: true, status: msgRes.status, messageId: json.id };
  }
  return { ok: false, status: msgRes.status, message: responseText };
}

export async function deleteDiscordChannelMessage(
  channelId: string,
  messageId: string,
): Promise<{ ok: boolean; status: number; message?: string }> {
  const botToken = getEnv("DISCORD_BOT_TOKEN");
  const res = await fetch(`${DISCORD_API}/channels/${channelId}/messages/${messageId}`, {
    method: "DELETE",
    headers: { Authorization: `Bot ${botToken}` },
  });
  if (res.status === 204 || res.status === 200) return { ok: true, status: res.status };
  const text = await res.text().catch(() => "");
  return { ok: false, status: res.status, message: text };
}

// List all guild members that have a given role. Paginates via `after`.
// NOTE: Listing all guild members requires the GUILD_MEMBERS privileged intent on the bot.
export async function listGuildMemberIdsWithRole(roleId: string): Promise<string[]> {
  const members = await listGuildMembersWithRole(roleId);
  return members.map((m) => m.id);
}

// Same as above but also returns each member's server nickname and join time.
export async function listGuildMembersWithRole(
  roleId: string,
): Promise<Array<{ id: string; nick: string | null; joined_at: string | null }>> {
  const guildId = getEnv("DISCORD_GUILD_ID");
  const botToken = getEnv("DISCORD_BOT_TOKEN");
  const out: Array<{ id: string; nick: string | null; joined_at: string | null }> = [];
  let after = "0";
  for (let page = 0; page < 50; page++) {
    const url = `${DISCORD_API}/guilds/${guildId}/members?limit=1000&after=${after}`;
    const res = await fetch(url, { headers: { Authorization: `Bot ${botToken}` } });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`Discord guild member list fejlede: ${res.status} ${text}`);
    }
    const members = (await res.json()) as Array<{
      user?: { id?: string };
      roles?: string[];
      nick?: string | null;
      joined_at?: string | null;
    }>;
    if (!Array.isArray(members) || members.length === 0) break;
    for (const m of members) {
      const uid = m.user?.id;
      if (!uid) continue;
      if (Array.isArray(m.roles) && m.roles.includes(roleId)) {
        out.push({ id: uid, nick: m.nick ?? null, joined_at: m.joined_at ?? null });
      }
    }
    if (members.length < 1000) break;
    const lastId = members[members.length - 1]?.user?.id;
    if (!lastId) break;
    after = lastId;
  }
  return out;
}

// =========================================================================
// Team resources: roles + category + channels (used by team Discord sync)
// =========================================================================

const DISCORD_PERM_VIEW_CHANNEL = 1n << 10n;
const DISCORD_PERM_CONNECT = 1n << 20n;
const DISCORD_PERM_SPEAK = 1n << 21n;
const DISCORD_PERM_SEND_MESSAGES = 1n << 11n;
const DISCORD_PERM_READ_HISTORY = 1n << 16n;
const TEAM_TEXT_PERMS =
  DISCORD_PERM_VIEW_CHANNEL |
  DISCORD_PERM_SEND_MESSAGES |
  DISCORD_PERM_READ_HISTORY;
// Keep voice overwrites to visibility only. The bot's server role does not need
// Connect/Speak to create or maintain voice channels, and Discord rejects
// overwrites that grant permissions the bot itself doesn't have. Members inherit
// Connect/Speak from the server defaults once the team role can view the channel.
const TEAM_VOICE_PERMS = DISCORD_PERM_VIEW_CHANNEL;

function botHeaders(): HeadersInit {
  return {
    Authorization: `Bot ${getEnv("DISCORD_BOT_TOKEN")}`,
    "Content-Type": "application/json",
  };
}

async function discordFetch(input: string, init: RequestInit, attempts = 4): Promise<Response> {
  for (let attempt = 0; attempt < attempts; attempt++) {
    const res = await fetch(input, init);
    if (res.status !== 429 || attempt === attempts - 1) return res;

    let retryMs = 1_250;
    try {
      const body = (await res.clone().json()) as { retry_after?: number };
      if (typeof body.retry_after === "number") retryMs = Math.ceil(body.retry_after * 1000) + 250;
    } catch {
      const header = res.headers.get("retry-after");
      if (header) retryMs = Math.ceil(Number.parseFloat(header) * 1000) + 250;
    }
    await new Promise((resolve) => setTimeout(resolve, Math.min(retryMs, 15_000)));
  }
  return fetch(input, init);
}

export async function getBotUserId(): Promise<string> {
  if (cachedBotUserId) return cachedBotUserId;
  const fallback = process.env.DISCORD_CLIENT_ID;
  try {
    const res = await discordFetch(`${DISCORD_API}/users/@me`, {
      headers: { Authorization: `Bot ${getEnv("DISCORD_BOT_TOKEN")}` },
    });
    if (res.ok) {
      const user = (await res.json()) as { id?: string };
      if (user.id) {
        cachedBotUserId = user.id;
        return user.id;
      }
    }
  } catch {
    // Fall through to the application id. For Discord bots this is normally the bot user id too.
  }
  if (!fallback) throw new Error("Mangler env-variabel: DISCORD_CLIENT_ID");
  cachedBotUserId = fallback;
  return fallback;
}

function sanitizeChannelName(name: string): string {
  return (
    name
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^a-z0-9-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 90) || "team"
  );
}

export async function createGuildRole(
  name: string,
): Promise<{ ok: boolean; status: number; id?: string; message?: string }> {
  const guildId = getEnv("DISCORD_GUILD_ID");
  const res = await discordFetch(`${DISCORD_API}/guilds/${guildId}/roles`, {
    method: "POST",
    headers: botHeaders(),
    body: JSON.stringify({ name: name.slice(0, 100), mentionable: true, hoist: false }),
  });
  if (res.status === 200 || res.status === 201) {
    const j = (await res.json()) as { id: string };
    return { ok: true, status: res.status, id: j.id };
  }
  const text = await res.text().catch(() => "");
  return { ok: false, status: res.status, message: text };
}

export async function editGuildRole(
  roleId: string,
  patch: { name?: string },
): Promise<{ ok: boolean; status: number; message?: string }> {
  const guildId = getEnv("DISCORD_GUILD_ID");
  const body: Record<string, unknown> = {};
  if (patch.name != null) body.name = patch.name.slice(0, 100);
  const res = await discordFetch(`${DISCORD_API}/guilds/${guildId}/roles/${roleId}`, {
    method: "PATCH",
    headers: botHeaders(),
    body: JSON.stringify(body),
  });
  if (res.status === 200) return { ok: true, status: 200 };
  const text = await res.text().catch(() => "");
  return { ok: false, status: res.status, message: text };
}

export async function deleteGuildRole(
  roleId: string,
): Promise<{ ok: boolean; status: number; message?: string }> {
  const guildId = getEnv("DISCORD_GUILD_ID");
  const res = await discordFetch(`${DISCORD_API}/guilds/${guildId}/roles/${roleId}`, {
    method: "DELETE",
    headers: { Authorization: `Bot ${getEnv("DISCORD_BOT_TOKEN")}` },
  });
  if (res.status === 204 || res.status === 404) return { ok: true, status: res.status };
  const text = await res.text().catch(() => "");
  return { ok: false, status: res.status, message: text };
}

// Channel types: 0=text, 2=voice, 4=category
export async function createGuildChannel(opts: {
  name: string;
  type: 0 | 2 | 4;
  parent_id?: string | null;
  permission_overwrites?: Array<{ id: string; type: 0 | 1; allow?: string; deny?: string }>;
}): Promise<{ ok: boolean; status: number; id?: string; message?: string }> {
  const guildId = getEnv("DISCORD_GUILD_ID");
  const body: Record<string, unknown> = {
    name: opts.type === 4 || opts.type === 2 ? opts.name.slice(0, 90) : sanitizeChannelName(opts.name),
    type: opts.type,
  };
  if (opts.parent_id) body.parent_id = opts.parent_id;
  if (opts.permission_overwrites) body.permission_overwrites = opts.permission_overwrites;
  const res = await discordFetch(`${DISCORD_API}/guilds/${guildId}/channels`, {
    method: "POST",
    headers: botHeaders(),
    body: JSON.stringify(body),
  });
  if (res.status === 200 || res.status === 201) {
    const j = (await res.json()) as { id: string };
    return { ok: true, status: res.status, id: j.id };
  }
  const text = await res.text().catch(() => "");
  return { ok: false, status: res.status, message: text };
}

export async function editGuildChannel(
  channelId: string,
  patch: {
    name?: string;
    parent_id?: string | null;
    permission_overwrites?: Array<{ id: string; type: 0 | 1; allow?: string; deny?: string }>;
  },
): Promise<{ ok: boolean; status: number; message?: string }> {
  const body: Record<string, unknown> = {};
  if (patch.name != null) body.name = patch.name;
  if (patch.parent_id !== undefined) body.parent_id = patch.parent_id;
  if (patch.permission_overwrites) body.permission_overwrites = patch.permission_overwrites;
  const res = await discordFetch(`${DISCORD_API}/channels/${channelId}`, {
    method: "PATCH",
    headers: botHeaders(),
    body: JSON.stringify(body),
  });
  if (res.status === 200) return { ok: true, status: 200 };
  const text = await res.text().catch(() => "");
  return { ok: false, status: res.status, message: text };
}

export async function deleteGuildChannel(
  channelId: string,
): Promise<{ ok: boolean; status: number; message?: string }> {
  const res = await discordFetch(`${DISCORD_API}/channels/${channelId}`, {
    method: "DELETE",
    headers: { Authorization: `Bot ${getEnv("DISCORD_BOT_TOKEN")}` },
  });
  if (res.status === 200 || res.status === 204 || res.status === 404) {
    return { ok: true, status: res.status };
  }
  const text = await res.text().catch(() => "");
  return { ok: false, status: res.status, message: text };
}

export function teamTextChannelOverwrites(
  everyoneRoleId: string,
  teamRoleId: string,
  botUserId?: string | null,
): Array<{ id: string; type: 0 | 1; allow?: string; deny?: string }> {
  const overwrites: Array<{ id: string; type: 0 | 1; allow?: string; deny?: string }> = [
    { id: everyoneRoleId, type: 0, deny: DISCORD_PERM_VIEW_CHANNEL.toString() },
    { id: teamRoleId, type: 0, allow: TEAM_TEXT_PERMS.toString() },
  ];
  if (botUserId) overwrites.push({ id: botUserId, type: 1, allow: TEAM_TEXT_PERMS.toString() });
  return overwrites;
}

export function teamVoiceChannelOverwrites(
  everyoneRoleId: string,
  teamRoleId: string,
  botUserId?: string | null,
): Array<{ id: string; type: 0 | 1; allow?: string; deny?: string }> {
  const overwrites: Array<{ id: string; type: 0 | 1; allow?: string; deny?: string }> = [
    { id: everyoneRoleId, type: 0, deny: DISCORD_PERM_VIEW_CHANNEL.toString() },
    { id: teamRoleId, type: 0, allow: TEAM_VOICE_PERMS.toString() },
  ];
  if (botUserId) overwrites.push({ id: botUserId, type: 1, allow: TEAM_VOICE_PERMS.toString() });
  return overwrites;
}

// @everyone role id is identical to the guild id
export function getEveryoneRoleId(): string {
  return getEnv("DISCORD_GUILD_ID");
}





