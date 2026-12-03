begin;

create schema postcard_chat;
revoke all on schema postcard_chat from public, anon, authenticated;
grant usage on schema postcard_chat to authenticated;

-- The administrator provisions two real CloudBase users before enabling the UI.
create table postcard_chat.members (
  user_id text primary key,
  slot smallint not null unique check (slot in (1, 2)),
  display_name text not null check (char_length(btrim(display_name)) between 1 and 40),
  friend_code text not null unique check (friend_code ~ '^[A-Z0-9]{6}$'),
  enabled boolean not null default true
);

create table postcard_chat.connection (
  singleton boolean primary key default true check (singleton),
  requester text not null references postcard_chat.members (user_id),
  recipient text not null references postcard_chat.members (user_id),
  accepted_at timestamptz,
  check (requester <> recipient)
);

create table postcard_chat.media_drafts (
  sender_id text not null references postcard_chat.members (user_id),
  client_id uuid not null,
  folder uuid not null default gen_random_uuid(),
  kind text not null check (kind in ('photo', 'postcard')),
  has_back boolean not null check (kind = 'postcard' or not has_back),
  front_path text generated always as (folder::text || '/front.jpg') stored unique,
  back_path text generated always as (
    case when has_back then folder::text || '/back.jpg' end
  ) stored unique,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '1 day'),
  primary key (sender_id, client_id)
);

create table postcard_chat.messages (
  id bigint generated always as identity primary key,
  sender_id text not null references postcard_chat.members (user_id),
  recipient_id text not null references postcard_chat.members (user_id),
  client_id uuid not null,
  kind text not null check (kind in ('text', 'photo', 'postcard')),
  body text not null,
  card jsonb,
  created_at timestamptz not null default now(),
  unique (sender_id, client_id),
  check (sender_id <> recipient_id)
);
create index on postcard_chat.messages (recipient_id, id);

create table postcard_chat.read_progress (
  user_id text primary key references postcard_chat.members (user_id),
  through_id bigint not null references postcard_chat.messages (id)
);

revoke all on all tables in schema postcard_chat from public, anon, authenticated;
revoke all on all sequences in schema postcard_chat from public, anon, authenticated;

create function postcard_chat.actor() returns text
language plpgsql stable set search_path = pg_catalog, pg_temp as $$
declare
  actor_id text;
begin
  select member.user_id into actor_id
    from postcard_chat.members member
    where member.user_id = auth.uid()::text and member.enabled;
  if actor_id is null then
    raise exception using errcode = '42501', message = 'CHAT_ACCESS_DENIED';
  end if;
  return actor_id;
end;
$$;

-- Serializing sends for the pair makes the ascending message ID a reliable sync cursor.
create function postcard_chat.peer(actor_id text, lock_for_send boolean default false)
returns text language plpgsql volatile set search_path = pg_catalog, pg_temp as $$
declare
  pair postcard_chat.connection;
  peer_id text;
begin
  if lock_for_send then
    select * into pair from postcard_chat.connection where singleton for update;
  else
    select * into pair from postcard_chat.connection where singleton;
  end if;

  if pair.accepted_at is not null and actor_id in (pair.requester, pair.recipient) then
    peer_id := case when actor_id = pair.requester then pair.recipient else pair.requester end;
    if exists (select 1 from postcard_chat.members where user_id = peer_id and enabled) then
      return peer_id;
    end if;
  end if;

  raise exception using errcode = '42501', message = 'CHAT_FRIEND_REQUIRED';
end;
$$;

create function public.postcard_chat_overview() returns jsonb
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
    'me', jsonb_build_object('id', account.user_id, 'name', account.display_name, 'friendCode', account.friend_code),
    'peer', case when other.user_id is not null
      then jsonb_build_object('id', other.user_id, 'name', other.display_name) end,
    'connection', connection_status,
    'readThrough', read_through::text,
    'peerReadThrough', peer_read_through::text,
    'unreadCount', unread_count
  );
end;
$$;

create function public.postcard_chat_request(p_code text) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  actor_id text := postcard_chat.actor();
  peer_id text;
