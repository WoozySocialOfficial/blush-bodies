import { requireSupabase } from "./supabase";

export type WorkspaceRole = "owner" | "instructor";

export type RemoteWorkspace = {
  id: string;
  name: string;
  role: WorkspaceRole;
};

export type RemoteWorkspaceState<T> = {
  data: T;
  revision: number;
  updatedAt: string;
};

export const listRemoteWorkspaces = async (): Promise<RemoteWorkspace[]> => {
  const client = requireSupabase();
  const { data, error } = await client
    .from("workspace_members")
    .select("role, workspaces!inner(id, name)")
    .order("created_at", { ascending: true });
  if (error) throw error;
  return (data ?? []).map((membership) => {
    const workspace = membership.workspaces as unknown as {
      id: string;
      name: string;
    };
    return {
      id: workspace.id,
      name: workspace.name,
      role: membership.role as WorkspaceRole,
    };
  });
};

const workspaceStateQuery = (workspaceId: string) =>
  requireSupabase().from("workspace_state").select("data, revision, updated_at").eq("workspace_id", workspaceId);

const workspaceStateFromRow = <T>(row: { data: unknown; revision: unknown; updated_at: string }): RemoteWorkspaceState<T> => ({
  data: row.data as T,
  revision: Number(row.revision),
  updatedAt: row.updated_at,
});

export const loadRemoteWorkspaceState = async <T>(workspaceId: string): Promise<RemoteWorkspaceState<T>> => {
  const { data, error } = await workspaceStateQuery(workspaceId).single();
  if (error) throw error;
  return workspaceStateFromRow<T>(data);
};

export const loadRemoteWorkspaceUpdate = async <T>(
  workspaceId: string,
  revision: number,
  signal: AbortSignal,
): Promise<RemoteWorkspaceState<T> | null> => {
  const { data, error } = await workspaceStateQuery(workspaceId).gt("revision", revision).abortSignal(signal).maybeSingle();
  if (error) throw error;
  return data ? workspaceStateFromRow<T>(data) : null;
};

export const saveRemoteWorkspaceState = async <T extends { account?: unknown }>(
  workspaceId: string,
  expectedRevision: number,
  data: T,
): Promise<number> => {
  const client = requireSupabase();
  const { data: revision, error } = await client.rpc("save_workspace_state", {
    p_workspace_id: workspaceId,
    p_expected_revision: expectedRevision,
    // Account details belong to the signed-in profile, separate from shared class data.
    p_data: { ...data, account: {} },
  });
  if (error) throw error;
  return Number(revision);
};

export const acceptWorkspaceInvite = async (
  inviteCode: string,
): Promise<string> => {
  const client = requireSupabase();
  const { data, error } = await client.rpc("accept_workspace_invite", {
    p_token: inviteCode.trim(),
  });
  if (error) throw error;
  return String(data);
};
