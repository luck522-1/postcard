begin;

-- The two existing members, friendship and message IDs stay in place.
alter table postcard_chat.members alter column slot drop not null;
alter table postcard_chat.connection drop constraint connection_pkey;
alter table postcard_chat.connection drop column singleton;
alter table postcard_chat.connection
  add column member_low text generated always as (least(requester, recipient)) stored,
  add column member_high text generated always as (greatest(requester, recipient)) stored,
  add primary key (member_low, member_high);
alter table postcard_chat.media_drafts
  add column recipient_id text references postcard_chat.members(user_id);
update postcard_chat.media_drafts d
  set recipient_id = case when c.requester = d.sender_id then c.recipient else c.requester end
  from postcard_chat.connection c
  where d.sender_id in (c.requester, c.recipient);

create table postcard_chat.conversation_reads (
  user_id text not null references postcard_chat.members(user_id),
  peer_id text not null references postcard_chat.members(user_id),
  through_id bigint not null references postcard_chat.messages(id),
  primary key (user_id, peer_id),
  check (user_id <> peer_id)
);
insert into postcard_chat.conversation_reads
  select r.user_id, m.sender_id, r.through_id
  from postcard_chat.read_progress r
  join postcard_chat.messages m on m.id = r.through_id
  where m.recipient_id = r.user_id;
revoke all on postcard_chat.conversation_reads from public, anon, authenticated;

-- Old clients keep using their original conversation. New RPCs set the peer
-- only inside the current transaction, so pooled connections cannot retain it.
create or replace function postcard_chat.selected_peer(actor_id text) returns text
language sql stable set search_path = pg_catalog, pg_temp as $$
  select coalesce(
    nullif(current_setting('postcard_chat.peer', true), ''),
    (select case when c.requester = actor_id then c.recipient else c.requester end
      from postcard_chat.connection c
      where actor_id in (c.requester, c.recipient)
      order by c.accepted_at nulls last, c.member_low, c.member_high
      limit 1)
  );
$$;

create or replace function postcard_chat.peer(actor_id text, lock_for_send boolean default false)
returns text language plpgsql volatile set search_path = pg_catalog, pg_temp as $$
declare
  target text := postcard_chat.selected_peer(actor_id);
  pair postcard_chat.connection;
begin
  if lock_for_send then
    select * into pair from postcard_chat.connection
      where member_low = least(actor_id, target) and member_high = greatest(actor_id, target)
      for update;
  else
    select * into pair from postcard_chat.connection
      where member_low = least(actor_id, target) and member_high = greatest(actor_id, target);
  end if;

  if pair.accepted_at is not null and exists (
    select 1 from postcard_chat.members where user_id = target and enabled
  ) then
    return target;
  end if;
  raise exception using errcode = '42501', message = 'CHAT_FRIEND_REQUIRED';
end;
$$;

create or replace function postcard_chat.summary(actor_id text, target text) returns jsonb
language sql stable set search_path = pg_catalog, pg_temp as $$
  select jsonb_build_object(
    'peer', jsonb_build_object(
      'id', m.user_id, 'name', m.display_name,
      'profileVersion', case when c.accepted_at is not null then m.avatar_revision end
    ),
    'connection', case when c.accepted_at is not null then 'connected'
      when c.requester = actor_id then 'outgoing' else 'incoming' end,
    'readThrough', coalesce(r.through_id, 0)::text,
    'peerReadThrough', coalesce(pr.through_id, 0)::text,
    'unreadCount', (
      select count(*) from postcard_chat.messages
      where sender_id = target and recipient_id = actor_id and id > coalesce(r.through_id, 0)
    )
  )
  from postcard_chat.connection c
  join postcard_chat.members m on m.user_id = target and m.enabled
  left join postcard_chat.conversation_reads r on r.user_id = actor_id and r.peer_id = target
  left join postcard_chat.conversation_reads pr on pr.user_id = target and pr.peer_id = actor_id
  where c.member_low = least(actor_id, target) and c.member_high = greatest(actor_id, target);
$$;

create or replace function public.postcard_chat_overview() returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, pg_temp as $$
declare
  actor_id text := postcard_chat.actor();
  account postcard_chat.members;
  selected jsonb;
  conversations jsonb;
