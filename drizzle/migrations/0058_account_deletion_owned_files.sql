CREATE OR REPLACE FUNCTION public.account_owned_storage_objects(_user_id uuid) RETURNS TABLE(bucket_id text,name text) LANGUAGE sql SECURITY DEFINER SET search_path=public AS $$
 SELECT o.bucket_id,o.name FROM storage.objects o WHERE o.owner=_user_id OR o.owner_id=_user_id::text ORDER BY o.bucket_id,o.name LIMIT 100
$$;
REVOKE ALL ON FUNCTION public.account_owned_storage_objects(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.account_owned_storage_objects(uuid) TO service_role;