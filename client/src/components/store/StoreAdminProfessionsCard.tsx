import { useState } from "react";
import { AlertTriangle, Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import {
  useProfessionMutations,
  useProfessions,
  type Profession,
  type ProfessionApiError,
  type Resolution,
} from "@/hooks/use-professions";
import { storeAdminFieldClass, storeAdminSectionCardClass } from "@/components/store/store-admin-ui";

type Dialogs =
  | { mode: "rename"; profession: Profession; name: string }
  | { mode: "confirmDelete"; profession: Profession }
  | { mode: "inUse"; action: "edit" | "delete"; profession: Profession; name: string; count: number };

/** Gestión de profesiones (solo administrador) dentro de la pantalla Usuarios. */
export function StoreAdminProfessionsCard() {
  const { toast } = useToast();
  const { data } = useProfessions();
  const { create, update, remove } = useProfessionMutations();
  const professions = data?.professions ?? [];
  const [newName, setNewName] = useState("");
  const [dialog, setDialog] = useState<Dialogs | null>(null);
  const [targetId, setTargetId] = useState("");
  const busy = create.isPending || update.isPending || remove.isPending;

  const fail = (e: unknown) =>
    toast({ variant: "destructive", title: "No se pudo guardar", description: e instanceof Error ? e.message : "Error" });

  async function add() {
    try {
      await create.mutateAsync(newName);
      setNewName("");
    } catch (e) {
      fail(e);
    }
  }

  async function run(action: "edit" | "delete", profession: Profession, name: string, resolution?: Resolution) {
    try {
      if (action === "edit") await update.mutateAsync({ id: profession.id, name, resolution });
      else await remove.mutateAsync({ id: profession.id, resolution });
      setDialog(null);
      setTargetId("");
      toast({ title: action === "edit" ? "Profesión actualizada" : "Profesión eliminada" });
    } catch (e) {
      const err = e as ProfessionApiError;
      if (err.code === "PROFESSION_IN_USE") {
        setTargetId("");
        setDialog({ mode: "inUse", action, profession, name, count: err.count ?? 0 });
      } else {
        fail(e);
      }
    }
  }

  const inUse = dialog?.mode === "inUse" ? dialog : null;
  const targets = inUse ? professions.filter((p) => p.id !== inUse.profession.id) : [];

  return (
    <Card className={storeAdminSectionCardClass}>
      <CardHeader>
        <CardTitle className="font-display">Profesiones</CardTitle>
        <CardDescription>Lista que aparece en el registro de usuarios.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void add();
          }}
        >
          <Input
            placeholder="Nueva profesión"
            className={storeAdminFieldClass}
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
          />
          <Button type="submit" disabled={busy || newName.trim().length < 2}>
            <Plus className="mr-1 h-4 w-4" /> Agregar
          </Button>
        </form>

        <ul className="divide-y divide-border/70 rounded-2xl border border-border/70">
          {professions.map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-2 px-4 py-2">
              <span className="truncate text-sm">{p.name}</span>
              <span className="flex gap-1">
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  aria-label={`Editar ${p.name}`}
                  onClick={() => setDialog({ mode: "rename", profession: p, name: p.name })}
                >
                  <Pencil className="h-4 w-4" />
                </Button>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  aria-label={`Eliminar ${p.name}`}
                  onClick={() => setDialog({ mode: "confirmDelete", profession: p })}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </span>
            </li>
          ))}
        </ul>
      </CardContent>

      <Dialog open={dialog?.mode === "rename"} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Editar profesión</DialogTitle>
          </DialogHeader>
          {dialog?.mode === "rename" ? (
            <Input
              value={dialog.name}
              onChange={(e) => setDialog({ ...dialog, name: e.target.value })}
              className={storeAdminFieldClass}
            />
          ) : null}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialog(null)}>
              Cancelar
            </Button>
            <Button
              disabled={busy || (dialog?.mode === "rename" && dialog.name.trim().length < 2)}
              onClick={() => dialog?.mode === "rename" && void run("edit", dialog.profession, dialog.name)}
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : "Guardar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={dialog?.mode === "confirmDelete"} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Eliminar profesión</DialogTitle>
            <DialogDescription>
              {dialog?.mode === "confirmDelete" ? `¿Eliminar "${dialog.profession.name}"?` : null}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialog(null)}>
              Cancelar
            </Button>
            <Button
              variant="destructive"
              disabled={busy}
              onClick={() => dialog?.mode === "confirmDelete" && void run("delete", dialog.profession, "")}
            >
              Eliminar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={inUse !== null} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-amber-500" /> Ya hay usuarios con esta profesión
            </DialogTitle>
            <DialogDescription>
              {inUse
                ? `${inUse.count} usuario(s) tienen "${inUse.profession.name}". ¿Qué quieres hacer con ellos?`
                : null}
            </DialogDescription>
          </DialogHeader>
          {inUse ? (
            <div className="space-y-4">
              <div className="space-y-2 rounded-xl border border-border/70 p-3">
                <p className="text-sm font-medium">
                  {inUse.action === "edit" ? "Editar y pasarlos a otra profesión" : "Eliminar y pasarlos a otra profesión"}
                </p>
                <Select value={targetId} onValueChange={setTargetId}>
                  <SelectTrigger className={storeAdminFieldClass}>
                    <SelectValue placeholder="Selecciona la nueva profesión" />
                  </SelectTrigger>
                  <SelectContent>
                    {targets.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button
                  className="w-full"
                  disabled={busy || !targetId}
                  onClick={() => void run(inUse.action, inUse.profession, inUse.name, { strategy: "reassign", targetId })}
                >
                  {inUse.action === "edit" ? "Editar y reasignar" : "Eliminar y reasignar"}
                </Button>
              </div>
              <Button
                variant={inUse.action === "delete" ? "destructive" : "secondary"}
                className="w-full"
                disabled={busy}
                onClick={() => void run(inUse.action, inUse.profession, inUse.name, { strategy: "keep" })}
              >
                {inUse.action === "edit"
                  ? "Editar y que conserven la profesión editada"
                  : "Eliminar y que conserven la profesión eliminada"}
              </Button>
              <Button variant="outline" className="w-full" onClick={() => setDialog(null)}>
                Cancelar
              </Button>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </Card>
  );
}
