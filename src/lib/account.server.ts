import type { SupabaseClient } from "@supabase/supabase-js";

/** Caller identity comes only from the authenticated server-function context. */
export async function deleteAccountCore(userId: string, client: SupabaseClient) {
  // Auth refuses to delete accounts that still own Storage objects. Remove only
  // verified owned objects via Storage API, never by deleting storage metadata.
  for (;;) {
    const { data, error } = await client.rpc("account_owned_storage_objects", { _user_id: userId });
    if (error) throw new Error("Kunne ikke kontrollere dine uploadede filer. Kontoen er ikke slettet.");
    const files = (data ?? []) as { bucket_id: string; name: string }[];
    if (files.length === 0) break;
    const buckets = new Map<string, string[]>();
    for (const file of files) buckets.set(file.bucket_id, [...(buckets.get(file.bucket_id) ?? []), file.name]);
    for (const [bucket, paths] of buckets) {
      const { error: removeError } = await client.storage.from(bucket).remove(paths);
      if (removeError) throw new Error("Kunne ikke fjerne dine uploadede filer. Prøv kontosletningen igen.");
    }
  }
  const { error } = await client.auth.admin.deleteUser(userId);
  if (error) throw new Error(error.message);
  return { ok: true };
}
