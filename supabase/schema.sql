-- Run this once in Supabase: Dashboard > SQL Editor > New query > paste > Run.
create extension if not exists pgcrypto;

create table if not exists app_users (
  id            uuid primary key default gen_random_uuid(),
  username      text unique not null,
  password_hash text not null,
  role          text not null check (role in ('admin', 'teacher')),
  created_at    timestamptz not null default now()
);

create table if not exists schools (
  id         uuid primary key default gen_random_uuid(),
  name       text not null,
  city       text not null,
  name_key   text unique not null,          -- lower(trim(name)); enforces unique school names
  created_at timestamptz not null default now()
);

create table if not exists students (
  id         uuid primary key default gen_random_uuid(),
  school_id  uuid not null references schools(id) on delete cascade,
  student_id text not null,
  name       text not null,
  grade      text,
  created_at timestamptz not null default now()
);
create index if not exists students_school_idx on students (school_id);

-- The app talks to Supabase only from the server with the service_role key.
-- Row Level Security stays ON with no policies, so the public anon key can read nothing.
alter table app_users enable row level security;
alter table schools   enable row level security;
alter table students  enable row level security;
