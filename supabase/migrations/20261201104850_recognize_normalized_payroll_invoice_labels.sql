do $migration$
declare definition text;
begin
 select pg_get_functiondef('public.ensure_invoice_for_settlement(uuid,date)'::regprocedure) into definition;
 if position($old$p.nazwa='Usługa kadrowa za miesiąc ' || public.polish_month_label(payroll_period)$old$ in definition)=0 then
   raise exception 'Unexpected payroll generator definition';
 end if;
 definition := replace(definition,
 $old$p.nazwa='Usługa kadrowa za miesiąc ' || public.polish_month_label(payroll_period)$old$,
 $new$p.nazwa like '%za miesiąc ' || public.polish_month_label(payroll_period)$new$);
 execute definition;
end;
$migration$;