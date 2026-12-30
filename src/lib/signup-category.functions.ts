import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export type SuggestedCategory = {
  category: string | null;
  reason: string;
};

/**
 * Foreslår en driver_category (fx Pro/Am) til en kører i en given liga+bilklasse.
 * Brugeren kan ikke selv vælge kategori når klassen er opdelt.
 */
export const suggestSignupCategory = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ leagueId: z.string().uuid(), carClass: z.string().min(1) }).parse(input))
  .handler(async ({ data, context }): Promise<SuggestedCategory> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { suggestCategoryFor } = await import("./signup-category.server");
    return suggestCategoryFor(supabaseAdmin, context.userId, data.leagueId, data.carClass);
  });
