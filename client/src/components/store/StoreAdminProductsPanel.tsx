import { useEffect, useMemo, useState } from "react";
import { isStoreImportCatalogEnabled } from "@/lib/store-runtime-flags";
import { Link } from "wouter";
import { Check, ChevronDown, Eye, FileSpreadsheet, Loader2, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  useDeleteStoreProduct,
  useStoreProductsPage,
  useUpdateStoreProduct,
  type StoreProductSummary,
} from "@/hooks/use-store-products";
import { useStoreCategories } from "@/hooks/use-store-categories";
import { useStoreSubcategories } from "@/hooks/use-store-subcategories";
import { StoreProductFormDialog } from "@/components/store/StoreProductFormDialog";
import { StoreProductDetailDialog } from "@/components/store/StoreProductDetailDialog";
import { StoreProductDualImage } from "@/components/store/StoreProductDualImage";
import { StoreAdminListPagination } from "@/components/store/StoreAdminListPagination";
import { useStoreAdminListPageSize } from "@/hooks/use-store-admin-list-page-size";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useToast } from "@/hooks/use-toast";
import { useUpdateStore } from "@/hooks/use-store-settings";
import { cn } from "@/lib/utils";
import { storeProductHasShowcaseImage } from "@shared/store-schema";
import { storeAdminFieldClass, storeAdminSectionCardClass } from "@/components/store/store-admin-ui";
import {
  STORE_CURRENCY_USD_ID,
  currencyLabelForId,
  type StoreCurrencyExtra,
} from "@shared/store-currency-schema";
import { priceWithIva } from "@shared/store-price-iva";

