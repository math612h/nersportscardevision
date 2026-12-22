import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export type PrizeSponsor = { id: string; name: string };
export function usePrizeSponsors() {
  return useQuery({ queryKey: ["prize-sponsors"], queryFn: async () => {
    const { data, error } = await supabase.from("sponsors").select("id,name").order("sort_order").order("id");
    if (error) throw error;
    return (data ?? []) as PrizeSponsor[];
  } });
}

