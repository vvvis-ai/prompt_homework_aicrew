alter table public.participants
  add column refunded_on date,
  add column refunded_by bigint references public.operators(id) on delete restrict;
create index participants_refunded_by_idx on public.participants(refunded_by) where refunded_by is not null;

-- Leave legacy returns without a date/operator intact. New records and audit entries commit together.
create function public.guard_participant_funds() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    if old.paid_amount > 0 or old.paid_at is not null or old.refunded_amount is not null then
      raise exception 'Participant has payment history';
    end if;
    return old;
  end if;
  if old.refunded_amount is not null and
    (new.refunded_amount,new.refunded_on,new.refunded_by,new.paid_amount,new.paid_at)
    is distinct from (old.refunded_amount,old.refunded_on,old.refunded_by,old.paid_amount,old.paid_at) then
    raise exception 'Return already recorded';
  end if;
  if old.refunded_amount is null and new.refunded_amount is not null then
    if new.refunded_by is null or new.refunded_on is null or new.paid_amount <= 0
       or new.refunded_amount > new.paid_amount or new.refunded_on < new.paid_at
       or new.refunded_on > (now() at time zone 'Asia/Seoul')::date then
      raise exception 'Invalid return';
    end if;
    insert into public.audit_logs(challenge_id,operator_id,action,entity_type,entity_id,before_data,after_data)
    values(new.challenge_id,new.refunded_by,'refund_record','participant',new.id::text,
      jsonb_build_object('refunded_amount',old.refunded_amount),
      jsonb_build_object('refunded_amount',new.refunded_amount,'refunded_on',new.refunded_on,'paid_amount',new.paid_amount));
  end if;
  return new;
end $$;
revoke execute on function public.guard_participant_funds() from public, anon, authenticated;
create trigger guard_participant_funds before update or delete on public.participants
for each row execute function public.guard_participant_funds();
