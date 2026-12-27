import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/** Delete only the authenticated caller through the Auth Admin API.
 * Database cascades clean up profile/race data; payment snapshots remain intact.
 */
export const deleteMyAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { deleteAccountCore } = await import("./account.server");
    return deleteAccountCore(context.userId, supabaseAdmin);
  });