begin
  select * into account from postcard_chat.members where user_id = actor_id;
  select coalesce(jsonb_agg(
    postcard_chat.summary(actor_id, m.user_id) order by m.display_name, m.user_id
  ), '[]') into conversations
  from postcard_chat.members m
  where m.enabled and exists (
    select 1 from postcard_chat.connection c
    where c.member_low = least(actor_id, m.user_id)
      and c.member_high = greatest(actor_id, m.user_id)
  );
  selected := postcard_chat.summary(actor_id, postcard_chat.selected_peer(actor_id));
  return jsonb_build_object(
    'me', jsonb_build_object(
      'id', account.user_id, 'name', account.display_name,
      'friendCode', account.friend_code, 'profileVersion', account.avatar_revision
    ),
    'socialVersion', 3, 'conversations', conversations,
    'peer', null, 'connection', 'none', 'unreadCount', 0,
    'readThrough', '0', 'peerReadThrough', '0'
  ) || coalesce(selected, '{}');
end;
$$;

-- Authenticated account enrollment never replaces an existing member or
-- re-enables a disabled member. Friend codes are assigned by the database.
create or replace function public.postcard_chat_join(p_name text) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  uid text := auth.uid()::text;
  code text;
  attempts integer := 0;
begin
  if uid is null or auth.jwt()->>'is_anonymous' = 'true'
      or auth.jwt()->>'role' = 'anon' then
    raise exception using errcode = '42501', message = 'CHAT_ACCESS_DENIED';
  end if;
  if p_name is null or char_length(btrim(p_name)) not between 1 and 40
      or p_name ~ '[[:cntrl:]]' then
    raise exception using errcode = '22023', message = 'CHAT_INVALID_PROFILE_NAME';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(uid, 0));
  if not exists (select 1 from postcard_chat.members where user_id = uid) then
    loop
      attempts := attempts + 1;
      code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
      begin
        insert into postcard_chat.members(user_id, display_name, friend_code)
          values (uid, btrim(p_name), code);
        exit;
      exception when unique_violation then
        if attempts >= 20 then raise; end if;
      end;
    end loop;
  end if;
  return public.postcard_chat_overview();
end;
$$;

create or replace function public.postcard_chat_request(p_code text) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  actor_id text := postcard_chat.actor();
  target text;
begin
  select user_id into target from postcard_chat.members
    where enabled and friend_code = upper(regexp_replace(p_code, '[^A-Za-z0-9]', '', 'g'));
  if target = actor_id then
    raise exception using errcode = '22023', message = 'CHAT_OWN_CODE';
  end if;
  if target is null then
    raise exception using errcode = '22023', message = 'CHAT_CODE_UNKNOWN';
  end if;
  insert into postcard_chat.connection(requester, recipient)
    values (actor_id, target) on conflict(member_low, member_high) do nothing;
  return public.postcard_chat_overview();
end;
$$;

create or replace function public.postcard_chat_respond(p_accept boolean) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  actor_id text := postcard_chat.actor();
  target text := postcard_chat.selected_peer(actor_id);
  pair postcard_chat.connection;
begin
  select * into pair from postcard_chat.connection
    where member_low = least(actor_id, target) and member_high = greatest(actor_id, target)
    for update;
  if p_accept is null or pair.recipient is distinct from actor_id
      or not exists (select 1 from postcard_chat.members where user_id = target and enabled) then
    raise exception using errcode = '42501', message = 'CHAT_REQUEST_NOT_INCOMING';
  end if;
  if pair.accepted_at is not null then
    if p_accept then return public.postcard_chat_overview(); end if;
    raise exception using errcode = '22023', message = 'CHAT_REQUEST_ALREADY_ACCEPTED';
  end if;
  if p_accept then
    update postcard_chat.connection set accepted_at = now()
      where member_low = pair.member_low and member_high = pair.member_high;
  else
    delete from postcard_chat.connection
      where member_low = pair.member_low and member_high = pair.member_high;
  end if;
  return public.postcard_chat_overview();
end;
$$;

create or replace function public.postcard_chat_prepare(p_client_id uuid, p_kind text, p_has_back boolean)
returns jsonb language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  actor_id text := postcard_chat.actor();
  media postcard_chat.media_drafts;
  peer_id text;
