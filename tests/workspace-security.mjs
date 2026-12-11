import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { isSharedWorkspaceSnapshot } from '../src/workspaceBackup.ts';

const db = new PGlite({ extensions: { pgcrypto } });
const owner = '18000000-0000-4000-8000-000000000001';
const instructor = '18000000-0000-4000-8000-000000000002';
const outsideInstructor = '18000000-0000-4000-8000-000000000003';
const sessions = new Map([owner, instructor, outsideInstructor].map((id, index) => [id, `18000000-0000-4000-8000-00000000001${index}`]));
const snapshot = {
  account: { name: 'Test instructor', email: 'owner@example.test' },
  plan: { id: 'plan', status: 'draft', version: 1,
    brief: { program: 'Mat', week: 'Week 1', day: 'Day 1', energy: 'Calm', equipment: ['Mat'] },
    movements: [{ id: 'test-movement', phase: 'Main', title: 'Mat movement', position: 'Standing', duration: 75 }] },
  savedPlans: [],
  schedule: [{ id: 'test-booking', date: '2026-12-04', time: '14:45', status: 'NEEDS PLAN', classType: 'Mat',
    level: 'Beginner', lesson: 'Week 1' }],
  libraryMovements: [{ id: 'test-library', name: 'Mat movement', equipment: 'Mat', position: 'Standing',
    level: 'Beginner', duration: 75, cues: ['Test cue'] }],
  sessionHistory: [], hasActiveDraft: true,
};
const identity = async (id, role = 'authenticated', method = 'password') => {
  await db.exec('reset role');
  await db.query(`select set_config('request.jwt.claim.sub', $1, false),
    set_config('request.jwt.claim.session_id', $2, false),
    set_config('request.jwt.claim.method', $3, false)`, [id ?? '', sessions.get(id) ?? '', method]);
  await db.exec(role === 'authenticated' ? 'set role authenticated' : 'set role anon');
};

