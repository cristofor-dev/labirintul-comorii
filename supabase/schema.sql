-- Labirintul Comorii: rezultatele copiilor, centralizate în Supabase.
-- Rulează tot fișierul o dată în Supabase → SQL Editor. Se poate rula din nou fără probleme.
--
-- Cheia publică din site (js/config.js) NU are acces direct la tabele (RLS fără politici).
-- Site-ul lucrează doar prin funcțiile de mai jos:
--   • copiii: sync_student (trimite progresul) și get_student (îl ia pe alt calculator);
--     invention_* pentru invențiile din Misiunea 6 (salvare, târgul clasei, rezolvări);
--   • personalul: funcțiile teacher_* și admin_*, care cer utilizator + parolă.
--
-- Doi tipuri de conturi:
--   • administratorul (utilizator „admin”): vede toate clasele, creează clase și profesori,
--     pune copiii în clase. Parola lui se setează din SQL Editor, după rulare (minim 8 caractere):
--       select public.set_teacher_password('parola-ta-aici');
--   • profesorii (creați de administrator din site): văd rezultatele doar pentru clasele lor.

create extension if not exists pgcrypto with schema extensions;

-- ===================== Tabele =====================

create table if not exists public.classes (
  id   serial primary key,
  name text not null check (length(btrim(name)) between 1 and 40)
);
create unique index if not exists classes_name_key on public.classes (lower(name));

create table if not exists public.teachers (
  id            serial primary key,
  name          text not null check (length(btrim(name)) between 1 and 40),
  password_hash text not null
);
create unique index if not exists teachers_name_key on public.teachers (lower(name));

create table if not exists public.class_teachers (
  class_id   int not null references public.classes (id)  on delete cascade,
  teacher_id int not null references public.teachers (id) on delete cascade,
  primary key (class_id, teacher_id)
);

create table if not exists public.students (
  name       text primary key
             check (length(name) <= 40 and name ~ '^[A-Za-zĂÂÎȘȚăâîșțŞŢşţ]+(-[A-Za-zĂÂÎȘȚăâîșțŞŢşţ]+)*\.[A-Za-zĂÂÎȘȚăâîșțŞŢşţ]$'),
  avatar     jsonb check (avatar is null or length(avatar::text) <= 200),
  worlds     int[] not null default '{1}',
  created_at timestamptz not null default now(),
  last_seen  timestamptz not null default now()
);

create table if not exists public.results (
  name       text not null references public.students (name) on delete cascade on update cascade,
  level_id   int  not null check (level_id between 1 and 500),
  stars      int  not null check (stars between 0 and 3),
  blocks     int  not null check (blocks between 0 and 1000),
  program    jsonb check (program is null or length(program::text) <= 20000),
  done_at    timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (name, level_id)
);

create table if not exists public.teacher (
  id            int primary key default 1 check (id = 1),
  password_hash text not null
);

-- clasa copilului (una singură; fără clasă = null). Dacă se șterge clasa, copilul rămâne fără clasă.
alter table public.students add column if not exists class_id int references public.classes (id) on delete set null;

alter table public.students       enable row level security;
alter table public.results        enable row level security;
alter table public.teacher        enable row level security;
alter table public.classes        enable row level security;
alter table public.teachers       enable row level security;
alter table public.class_teachers enable row level security;
revoke all on public.students, public.results, public.teacher,
              public.classes, public.teachers, public.class_teachers from anon, authenticated;

-- ===================== Copii =====================

-- Profilul unui copil în forma folosită de site: { name, avatar, worlds, lastSeen, progress: { "3": {stars, blocks, program, done} } }
create or replace function public.get_student(p_name text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'name', s.name, 'avatar', s.avatar, 'worlds', to_jsonb(s.worlds),
    'created', s.created_at, 'lastSeen', s.last_seen,
    'progress', coalesce((
      select jsonb_object_agg(r.level_id::text, jsonb_build_object(
        'stars', r.stars, 'blocks', r.blocks, 'program', r.program, 'done', r.done_at))
      from public.results r where r.name = s.name), '{}'::jsonb))
  from public.students s where s.name = p_name
$$;

