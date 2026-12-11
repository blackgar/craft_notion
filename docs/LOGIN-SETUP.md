# 로그인과 공유 페이지 켜기

로그인은 Supabase(이미 실시간 동기화에 쓰는 프로젝트)가 맡고, 노트는 지금처럼 GitHub에 저장돼요.
아래를 한 번만 하면 돼요. 비밀번호와 토큰은 본인이 직접 입력해요.

## 1. GitHub: 저장소와 토큰

저장소 3개를 써요. 모두 비공개(Private)로 만들어요.

| 저장소 | 쓰는 사람 |
|---|---|
| `notes-data` (지금 쓰는 것) | 나 |
| `notes-wife` (새로 만들기, 이름은 자유) | 아내 |
| `notes-shared` (새로 만들기) | 둘 다 |

토큰은 사람마다 하나씩이에요. GitHub → Settings → Developer settings → Personal access tokens → **Fine-grained tokens** → Generate new token.

- **아내용 토큰**: Repository access는 *Only select repositories*로 `notes-wife`, `notes-shared` 두 개만. Permissions → Repository permissions → **Contents: Read and write**.
- **내 토큰**: 지금 쓰는 토큰을 그대로 써도 돼요(내 계정의 저장소를 모두 열 수 있으니 `notes-shared`도 열려요). 새로 만든다면 `notes-data`, `notes-shared`, `notes-data-public`에 Contents: Read and write.

아내용 토큰으로는 `notes-data`를 열 수 없어요. 이것이 두 사람의 개인 페이지를 나누는 실제 장치예요.

## 2. Supabase: 표 만들기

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
```

이 표에는 사람마다 한 줄이 들어가요. 내용(GitHub 토큰과 저장소 이름)은 기기에서 본인 비밀번호로 암호화한 뒤에 올라가서, 표가 통째로 새어도 읽을 수 없어요.

## 3. Supabase: 로그인 설정

- Authentication → Sign In / Providers → **Email**: 켜기. **Allow new users to sign up: 끄기** (두 사람 말고는 가입할 수 없게).
- Authentication → URL Configuration → **Site URL**과 **Redirect URLs**에 `https://blackgar.github.io/craft_notion/` 넣기 (비밀번호 재설정 메일의 링크가 여기로 와요).
- Authentication → Users → **Add user → Create new user**: 두 사람의 이메일과 비밀번호를 넣고 *Auto Confirm User*를 켜요. 비밀번호는 12자 이상으로.

## 4. 앱에 로그인 켜기

`public/auth.json`에 프로젝트 주소와 **publishable** 키를 넣고 배포해요.

```json
{ "url": "https://<프로젝트>.supabase.co", "key": "sb_publishable_…" }
```

publishable 키는 공개돼도 되는 키예요(권한은 위의 표 규칙이 정해요). `secret`/`service_role` 키는 절대 넣지 않아요. 넣어도 앱이 거부해요.

## 5. 처음 로그인

1. 내 기기에서 로그인 → "연결 설정" 화면에서 *이 연결을 그대로 쓰기*를 누르고, 공유 저장소 칸에 `notes-shared`를 넣어요.
2. 아내 기기에서 아내 계정으로 로그인 → "연결 설정"에 아내용 토큰, 개인 저장소 `내계정/notes-wife`, 공유 저장소 `내계정/notes-shared`를 넣어요.
3. 이후에는 어느 기기에서든 이메일과 비밀번호만 넣으면 돼요.

## 알아 둘 점

- 저장소가 모두 내 GitHub 계정에 있으면, 계정 주인은 github.com에서 `notes-wife`를 열어 볼 수 있어요. 앱에서는 서로의 개인 페이지가 내려오지 않아요.
- "보기만 허용"은 앱이 지키는 규칙이에요. 두 토큰 모두 `notes-shared`에 쓸 수 있어서, GitHub에서 직접 고치는 것까지 막지는 못해요.
- 비밀번호를 메일로 재설정하면 보관해 둔 연결 정보를 읽을 수 없게 돼요. 토큰과 저장소 이름을 한 번 다시 넣으면 돼요. 설정에서 "비밀번호 바꾸기"로 바꾸면 그대로 유지돼요.
- 로그아웃하면 그 기기에 내려받은 노트와 연결 정보를 모두 지워요.