begin
  peer_id := postcard_chat.peer(actor_id, true);
  if p_client_id is null or p_kind is null or p_kind not in ('photo', 'postcard')
      or p_has_back is null or (p_kind = 'photo' and p_has_back) then
    raise exception using errcode = '22023', message = 'CHAT_INVALID_MEDIA';
  end if;

  select * into media from postcard_chat.media_drafts
    where sender_id = actor_id and client_id = p_client_id;
  if not found then
    if exists (select 1 from postcard_chat.messages where sender_id = actor_id and client_id = p_client_id) then
      raise exception using errcode = '22023', message = 'CHAT_RETRY_MISMATCH';
    end if;
    -- The upload remains private until its message is committed.
    insert into postcard_chat.media_drafts (sender_id, client_id, kind, has_back, recipient_id)
      values (actor_id, p_client_id, p_kind, p_has_back, peer_id) returning * into media;
  elsif media.recipient_id is distinct from peer_id or media.kind is distinct from p_kind or media.has_back is distinct from p_has_back then
    raise exception using errcode = '22023', message = 'CHAT_RETRY_MISMATCH';
  elsif media.expires_at <= now() then
    update postcard_chat.media_drafts set expires_at = now() + interval '1 day'
      where sender_id = actor_id and client_id = p_client_id returning * into media;
  end if;

  return jsonb_build_object(
    'front', media.front_path,
    'back', media.back_path,
    'frontUploaded', exists (
      select 1 from storage.objects where bucket_id = 'postcard-chat' and name = media.front_path
        and owner_id = actor_id
    ),
    'backUploaded', exists (
      select 1 from storage.objects where bucket_id = 'postcard-chat' and name = media.back_path
        and owner_id = actor_id
    )
  );
end;
$$;

create or replace function public.postcard_chat_send(
  p_client_id uuid, p_kind text, p_body text, p_card jsonb default null
) returns jsonb language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  actor_id text := postcard_chat.actor();
  peer_id text := postcard_chat.peer(actor_id, true);
  body text := btrim(coalesce(p_body, ''));
  card jsonb;
  media postcard_chat.media_drafts;
  msg postcard_chat.messages;
  ratio numeric;
begin
  if p_client_id is null or p_kind is null or p_kind not in ('text', 'photo', 'postcard')
      or char_length(body) > 500 or (p_kind = 'text' and char_length(body) = 0) then
    raise exception using errcode = '22023', message = 'CHAT_INVALID_MESSAGE';
  end if;

  if p_kind = 'postcard' then
    if jsonb_typeof(p_card) is distinct from 'object'
        or jsonb_typeof(p_card -> 'ratio') is distinct from 'number'
        or char_length(coalesce(p_card ->> 'title', '')) > 80
        or char_length(coalesce(p_card ->> 'note', '')) > 2000
        or char_length(coalesce(p_card ->> 'place', '')) > 120
        or coalesce(p_card ->> 'date', '') !~ '^([0-9]{4}[.][0-9]{2}[.][0-9]{2})?$' then
      raise exception using errcode = '22023', message = 'CHAT_INVALID_POSTCARD';
    end if;
    ratio := (p_card ->> 'ratio')::numeric;
    if ratio < 0.05 or ratio > 20 then
      raise exception using errcode = '22023', message = 'CHAT_INVALID_POSTCARD';
    end if;
    card := jsonb_build_object(
      'title', coalesce(p_card ->> 'title', ''),
      'note', coalesce(p_card ->> 'note', ''),
      'place', coalesce(p_card ->> 'place', ''),
      'date', coalesce(p_card ->> 'date', ''),
      'ratio', ratio
    );
  elsif p_card is not null then
    raise exception using errcode = '22023', message = 'CHAT_INVALID_MESSAGE';
  end if;

  select * into media from postcard_chat.media_drafts
    where sender_id = actor_id and client_id = p_client_id;
  select * into msg from postcard_chat.messages
    where sender_id = actor_id and client_id = p_client_id;
  if found then
    if msg.recipient_id is distinct from peer_id or msg.kind is distinct from p_kind or msg.body is distinct from body or msg.card is distinct from card then
      raise exception using errcode = '22023', message = 'CHAT_RETRY_MISMATCH';
    end if;
    return postcard_chat.message_json(msg, media);
  end if;

  if p_kind = 'text' then
    if media.client_id is not null then
      raise exception using errcode = '22023', message = 'CHAT_RETRY_MISMATCH';
    end if;
  else
    if media.recipient_id is distinct from peer_id or media.kind is distinct from p_kind or media.expires_at <= now()
        or not exists (
          select 1 from storage.objects where bucket_id = 'postcard-chat'
            and name = media.front_path and owner_id = actor_id
        )
        or (media.has_back and not exists (
          select 1 from storage.objects where bucket_id = 'postcard-chat'
            and name = media.back_path and owner_id = actor_id
        )) then
      raise exception using errcode = '22023', message = 'CHAT_UPLOAD_INCOMPLETE';
    end if;
  end if;

  insert into postcard_chat.messages (sender_id, recipient_id, client_id, kind, body, card)
    values (actor_id, peer_id, p_client_id, p_kind, body, card) returning * into msg;
  return postcard_chat.message_json(msg, media);
end;
$$;

create or replace function public.postcard_chat_mark_read(p_id bigint) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  actor_id text := postcard_chat.actor();
  peer_id text := postcard_chat.peer(actor_id);