try {
  await db.exec(`
    create role authenticated;
    create role anon;
    create schema auth;
    create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb,
      email_confirmed_at timestamptz default now(), is_anonymous boolean not null default false,
      deleted_at timestamptz, banned_until timestamptz);
    create table auth.sessions (id uuid primary key, user_id uuid references auth.users(id) on delete cascade,
      created_at timestamptz not null default now(), not_after timestamptz);
    create function auth.uid() returns uuid language sql stable
      as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    create function auth.jwt() returns jsonb language sql stable
      as $$ select jsonb_build_object('session_id', current_setting('request.jwt.claim.session_id', true),
        'amr', jsonb_build_array(jsonb_build_object('method', current_setting('request.jwt.claim.method', true)))) $$;
    grant usage on schema auth to authenticated, anon;
    alter default privileges in schema public grant select, insert, update, delete on tables to authenticated, anon;
  `);
  const directory = 'supabase/migrations';
  const migrations = readdirSync(directory).filter(file => file.endsWith('.sql')).sort();
  const hardeningStart = migrations.indexOf('202612040001_harden_workspace_access.sql');
  for (const migration of migrations.slice(0, hardeningStart)) await db.exec(readFileSync(`${directory}/${migration}`, 'utf8'));
  for (const [id, email] of [[owner, 'owner@example.test'], [instructor, 'staff@example.test'], [outsideInstructor, 'other@example.test']]) {
    await db.query('insert into auth.users values ($1, $2, $3)', [id, email, { full_name: 'Test user' }]);
    await db.query('insert into auth.sessions(id, user_id) values ($1, $2)', [sessions.get(id), id]);
  }
  const [{ id: workspace }] = (await db.query('select id from public.workspaces where created_by=$1', [owner])).rows;
  await db.query("insert into public.workspace_members(workspace_id,user_id,role) values($1,$2,'instructor')", [workspace, instructor]);
  await db.query('update public.workspace_state set data=$1 where workspace_id=$2', [snapshot, workspace]);
  for (const migration of migrations.slice(hardeningStart)) await db.exec(readFileSync(`${directory}/${migration}`, 'utf8'));
  const [{ public_helpers, anonymous_table_access, anonymous_rpc_access, bypass_rpc_access }] = (await db.query(`
    select to_regprocedure('public.is_workspace_member(uuid)') is not null as public_helpers,
      has_table_privilege('anon', 'public.workspace_state', 'select') as anonymous_table_access,
      has_function_privilege('anon', 'public.delete_my_account()', 'execute') as anonymous_rpc_access,
      has_function_privilege('authenticated', 'app_private.delete_my_account()', 'execute') as bypass_rpc_access
  `)).rows;
  assert.deepEqual([public_helpers, anonymous_table_access, anonymous_rpc_access, bypass_rpc_access], [false, false, false, false]);
  const newUser = '18000000-0000-4000-8000-000000000004';
  await db.query('insert into auth.users values ($1, $2, $3)', [newUser, 'signup@example.test', { full_name: 'New user' }]);
  assert.equal((await db.query('select id from public.workspaces where created_by=$1', [newUser])).rows.length, 1);

  const read = () => db.query('select data, revision from public.workspace_state where workspace_id=$1', [workspace]);
  const save = (revision, data) => db.query('select public.save_workspace_state($1,$2,$3) as result', [workspace, revision, data]);
  await identity(null, 'anon');
  await assert.rejects(read(), { code: '42501' });
  await assert.rejects(save(1, snapshot), { code: '42501' });
  await identity(outsideInstructor);
  assert.equal((await read()).rows.length, 0);
  await assert.rejects(save(1, snapshot), { code: '42501' });
  await identity(instructor, 'authenticated', 'recovery');
  assert.equal((await read()).rows.length, 0);
  await assert.rejects(save(1, snapshot), { code: '42501' });
  await identity(instructor, 'authenticated', 'email/signup');
  assert.equal((await read()).rows.length, 1);
  await identity(instructor);
  const [previous] = (await read()).rows;
  assert.equal(isSharedWorkspaceSnapshot(previous.data), true);
  assert.deepEqual(previous.data.account, {});
  assert.equal(Number(previous.revision), 1);
  const invalidSnapshots = [
    { ...snapshot, savedPlans: [null] },
    { ...snapshot, draftPlans: [null] },
    { ...snapshot, draftPlans: [snapshot.plan, snapshot.plan] },
    { ...snapshot, draftPlans: [{ ...snapshot.plan, status: 'saved' }] },
    { ...snapshot, plan: { ...snapshot.plan, status: 'in progress' } },
    { ...snapshot, schedule: [{ ...snapshot.schedule[0], time: '29:00' }] },
    { ...snapshot, schedule: [{ ...snapshot.schedule[0], date: '2026-02-29' }] },
    { ...snapshot, libraryMovements: [{ ...snapshot.libraryMovements[0], cues: [null] }] },
    { ...snapshot, sessionHistory: [{ total: 1, completed: 2 }] },
    { ...snapshot, recentlyDeleted: [{ id: 'deleted-plan', kind: 'plan', deletedAt: 100, plan: snapshot.plan, assignments: [null] }] },
  ];
  for (const invalid of invalidSnapshots) {
    assert.equal(isSharedWorkspaceSnapshot(invalid), false);
    await assert.rejects(save(1, invalid), { code: '22023' });
  }
  await assert.rejects(save(1, { ...snapshot, extra: 'x'.repeat(8_388_608) }), { code: '22023' });
  await assert.rejects(save(1, JSON.stringify('invalid')), { code: '22023' });
  assert.equal(Number((await read()).rows[0].revision), 1);
  const changed = { ...snapshot, plan: { ...snapshot.plan, version: 2 } };
  const [saved] = (await save(1, changed)).rows;
  assert.equal(Number(saved.result), 2);
  assert.deepEqual((await read()).rows[0].data.account, {});
  await assert.rejects(save(1, snapshot), /Workspace changed on another device/);
  await assert.rejects(db.query('select data from app_private.workspace_previous_state'), { code: '42501' });
  await db.exec('reset role');
  let [retained] = (await db.query('select revision, data from app_private.workspace_previous_state where workspace_id=$1', [workspace])).rows;
  assert.equal(Number(retained.revision), 1);
  assert.deepEqual(retained.data, previous.data);
  await identity(instructor);
  await save(2, changed);
  await db.exec('reset role');
  [retained] = (await db.query('select revision from app_private.workspace_previous_state where workspace_id=$1', [workspace])).rows;
  assert.equal(Number(retained.revision), 1);

  await identity(instructor);
  const twoDrafts = { ...changed, draftPlans: [changed.plan, { ...changed.plan, id: 'other-draft' }] };
  assert.equal(Number((await save(3, twoDrafts)).rows[0].result), 4);
  await assert.rejects(save(4, changed), /Update the app to save a workspace with multiple drafts/);
  assert.deepEqual((await read()).rows[0].data.draftPlans, twoDrafts.draftPlans);

  await identity(owner);
  assert.equal((await db.query('update public.profiles set full_name=$1 where id=$2 returning full_name', ['Updated name', owner])).rows[0].full_name, 'Updated name');
  await assert.rejects(db.query('update public.workspaces set created_by=$1 where id=$2', [instructor, workspace]), { code: '42501' });
  await assert.rejects(db.query("update public.workspace_members set role='instructor' where workspace_id=$1 and user_id=$2", [workspace, owner]), { code: '23514' });
  await assert.rejects(db.query('delete from public.workspace_members where workspace_id=$1 and user_id=$2', [workspace, owner]), { code: '23514' });
  const setRole = (id, role) => db.query('update public.workspace_members set role=$1 where workspace_id=$2 and user_id=$3', [role, workspace, id]);
  await db.transaction(async (tx) => {
    // A deferred check allows the old owner to demote themselves inside a transfer.
    await tx.query("update public.workspace_members set role='owner' where workspace_id=$1 and user_id=$2", [workspace, instructor]);
    await tx.query("update public.workspace_members set role='instructor' where workspace_id=$1 and user_id=$2", [workspace, owner]);
  });
  await identity(instructor);
  await setRole(owner, 'owner');
  await setRole(instructor, 'instructor');
  await identity(owner);
  await assert.rejects(db.query("insert into public.workspace_invites(workspace_id,created_by,expires_at) values($1,$2,now()+interval '8 days')", [workspace,owner]), { code: '23514' });
  const [{ token }] = (await db.query('insert into public.workspace_invites(workspace_id, created_by) values($1,$2) returning token', [workspace, owner])).rows;
  await db.query('select public.accept_workspace_invite($1)', [token]);
  const [{ role }] = (await db.query('select role from public.workspace_members where workspace_id=$1 and user_id=$2', [workspace, owner])).rows;
  assert.equal(role, 'owner');

  await db.exec('reset role');
  await db.query("update auth.sessions set created_at = now() - interval '1 day' where user_id = $1", [owner]);
  await identity(owner);
  await assert.rejects(db.exec('select public.delete_my_account()'), { code: '42501' });
  await db.exec('reset role');
  await db.query('update auth.sessions set created_at = now() where user_id = $1', [owner]);
  await identity(owner, 'authenticated', 'recovery');
  await assert.rejects(db.exec('select public.delete_my_account()'), { code: '42501' });
  await db.exec('reset role');
  await db.query('delete from auth.sessions where user_id = $1', [owner]);
  await identity(owner);
  assert.equal((await read()).rows.length, 0);
  await assert.rejects(save(2, snapshot), { code: '42501' });
  await db.exec('reset role');
  await db.query('insert into auth.sessions(id, user_id) values ($1, $2)', [sessions.get(owner), owner]);
  await db.query("update auth.users set banned_until = now() + interval '1 day' where id = $1", [owner]);
  await identity(owner);
  assert.equal((await read()).rows.length, 0);
  await assert.rejects(save(2, snapshot), { code: '42501' });
  await db.exec('reset role');
  await db.query('update auth.users set banned_until = null, email_confirmed_at = null where id = $1', [owner]);
  await identity(owner);
  assert.equal((await read()).rows.length, 0);
  await db.exec('reset role');
  await db.query('update auth.users set email_confirmed_at = now() where id = $1', [owner]);
  await identity(owner);
  await db.exec('select public.delete_my_account()');
  await identity(instructor);
  assert.equal((await read()).rows.length, 1);
  const [membership] = (await db.query('select role from public.workspace_members where workspace_id=$1 and user_id=$2', [workspace, instructor])).rows;
  assert.equal(membership.role, 'owner');
  await db.exec('reset role');
  assert.equal((await db.query('select id from auth.users where id=$1', [owner])).rows.length, 0);
  console.log('Local PostgreSQL passed workspace validation, revision retention, ownership, invite expiry, access, and account deletion checks.');
} finally {
  await db.close();
}