begin
  select user_id into peer_id from postcard_chat.members
    where enabled and friend_code = upper(replace(btrim(p_code), '-', ''));
  if peer_id = actor_id then
    raise exception using errcode = '22023', message = 'CHAT_OWN_CODE';
  end if;
  if peer_id is null then
    raise exception using errcode = '22023', message = 'CHAT_CODE_UNKNOWN';
  end if;
  insert into postcard_chat.connection (requester, recipient)
    values (actor_id, peer_id)
    on conflict (singleton) do nothing;
  return public.postcard_chat_overview();
end;
$$;

create function public.postcard_chat_respond(p_accept boolean) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  actor_id text := postcard_chat.actor();
  pair postcard_chat.connection;
begin
  select * into pair from postcard_chat.connection where singleton for update;
  if p_accept is null or pair.recipient is distinct from actor_id
      or not exists (select 1 from postcard_chat.members where user_id = pair.requester and enabled) then
    raise exception using errcode = '42501', message = 'CHAT_REQUEST_NOT_INCOMING';
  end if;
  if pair.accepted_at is not null then
    if p_accept then
      return public.postcard_chat_overview();
    end if;
    raise exception using errcode = '22023', message = 'CHAT_REQUEST_ALREADY_ACCEPTED';
  end if;
  if p_accept then
    update postcard_chat.connection set accepted_at = now() where singleton;
  else
    delete from postcard_chat.connection where singleton;
  end if;
  return public.postcard_chat_overview();
end;
$$;

create function postcard_chat.message_json(msg postcard_chat.messages, media postcard_chat.media_drafts)
returns jsonb language sql stable set search_path = pg_catalog, pg_temp as $$
  select jsonb_build_object(
    'id', (msg).id::text,
    'clientId', (msg).client_id,
    'senderId', (msg).sender_id,
    'createdAt', (msg).created_at,
    'kind', (msg).kind,
    'text', (msg).body,
    'card', (msg).card,
    'media', case when (msg).kind <> 'text'
      then jsonb_build_object('front', (media).front_path, 'back', (media).back_path) end
  );
$$;

create function public.postcard_chat_prepare(p_client_id uuid, p_kind text, p_has_back boolean)
returns jsonb language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  actor_id text := postcard_chat.actor();
  media postcard_chat.media_drafts;
begin
  perform postcard_chat.peer(actor_id, true);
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
    insert into postcard_chat.media_drafts (sender_id, client_id, kind, has_back)
      values (actor_id, p_client_id, p_kind, p_has_back) returning * into media;
  elsif media.kind is distinct from p_kind or media.has_back is distinct from p_has_back then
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

