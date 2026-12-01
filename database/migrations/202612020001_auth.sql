create role envharbor_app nologin noinherit nobypassrls;
grant usage on schema public to envharbor_app;
create table public.auth_user (
 id text primary key, name text not null, email text not null unique,
 "emailVerified" boolean not null default false, image text,
 "createdAt" timestamptz not null default now(), "updatedAt" timestamptz not null default now(),
 "twoFactorEnabled" boolean default false
);
create table public.auth_session (
 id text primary key, "expiresAt" timestamptz not null, token text not null unique,
 "createdAt" timestamptz not null default now(), "updatedAt" timestamptz not null default now(),
 "ipAddress" text, "userAgent" text, "userId" text not null references public.auth_user(id) on delete cascade
);
create index auth_session_user on public.auth_session("userId");
create table public.auth_account (
 id text primary key, "accountId" text not null, "providerId" text not null,
 "userId" text not null references public.auth_user(id) on delete cascade,
 "accessToken" text, "refreshToken" text, "idToken" text,
 "accessTokenExpiresAt" timestamptz, "refreshTokenExpiresAt" timestamptz,
 scope text, password text, "createdAt" timestamptz not null default now(), "updatedAt" timestamptz not null default now(),
 unique("providerId","accountId")
);
create index auth_account_user on public.auth_account("userId");
create table public.auth_verification (
 id text primary key, identifier text not null, value text not null, "expiresAt" timestamptz not null,
 "createdAt" timestamptz not null default now(), "updatedAt" timestamptz not null default now()
);
create index auth_verification_identifier on public.auth_verification(identifier);
create table public.auth_two_factor (
 id text primary key, secret text not null, "backupCodes" text not null,
 "userId" text not null unique references public.auth_user(id) on delete cascade,
 verified boolean default true, "failedVerificationCount" integer default 0, "lockedUntil" timestamptz
);
create index auth_two_factor_secret on public.auth_two_factor(secret);
create table public.auth_rate_limit (
 id text primary key, key text not null unique, count integer not null, "lastRequest" bigint not null
);
revoke all on public.auth_user, public.auth_session, public.auth_account, public.auth_verification, public.auth_two_factor, public.auth_rate_limit from public;
grant select, insert, update, delete on public.auth_user, public.auth_session, public.auth_account, public.auth_verification, public.auth_two_factor, public.auth_rate_limit to envharbor_app;
