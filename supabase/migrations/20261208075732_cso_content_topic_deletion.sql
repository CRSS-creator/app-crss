alter table public.cso_content_topics add column if not exists deleted boolean not null default false;