create function public.postcard_chat_send(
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
    if msg.kind is distinct from p_kind or msg.body is distinct from body or msg.card is distinct from card then
      raise exception using errcode = '22023', message = 'CHAT_RETRY_MISMATCH';
    end if;
    return postcard_chat.message_json(msg, media);
  end if;

  if p_kind = 'text' then
    if media.client_id is not null then
      raise exception using errcode = '22023', message = 'CHAT_RETRY_MISMATCH';
    end if;
  else
    if media.kind is distinct from p_kind or media.expires_at <= now()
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

create function public.postcard_chat_messages(
  p_before bigint default null, p_after bigint default null, p_limit integer default 30
) returns jsonb language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  actor_id text := postcard_chat.actor();
  peer_id text := postcard_chat.peer(actor_id);
  page_size integer := least(greatest(coalesce(p_limit, 30), 1), 60);
  ids bigint[];
  items jsonb;
begin
  if (p_before is not null and p_after is not null) or p_before < 0 or p_after < 0 then
    raise exception using errcode = '22023', message = 'CHAT_INVALID_CURSOR';
  end if;

  if p_after is not null then
    select array_agg(id order by id) into ids from (
      select id from postcard_chat.messages
      where sender_id in (actor_id, peer_id) and recipient_id in (actor_id, peer_id)
        and id > p_after order by id limit page_size + 1
    ) page;
  else
    select array_agg(id order by id desc) into ids from (
      select id from postcard_chat.messages
      where sender_id in (actor_id, peer_id) and recipient_id in (actor_id, peer_id)
        and (p_before is null or id < p_before) order by id desc limit page_size + 1
    ) page;
  end if;

  select coalesce(jsonb_agg(postcard_chat.message_json(msg, media) order by msg.id), '[]'::jsonb)
    into items
    from postcard_chat.messages msg
    left join postcard_chat.media_drafts media
      on media.sender_id = msg.sender_id and media.client_id = msg.client_id
    where msg.id = any(ids[1:page_size]);
  return jsonb_build_object('items', items, 'more', coalesce(cardinality(ids), 0) > page_size);
end;
$$;

create function public.postcard_chat_mark_read(p_id bigint) returns jsonb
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

  insert into postcard_chat.read_progress (user_id, through_id) values (actor_id, p_id)
    on conflict (user_id) do update set through_id = excluded.through_id
      where postcard_chat.read_progress.through_id < excluded.through_id;
  return public.postcard_chat_overview();
end;
$$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('postcard-chat', 'postcard-chat', false, 2 * 1024 * 1024, array['image/jpeg']);

create function postcard_chat.may_insert_media(object_name text, object_owner text)
returns boolean language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select exists (
    select 1 from postcard_chat.media_drafts draft
    join postcard_chat.members sender on sender.user_id = draft.sender_id and sender.enabled
    join postcard_chat.connection pair on pair.accepted_at is not null
      and sender.user_id in (pair.requester, pair.recipient)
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

create function postcard_chat.may_read_media(object_name text, object_owner text)
returns boolean language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select postcard_chat.may_insert_media(object_name, object_owner) or exists (
    select 1 from postcard_chat.media_drafts draft
    join postcard_chat.messages msg on msg.sender_id = draft.sender_id and msg.client_id = draft.client_id
    join postcard_chat.members sender on sender.user_id = msg.sender_id and sender.enabled
    join postcard_chat.members recipient on recipient.user_id = msg.recipient_id and recipient.enabled
    where auth.uid()::text in (msg.sender_id, msg.recipient_id)
      and object_owner = msg.sender_id and object_name in (draft.front_path, draft.back_path)
  );
$$;

revoke execute on all functions in schema postcard_chat from public, anon, authenticated;
grant execute on function postcard_chat.may_insert_media(text, text) to authenticated;
grant execute on function postcard_chat.may_read_media(text, text) to authenticated;

revoke execute on function public.postcard_chat_overview(),
  public.postcard_chat_request(text), public.postcard_chat_respond(boolean),
  public.postcard_chat_prepare(uuid, text, boolean), public.postcard_chat_send(uuid, text, text, jsonb),
  public.postcard_chat_messages(bigint, bigint, integer), public.postcard_chat_mark_read(bigint)
  from public, anon, authenticated;
grant execute on function public.postcard_chat_overview(),
  public.postcard_chat_request(text), public.postcard_chat_respond(boolean),
  public.postcard_chat_prepare(uuid, text, boolean), public.postcard_chat_send(uuid, text, text, jsonb),
  public.postcard_chat_messages(bigint, bigint, integer), public.postcard_chat_mark_read(bigint)
  to authenticated;

-- Restrictive guards keep this bucket private even if another policy covers multiple buckets.
create policy postcard_chat_no_anon on storage.objects as restrictive for all to anon
  using (bucket_id is distinct from 'postcard-chat') with check (bucket_id is distinct from 'postcard-chat');
create policy postcard_chat_read_gate on storage.objects as restrictive for select to authenticated
  using (bucket_id is distinct from 'postcard-chat' or postcard_chat.may_read_media(name, owner_id));
create policy postcard_chat_insert_gate on storage.objects as restrictive for insert to authenticated
  with check (bucket_id is distinct from 'postcard-chat' or postcard_chat.may_insert_media(name, owner_id));
create policy postcard_chat_no_update on storage.objects as restrictive for update to authenticated
  using (bucket_id is distinct from 'postcard-chat') with check (bucket_id is distinct from 'postcard-chat');
create policy postcard_chat_no_delete on storage.objects as restrictive for delete to authenticated
  using (bucket_id is distinct from 'postcard-chat');
create policy postcard_chat_read on storage.objects for select to authenticated
  using (bucket_id = 'postcard-chat' and postcard_chat.may_read_media(name, owner_id));
create policy postcard_chat_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'postcard-chat' and postcard_chat.may_insert_media(name, owner_id));

notify pgrst, 'reload schema';
commit;
