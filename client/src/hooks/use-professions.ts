import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

export type Profession = { id: string; name: string };

export const PROFESSIONS_KEY = ["/api/professions"] as const;

function authHeaders(): HeadersInit {
  const token = localStorage.getItem("token");
  return {
    "Content-Type": "application/json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

/** Lista pública + flag `enabled` (variable PROFESSION_FIELD_ENABLED del servidor). */
export function useProfessions() {
  return useQuery({
    queryKey: PROFESSIONS_KEY,
    queryFn: async (): Promise<{ enabled: boolean; professions: Profession[] }> => {
      const res = await fetch("/api/professions");
      if (!res.ok) return { enabled: false, professions: [] };
      return res.json();
    },
    staleTime: 60_000,
  });
}

export type ProfessionApiError = Error & { code?: string; count?: number };

async function call(url: string, init: RequestInit): Promise<void> {
  const res = await fetch(url, { ...init, headers: authHeaders() });
  if (res.ok) return;
  const body = (await res.json().catch(() => ({}))) as { message?: string; code?: string; count?: number };
  const err: ProfessionApiError = new Error(body.message ?? "Error al guardar");
  err.code = body.code;
  err.count = body.count;
  throw err;
}

export type Resolution = { strategy: "reassign" | "keep"; targetId?: string };

export function useProfessionMutations() {
  const qc = useQueryClient();
  const done = () => qc.invalidateQueries({ queryKey: PROFESSIONS_KEY });
  return {
    create: useMutation({
      mutationFn: (name: string) => call("/api/professions", { method: "POST", body: JSON.stringify({ name }) }),
      onSuccess: done,
    }),
    update: useMutation({
      mutationFn: ({ id, name, resolution }: { id: string; name: string; resolution?: Resolution }) =>
        call(`/api/professions/${encodeURIComponent(id)}`, {
          method: "PATCH",
          body: JSON.stringify({ name, ...resolution }),
        }),
      onSuccess: done,
    }),
    remove: useMutation({
      mutationFn: ({ id, resolution }: { id: string; resolution?: Resolution }) => {
        const q = new URLSearchParams();
        if (resolution) {
          q.set("strategy", resolution.strategy);
          if (resolution.targetId) q.set("targetId", resolution.targetId);
        }
        return call(`/api/professions/${encodeURIComponent(id)}?${q}`, { method: "DELETE" });
      },
      onSuccess: done,
    }),
  };
}

export async function downloadStaffExcel(storeId: number, filters: Record<string, string>): Promise<void> {
  const token = localStorage.getItem("token");
  const qs = new URLSearchParams(filters).toString();
  const res = await fetch(`/api/stores/${storeId}/staff/export${qs ? `?${qs}` : ""}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { message?: string };
    throw new Error(body.message ?? "No se pudo generar el Excel");
  }
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = "usuarios.xlsx";
  a.click();
  URL.revokeObjectURL(url);
}
