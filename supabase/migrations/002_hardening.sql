-- Apply once after 001_central.sql as the same owner. No client policies:
-- the four SECURITY DEFINER functions run as the owner, not as the caller.
begin;
revoke all on schema central from public, anon, authenticated, service_role;
revoke all on central.admins, central.channels, central.following, central.posts,
  central.actions, central.devices, central.queue from public, anon, authenticated, service_role;

alter table central.admins enable row level security;
alter table central.channels enable row level security;
alter table central.following enable row level security;
alter table central.posts enable row level security;
alter table central.actions enable row level security;
alter table central.devices enable row level security;
alter table central.queue enable row level security;

-- Cover foreign keys that aren't the leading column of another index.
create index posts_channel_idx on central.posts(channel);
create index posts_author_idx on central.posts(author);
create index queue_post_idx on central.queue(post);
commit;