function formatPrice(value: number, currencyLabel?: string) {
  const amount = new Intl.NumberFormat("es-VE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
  return currencyLabel ? `${amount} ${currencyLabel}` : amount;
}

function parseOptionalAmount(raw: string): number | null {
  const t = raw.trim().replace(",", ".");
  if (!t) return null;
  const n = Number.parseFloat(t);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function productCodigoLabel(product: StoreProductSummary): string {
  const codigo = product.codigo?.trim();
  return codigo || "Sin código";
}

function productPriceWithIva(product: StoreProductSummary): number {
  return typeof product.priceWithIva === "number" && Number.isFinite(product.priceWithIva)
    ? product.priceWithIva
    : priceWithIva(product.price);
}

/** Select con búsqueda por escritura (Popover + Command), para listas largas de filtros. */
function FilterCombobox({
  value,
  onChange,
  allLabel,
  options,
  ariaLabel,
  placeholder,
}: {
  value: string;
  onChange: (value: string) => void;
  allLabel: string;
  options: { value: string; label: string }[];
  ariaLabel: string;
  placeholder: string;
}) {
  const [open, setOpen] = useState(false);
  const selectedLabel = options.find((o) => o.value === value)?.label ?? allLabel;
  const pick = (next: string) => {
    onChange(next);
    setOpen(false);
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          role="combobox"
          aria-expanded={open}
          aria-label={ariaLabel}
          className={cn(
            storeAdminFieldClass,
            "flex items-center justify-between gap-2 border text-left text-sm focus-visible:outline-none",
          )}
        >
          <span className="truncate">{selectedLabel}</span>
          <ChevronDown className="h-4 w-4 shrink-0 opacity-50" aria-hidden />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[var(--radix-popover-trigger-width)] min-w-[14rem] p-0">
        <Command>
          <CommandInput placeholder={placeholder} />
          <CommandList className="max-h-64">
            <CommandEmpty>Sin coincidencias.</CommandEmpty>
            <CommandGroup>
              <CommandItem value={`__all__ ${allLabel}`} onSelect={() => pick("all")}>
                <Check className={cn("mr-2 h-4 w-4", value === "all" ? "opacity-100" : "opacity-0")} />
                {allLabel}
              </CommandItem>
              {options.map((o) => (
                <CommandItem key={o.value} value={`${o.label} #${o.value}`} onSelect={() => pick(o.value)}>
                  <Check className={cn("mr-2 h-4 w-4", value === o.value ? "opacity-100" : "opacity-0")} />
                  {o.label}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

function ProductThumbnail({ imageUrls }: { imageUrls: string[] }) {
  const primary = imageUrls[0]?.trim();
  const hasMore = Boolean(primary) && imageUrls.slice(1).some((u) => u?.trim() && u.trim() !== primary);
  return (
    <div className="relative h-12 w-12 shrink-0">
      <StoreProductDualImage
        primaryUrl={primary}
        frameClassName={cn("h-12 w-12 rounded-md border border-border", primary && "bg-white")}
        placeholderClassName="bg-muted/40 text-muted-foreground border-dashed"
      />
      {hasMore ? (
        <span
          className="absolute -bottom-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full bg-primary text-primary-foreground shadow"
          title="Tiene más de una imagen"
          aria-label="Tiene más de una imagen"
        >
          <Plus className="h-3 w-3" strokeWidth={3} aria-hidden />
        </span>
      ) : null}
    </div>
  );
}

function ImportToggle({
  storeId,
  product,
}: {
  storeId: number;
  product: StoreProductSummary;
}) {
  const { toast } = useToast();
  const updateMutation = useUpdateStoreProduct(storeId);
  const [checked, setChecked] = useState(product.isToImport === true);
  const busy = updateMutation.isPending && updateMutation.variables?.productId === product.id;

  useEffect(() => {
    setChecked(product.isToImport === true);
  }, [product.id, product.isToImport]);

  async function handleChange(next: boolean) {
    const prev = checked;
    setChecked(next);
    try {
      await updateMutation.mutateAsync({
        productId: product.id,
        body: { isToImport: next },
      });
      toast({
        title: next ? "Marcado para importar" : "Producto de tienda normal",
        description: next
          ? `«${product.name}» aparece en el catálogo para importar.`
          : `«${product.name}» vuelve a la vitrina normal.`,
      });
    } catch (e) {
      setChecked(prev);
      toast({
        variant: "destructive",
        title: "No se pudo actualizar",
        description: e instanceof Error ? e.message : "Error desconocido",
      });
    }
  }

  return (
    <div
      className="flex items-center gap-2"
      title="Productos que la tienda trae de otro país o tienda bajo pedido"
    >
      <Switch
        id={`import-${product.id}`}
        checked={checked}
        disabled={busy}
        onCheckedChange={(v) => void handleChange(v)}
        aria-label={`Es para importar ${product.name}`}
      />
      <Label
        htmlFor={`import-${product.id}`}
        className={cn("text-xs cursor-pointer whitespace-nowrap", busy && "opacity-60")}
      >
        {busy ? "Guardando…" : checked ? "Para importar" : "Tienda"}
      </Label>
    </div>
  );
}

function ShowcaseToggle({
  storeId,
  product,
  showcaseOnlyWithImage,
}: {
  storeId: number;
  product: StoreProductSummary;
  showcaseOnlyWithImage: boolean;
}) {
  const { toast } = useToast();
  const updateMutation = useUpdateStoreProduct(storeId);
  const [checked, setChecked] = useState(product.showOnShowcase !== false);
  const busy = updateMutation.isPending && updateMutation.variables?.productId === product.id;

  useEffect(() => {
    setChecked(product.showOnShowcase !== false);
  }, [product.id, product.showOnShowcase]);

  async function handleChange(next: boolean) {
    if (next && product.hasStock === true && (product.stock ?? 0) <= 0) {
      toast({
        variant: "destructive",
        title: "No hay stock de este producto",
      });
      return;
    }
    const prev = checked;
    setChecked(next);
    try {
      await updateMutation.mutateAsync({
        productId: product.id,
        body: { showOnShowcase: next },
      });
      const missingImage = next && showcaseOnlyWithImage && !storeProductHasShowcaseImage(product);
      toast({
        title: next ? (missingImage ? "Marcado en vitrina" : "Visible en vitrina") : "Oculto en vitrina",
        description: next
          ? missingImage
            ? `«${product.name}» sigue marcado, pero no se verá en la vitrina hasta que tenga imagen.`
            : `«${product.name}» se mostrará en la tienda pública.`
          : `«${product.name}» ya no aparece en la vitrina.`,
      });
    } catch (e) {
      setChecked(prev);
      const msg = e instanceof Error ? e.message : "Error desconocido";
      toast({
        variant: "destructive",
        title: msg.includes("stock") ? "No hay stock de este producto" : "No se pudo actualizar",
        description: msg.includes("stock") ? undefined : msg,
      });
    }
  }

  return (
    <div className="flex items-center gap-2">
      <Switch
        id={`showcase-${product.id}`}
        checked={checked}
        disabled={busy}
        onCheckedChange={(v) => void handleChange(v)}
        aria-label={`Mostrar ${product.name} en vitrina`}
      />
      <Label
        htmlFor={`showcase-${product.id}`}
        className={cn("text-xs cursor-pointer whitespace-nowrap", busy && "opacity-60")}
      >
        {busy ? "Guardando…" : checked ? "En vitrina" : "Oculto"}
      </Label>
    </div>
  );
}

function ProductRowActions({
  onDetail,
  onEdit,
  onDelete,
}: {
  onDetail: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  return (
    <div className="flex flex-wrap justify-end gap-1">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="h-8 w-8"
        aria-label="Ver detalle"
        onClick={onDetail}
      >
        <Eye className="h-4 w-4" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="h-8 w-8"
        aria-label="Editar"
        onClick={onEdit}
      >
        <Pencil className="h-4 w-4" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="h-8 w-8 text-destructive hover:text-destructive"
        aria-label="Eliminar"
        onClick={onDelete}
      >
        <Trash2 className="h-4 w-4" />
      </Button>
    </div>
  );
}

const showImportCatalog = isStoreImportCatalogEnabled();

export function StoreAdminProductsPanel({
  storeId,
  slug,
  currencyAcceptedPaymentIds,
  currencyExtras,
  currencyVisualId,
  showcaseOnlyWithImage = false,
}: {
  storeId: number;
  slug: string;
  currencyAcceptedPaymentIds?: string[];
  currencyExtras?: StoreCurrencyExtra[];
  currencyVisualId?: string;
  showcaseOnlyWithImage?: boolean;
}) {
  const { toast } = useToast();
  const updateStore = useUpdateStore(storeId, slug);
  const [onlyWithImage, setOnlyWithImage] = useState(showcaseOnlyWithImage);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [codigoSearch, setCodigoSearch] = useState("");
  const [debouncedCodigo, setDebouncedCodigo] = useState("");
  const [categoryId, setCategoryId] = useState<string>("all");
  const [subcategoryId, setSubcategoryId] = useState<string>("all");
  const [importFilter, setImportFilter] = useState<"all" | "import" | "retail">("all");
  const [imageFilter, setImageFilter] = useState<"all" | "with" | "without">("all");
  const [showcaseFilter, setShowcaseFilter] = useState<"all" | "shown" | "hidden">("all");
  const [priceMinInput, setPriceMinInput] = useState("");
  const [priceMaxInput, setPriceMaxInput] = useState("");
  const [priceIvaMinInput, setPriceIvaMinInput] = useState("");
  const [priceIvaMaxInput, setPriceIvaMaxInput] = useState("");
  const [debouncedPriceMin, setDebouncedPriceMin] = useState<number | null>(null);
  const [debouncedPriceMax, setDebouncedPriceMax] = useState<number | null>(null);
  const [debouncedPriceIvaMin, setDebouncedPriceIvaMin] = useState<number | null>(null);
  const [debouncedPriceIvaMax, setDebouncedPriceIvaMax] = useState<number | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useStoreAdminListPageSize();

  useEffect(() => {
    setOnlyWithImage(showcaseOnlyWithImage);
  }, [showcaseOnlyWithImage]);

  useEffect(() => {
    setPage(1);
  }, [pageSize]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      setDebouncedSearch(search.trim());
      setDebouncedCodigo(codigoSearch.trim());
      setPage(1);
    }, 250);
    return () => window.clearTimeout(t);
  }, [search, codigoSearch]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      setDebouncedPriceMin(parseOptionalAmount(priceMinInput));
      setDebouncedPriceMax(parseOptionalAmount(priceMaxInput));
      setDebouncedPriceIvaMin(parseOptionalAmount(priceIvaMinInput));
      setDebouncedPriceIvaMax(parseOptionalAmount(priceIvaMaxInput));
      setPage(1);
    }, 250);
    return () => window.clearTimeout(t);
  }, [priceMinInput, priceMaxInput, priceIvaMinInput, priceIvaMaxInput]);

  const selectedCategoryId = categoryId === "all" ? null : Number.parseInt(categoryId, 10);
  const selectedSubcategoryId =
    subcategoryId === "all" ? null : Number.parseInt(subcategoryId, 10);

  const { data: categories = [] } = useStoreCategories(storeId, true);
  const { data: subcategories = [] } = useStoreSubcategories(
    storeId,
    true,
    selectedCategoryId,
  );

  const filteredSubcategories = useMemo(() => {
    if (!selectedCategoryId) return subcategories;
    return subcategories.filter((s) => s.categoryId === selectedCategoryId);
  }, [subcategories, selectedCategoryId]);

  useEffect(() => {
    if (subcategoryId === "all") return;
    const stillValid = filteredSubcategories.some((s) => String(s.id) === subcategoryId);
    if (!stillValid) setSubcategoryId("all");
  }, [filteredSubcategories, subcategoryId]);

  const importFilterValue =
    importFilter === "import" ? true : importFilter === "retail" ? false : null;
  const imageFilterValue =
    imageFilter === "with" ? true : imageFilter === "without" ? false : null;
  const showcaseFilterValue =
    showcaseFilter === "shown" ? true : showcaseFilter === "hidden" ? false : null;

  const hasActiveFilters = Boolean(
    debouncedSearch ||
      debouncedCodigo ||
      selectedCategoryId ||
      selectedSubcategoryId ||
      importFilterValue != null ||
      imageFilterValue != null ||
      showcaseFilterValue != null ||
      debouncedPriceMin != null ||
      debouncedPriceMax != null ||
      debouncedPriceIvaMin != null ||
      debouncedPriceIvaMax != null,
  );

  const { data, isLoading, error, isFetching } = useStoreProductsPage(
    storeId,
    page,
    pageSize,
    true,
    {
      search: debouncedSearch,
      codigo: debouncedCodigo,
      categoryId: selectedCategoryId,
      subcategoryId: selectedSubcategoryId,
      priceMin: debouncedPriceMin,
      priceMax: debouncedPriceMax,
      priceIvaMin: debouncedPriceIvaMin,
      priceIvaMax: debouncedPriceIvaMax,
      isToImport: importFilterValue,
      hasImage: imageFilterValue,
      showOnShowcase: showcaseFilterValue,
    },
  );
  const products = data?.items ?? [];
  const total = data?.total ?? 0;
  const totalPages = data?.totalPages ?? 1;
  const deleteMutation = useDeleteStoreProduct(storeId);

  const acceptedIds =
    currencyAcceptedPaymentIds && currencyAcceptedPaymentIds.length > 0
      ? currencyAcceptedPaymentIds
      : [STORE_CURRENCY_USD_ID];
  const extras = currencyExtras ?? [];
  const visualId = currencyVisualId || STORE_CURRENCY_USD_ID;

  const [formOpen, setFormOpen] = useState(false);
  const [editProduct, setEditProduct] = useState<StoreProductSummary | null>(null);
  const [detailProduct, setDetailProduct] = useState<StoreProductSummary | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<StoreProductSummary | null>(null);

  async function handleShowcaseOnlyWithImage(next: boolean) {
    const prev = onlyWithImage;
    setOnlyWithImage(next);
    try {
      await updateStore.mutateAsync({ showcaseOnlyWithImage: next });
      toast({
        title: next ? "Solo productos con imagen" : "Todos los de vitrina",
        description: next
          ? "En la vitrina solo se verán productos con foto. Los que no tienen imagen siguen marcados."
          : "La vitrina vuelve a mostrar todos los productos con «En vitrina» activo.",
      });
    } catch (e) {
      setOnlyWithImage(prev);
      toast({
        variant: "destructive",
        title: "No se pudo guardar",
        description: e instanceof Error ? e.message : "Error desconocido",
      });
    }
  }

  function openCreate() {
    setEditProduct(null);
    setFormOpen(true);
  }

  function openEdit(product: StoreProductSummary) {
    setEditProduct(product);
    setFormOpen(true);
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    try {
      await deleteMutation.mutateAsync(deleteTarget.id);
      toast({ title: "Producto eliminado", description: `«${deleteTarget.name}» fue eliminado.` });
      setDeleteTarget(null);
      if (products.length <= 1 && page > 1) setPage((p) => Math.max(1, p - 1));
    } catch (e) {
      toast({
        variant: "destructive",
        title: "No se pudo eliminar",
        description: e instanceof Error ? e.message : "Error desconocido",
      });
    }
  }

  return (
    <>
      <Card className={cn(storeAdminSectionCardClass, "overflow-hidden border-border/70 shadow-sm")}>
        <CardHeader className="flex flex-col gap-4 space-y-0 sm:flex-row sm:flex-wrap sm:items-start sm:justify-between">
          <div className="min-w-0">
            <CardTitle className="font-display">Productos</CardTitle>
            <CardDescription>Administra el catálogo de tu tienda.</CardDescription>
          </div>
          <div className="flex w-full min-w-0 flex-col gap-2 sm:w-auto sm:shrink-0 sm:flex-row sm:flex-wrap sm:items-center">
            <Button size="sm" variant="outline" className="h-10 w-full gap-1.5 rounded-full sm:w-auto" asChild>
              <Link href={`/tienda/${encodeURIComponent(slug)}/admin/productos/importar`}>
                <FileSpreadsheet className="h-4 w-4" />
                Importar Excel/CSV
              </Link>
            </Button>
            <Button size="sm" className="h-10 w-full shrink-0 gap-1.5 rounded-full sm:w-auto" onClick={openCreate}>
              <Plus className="h-4 w-4" />
              Crear producto
            </Button>
          </div>
        </CardHeader>
        <CardContent className="min-w-0 space-y-4 overflow-x-hidden">
          <div className="flex items-center justify-between gap-3 rounded-2xl border border-border/60 bg-muted/20 px-3 py-2.5 sm:px-4">
            <Label
              htmlFor="showcase-only-with-image"
              className="min-w-0 cursor-pointer text-sm font-medium leading-snug"
            >
              Solo mostrar productos con imagen en vitrina
            </Label>
            <Switch
              id="showcase-only-with-image"
              checked={onlyWithImage}
              disabled={updateStore.isPending}
              onCheckedChange={(v) => void handleShowcaseOnlyWithImage(v)}
              aria-label="Solo mostrar productos con imagen en vitrina"
            />
          </div>
          <div className="grid gap-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="min-w-0 space-y-1.5">
                <Label htmlFor="product-name-filter" className="text-xs text-muted-foreground">
                  Nombre
                </Label>
                <div className="relative min-w-0">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    id="product-name-filter"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Buscar por nombre (aprox.)…"
                    className={cn(storeAdminFieldClass, "w-full min-w-0 pl-9")}
                    aria-label="Filtrar productos por nombre aproximado"
                  />
                </div>
              </div>
              <div className="min-w-0 space-y-1.5">
                <Label htmlFor="product-codigo-filter" className="text-xs text-muted-foreground">
                  Código
                </Label>
                <Input
                  id="product-codigo-filter"
                  value={codigoSearch}
                  onChange={(e) => setCodigoSearch(e.target.value)}
                  placeholder="Buscar por código (aprox.)…"
                  className={cn(storeAdminFieldClass, "w-full min-w-0 font-mono")}
                  aria-label="Filtrar por código aproximado"
                  autoComplete="off"
                  spellCheck={false}
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="min-w-0 space-y-1.5">
                <Label className="text-xs text-muted-foreground">Categoría</Label>
                <FilterCombobox
                  value={categoryId}
                  onChange={(v) => {
                    setCategoryId(v);
                    setSubcategoryId("all");
                    setPage(1);
                  }}
                  allLabel="Todas"
                  options={categories.map((c) => ({ value: String(c.id), label: c.name }))}
                  ariaLabel="Filtrar por categoría"
                  placeholder="Buscar categoría…"
                />
              </div>
              <div className="min-w-0 space-y-1.5">
                <Label className="text-xs text-muted-foreground">Subcategoría</Label>
                <FilterCombobox
                  value={subcategoryId}
                  onChange={(v) => {
                    setSubcategoryId(v);
                    setPage(1);
                  }}
                  allLabel="Todas"
                  options={filteredSubcategories.map((s) => ({ value: String(s.id), label: s.name }))}
                  ariaLabel="Filtrar por subcategoría"
                  placeholder="Buscar subcategoría…"
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="min-w-0 space-y-1.5">
                <Label className="text-xs text-muted-foreground">Precio (mín – máx)</Label>
                <div className="grid grid-cols-2 gap-2">
                  <Input
                    inputMode="decimal"
                    value={priceMinInput}
                    onChange={(e) => setPriceMinInput(e.target.value)}
                    placeholder="Mín"
                    className={storeAdminFieldClass}
                    aria-label="Precio mínimo"
                  />
                  <Input
                    inputMode="decimal"
                    value={priceMaxInput}
                    onChange={(e) => setPriceMaxInput(e.target.value)}
                    placeholder="Máx"
                    className={storeAdminFieldClass}
                    aria-label="Precio máximo"
                  />
                </div>
              </div>
              <div className="min-w-0 space-y-1.5">
                <Label className="text-xs text-muted-foreground">Precio + IVA (mín – máx)</Label>
                <div className="grid grid-cols-2 gap-2">
                  <Input
                    inputMode="decimal"
                    value={priceIvaMinInput}
                    onChange={(e) => setPriceIvaMinInput(e.target.value)}
                    placeholder="Mín"
                    className={storeAdminFieldClass}
                    aria-label="Precio con IVA mínimo"
                  />
                  <Input
                    inputMode="decimal"
                    value={priceIvaMaxInput}
                    onChange={(e) => setPriceIvaMaxInput(e.target.value)}
                    placeholder="Máx"
                    className={storeAdminFieldClass}
                    aria-label="Precio con IVA máximo"
                  />
                </div>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              {showImportCatalog ? (
                <div className="min-w-0 space-y-1.5">
                  <Label
                    className="text-xs text-muted-foreground"
                    title="Productos que la tienda trae de otro país o tienda bajo pedido"
                  >
                    Es para importar
                  </Label>
                  <RadioGroup
                    value={importFilter}
                    onValueChange={(v) => {
                      setImportFilter(v as "all" | "import" | "retail");
                      setPage(1);
                    }}
                    className="flex min-h-11 flex-wrap items-center gap-x-5 gap-y-2"
                    aria-label="Filtrar por es para importar"
                  >
                    {(
                      [
                        ["all", "Todos"],
                        ["import", "Solo para importar"],
                        ["retail", "Solo tienda normal"],
                      ] as const
                    ).map(([value, label]) => (
                      <div key={value} className="flex items-center gap-2">
                        <RadioGroupItem value={value} id={`product-import-filter-${value}`} />
                        <Label htmlFor={`product-import-filter-${value}`} className="text-sm font-normal">
                          {label}
                        </Label>
                      </div>
                    ))}
                  </RadioGroup>
                </div>
              ) : null}
              <div className="min-w-0 space-y-1.5">
                <Label className="text-xs text-muted-foreground">En vitrina</Label>
                <RadioGroup
                  value={showcaseFilter}
                  onValueChange={(v) => {
                    setShowcaseFilter(v as "all" | "shown" | "hidden");
                    setPage(1);
                  }}
                  className="flex min-h-11 flex-wrap items-center gap-x-5 gap-y-2"
                  aria-label="Filtrar por en vitrina"
                >
                  {(
                    [
                      ["all", "Todos"],
                      ["shown", "En muestra"],
                      ["hidden", "Oculto"],
                    ] as const
                  ).map(([value, label]) => (
                    <div key={value} className="flex items-center gap-2">
                      <RadioGroupItem value={value} id={`product-showcase-filter-${value}`} />
                      <Label htmlFor={`product-showcase-filter-${value}`} className="text-sm font-normal">
                        {label}
                      </Label>
                    </div>
                  ))}
                </RadioGroup>
              </div>
              <div className="min-w-0 space-y-1.5">
                <Label className="text-xs text-muted-foreground">Imagen</Label>
                <RadioGroup
                  value={imageFilter}
                  onValueChange={(v) => {
                    setImageFilter(v as "all" | "with" | "without");
                    setPage(1);
                  }}
                  className="flex min-h-11 flex-wrap items-center gap-x-5 gap-y-2"
                  aria-label="Filtrar por imagen"
                >
                  {(
                    [
                      ["all", "Ambas"],
                      ["with", "Con imagen"],
                      ["without", "Sin imagen"],
                    ] as const
                  ).map(([value, label]) => (
                    <div key={value} className="flex items-center gap-2">
                      <RadioGroupItem value={value} id={`product-image-filter-${value}`} />
                      <Label htmlFor={`product-image-filter-${value}`} className="text-sm font-normal">
                        {label}
                      </Label>
                    </div>
                  ))}
                </RadioGroup>
              </div>
            </div>
          </div>

          {isLoading ? (
            <div className="py-12 flex justify-center">
              <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
            </div>
          ) : error ? (
            <p className="text-sm text-destructive py-6 text-center">{(error as Error).message}</p>
          ) : products.length === 0 ? (
            <p className="py-10 text-center text-sm text-muted-foreground">
              {hasActiveFilters
                ? "No hay coincidencias con ese filtro."
                : "Aún no hay productos. Usa «Crear producto» para añadir el primero."}
            </p>
          ) : (
            <>
              <p className="text-xs text-muted-foreground">
                {total} resultado{total === 1 ? "" : "s"}
                {isFetching ? " · actualizando…" : ""}
              </p>

              <ul className="grid gap-3 md:hidden">
                {products.map((product) => {
                  const currencyLabel =
                    product.displayCurrencyLabel ?? currencyLabelForId(visualId, extras);
                  return (
                  <li
                    key={product.id}
                    className="min-w-0 overflow-hidden rounded-2xl border border-border/70 bg-card/95 p-3.5 shadow-sm"
                  >
                    <div className="flex min-w-0 gap-3">
                      <ProductThumbnail imageUrls={product.imageUrls ?? []} />
                      <div className="min-w-0 flex-1 space-y-2 overflow-hidden">
                        <div className="min-w-0">
                          <p className="break-words text-sm font-medium leading-snug line-clamp-2">
                            {product.name}
                          </p>
                          <p className="mt-0.5 break-all font-mono text-xs text-muted-foreground">
                            {productCodigoLabel(product)}
                          </p>
                          <p className="mt-0.5 text-sm text-muted-foreground">
                            {formatPrice(product.price, currencyLabel)}
                          </p>
                          <p className="text-sm font-medium text-foreground">
                            IVA: {formatPrice(productPriceWithIva(product), currencyLabel)}
                          </p>
                        </div>
                        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                          <div className="flex min-w-0 flex-wrap items-center gap-3">
                            <ShowcaseToggle
                              storeId={storeId}
                              product={product}
                              showcaseOnlyWithImage={onlyWithImage}
                            />
                            {showImportCatalog ? <ImportToggle storeId={storeId} product={product} /> : null}
                          </div>
                          <ProductRowActions
                            onDetail={() => setDetailProduct(product)}
                            onEdit={() => openEdit(product)}
                            onDelete={() => setDeleteTarget(product)}
                          />
                        </div>
                      </div>
                    </div>
                  </li>
                  );
                })}
              </ul>

              <div className="hidden min-w-0 overflow-x-auto rounded-2xl border border-border/70 md:block">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-[72px]">Foto</TableHead>
                      <TableHead>Nombre</TableHead>
                      <TableHead className="min-w-[7.5rem] w-[8.5rem]">Código</TableHead>
                      <TableHead className="w-[120px]">Precio</TableHead>
                      <TableHead className="w-[130px]">Precio + IVA</TableHead>
                      <TableHead className="w-[140px]">Vitrina</TableHead>
                      {showImportCatalog ? <TableHead className="w-[150px]">Importar</TableHead> : null}
                      <TableHead className="w-[140px] text-right">Acciones</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {products.map((product) => {
                      const currencyLabel =
                        product.displayCurrencyLabel ??
                        currencyLabelForId(visualId, extras);
                      return (
                      <TableRow key={product.id}>
                        <TableCell>
                          <ProductThumbnail imageUrls={product.imageUrls ?? []} />
                        </TableCell>
                        <TableCell className="max-w-[16rem] font-medium">
                          <span className="break-words">{product.name}</span>
                        </TableCell>
                        <TableCell className="max-w-[10rem] font-mono text-xs">
                          <span className="break-all text-muted-foreground">
                            {productCodigoLabel(product)}
                          </span>
                        </TableCell>
                        <TableCell>
                          {formatPrice(product.price, currencyLabel)}
                        </TableCell>
                        <TableCell>
                          {formatPrice(productPriceWithIva(product), currencyLabel)}
                        </TableCell>
                        <TableCell>
                          <ShowcaseToggle
                            storeId={storeId}
                            product={product}
                            showcaseOnlyWithImage={onlyWithImage}
                          />
                        </TableCell>
                        {showImportCatalog ? (
                          <TableCell>
                            <ImportToggle storeId={storeId} product={product} />
                          </TableCell>
                        ) : null}
                        <TableCell className="text-right">
                          <ProductRowActions
                            onDetail={() => setDetailProduct(product)}
                            onEdit={() => openEdit(product)}
                            onDelete={() => setDeleteTarget(product)}
                          />
                        </TableCell>
                      </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>

              <StoreAdminListPagination
                page={page}
                totalPages={totalPages}
                isFetching={isFetching}
                onPageChange={setPage}
                pageSize={pageSize}
                onPageSizeChange={setPageSize}
              />
            </>
          )}
        </CardContent>
      </Card>

      <StoreProductFormDialog
        storeId={storeId}
        open={formOpen}
        onOpenChange={setFormOpen}
        product={editProduct}
        acceptedPaymentIds={acceptedIds}
        currencyExtras={extras}
        visualCurrencyId={visualId}
      />

      <StoreProductDetailDialog
        storeId={storeId}
        product={detailProduct}
        open={detailProduct != null}
        onOpenChange={(o) => !o && setDetailProduct(null)}
      />

      <AlertDialog open={deleteTarget != null} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Eliminar producto?</AlertDialogTitle>
            <AlertDialogDescription>
              {deleteTarget
                ? `«${deleteTarget.name}» se eliminará permanentemente del catálogo.`
                : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteMutation.isPending}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={deleteMutation.isPending}
              onClick={(e) => {
                e.preventDefault();
                void confirmDelete();
              }}
            >
              {deleteMutation.isPending ? "Eliminando…" : "Eliminar"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