-- Primește tot progresul copilului și îl unește cu ce e deja salvat:
-- păstrează cele mai multe stele, cel mai scurt program și prima dată când a terminat nivelul.
-- Lumile deschise nu se schimbă de aici; le deschide doar profesorul.
create or replace function public.sync_student(p_name text, p_avatar jsonb, p_progress jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare
  k text;
  v jsonb;
begin
  if p_progress is null or jsonb_typeof(p_progress) <> 'object' then p_progress := '{}'; end if;
  if (select count(*) from jsonb_object_keys(p_progress)) > 500 then
    raise exception 'Prea multe nivele.';
  end if;

  insert into public.students as s (name, avatar) values (p_name, p_avatar)
  on conflict (name) do update set avatar = coalesce(excluded.avatar, s.avatar), last_seen = now();

  for k, v in select key, value from jsonb_each(p_progress) loop
    insert into public.results as r (name, level_id, stars, blocks, program, done_at)
    values (p_name, k::int, (v->>'stars')::int, (v->>'blocks')::int, v->'program',
            least(coalesce((v->>'done')::timestamptz, now()), now()))
    on conflict (name, level_id) do update set
      stars      = greatest(r.stars, excluded.stars),
      blocks     = least(r.blocks, excluded.blocks),
      program    = case when excluded.stars > r.stars or (excluded.stars = r.stars and excluded.blocks <= r.blocks)
                        then excluded.program else r.program end,
      done_at    = least(r.done_at, excluded.done_at),
      updated_at = case when excluded.stars > r.stars or excluded.blocks < r.blocks then now() else r.updated_at end;
  end loop;
end $$;

-- ===================== Personal (administrator + profesori) =====================

-- Funcțiile vechi, cu o singură parolă, sunt înlocuite de cele de mai jos.
drop function if exists public.teacher_check(text);
drop function if exists public.teacher_change_password(text, text);
drop function if exists public.teacher_students(text);
drop function if exists public.teacher_set_world(text, text, int, boolean);
drop function if exists public.teacher_delete_student(text, text);

-- Verifică utilizatorul și parola. Întoarce 0 pentru administrator, altfel id-ul profesorului.
-- Utilizator gol sau „admin” = administratorul.
create or replace function public.staff_check(p_user text, p_password text)
returns int language plpgsql security definer set search_path = public, extensions as $$
declare
  tid int;
begin
  if lower(btrim(coalesce(p_user, ''))) in ('', 'admin') then
    if exists (select 1 from public.teacher t where t.password_hash = crypt(coalesce(p_password, ''), t.password_hash)) then
      return 0;
    end if;
  else
    select t.id into tid from public.teachers t
    where lower(t.name) = lower(btrim(p_user)) and t.password_hash = crypt(coalesce(p_password, ''), t.password_hash);
    if tid is not null then return tid; end if;
  end if;
  perform pg_sleep(1); -- încetinește ghicitul parolei
  raise exception 'Utilizator sau parolă greșită.' using errcode = '28P01';
end $$;

create or replace function public.admin_check(p_user text, p_password text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if public.staff_check(p_user, p_password) <> 0 then
    raise exception 'Doar administratorul poate face asta.' using errcode = '42501';
  end if;
end $$;

-- Administratorul vede totul; profesorul doar clasele lui (clasa null = fără clasă, vizibilă doar administratorului).
create or replace function public.staff_can_see(p_tid int, p_class int)
returns boolean language sql stable security definer set search_path = public as $$
  select p_tid = 0 or exists (select 1 from public.class_teachers ct where ct.teacher_id = p_tid and ct.class_id = p_class)
$$;

-- Doar din SQL Editor (nu e disponibilă din site): parola administratorului.
create or replace function public.set_teacher_password(p_new text)
returns void language plpgsql security definer set search_path = public, extensions as $$
begin
  if length(coalesce(p_new, '')) < 8 then raise exception 'Parola trebuie să aibă cel puțin 8 caractere.'; end if;
  insert into public.teacher (id, password_hash) values (1, crypt(p_new, gen_salt('bf')))
  on conflict (id) do update set password_hash = excluded.password_hash;
end $$;

create or replace function public.staff_change_password(p_user text, p_password text, p_new text)
returns void language plpgsql security definer set search_path = public, extensions as $$
declare
  tid int := public.staff_check(p_user, p_password);
begin
  if length(coalesce(p_new, '')) < 8 then raise exception 'Parola trebuie să aibă cel puțin 8 caractere.'; end if;
  if tid = 0 then
    perform public.set_teacher_password(p_new);
  else
    update public.teachers set password_hash = crypt(p_new, gen_salt('bf')) where id = tid;
  end if;
end $$;

-- Tot ce trebuie panoului: rolul, clasele vizibile, profesorii (doar administrator) și copiii vizibili.
create or replace function public.staff_overview(p_user text, p_password text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  tid int := public.staff_check(p_user, p_password);
begin
  return jsonb_build_object(
    'role', case when tid = 0 then 'admin' else 'teacher' end,
    'name', case when tid = 0 then 'admin' else (select t.name from public.teachers t where t.id = tid) end,
    'classes', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name,
        'teacherIds', coalesce((select jsonb_agg(ct.teacher_id order by ct.teacher_id) from public.class_teachers ct where ct.class_id = c.id), '[]'::jsonb),
        'teachers', coalesce((select jsonb_agg(t.name order by t.name) from public.class_teachers ct
                              join public.teachers t on t.id = ct.teacher_id where ct.class_id = c.id), '[]'::jsonb))
        order by c.name)
      from public.classes c where public.staff_can_see(tid, c.id)), '[]'::jsonb),
    'teachers', case when tid = 0 then coalesce((
      select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name) order by t.name) from public.teachers t), '[]'::jsonb)
      else '[]'::jsonb end,
    'students', coalesce((
      select jsonb_object_agg(s.name, public.get_student(s.name) || jsonb_build_object('classId', s.class_id))
      from public.students s where public.staff_can_see(tid, s.class_id)), '{}'::jsonb));
