begin;

-- One row per member, updated atomically to count both valid and invalid guesses.
create table if not exists postcard_chat.friend_request_limits (
  user_id text primary key references postcard_chat.members(user_id) on delete cascade,
  window_start timestamptz not null,
  attempts integer not null check (attempts between 1 and 12)
);
revoke all on postcard_chat.friend_request_limits from public, anon, authenticated;

create or replace function public.postcard_chat_request(p_code text) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  actor_id text := postcard_chat.actor();
  requested_at timestamptz := statement_timestamp();
  cleaned text;
  target text;
begin
  insert into postcard_chat.friend_request_limits as limits (user_id, window_start, attempts)
    values (actor_id, requested_at, 1)
    on conflict (user_id) do update set
      window_start = case when limits.window_start <= requested_at - interval '15 minutes'
        then requested_at else limits.window_start end,
      attempts = case when limits.window_start <= requested_at - interval '15 minutes'
        then 1 else limits.attempts + 1 end
    where limits.window_start <= requested_at - interval '15 minutes' or limits.attempts < 12;

  -- Return expected failures as JSON so the transaction commits the attempt.
  if not found then
    return jsonb_build_object('error', 'CHAT_REQUEST_RATE_LIMITED');
  end if;
  if p_code is null or octet_length(p_code) > 64 then
    return jsonb_build_object('error', 'CHAT_CODE_UNKNOWN');
  end if;
  cleaned := upper(regexp_replace(btrim(p_code), '[ -]', '', 'g'));
  select user_id into target from postcard_chat.members where enabled and friend_code = cleaned;
  if target = actor_id then
    return jsonb_build_object('error', 'CHAT_OWN_CODE');
  end if;
  if target is null then
    return jsonb_build_object('error', 'CHAT_CODE_UNKNOWN');
  end if;
  insert into postcard_chat.connection(requester, recipient)
    values (actor_id, target) on conflict(member_low, member_high) do nothing;
  return public.postcard_chat_overview();
end;
$$;

revoke execute on function public.postcard_chat_request(text) from public, anon;
grant execute on function public.postcard_chat_request(text) to authenticated;
notify pgrst, 'reload schema';
commit;