begin
  if not exists (
    select 1 from postcard_chat.messages
    where id = p_id and recipient_id = actor_id and sender_id = peer_id
  ) then
    raise exception using errcode = '22023', message = 'CHAT_INVALID_READ_CURSOR';
  end if;

  insert into postcard_chat.conversation_reads (user_id, peer_id, through_id) values (actor_id, peer_id, p_id)
    on conflict on constraint conversation_reads_pkey do update set through_id = excluded.through_id
      where postcard_chat.conversation_reads.through_id < excluded.through_id;
  return public.postcard_chat_overview();
end;
$$;

create or replace function postcard_chat.may_insert_media(object_name text, object_owner text)
returns boolean language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select exists (
    select 1 from postcard_chat.media_drafts draft
    join postcard_chat.members sender on sender.user_id = draft.sender_id and sender.enabled
    join postcard_chat.connection pair on pair.accepted_at is not null
      and sender.user_id in (pair.requester, pair.recipient)
      and draft.recipient_id in (pair.requester, pair.recipient)
    join postcard_chat.members peer on peer.enabled and peer.user_id =
      case when sender.user_id = pair.requester then pair.recipient else pair.requester end
    where draft.sender_id = auth.uid()::text and object_owner = draft.sender_id
      and draft.expires_at > now() and object_name in (draft.front_path, draft.back_path)
      and not exists (
        select 1 from postcard_chat.messages msg
        where msg.sender_id = draft.sender_id and msg.client_id = draft.client_id
      )
  );
$$;

create or replace function public.postcard_chat_social_overview(p_peer text) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
begin
 perform set_config('postcard_chat.peer',coalesce(p_peer,''),true);
 return public.postcard_chat_overview();
end;
$$;

create or replace function public.postcard_chat_social_messages(p_peer text, p_before bigint default null, p_after bigint default null, p_limit integer default 30) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
begin
 perform set_config('postcard_chat.peer',coalesce(p_peer,''),true);
 return public.postcard_chat_messages(p_before,p_after,p_limit);
end;
$$;

create or replace function public.postcard_chat_social_prepare(p_peer text, p_client_id uuid, p_kind text, p_has_back boolean) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
begin
 perform set_config('postcard_chat.peer',coalesce(p_peer,''),true);
 return public.postcard_chat_prepare(p_client_id,p_kind,p_has_back);
end;
$$;

create or replace function public.postcard_chat_social_send(p_peer text, p_client_id uuid,p_kind text,p_body text,p_card jsonb default null) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
begin
 perform set_config('postcard_chat.peer',coalesce(p_peer,''),true);
 return public.postcard_chat_send(p_client_id,p_kind,p_body,p_card);
end;
$$;

create or replace function public.postcard_chat_social_mark_read(p_peer text, p_id bigint) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
begin
 perform set_config('postcard_chat.peer',coalesce(p_peer,''),true);
 return public.postcard_chat_mark_read(p_id);
end;
$$;

create or replace function public.postcard_chat_social_respond(p_peer text, p_accept boolean) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
begin
 perform set_config('postcard_chat.peer',coalesce(p_peer,''),true);
 return public.postcard_chat_respond(p_accept);
end;
$$;
revoke execute on all functions in schema postcard_chat from public,anon,authenticated;
grant execute on function postcard_chat.may_insert_media(text,text),postcard_chat.may_read_media(text,text) to authenticated;
revoke execute on function public.postcard_chat_join(text) from public,anon,authenticated;
grant execute on function public.postcard_chat_join(text) to authenticated;
revoke execute on function public.postcard_chat_social_overview(text) from public,anon,authenticated;
grant execute on function public.postcard_chat_social_overview(text) to authenticated;
revoke execute on function public.postcard_chat_social_messages(text,bigint,bigint,integer) from public,anon,authenticated;
grant execute on function public.postcard_chat_social_messages(text,bigint,bigint,integer) to authenticated;
revoke execute on function public.postcard_chat_social_prepare(text,uuid,text,boolean) from public,anon,authenticated;
grant execute on function public.postcard_chat_social_prepare(text,uuid,text,boolean) to authenticated;
revoke execute on function public.postcard_chat_social_send(text,uuid,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.postcard_chat_social_send(text,uuid,text,text,jsonb) to authenticated;
revoke execute on function public.postcard_chat_social_mark_read(text,bigint) from public,anon,authenticated;
grant execute on function public.postcard_chat_social_mark_read(text,bigint) to authenticated;
revoke execute on function public.postcard_chat_social_respond(text,boolean) from public,anon,authenticated;
grant execute on function public.postcard_chat_social_respond(text,boolean) to authenticated;
notify pgrst,'reload schema';
commit;