end $$;

-- Deschide/închide o misiune. p_name = un copil; p_class = o clasă (-1 = copiii fără clasă, null = toate clasele vizibile).
create or replace function public.teacher_set_world(p_user text, p_password text, p_name text, p_world int, p_open boolean, p_class int)
returns void language plpgsql security definer set search_path = public as $$
declare
  tid int := public.staff_check(p_user, p_password);
begin
  update public.students set worlds = case
      when p_open then (select array_agg(distinct w order by w) from unnest(worlds || p_world) w)
      when p_world = 1 then worlds
      else array_remove(worlds, p_world) end
  where (p_name is null or name = p_name)
    and (p_class is null or (p_class = -1 and class_id is null) or class_id = p_class)
    and public.staff_can_see(tid, class_id);
end $$;

create or replace function public.teacher_delete_student(p_user text, p_password text, p_name text)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.admin_check(p_user, p_password);
  delete from public.students where name = p_name;
end $$;

-- ===================== Administrator: clase, profesori, copii =====================

create or replace function public.admin_save_class(p_user text, p_password text, p_id int, p_name text)
returns int language plpgsql security definer set search_path = public as $$
declare
  cid int;
begin
  perform public.admin_check(p_user, p_password);
  if p_id is null then
    insert into public.classes (name) values (btrim(p_name)) returning id into cid;
  else
    update public.classes set name = btrim(p_name) where id = p_id returning id into cid;
  end if;
  return cid;
exception when unique_violation then
  raise exception 'Există deja o clasă cu numele acesta.';
end $$;

create or replace function public.admin_delete_class(p_user text, p_password text, p_id int)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.admin_check(p_user, p_password);
  delete from public.classes where id = p_id;
end $$;

-- Profesor nou (fără id, cu parolă) sau schimbat (cu id; parola se schimbă doar dacă e completată).
create or replace function public.admin_save_teacher(p_user text, p_password text, p_id int, p_name text, p_new_password text)
returns int language plpgsql security definer set search_path = public, extensions as $$
declare
  tid int;
begin
  perform public.admin_check(p_user, p_password);
  if lower(btrim(coalesce(p_name, ''))) in ('', 'admin') then raise exception 'Numele profesorului nu este valid.'; end if;
  if p_id is null or coalesce(p_new_password, '') <> '' then
    if length(coalesce(p_new_password, '')) < 8 then raise exception 'Parola trebuie să aibă cel puțin 8 caractere.'; end if;
  end if;
  if p_id is null then
    insert into public.teachers (name, password_hash) values (btrim(p_name), crypt(p_new_password, gen_salt('bf'))) returning id into tid;
  else
    update public.teachers set name = btrim(p_name),
        password_hash = case when coalesce(p_new_password, '') <> '' then crypt(p_new_password, gen_salt('bf')) else password_hash end
    where id = p_id returning id into tid;
  end if;
  return tid;
