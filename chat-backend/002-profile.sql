begin;

alter table postcard_chat.members
  add column if not exists avatar_jpeg text,
  add column if not exists avatar_revision uuid;

create or replace function public.postcard_chat_overview() returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, pg_temp as $$
declare
  actor_id text := postcard_chat.actor();
  account postcard_chat.members;
  pair postcard_chat.connection;
  other postcard_chat.members;
  connection_status text := 'none';
  read_through bigint := 0;
  peer_read_through bigint := 0;
  unread_count bigint := 0;
begin
  select * into account from postcard_chat.members where user_id = actor_id;
  select * into pair from postcard_chat.connection
    where actor_id in (requester, recipient);
  select * into other from postcard_chat.members
    where user_id = case when actor_id = pair.requester then pair.recipient else pair.requester end
      and enabled;

  if other.user_id is not null then
    if pair.accepted_at is not null then
      connection_status := 'connected';
      select coalesce(max(through_id), 0) into read_through
        from postcard_chat.read_progress where user_id = actor_id;
      select coalesce(max(through_id), 0) into peer_read_through
        from postcard_chat.read_progress where user_id = other.user_id;
      select count(*) into unread_count from postcard_chat.messages
        where recipient_id = actor_id and sender_id = other.user_id and id > read_through;
    elsif actor_id = pair.requester then
      connection_status := 'outgoing';
    else
      connection_status := 'incoming';
    end if;
  end if;

  return jsonb_build_object(
    'me', jsonb_build_object('id', account.user_id, 'name', account.display_name, 'friendCode', account.friend_code, 'profileVersion', account.avatar_revision),
    'peer', case when other.user_id is not null
      then jsonb_build_object('id', other.user_id, 'name', other.display_name, 'profileVersion', case when connection_status = 'connected' then other.avatar_revision end) end,
    'connection', connection_status,
    'readThrough', read_through::text,
    'peerReadThrough', peer_read_through::text,
    'unreadCount', unread_count
  );
end;
$$;

create or replace function public.postcard_chat_profile_avatars() returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, pg_temp as $$
declare
  actor_id text := postcard_chat.actor();
  result jsonb;
begin
  select coalesce(jsonb_object_agg(m.user_id, jsonb_build_object(
    'version', m.avatar_revision, 'jpeg', m.avatar_jpeg
  )), '{}'::jsonb)
  into result
  from postcard_chat.members m
  where m.enabled and m.avatar_jpeg is not null
    and (m.user_id = actor_id or exists (
      select 1 from postcard_chat.connection c
      where c.accepted_at is not null and
        ((c.requester = actor_id and c.recipient = m.user_id) or
         (c.recipient = actor_id and c.requester = m.user_id))
    ));
  return result;
end;
$$;

create or replace function public.postcard_chat_update_profile(
  p_name text, p_change_avatar boolean, p_avatar_jpeg text
) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  actor_id text := postcard_chat.actor();
  cleaned text := btrim(p_name);
begin
  if cleaned is null or char_length(cleaned) not between 1 and 40 or cleaned ~ '[[:cntrl:]]' then
    raise exception using errcode = '22023', message = 'CHAT_INVALID_PROFILE_NAME';
  end if;
  if p_change_avatar is null or
     (p_avatar_jpeg is not null and (
       not p_change_avatar or octet_length(p_avatar_jpeg) not between 8 and 49152 or
       length(p_avatar_jpeg) % 4 <> 0 or p_avatar_jpeg !~ '^/9j/[A-Za-z0-9+/]*={0,2}$'
     )) then
    raise exception using errcode = '22023', message = 'CHAT_INVALID_AVATAR';
  end if;
  update postcard_chat.members
  set display_name = cleaned,
      avatar_jpeg = case when p_change_avatar then p_avatar_jpeg else avatar_jpeg end,
      avatar_revision = case when p_change_avatar then
        case when p_avatar_jpeg is not null then gen_random_uuid() end
        else avatar_revision end
  where user_id = actor_id and enabled;
  if not found then
    raise exception using errcode = '42501', message = 'CHAT_ACCESS_DENIED';
  end if;
  return public.postcard_chat_overview();
end;
$$;

revoke execute on function public.postcard_chat_profile_avatars(),
  public.postcard_chat_update_profile(text, boolean, text)
  from public, anon, authenticated;
grant execute on function public.postcard_chat_profile_avatars(),
  public.postcard_chat_update_profile(text, boolean, text)
  to authenticated;

notify pgrst, 'reload schema';
commit;
