CREATE OR REPLACE FUNCTION public.subscription_tier_for_documents(tiers jsonb, documents bigint)
 RETURNS TABLE(abonament numeric, limit_dokumentow integer)
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  select (value->>'abonament')::numeric, (value->>'limit_dokumentow')::integer
  from jsonb_array_elements(tiers)
  order by ((value->>'limit_dokumentow')::integer >= greatest(coalesce(documents, 0) - 5, 0)) desc,
    case when (value->>'limit_dokumentow')::integer >= greatest(coalesce(documents, 0) - 5, 0)
      then (value->>'limit_dokumentow')::integer else -(value->>'limit_dokumentow')::integer end
  limit 1
$function$;
revoke all on function public.subscription_tier_for_documents(jsonb,bigint) from public, anon;
grant execute on function public.subscription_tier_for_documents(jsonb,bigint) to authenticated, service_role;