exception when unique_violation then
  raise exception 'Există deja un profesor cu numele acesta.';
end $$;

create or replace function public.admin_delete_teacher(p_user text, p_password text, p_id int)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.admin_check(p_user, p_password);
  delete from public.teachers where id = p_id;
end $$;

-- Profesorii unei clase (înlocuiește lista de până acum).
create or replace function public.admin_set_class_teachers(p_user text, p_password text, p_class int, p_teachers int[])
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.admin_check(p_user, p_password);
  delete from public.class_teachers where class_id = p_class;
  insert into public.class_teachers (class_id, teacher_id)
  select p_class, t.id from public.teachers t where t.id = any(coalesce(p_teachers, '{}'));
end $$;

-- Pune copiii în clasă (p_class null = îi scoate din clasă).
-- Misiunile deschise pentru toți colegii din clasă (în afară de p_except); fără colegi, doar prima.
create or replace function public.class_worlds(p_class int, p_except text[])
returns int[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(x.w order by x.w), '{1}') from (
    select distinct unnest(s.worlds) as w from public.students s
    where s.class_id = p_class and not s.name = any(coalesce(p_except, '{}'))) x
  where not exists (
    select 1 from public.students s2
    where s2.class_id = p_class and not s2.name = any(coalesce(p_except, '{}')) and not x.w = any(s2.worlds))
$$;

-- Copiii mutați sau adăugați într-o clasă primesc misiunile deschise deja colegilor.
create or replace function public.join_class_worlds(p_names text[], p_class int)
returns void language plpgsql security definer set search_path = public as $$
declare
  cw int[];
begin
  if p_class is null then return; end if;
  cw := public.class_worlds(p_class, p_names);
  update public.students set worlds = (select array_agg(distinct w order by w) from unnest(worlds || cw) w)
  where name = any(coalesce(p_names, '{}'));
end $$;

create or replace function public.admin_set_student_class(p_user text, p_password text, p_names text[], p_class int)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.admin_check(p_user, p_password);
  update public.students set class_id = p_class where name = any(coalesce(p_names, '{}'));
  perform public.join_class_worlds(p_names, p_class);
end $$;

-- Adaugă copii înainte să intre în joc (apar în clasă; când intră, își găsesc profilul).
create or replace function public.admin_add_students(p_user text, p_password text, p_names text[], p_class int)
returns int language plpgsql security definer set search_path = public as $$
declare
  n text;
  cnt int := 0;
begin
  perform public.admin_check(p_user, p_password);
  if coalesce(array_length(p_names, 1), 0) > 200 then raise exception 'Prea mulți copii deodată.'; end if;
  foreach n in array coalesce(p_names, '{}') loop
    insert into public.students as s (name, class_id) values (n, p_class)
    on conflict (name) do update set class_id = coalesce(excluded.class_id, s.class_id);
    cnt := cnt + 1;
  end loop;
  perform public.join_class_worlds(p_names, p_class);
  return cnt;
end $$;

-- ===================== Misiunea 6: invențiile copiilor =====================
-- Fiecare copil are cel mult o invenție pe atelier (nivelele 51–60). Atelierele 1–9 se salvează ca „draft”
-- (doar pentru copil); atelierul 10 se trimite profesorului („pending”), care o aprobă sau o respinge.
-- Invențiile aprobate apar la „Târgul clasei”, unde colegii din aceeași clasă le pot juca.
-- class_id = clasa autorului la ultima salvare; târgul folosește clasa lui de acum (din students).

