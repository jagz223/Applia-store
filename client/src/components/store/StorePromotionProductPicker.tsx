import { useEffect, useMemo, useState } from "react";
import { Loader2, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NumberField } from "@/components/ui/number-field";
import { Label } from "@/components/ui/label";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useStoreProductPickerSearch } from "@/hooks/use-store-products";

export type SelectedPromotionProduct = {
  id: number;
  name: string;
  quantity: number;
  /** Metros por caja; si existe, la cantidad son metros y avanza de caja en caja. */
  boxSize?: number | null;
  status: "active" | "inactive";
};

type StorePromotionProductPickerProps = {
  storeId: number;
  selected: SelectedPromotionProduct[];
  onChange: (next: SelectedPromotionProduct[]) => void;
  disabled?: boolean;
};

export function StorePromotionProductPicker({
  storeId,
  selected,
  onChange,
  disabled,
}: StorePromotionProductPickerProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedSearch(search.trim()), 250);
    return () => window.clearTimeout(t);
  }, [search]);

  const { data: options = [], isFetching } = useStoreProductPickerSearch(storeId, debouncedSearch);
  const selectedIds = useMemo(() => new Set(selected.map((s) => s.id)), [selected]);

  const filtered = useMemo(
    () => options.filter((opt) => !selectedIds.has(opt.id)),
    [options, selectedIds],
  );

  function add(item: { id: number; name: string; boxSize?: number | null }) {
    if (selectedIds.has(item.id)) return;
    const boxSize = item.boxSize && item.boxSize > 0 ? item.boxSize : null;
    onChange([
      ...selected,
      { id: item.id, name: item.name, quantity: boxSize ?? 1, boxSize, status: "active" },
    ]);
    setSearch("");
  }

  function remove(id: number) {
    onChange(selected.filter((s) => s.id !== id));
  }

  function setQuantity(id: number, raw: string) {
    const boxSize = selected.find((s) => s.id === id)?.boxSize;
    // Por caja se admiten decimales (metros); el servidor los ajusta a múltiplos de caja al guardar.
    const parsed = boxSize ? Number.parseFloat(raw) : Number.parseInt(raw, 10);
    const quantity = Number.isFinite(parsed) && parsed > 0 ? Math.min(parsed, 9999) : boxSize || 1;
    onChange(selected.map((s) => (s.id === id ? { ...s, quantity } : s)));
  }

  return (
    <div className="space-y-2">
      <Label>Productos de la promoción</Label>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="outline"
            className="w-full justify-start font-normal"
            disabled={disabled || isFetching}
          >
            <Search className="h-4 w-4 mr-2 shrink-0 text-muted-foreground" />
            Buscar y añadir productos…
          </Button>
        </PopoverTrigger>
        <PopoverContent layer="modal" className="w-[var(--radix-popover-trigger-width)] p-0" align="start">
          <div className="p-2 border-b border-border">
            <Input
              placeholder="Escribe para filtrar…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              autoFocus
            />
          </div>
          <Command shouldFilter={false}>
            <CommandList className="max-h-56">
              {isFetching ? (
                <div className="py-6 flex justify-center">
                  <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                </div>
              ) : filtered.length === 0 ? (
                <CommandEmpty>{search.trim() ? "Sin coincidencias" : "No hay más productos disponibles"}</CommandEmpty>
              ) : (
                <CommandGroup>
                  {filtered.map((item) => (
                    <CommandItem key={item.id} value={String(item.id)} onSelect={() => add(item)}>
                      {item.name}
                    </CommandItem>
                  ))}
                </CommandGroup>
              )}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>

      {selected.length > 0 ? (
        <ul className="rounded-lg border border-border divide-y divide-border">
          {selected.map((item) => (
            <li key={item.id} className="flex items-center gap-2 px-3 py-2 text-sm">
              <span className="truncate flex-1 min-w-0">{item.name}</span>
              <div className="flex items-center gap-1.5 shrink-0">
                <Label htmlFor={`promo-qty-${item.id}`} className="sr-only">
                  Cantidad de {item.name}
                </Label>
                <NumberField
                  id={`promo-qty-${item.id}`}
                  min={item.boxSize || 1}
                  max={9999}
                  step={String(item.boxSize || 1)}
                  className="h-8 w-[5.5rem]"
                  value={item.quantity}
                  disabled={disabled}
                  onChange={(next) => setQuantity(item.id, next)}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className="h-8 w-8 shrink-0 rounded-full border-destructive/30 text-destructive hover:bg-destructive/10 hover:text-destructive"
                  aria-label={`Quitar ${item.name}`}
                  disabled={disabled}
                  onClick={() => remove(item.id)}
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-muted-foreground">Ningún producto seleccionado.</p>
      )}
    </div>
  );
}
