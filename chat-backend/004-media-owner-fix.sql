-- =====================================================================
-- 004 · 修复「只有图片发不出去」
-- CloudBase 的 storage.objects.owner_id 与 auth.uid()::text 对不上时，
-- 上传已经成功、发送却被判定为「图片还没传完」。
-- 本补丁把归属校验从「owner_id = 当前账号」放宽为「路径 + 参与人」：
--   上传：仍要求草稿属于当前账号（media_drafts.sender_id = auth.uid()），
--         因此只能往自己的草稿路径上传；
--   发送：只要求对象按路径存在，草稿归属与有效期仍照旧校验；
--   读取：仍要求该路径属于某条消息且当前账号是收发双方之一。
-- 隐私不变，只是不再依赖 CloudBase 写入 owner_id 的格式。
-- 在 CloudBase「数据库 → SQL 执行」里整体执行本文件即可，可重复执行。
-- =====================================================================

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
    where draft.sender_id = auth.uid()::text
      and draft.expires_at > now() and object_name in (draft.front_path, draft.back_path)
      and not exists (
        select 1 from postcard_chat.messages msg
        where msg.sender_id = draft.sender_id and msg.client_id = draft.client_id
      )
  );
$$;

create or replace function postcard_chat.may_read_media(object_name text, object_owner text)
returns boolean language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select postcard_chat.may_insert_media(object_name, object_owner) or exists (
    select 1 from postcard_chat.media_drafts draft
    join postcard_chat.messages msg on msg.sender_id = draft.sender_id and msg.client_id = draft.client_id
    join postcard_chat.members sender on sender.user_id = msg.sender_id and sender.enabled
    join postcard_chat.members recipient on recipient.user_id = msg.recipient_id and recipient.enabled
    where auth.uid()::text in (msg.sender_id, msg.recipient_id)
      and object_name in (draft.front_path, draft.back_path)
  );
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
    ),
    'backUploaded', exists (
      select 1 from storage.objects where bucket_id = 'postcard-chat' and name = media.back_path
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
            and name = media.front_path
        )
        or (media.has_back and not exists (
          select 1 from storage.objects where bucket_id = 'postcard-chat'
            and name = media.back_path
        )) then
      raise exception using errcode = '22023', message = 'CHAT_UPLOAD_INCOMPLETE';
    end if;
  end if;

  insert into postcard_chat.messages (sender_id, recipient_id, client_id, kind, body, card)
    values (actor_id, peer_id, p_client_id, p_kind, body, card) returning * into msg;
  return postcard_chat.message_json(msg, media);
end;
$$;
