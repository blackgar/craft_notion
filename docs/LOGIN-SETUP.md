# 로그인과 공유 페이지 켜기

로그인은 Supabase(이미 실시간 동기화에 쓰는 프로젝트)가 맡고, 노트는 지금처럼 GitHub 저장소 **하나**(`notes-data`)에 저장돼요.
저장소 안에서 폴더로 나뉘어요.

| 폴더 | 내용 |
|---|---|
| 맨 위 (`pages/`, `files/`) | 지금까지 쓰던 노트. 먼저 설정하는 사람(나)의 개인 페이지 |
| `u/<사용자>/` | 다른 사람(아내)의 개인 페이지 |
| `common/` | 공유 페이지 |

앱은 로그인한 사람의 폴더와 `common/`만 내려받아요. 비밀번호와 토큰은 본인이 직접 입력해요.

## 1. Supabase: 표 만들기

SQL Editor에 붙여 넣고 Run.

```sql
create table public.vaults (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  data text not null check (length(data) < 20000),
  updated_at timestamptz not null default now()
);
alter table public.vaults enable row level security;
create policy "own row: read"   on public.vaults for select to authenticated using ((select auth.uid()) = user_id);
create policy "own row: insert" on public.vaults for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "own row: update" on public.vaults for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
revoke all on public.vaults from anon;
grant select, insert, update on public.vaults to authenticated;
```

이 표에는 사람마다 한 줄이 들어가요. 내용(GitHub 토큰과 저장소 이름)은 기기에서 본인 비밀번호로 암호화한 뒤에 올라가서, 표가 통째로 새어도 읽을 수 없어요.

## 2. Supabase: 로그인 설정

- Authentication → Sign In / Providers (`https://supabase.com/dashboard/project/rmtjyvoeajzbgcrpuczz/auth/providers`) → **Email**: 켜기. **Allow new users to sign up: 끄기** (두 사람 말고는 가입할 수 없게). 가족·친척이 스스로 가입하게 하려면 끄지 말고 `docs/SIGNUP-SETUP.md`를 따라요.
- Authentication → URL Configuration (`https://supabase.com/dashboard/project/rmtjyvoeajzbgcrpuczz/auth/url-configuration`) → **Site URL**과 **Redirect URLs**에 `https://blackgar.github.io/craft_notion/` 넣기 (비밀번호 재설정 메일의 링크가 여기로 와요).
- Authentication → Users (`https://supabase.com/dashboard/project/rmtjyvoeajzbgcrpuczz/auth/users`) → **Add user → Create new user**: 두 사람의 이메일과 비밀번호를 넣고 *Auto Confirm User*를 켜요. 비밀번호는 12자 이상으로.

## 3. 앱에 로그인 켜기

`public/auth.json`에 프로젝트 주소와 **publishable** 키를 넣고 배포해요.

```json
{ "url": "https://<프로젝트>.supabase.co", "key": "sb_publishable_…" }
```

publishable 키는 공개돼도 되는 키예요(권한은 위의 표 규칙이 정해요). `secret`/`service_role` 키는 절대 넣지 않아요. 넣어도 앱이 거부해요.

## 4. 처음 로그인 (순서가 중요해요)

1. **내가 먼저**, 지금 쓰던 기기에서 로그인해요. "연결 설정" 화면에서 토큰 칸은 비워 두고, *이 저장소에 이미 있는 노트는 내 노트예요*가 켜진 채로 연결을 눌러요.
2. **그다음 아내** 기기에서 아내 계정으로 로그인해요. "연결 설정"에 토큰과 저장소 `내계정/notes-data`를 넣고, *이미 있는 노트는 내 노트예요*는 **끈 채로** 연결해요. (켜도 이미 주인이 정해져 있어서 새 폴더가 만들어져요.)
3. 이후에는 어느 기기에서든 이메일과 비밀번호만 넣으면 돼요.

## 아내 기기에 넣을 토큰 (권장)

내 토큰을 그대로 넣어도 동작해요. 다만 지금 토큰(classic, `repo` 권한)은 내 GitHub의 **모든 저장소**를 열 수 있어요.
이 저장소만 열 수 있는 토큰을 하나 더 만들어 넣는 쪽이 안전해요.

GitHub → Settings → Developer settings → Personal access tokens → **Fine-grained tokens** → Generate new token
→ Repository access: *Only select repositories* → `notes-data` → Permissions → Repository permissions → **Contents: Read and write**.

## 알아 둘 점

- 개인 페이지의 구분은 앱이 지켜요. 서로의 폴더는 기기로 내려오지 않지만, 토큰을 가지고 GitHub에서 직접 열면 볼 수 있어요.
- "보기만 허용"도 앱이 지키는 규칙이에요.
- 비밀번호를 메일로 재설정하면 보관해 둔 연결 정보를 읽을 수 없게 돼요. 토큰과 저장소 이름을 한 번 다시 넣으면 돼요(폴더는 그대로 찾아가요). 설정의 "비밀번호 바꾸기"로 바꾸면 그대로 유지돼요.
- 로그아웃하면 그 기기에 내려받은 노트와 연결 정보를 모두 지워요.
