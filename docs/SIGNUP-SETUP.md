# 가입과 초대 켜기

가족·친척이 스스로 가입할 수 있게 하는 설정이에요. 가입은 **초대 명단에 있는 이메일만** 가능하고,
가입한 사람은 **메일의 확인 링크**를 눌러야 로그인할 수 있어요. `docs/LOGIN-SETUP.md`를 먼저 마친 상태여야 해요.

메뉴 이름은 2026년 12월의 Supabase 공식 문서와 화면을 보고 맞췄어요. 화면이 또 바뀌어 메뉴를 못 찾으면 각 단계에 적힌 주소로 바로 들어가면 돼요.

## 1. 표와 가입 검사 만들기 (SQL Editor)

맨 아래 줄의 이메일을 **내 로그인 이메일**로 바꾼 뒤 실행해요.

```sql
-- 관리자: 초대 명단을 볼 수 있고 바꿀 수 있는 사람
create table public.admins (user_id uuid primary key references auth.users(id) on delete cascade);
alter table public.admins enable row level security;
create policy "see own row" on public.admins for select to authenticated using ((select auth.uid()) = user_id);

-- 초대 명단: 여기 있는 주소만 가입할 수 있어요
create table public.invites (
  email text primary key check (email = lower(email) and length(email) < 255),
  invited_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
alter table public.invites enable row level security;
create policy "admins manage" on public.invites for all to authenticated
  using (exists (select 1 from public.admins a where a.user_id = (select auth.uid())))
  with check (exists (select 1 from public.admins a where a.user_id = (select auth.uid())));
create policy "sign-up check reads" on public.invites for select to supabase_auth_admin using (true);

revoke all on public.admins, public.invites from anon;
grant select on public.admins to authenticated;
grant select, insert, update, delete on public.invites to authenticated;
grant usage on schema public to supabase_auth_admin;
grant select on public.invites to supabase_auth_admin;

-- 가입할 때마다 불리는 검사: 명단에 없으면 거절
create or replace function public.hook_invited_only(event jsonb) returns jsonb language plpgsql as $$
declare addr text := lower(event->'user'->>'email');
begin
  if addr is not null and exists (select 1 from public.invites i where i.email = addr) then
    return '{}'::jsonb;
  end if;
  return jsonb_build_object('error', jsonb_build_object('http_code', 403, 'message', 'not_invited'));
end; $$;
grant execute on function public.hook_invited_only to supabase_auth_admin;
revoke execute on function public.hook_invited_only from authenticated, anon, public;

-- 나를 관리자로 (이메일을 바꿔 주세요)
insert into public.admins select id from auth.users where email = '내이메일@example.com';
```

## 2. 가입 검사 연결

왼쪽 메뉴 Authentication → **Auth Hooks** (주소: `https://supabase.com/dashboard/project/rmtjyvoeajzbgcrpuczz/auth/hooks`) → **Add hook** → *Before User Created*를 골라요. 열린 창에서:

| 칸 | 넣을 값 |
|---|---|
| Enable Before User Created hook | 켜기 |
| Hook type | **Postgres** |
| Postgres Schema | `public` |
| Postgres function | `hook_invited_only` |

그다음 **Create hook**을 눌러요. 필요한 실행 권한은 Supabase가 이때 자동으로 넣어 줘요 (1번 SQL에도 같은 권한이 들어 있어서 겹쳐도 괜찮아요).

Postgres function 목록에 `hook_invited_only`가 안 보이면 1번 SQL이 끝까지 실행되지 않은 거예요. SQL Editor에서 다시 실행한 뒤 이 창을 새로 열어 주세요.

이게 연결되기 전에는 누구나 가입할 수 있으니, **3번보다 먼저** 해 주세요.

## 3. 가입과 이메일 확인 켜기

Authentication → **Sign In / Providers** (주소: `https://supabase.com/dashboard/project/rmtjyvoeajzbgcrpuczz/auth/providers`):

- 위쪽의 **Allow new users to sign up: 켜기** (검사가 명단 밖의 주소를 걸러요) → 저장
- 아래 목록에서 **Email**을 눌러 펼친 뒤 **Confirm email: 켜기** → 저장

## 4. 메일을 보낼 곳 정하기 (필수)

Supabase에 기본으로 딸린 메일은 프로젝트 팀원 주소로만, 1시간에 2통까지만 보내요. 가족에게 확인 메일을 보내려면
직접 쓰는 메일 서비스를 연결해야 해요. 주소 `https://supabase.com/dashboard/project/rmtjyvoeajzbgcrpuczz/auth/smtp`로 들어가서(메뉴에서는 Authentication의 Emails 안 SMTP 설정) 직접 쓰는 SMTP를 켜요.
켜고 나면 1시간에 30통까지 보낼 수 있고, 한도는 Authentication → **Rate Limits** (`https://supabase.com/dashboard/project/rmtjyvoeajzbgcrpuczz/auth/rate-limits`)에서 바꿔요.

가장 간단한 방법은 Gmail이에요.

1. Google 계정 → 보안 → 2단계 인증을 켜요.
2. Google 계정 → **앱 비밀번호**에서 하나 만들어요 (16자리).
3. Supabase에 넣어요: 보내는 사람 주소(Sender email)는 내 Gmail 주소, 보내는 사람 이름(Sender name)은 `Blocknotes`, Host `smtp.gmail.com`, Port `465`, Username 내 Gmail 주소, Password 앱 비밀번호.

앱 비밀번호는 Supabase 화면에만 넣고 다른 곳에는 적지 않아요.

## 5. 초대하는 순서

1. 앱 → 설정 → **구성원 초대**에 그 사람의 이메일을 넣어요.
2. **초대 링크 복사**를 눌러 그 사람에게만 전해요 (링크에 저장소 토큰이 들어 있어요).
3. 그 사람은 링크를 열어 가입 → 메일의 확인 링크 → 로그인하면 자동으로 연결돼요.
   링크를 열지 않고 가입했다면, 로그인 뒤 나오는 칸에 초대 링크를 붙여 넣으면 돼요.

## 알아 둘 점

- 새 구성원은 자기 개인 페이지 폴더를 따로 받고, "공유 페이지"와 "보기만 허용"한 페이지는 **구성원 모두**에게 보여요. 특정 사람에게만 공유하는 기능은 없어요.
- 초대 링크의 토큰으로는 저장소 전체를 읽을 수 있어요. 개인 페이지 구분은 앱이 지켜요. 그래서 **`notes-data`만 열 수 있는 토큰**을 쓰는 기기에서 초대 링크를 만들어 주세요.
- 내보낼 때: 명단에서 빼고, Supabase → Authentication → Users(`https://supabase.com/dashboard/project/rmtjyvoeajzbgcrpuczz/auth/users`)에서 계정을 지우고, GitHub 토큰을 새로 만들어 남은 사람들이 다시 연결해야 완전히 끊겨요.
- 휴대전화 문자 인증은 넣지 않았어요. 문자를 보내 주는 유료 서비스(Twilio 등)와 발신 번호 등록이 필요해요.