create table if not exists public.inventions (
  id         serial primary key,
  author     text not null references public.students (name) on delete cascade on update cascade,
  class_id   int references public.classes (id) on delete set null,
  workshop   int  not null check (workshop between 51 and 60),
  title      text not null check (length(btrim(title)) between 1 and 40),
  data       jsonb not null check (length(data::text) <= 6000),
  status     text not null default 'draft' check (status in ('draft', 'pending', 'approved', 'rejected')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (author, workshop)
);

-- cine a rezolvat invenția cui (un copil o singură dată pe invenție)
create table if not exists public.invention_solves (
  invention_id int  not null references public.inventions (id) on delete cascade,
  solver       text not null references public.students (name) on delete cascade on update cascade,
  solved_at    timestamptz not null default now(),
  primary key (invention_id, solver)
);

-- Misiunea 5: Târgul gândăcilor folosește același tabel, cu workshop = 50 (nivelul 50).
-- Pe o bază mai veche, regula de mai sus era „between 51 and 60”; o înlocuim.
alter table public.inventions drop constraint if exists inventions_workshop_check;
alter table public.inventions add constraint inventions_workshop_check check (workshop between 50 and 60 or workshop = 70);

-- Misiunea 7: Târgul cifrurilor, cu workshop = 70. Drumul cifrat al unei hărți din misiune (nivelele 61–64),
-- cheia cu simbolurile copilului și parola cifrată (Cifrul lui Cezar pe 31 de litere). Parola e scrisă liber,
-- de aceea trece pe la profesor înainte să ajungă la colegi.
create or replace function public.cipher_check(p_data jsonb)
returns void language plpgsql immutable set search_path = public as $$
begin
  if p_data is null or jsonb_typeof(p_data) <> 'object' then raise exception 'Cifru gol.' using errcode = '22023'; end if;
  if length(btrim(coalesce(p_data->>'title', ''))) not between 1 and 40 then
    raise exception 'Numele cifrului trebuie să aibă 1–40 de litere.' using errcode = '22023';
  end if;
  if coalesce((p_data->>'level')::int, 0) not between 61 and 64 then raise exception 'Hartă necunoscută.' using errcode = '22023'; end if;
  if coalesce(p_data->>'word', '') !~ '^[A-ZĂÂÎȘȚ]{1,12}$' or coalesce(p_data->>'secret', '') !~ '^[A-ZĂÂÎȘȚ]{1,12}$' then
    raise exception 'Parola are 1–12 litere.' using errcode = '22023';
  end if;
  if coalesce((p_data->>'shift')::int, 0) not between 1 and 30 then raise exception 'Pașii sunt între 1 și 30.' using errcode = '22023'; end if;
  if jsonb_typeof(p_data->'key') <> 'object' or jsonb_typeof(p_data->'message') <> 'array'
     or jsonb_array_length(p_data->'message') not between 1 and 40 then
    raise exception 'Drumul cifrat nu e bun.' using errcode = '22023';
  end if;
end $$;

alter table public.inventions       enable row level security;
alter table public.invention_solves enable row level security;
revoke all on public.inventions, public.invention_solves from anon, authenticated;

-- Verifică o invenție trimisă din site: doar câmpurile cunoscute, cu lungimile din js/workshop.js.
-- Harta: 4–8 rânduri a câte 5–10 piese din trusă. Personajul: nume ≤ 24, întrebare ≤ 120, 2–3 răspunsuri ≤ 40.
create or replace function public.invention_check(p_data jsonb)
returns void language plpgsql immutable set search_path = public as $$
declare
  g jsonb := p_data->'grid';
  n jsonb := p_data->'npc';
  o jsonb;
  w int;
begin
  if p_data is null or jsonb_typeof(p_data) <> 'object' or g is null or jsonb_typeof(g) <> 'array' then
    raise exception 'Invenție fără hartă.' using errcode = '22023';
  end if;
  if length(btrim(coalesce(p_data->>'title', ''))) not between 1 and 40 then
    raise exception 'Numele invenției trebuie să aibă 1–40 de litere.' using errcode = '22023';
  end if;
  if jsonb_array_length(g) not between 4 and 8 then
    raise exception 'Harta trebuie să aibă 4–8 rânduri.' using errcode = '22023';
  end if;
  w := length(g->>0);
  if w not between 5 and 10 or exists (
       select 1 from jsonb_array_elements(g) r
       where jsonb_typeof(r) <> 'string' or length(r #>> '{}') <> w or (r #>> '{}') !~ '^[.#STPMLABKUOI<>^vCN?kXld]+$') then
    raise exception 'Harta are rânduri greșite.' using errcode = '22023';
  end if;
  if p_data ? 'hide' and p_data->'hide' <> 'null'::jsonb and (jsonb_typeof(p_data->'hide') <> 'array'
       or jsonb_array_length(p_data->'hide') > 2
       or exists (select 1 from jsonb_array_elements_text(p_data->'hide') h where h not in ('k', 'l', '.'))) then
    raise exception 'Căsuțele „?” sunt greșite.' using errcode = '22023';
  end if;
  if p_data->'limit' is not null and p_data->'limit' <> 'null'::jsonb and (jsonb_typeof(p_data->'limit') <> 'number'
       or (p_data->>'limit')::numeric not in (select generate_series(3, 30))) then
    raise exception 'Limita de blocuri trebuie să fie între 3 și 30.' using errcode = '22023';
  end if;
  if n is not null and n <> 'null'::jsonb then
    o := n->'options';
    if jsonb_typeof(n) <> 'object'
       or length(btrim(coalesce(n->>'name', ''))) not between 1 and 24
       or length(btrim(coalesce(n->>'q', ''))) not between 1 and 120
       or length(coalesce(n->>'who', '')) > 8
       or o is null or jsonb_typeof(o) <> 'array' or jsonb_array_length(o) not between 2 and 3
       or exists (select 1 from jsonb_array_elements(o) x where jsonb_typeof(x) <> 'string' or length(btrim(x #>> '{}')) not between 1 and 40)
       or jsonb_typeof(n->'answer') <> 'number' or (n->>'answer')::numeric not in (select generate_series(0, jsonb_array_length(o) - 1)) then
      raise exception 'Personajul are texte greșite sau prea lungi.' using errcode = '22023';
    end if;
  end if;
end $$;

-- Gândacul de la târg (Misiunea 5): numele (1–40), nivelul 41–49 pe a cărui hartă stă, programul stricat
-- (o listă, format compact din js/bugs.js) și 1–2 gândăcei, fiecare cu 1–3 locuri („2”, „0.1”) unde se prinde.
create or replace function public.bug_check(p_data jsonb)
returns void language plpgsql immutable set search_path = public as $$
declare
  b jsonb := p_data->'bugs';
begin
  if p_data is null or jsonb_typeof(p_data) <> 'object' then
    raise exception 'Gândac fără date.' using errcode = '22023';
  end if;
  if length(btrim(coalesce(p_data->>'title', ''))) not between 1 and 40 then
    raise exception 'Numele gândacului trebuie să aibă 1–40 de litere.' using errcode = '22023';
  end if;
  if jsonb_typeof(p_data->'level') <> 'number' or (p_data->>'level')::numeric not in (select generate_series(41, 49)) then
    raise exception 'Harta gândacului e necunoscută.' using errcode = '22023';
  end if;
  if jsonb_typeof(p_data->'program') <> 'array' or jsonb_array_length(p_data->'program') not between 1 and 40 then
    raise exception 'Programul gândacului e greșit.' using errcode = '22023';
  end if;
  if b is null or jsonb_typeof(b) <> 'array' or jsonb_array_length(b) not between 1 and 2 or exists (
       select 1 from jsonb_array_elements(b) x
       where jsonb_typeof(x) <> 'array' or jsonb_array_length(x) not between 1 and 3
          or exists (select 1 from jsonb_array_elements(x) y where jsonb_typeof(y) <> 'string' or (y #>> '{}') !~ '^[0-9]{1,2}(\.[0-9]{1,2}){0,3}$')) then
    raise exception 'Gândăceii sunt greșiți.' using errcode = '22023';
  end if;
end $$;

-- Copilul își salvează invenția (una pe atelier). O invenție schimbată la atelierul 10 se trimite din nou
-- profesorului („pending”), chiar dacă fusese aprobată. Rezolvările colegilor rămân.
create or replace function public.invention_save(p_name text, p_workshop int, p_data jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  st text := case when p_workshop in (50, 60, 70) then 'pending' else 'draft' end;
  cls int;
  r public.inventions;
begin
  if p_workshop not between 50 and 60 and p_workshop <> 70 then raise exception 'Atelier necunoscut.' using errcode = '22023'; end if;
  if p_workshop = 50 then perform public.bug_check(p_data); elsif p_workshop = 70 then perform public.cipher_check(p_data); else perform public.invention_check(p_data); end if;
  insert into public.students (name) values (p_name) on conflict (name) do nothing;
  select class_id into cls from public.students where name = p_name;
  insert into public.inventions as i (author, class_id, workshop, title, data, status)
  values (p_name, cls, p_workshop, btrim(p_data->>'title'), p_data, st)
  on conflict (author, workshop) do update set
    class_id = excluded.class_id, title = excluded.title, data = excluded.data,
    status = excluded.status, updated_at = now()
  returning * into r;
  return jsonb_build_object('id', r.id, 'status', r.status);
end $$;

-- Târgul clasei: invențiile aprobate ale colegilor din aceeași clasă (fără ale copilului).
create or replace function public.invention_fair(p_name text)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', i.id, 'workshop', i.workshop, 'author', i.author, 'title', i.title, 'data', i.data,
      'solved', exists (select 1 from public.invention_solves v where v.invention_id = i.id and v.solver = p_name))
    order by i.updated_at desc), '[]'::jsonb)
  from public.inventions i
  join public.students a on a.name = i.author
  join public.students me on me.name = p_name
  where i.workshop in (50, 60, 70) and i.status = 'approved' and i.author <> p_name
    and a.class_id is not distinct from me.class_id
$$;

-- Copilul a rezolvat invenția unui coleg (doar una aprobată, din clasa lui, care nu e a lui).
create or replace function public.invention_solve(p_name text, p_id int)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  if not exists (
    select 1 from public.inventions i
    join public.students a on a.name = i.author
    join public.students me on me.name = p_name
    where i.id = p_id and i.workshop in (50, 60, 70) and i.status = 'approved' and i.author <> p_name
      and a.class_id is not distinct from me.class_id) then
    return false;
  end if;
  insert into public.invention_solves (invention_id, solver) values (p_id, p_name) on conflict do nothing;
  return true;
end $$;

-- Invențiile copilului, cu starea și câți colegi le-au rezolvat, plus câte invenții ale colegilor a rezolvat el.
create or replace function public.invention_mine(p_name text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'inventions', coalesce((select jsonb_agg(jsonb_build_object(
        'id', i.id, 'workshop', i.workshop, 'title', i.title, 'data', i.data, 'status', i.status,
        'solvers', (select count(*) from public.invention_solves v where v.invention_id = i.id),
        'updated', i.updated_at) order by i.workshop)
      from public.inventions i where i.author = p_name), '[]'::jsonb),
    'solved', (select count(*) from public.invention_solves v join public.inventions i on i.id = v.invention_id
               where v.solver = p_name and i.workshop = 60),
    'solvedBugs', (select count(*) from public.invention_solves v join public.inventions i on i.id = v.invention_id
               where v.solver = p_name and i.workshop = 50),
    'solvedCiphers', (select count(*) from public.invention_solves v join public.inventions i on i.id = v.invention_id
               where v.solver = p_name and i.workshop = 70))
$$;

-- Profesorul: invențiile trimise la târg (atelierul 10) din clasele lui.
create or replace function public.staff_inventions(p_user text, p_password text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  tid int := public.staff_check(p_user, p_password);
begin
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', i.id, 'author', i.author, 'classId', s.class_id, 'title', i.title, 'data', i.data,
      'status', i.status, 'updated', i.updated_at,
      'solvers', (select count(*) from public.invention_solves v where v.invention_id = i.id))
    order by (i.status = 'pending') desc, i.updated_at desc)
    from public.inventions i join public.students s on s.name = i.author
    where i.workshop in (50, 60, 70) and i.status <> 'draft' and public.staff_can_see(tid, s.class_id)), '[]'::jsonb);
end $$;

create or replace function public.staff_invention_status(p_user text, p_password text, p_id int, p_status text)
returns void language plpgsql security definer set search_path = public as $$
declare
  tid int := public.staff_check(p_user, p_password);
begin
  if p_status not in ('approved', 'rejected', 'pending') then
    raise exception 'Stare necunoscută.' using errcode = '22023';
  end if;
  update public.inventions i set status = p_status, updated_at = now()
  from public.students s
  where i.id = p_id and i.workshop in (50, 60, 70) and s.name = i.author and public.staff_can_see(tid, s.class_id);
  if not found then raise exception 'Invenția nu există sau nu e într-o clasă a ta.' using errcode = '42501'; end if;
end $$;

-- Profesorul corectează textele (numele invenției, al personajului, întrebarea și răspunsurile).
-- Harta și răspunsul corect rămân ale copilului.
create or replace function public.staff_invention_edit(p_user text, p_password text, p_id int,
  p_title text, p_npc_name text, p_question text, p_options text[])
returns void language plpgsql security definer set search_path = public as $$
declare
  tid int := public.staff_check(p_user, p_password);
  d jsonb;
begin
  select i.data into d from public.inventions i join public.students s on s.name = i.author
  where i.id = p_id and i.workshop = 60 and public.staff_can_see(tid, s.class_id);
  if d is null then raise exception 'Invenția nu există sau nu e într-o clasă a ta.' using errcode = '42501'; end if;
  d := jsonb_set(d, '{title}', to_jsonb(btrim(coalesce(p_title, ''))));
  if d->'npc' is not null and d->'npc' <> 'null'::jsonb then
    if coalesce(array_length(p_options, 1), 0) <> jsonb_array_length(d->'npc'->'options') then
      raise exception 'Numărul de răspunsuri nu se schimbă.' using errcode = '22023';
    end if;
    d := jsonb_set(d, '{npc,name}', to_jsonb(btrim(coalesce(p_npc_name, ''))));
    d := jsonb_set(d, '{npc,q}', to_jsonb(btrim(coalesce(p_question, ''))));
    d := jsonb_set(d, '{npc,options}', (select jsonb_agg(btrim(x)) from unnest(p_options) x));
  end if;
  perform public.invention_check(d);
  update public.inventions set data = d, title = d->>'title', updated_at = now() where id = p_id;
end $$;

-- ===================== Misiunea 8: Turneul strategilor =====================

-- Recordul clasei la nivelul 80, fără nume. La Misiunea 8, results.blocks = energia consumată, deci minimul e cel mai bun.
-- 20 = energia consumată de cel mai bun plan posibil; orice sub atât nu poate fi adevărat și nu se numără.
create or replace function public.tournament_record(p_name text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('used', min(r.blocks), 'players', count(*))
  from public.results r
  join public.students s on s.name = r.name
  join public.students me on me.name = p_name
  where r.level_id = 80 and r.blocks >= 20
    and (s.name = p_name or s.class_id = me.class_id)
$$;

-- ===================== Drepturi =====================

revoke all on function
  public.get_student(text), public.sync_student(text, jsonb, jsonb),
  public.staff_check(text, text), public.admin_check(text, text), public.staff_can_see(int, int),
  public.set_teacher_password(text), public.staff_change_password(text, text, text),
  public.staff_overview(text, text), public.teacher_set_world(text, text, text, int, boolean, int),
  public.teacher_delete_student(text, text, text),
  public.admin_save_class(text, text, int, text), public.admin_delete_class(text, text, int),
  public.admin_save_teacher(text, text, int, text, text), public.admin_delete_teacher(text, text, int),
  public.admin_set_class_teachers(text, text, int, int[]), public.admin_set_student_class(text, text, text[], int),
  public.admin_add_students(text, text, text[], int),
  public.class_worlds(int, text[]), public.join_class_worlds(text[], int),
  public.invention_check(jsonb), public.bug_check(jsonb), public.invention_save(text, int, jsonb), public.invention_fair(text),
  public.invention_solve(text, int), public.invention_mine(text), public.staff_inventions(text, text), public.tournament_record(text),
  public.staff_invention_status(text, text, int, text), public.staff_invention_edit(text, text, int, text, text, text, text[])
from public, anon, authenticated;

grant execute on function
  public.get_student(text), public.sync_student(text, jsonb, jsonb),
  public.staff_change_password(text, text, text), public.staff_overview(text, text),
  public.teacher_set_world(text, text, text, int, boolean, int), public.teacher_delete_student(text, text, text),
  public.admin_save_class(text, text, int, text), public.admin_delete_class(text, text, int),
  public.admin_save_teacher(text, text, int, text, text), public.admin_delete_teacher(text, text, int),
  public.admin_set_class_teachers(text, text, int, int[]), public.admin_set_student_class(text, text, text[], int),
  public.admin_add_students(text, text, text[], int),
  public.invention_save(text, int, jsonb), public.invention_fair(text), public.invention_solve(text, int),
  public.invention_mine(text), public.staff_inventions(text, text), public.tournament_record(text),
  public.staff_invention_status(text, text, int, text), public.staff_invention_edit(text, text, int, text, text, text, text[])
to anon, authenticated;
