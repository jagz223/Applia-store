import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { AlertCircle, CheckCircle2, CreditCard, Loader2, MessageCircleMore, Wallet } from "lucide-react";

import { STORE_FULFILLMENT_CUSTOMER_HINTS } from "@shared/store-fulfillment";

import type { StoreFulfillmentMode } from "@shared/store-fulfillment";

import {
  buildCasheaWhatsAppOrderMessage,
  CASHEA_WHATSAPP_REDIRECT_NOTICE,
} from "@shared/store-cashea";
import {
  buildImportWhatsAppOrderMessage,
  IMPORT_WHATSAPP_REDIRECT_NOTICE,
} from "@shared/store-import-catalog";

import { buildStoreWhatsappUrl } from "@shared/store-whatsapp";

import {
  parseStorePaymentGatewayKind,
  STORE_PAYMENT_GATEWAY_LABELS,
} from "@shared/store-payment-gateways";

import {
  convertAmountToBs,
  formatAmountBs,
  resolveCurrencyRateBs,
  STORE_CURRENCY_USD_ID,
} from "@shared/store-currency-schema";

import {

  findNearestStoreBranch,

  normalizeStoreBranches,

  storeBranchesWithLocation,

} from "@shared/store-schema";

import {

  useSubmitStoreCheckout,

  type StoreCartSummary,

} from "@/hooks/use-store-cart";

import { useBcvRates } from "@/hooks/use-store-currency";

import { StoreCoverPhotoPicker } from "@/components/store/StoreCoverPhotoPicker";

import {

  StoreCheckoutDeliverySection,

  type StoreDeliveryQuote,

} from "@/components/store/StoreCheckoutDeliverySection";

import type { PickedLocation } from "@/components/taxi/SingleLocationPicker";

import { uploadStoreCheckoutProofImage } from "@/lib/firebase-client";

import {
  revokeBlobPreview,
  type StoreImageDraft,
} from "@/lib/store-image-draft";

import { useToast } from "@/hooks/use-toast";

import { useAuth } from "@/hooks/use-auth";
import { hasAdminRole } from "@/lib/auth-utils";

import {

  Dialog,

  DialogContent,

  DialogDescription,

  DialogFooter,

  DialogHeader,

  DialogTitle,

} from "@/components/ui/dialog";

import { Button } from "@/components/ui/button";

import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

import { Label } from "@/components/ui/label";

import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";

import { cn } from "@/lib/utils";
import { Link } from "wouter";



function formatPrice(value: number) {

  return new Intl.NumberFormat("es-EC", { style: "currency", currency: "USD" }).format(value);

}

/** Monto estilo cajero: los dígitos entran por la derecha (8 → 0,08; 87 → 0,87; 8700 → 87,00). */
function amountFromCentsInput(raw: string): string {
  const digits = raw.replace(/\D/g, "").replace(/^0+/, "").slice(0, 13);
  return digits ? (Number(digits) / 100).toFixed(2) : "";
}

function formatAmountInput(value: string): string {
  const n = Number.parseFloat(value);
  return Number.isFinite(n)
    ? n.toLocaleString("es-VE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : "";
}

function CheckoutBsEquivalent({ amountBs }: { amountBs: number | null }) {
  if (amountBs == null) return null;
  return (
    <p className="text-[11px] text-muted-foreground">
      Equivale a{" "}
      <span className="font-semibold text-foreground">{formatAmountBs(amountBs)}</span>
    </p>
  );
}



function missingFieldsMessage(fields: string[]): string {

  if (fields.length === 1) {

    return `Hace falta llenar el siguiente campo: ${fields[0]}`;

  }

  return `Hace falta llenar los siguientes campos: ${fields.join(", ")}`;

}



function hasProofValue(draft: StoreImageDraft | null): boolean {
  if (!draft) return false;
  return Boolean(
    draft.pendingDisplayFile ||
      draft.pendingOriginalFile ||
      (draft.previewUrl?.trim() && !draft.previewUrl.startsWith("blob:")) ||
      draft.savedDisplayUrl?.trim(),
  );
}



type FormFeedback = {

  title: string;

  description: string;

};




function PaymentMethodDetails({
  method,
}: {
  method: StoreCartSummary["paymentMethods"][number];
}) {
  if (method.isCashea) {
    return (
      <div className="rounded-2xl border border-secondary/25 bg-gradient-to-br from-secondary/10 via-background to-background p-4 sm:p-5">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 rounded-full bg-secondary/15 p-2 text-secondary dark:bg-primary/15 dark:text-primary">
            <Wallet className="h-4 w-4" />
          </div>
          <div className="space-y-2">
            <p className="text-sm font-semibold text-foreground">Pago asistido por WhatsApp</p>
            <p className="text-sm leading-relaxed text-muted-foreground">
              Pagas con Cashea a través de WhatsApp. Al confirmar, te enviaremos al chat de la tienda con el
              detalle del pedido para continuar el proceso.
            </p>
            <div className="inline-flex items-center gap-2 rounded-full border border-secondary/25 bg-background/80 px-3 py-1 text-xs font-medium text-secondary dark:text-primary">
              <MessageCircleMore className="h-3.5 w-3.5" />
              Redirección directa al chat de la tienda
            </div>
          </div>
        </div>
      </div>
    );
  }
  const gatewayKind = parseStorePaymentGatewayKind(method.gatewayKind);
  if (gatewayKind) {
    const label = STORE_PAYMENT_GATEWAY_LABELS[gatewayKind];
    return (
      <div className="rounded-2xl border border-secondary/25 bg-gradient-to-br from-secondary/10 via-background to-background p-4 sm:p-5">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 rounded-full bg-secondary/15 p-2 text-secondary dark:bg-primary/15 dark:text-primary">
            <CreditCard className="h-4 w-4" />
          </div>
          <div className="space-y-2">
            <p className="text-sm font-semibold text-foreground">Pago en línea con {label}</p>
            <p className="text-sm leading-relaxed text-muted-foreground">
              Al confirmar te redirigimos a {label} para pagar. El pedido se crea cuando {label} confirma el pago.
            </p>
          </div>
        </div>
      </div>
    );
  }
  const extras = Array.isArray(method.extraFields) ? method.extraFields : [];
  const legacyAccount =
    typeof method.accountNumber === "string" ? method.accountNumber.trim() : "";
  const hasExtras = extras.length > 0;
  return (
    <div className="rounded-2xl border border-border/80 bg-muted/20 p-3 space-y-2.5 sm:p-4 sm:space-y-3">
      {hasExtras ? (
        <div className="space-y-2">
          {extras.map((field, index) => (
            <div key={`${field.name}-${index}`}>
              <p className="text-xs text-muted-foreground">{field.name}</p>
              <p className="text-sm font-medium break-all">{field.value}</p>
            </div>
          ))}
        </div>
      ) : legacyAccount ? (
        <div>
          <p className="text-xs text-muted-foreground">Número de cuenta</p>
          <p className="text-sm font-medium break-all">{legacyAccount}</p>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">Sin datos de pago adicionales.</p>
      )}
      {method.imageUrl ? (
        <img
          src={method.imageUrl}
          alt=""
          referrerPolicy="no-referrer"
          className="max-h-36 sm:max-h-44 w-full rounded-lg border border-border object-contain bg-muted/30"
        />
      ) : null}
    </div>
  );
}

export function StoreCartCheckoutDialog({

  storeId,

  cart,

  open,

  onOpenChange,

  onCheckoutSuccess,

}: {

  storeId: number;

  cart: StoreCartSummary;

  open: boolean;

  onOpenChange: (open: boolean) => void;

  onCheckoutSuccess?: (orderId: number) => void;

}) {

  const { toast } = useToast();

  const { user } = useAuth();
  // Admin de plataforma: puede recorrer el checkout pero no pagar (simulación).
  const simulateOnly = hasAdminRole(user);

  const isImportCatalog = cart.cartKind === "import";
  const submitMutation = useSubmitStoreCheckout(storeId, cart.cartKind ?? "retail");

  const [reference, setReference] = useState("");

  const [amountPaid, setAmountPaid] = useState("");
  const [customerNote, setCustomerNote] = useState("");

  const [proofDraft, setProofDraft] = useState<StoreImageDraft | null>(null);

  const [paymentMethodId, setPaymentMethodId] = useState<string>("");

  const [fulfillmentMode, setFulfillmentMode] = useState<string>("");

  const [branchId, setBranchId] = useState("");

  const [deliveryLocation, setDeliveryLocation] = useState<PickedLocation | null>(null);

  const [deliveryQuote, setDeliveryQuote] = useState<StoreDeliveryQuote | null>(null);

  const [formFeedback, setFormFeedback] = useState<FormFeedback | null>(null);
  const [casheaRedirectOpen, setCasheaRedirectOpen] = useState(false);
  const [localSubmitting, setLocalSubmitting] = useState(false);
  const formFeedbackRef = useRef<HTMLDivElement>(null);
  /** Bloqueo síncrono: el botón no espera a isPending (upload de comprobante). */
  const submittingRef = useRef(false);
  /** Misma clave en reintentos del mismo intento de compra (abre diálogo = nuevo intento). */
  const idempotencyKeyRef = useRef<string>("");



  const handleDeliveryQuoteChange = useCallback((quote: StoreDeliveryQuote | null) => {

    setDeliveryQuote(quote);

  }, []);



  function clearFormFeedback() {

    setFormFeedback(null);

  }



  function showFormFeedback(feedback: FormFeedback) {

    setFormFeedback(feedback);

    requestAnimationFrame(() => {

      formFeedbackRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });

    });

  }



  const effectivePaymentMethodId =

    paymentMethodId ||

    (cart.paymentMethods.length === 1 ? String(cart.paymentMethods[0].id) : "");



  const selectedPaymentMethod = useMemo(

    () => cart.paymentMethods.find((m) => String(m.id) === effectivePaymentMethodId),

    [cart.paymentMethods, effectivePaymentMethodId],

  );

  const isCasheaSelected = Boolean(selectedPaymentMethod?.isCashea);
  const selectedGatewayKind = parseStorePaymentGatewayKind(selectedPaymentMethod?.gatewayKind);
  const isGatewaySelected = selectedGatewayKind != null;
  const skipProof = isImportCatalog || isCasheaSelected || isGatewaySelected;
  /** Stripe/PayPal: sin conversión Bs. Resto de métodos (transferencia, Cashea, dLocal, etc.): sí. */
  const showBsConversion =
    selectedGatewayKind !== "stripe" && selectedGatewayKind !== "paypal";

  const bcvQuery = useBcvRates(open && showBsConversion);



  const isDelivery = fulfillmentMode === "delivery";

  const branches = useMemo(
    () => normalizeStoreBranches(cart.branches, cart.storeLocation ?? null),
    [cart.branches, cart.storeLocation],
  );
  const locatedBranches = useMemo(() => storeBranchesWithLocation(branches), [branches]);
  const nearestDeliveryBranch = useMemo(() => {
    if (!isDelivery || !deliveryLocation) return locatedBranches[0] ?? null;
    return findNearestStoreBranch(branches, deliveryLocation) ?? locatedBranches[0] ?? null;
  }, [isDelivery, deliveryLocation, branches, locatedBranches]);
  const deliveryOrigin = nearestDeliveryBranch?.location ?? null;

  useEffect(() => {
    if (isDelivery) return;
    if (locatedBranches.length === 1) {
      setBranchId(locatedBranches[0].id);
    }
  }, [isDelivery, locatedBranches]);

  const estimatedDeliveryFee = isDelivery ? (deliveryQuote?.deliveryFee ?? null) : null;

  const storePaymentDue =
    cart.subtotal + (isDelivery && estimatedDeliveryFee != null ? estimatedDeliveryFee : 0);

  const storePaymentDueBs = useMemo(() => {
    if (!showBsConversion) return null;
    const rateBs = resolveCurrencyRateBs({
      currencyId: cart.currencyVisualId ?? STORE_CURRENCY_USD_ID,
      extras: cart.currencyExtras ?? [],
      dollarRateBs: bcvQuery.data?.dollar.rateBs ?? null,
      euroRateBs: bcvQuery.data?.euro.rateBs ?? null,
    });
    return convertAmountToBs(storePaymentDue, rateBs);
  }, [
    showBsConversion,
    cart.currencyVisualId,
    cart.currencyExtras,
    bcvQuery.data?.dollar.rateBs,
    bcvQuery.data?.euro.rateBs,
    storePaymentDue,
  ]);



  useEffect(() => {

    if (!open) return;

    idempotencyKeyRef.current =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `checkout-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    submittingRef.current = false;
    setLocalSubmitting(false);

    setReference("");

    setAmountPaid("");
    setCustomerNote("");

    setProofDraft(null);

    setPaymentMethodId(

      cart.paymentMethods.length === 1 ? String(cart.paymentMethods[0].id) : "",

    );

    setFulfillmentMode(

      cart.fulfillmentOptions.length === 1 ? cart.fulfillmentOptions[0].mode : "",

    );

    setBranchId("");

    setDeliveryLocation(null);

    setDeliveryQuote(null);

    setFormFeedback(null);

    setCasheaRedirectOpen(false);

  }, [open, cart.paymentMethods, cart.fulfillmentOptions]);



  function handleClose(next: boolean) {
    if (!next && submittingRef.current) return;

    if (!next && proofDraft) {
      revokeBlobPreview(proofDraft.previewUrl);
      revokeBlobPreview(proofDraft.originalPreviewUrl);
    }

    onOpenChange(next);

  }



  function handleProofDraftChange(next: StoreImageDraft | null) {
    clearFormFeedback();
    setProofDraft(next);
  }



  async function resolveProofUrl(): Promise<string | null> {
    if (!proofDraft) return null;
    if (proofDraft.pendingDisplayFile || proofDraft.pendingOriginalFile) {
      const file = proofDraft.pendingDisplayFile ?? proofDraft.pendingOriginalFile!;
      return uploadStoreCheckoutProofImage(storeId, file);
    }
    const url = (proofDraft.savedDisplayUrl ?? proofDraft.previewUrl)?.trim();
    return url && !url.startsWith("blob:") ? url : null;
  }



  function customerDisplayName(): string {
    const authUser = user as { name?: string; firstName?: string; lastName?: string; email?: string } | null;
    const fromName = [authUser?.name, authUser?.firstName, authUser?.lastName]
      .filter(Boolean)
      .join(" ")
      .trim();
    if (fromName) return fromName;
    if (authUser?.email?.trim()) return authUser.email.trim();
    return "Cliente";
  }



  function openWhatsAppOrder(kind: "cashea" | "import") {
    const fulfillmentOption = cart.fulfillmentOptions.find((o) => o.mode === fulfillmentMode);
    const selectedBranch = isDelivery
      ? nearestDeliveryBranch
      : locatedBranches.find((b) => b.id === branchId) ?? locatedBranches[0] ?? null;

    const payload = {
      storeName: cart.storeName?.trim() || "Tienda",
      customerName: customerDisplayName(),
      customerEmail: user?.email ?? null,
      customerPhone: (user as { phone?: string } | null)?.phone ?? null,
      fulfillmentMode: fulfillmentMode ? (fulfillmentMode as StoreFulfillmentMode) : null,
      fulfillmentLabel: fulfillmentOption?.label ?? null,
      branchName: selectedBranch?.name ?? null,
      branchAddress: selectedBranch?.location?.label ?? null,
      deliveryLocation:
        isDelivery && deliveryLocation
          ? {
              label: deliveryLocation.label,
              lat: deliveryLocation.lat,
              lon: deliveryLocation.lon,
            }
          : null,
      items: cart.items.map((item) => ({
        quantity: item.quantity,
        name: item.name,
        lineTotal: item.lineTotal,
      })),
      customerNote,
      subtotal: cart.subtotal,
      deliveryFee: isDelivery ? estimatedDeliveryFee : null,
      total: storePaymentDue,
    };
    const message =
      kind === "import"
        ? buildImportWhatsAppOrderMessage(payload)
        : buildCasheaWhatsAppOrderMessage(payload);

    const url = buildStoreWhatsappUrl(cart.whatsappPhone, message);
    if (!url) {
      showFormFeedback({
        title: "WhatsApp no configurado",
        description:
          "Esta tienda aún no tiene un número de WhatsApp. Contacta al vendedor por otro medio.",
      });
      setCasheaRedirectOpen(false);
      return;
    }

    window.open(url, "_blank", "noopener,noreferrer");
    setCasheaRedirectOpen(false);
    handleClose(false);
    toast({
      title: "Pedido enviado por WhatsApp",
      description:
        kind === "import"
          ? "Continúa la importación en el chat de la tienda."
          : "Continúa el pago con Cashea en el chat de la tienda.",
    });
  }



  async function handleSubmit(e: React.FormEvent) {

    e.preventDefault();

    if (simulateOnly || submittingRef.current || submitMutation.isPending) return;



    const missing: string[] = [];

    if (!skipProof) {
      const trimmedRef = reference.trim();

      if (!trimmedRef) missing.push("Referencia");

      const paid = Number.parseFloat(amountPaid.replace(",", "."));

      if (!Number.isFinite(paid) || paid <= 0) missing.push("Monto pagado");

      if (!hasProofValue(proofDraft)) missing.push("Comprobante de pago");
    }



    if (!isImportCatalog) {
      if (cart.paymentMethods.length === 0) {
        missing.push("Método de pago");
      } else if (!effectivePaymentMethodId) {
        missing.push("Método de pago");
      }
    }

    if (cart.fulfillmentOptions.length > 0 && !fulfillmentMode) {

      missing.push("Método de recibo");

    }



    if (isDelivery) {

      if (!deliveryOrigin) {

        missing.push("Ubicación de la tienda (contacta al vendedor)");

      } else if (!deliveryLocation) {

        missing.push("Ubicación de entrega");

      } else if (!deliveryQuote) {

        missing.push("Cálculo de delivery (espera a que se calcule la ruta)");

      }

    } else if (locatedBranches.length > 1 && !branchId) {

      missing.push("Sucursal");

    } else if (locatedBranches.length === 0) {

      missing.push("Sucursal (contacta al vendedor)");

    }



    if (missing.length > 0) {

      showFormFeedback({

        title: "Campos incompletos",

        description: missingFieldsMessage(missing),

      });

      return;

    }



    try {

      if (isImportCatalog || isCasheaSelected) {
        clearFormFeedback();
        setCasheaRedirectOpen(true);
        return;
      }

      submittingRef.current = true;
      setLocalSubmitting(true);
      clearFormFeedback();

      if (!idempotencyKeyRef.current) {
        idempotencyKeyRef.current =
          typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
            ? crypto.randomUUID()
            : `checkout-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      }

      const result = await submitMutation.mutateAsync({
        idempotencyKey: idempotencyKeyRef.current,
        reference: skipProof ? "" : reference.trim(),
        proofImageUrl: skipProof ? "" : (await resolveProofUrl()) ?? "",
        amountPaid: skipProof ? undefined : Number.parseFloat(amountPaid.replace(",", ".")),
        customerNote: customerNote.trim(),

        paymentMethodId: Number(effectivePaymentMethodId),

        fulfillmentMode: fulfillmentMode ? (fulfillmentMode as StoreFulfillmentMode) : null,

        branchId: isDelivery
          ? nearestDeliveryBranch?.id ?? null
          : branchId || locatedBranches[0]?.id || null,

        deliveryLocation:

          isDelivery && deliveryLocation

            ? {

                lat: deliveryLocation.lat,

                lon: deliveryLocation.lon,

                label: deliveryLocation.label,

              }

            : null,

      });



      if (proofDraft) {
        revokeBlobPreview(proofDraft.previewUrl);
        revokeBlobPreview(proofDraft.originalPreviewUrl);
      }

      if (result.checkoutUrl) {
        if (
          selectedGatewayKind === "paypal" &&
          /stripe\.com/i.test(result.checkoutUrl)
        ) {
          showFormFeedback({
            title: "Pasarela incorrecta",
            description: "Seleccionaste PayPal pero el sistema intentó abrir Stripe. Edita el método de pago y elige la pasarela PayPal.",
          });
          return;
        }
        if (
          selectedGatewayKind === "stripe" &&
          /paypal\.com/i.test(result.checkoutUrl)
        ) {
          showFormFeedback({
            title: "Pasarela incorrecta",
            description: "Seleccionaste Stripe pero el sistema intentó abrir PayPal. Edita el método de pago y elige la pasarela Stripe.",
          });
          return;
        }
        if (
          result.gatewayKind &&
          selectedGatewayKind &&
          result.gatewayKind !== selectedGatewayKind
        ) {
          showFormFeedback({
            title: "Pasarela incorrecta",
            description: `El método no coincide con ${STORE_PAYMENT_GATEWAY_LABELS[selectedGatewayKind]}. Revisa la pasarela del método en Métodos de pago.`,
          });
          return;
        }
        window.location.assign(result.checkoutUrl);
        return;
      }

      const newOrderId = result.order?.id;
      submittingRef.current = false;
      setLocalSubmitting(false);
      handleClose(false);
      if (newOrderId != null) onCheckoutSuccess?.(newOrderId);

    } catch (err) {

      showFormFeedback({

        title: "No se pudo completar la compra",

        description: err instanceof Error ? err.message : "Error desconocido",

      });

    } finally {
      submittingRef.current = false;
      setLocalSubmitting(false);
    }

  }



  const saving = localSubmitting || submitMutation.isPending;



  return (

    <Dialog open={open} onOpenChange={handleClose}>

      <DialogContent
        layer="elevated"
        shellClassName={cn(
          "items-end justify-end p-0 sm:items-center sm:justify-center sm:p-4 sm:pt-[4.5rem] sm:pb-4",
        )}
        overlayClassName="bg-black/55 backdrop-blur-[1px]"
        className={cn(
          "!flex flex w-full max-w-5xl flex-col gap-0 overflow-hidden border-border/70 bg-background p-0 shadow-xl",
          "h-[min(92dvh,56rem)] max-h-[min(92dvh,56rem)] min-h-0 rounded-t-[1.5rem]",
          "sm:h-auto sm:max-h-[min(85dvh,56rem)] sm:rounded-2xl",
          "w-full sm:w-[min(95vw,64rem)]",
        )}
      >
        <DialogHeader className="shrink-0 space-y-1 border-b border-border/60 px-4 pb-3 pt-5 text-left sm:px-6 sm:pt-6">
          <DialogTitle className="pr-8 font-display text-xl tracking-tight">
            Confirmar compra
          </DialogTitle>
          <DialogDescription className="text-sm leading-snug">
            {isImportCatalog
              ? "Elige entrega y confirma para continuar la importación por WhatsApp."
              : isCasheaSelected
                ? "Elige entrega y confirma para continuar por WhatsApp con Cashea."
                : isGatewaySelected
                  ? `Elige entrega y confirma: te redirigimos a ${STORE_PAYMENT_GATEWAY_LABELS[selectedGatewayKind]}. El pedido se crea cuando el pago se confirme.`
                  : "Elige entrega, pago y adjunta el comprobante."}
          </DialogDescription>
        </DialogHeader>

        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="flex min-h-0 flex-1 flex-col"
        >
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4 sm:space-y-6 sm:px-6">
          <div className="grid gap-4 sm:gap-6 lg:grid-cols-2">
            {cart.fulfillmentOptions.length > 0 ? (
              <div className="space-y-3 rounded-2xl border border-border/70 bg-card p-3.5 sm:space-y-4 sm:p-4">
                <div>
                  <h3 className="text-sm font-semibold">Método de entrega</h3>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    ¿Cómo quieres recibir tu pedido?
                  </p>
                </div>
                <RadioGroup
                  value={fulfillmentMode}
                  disabled={saving}
                  onValueChange={(value) => {
                    clearFormFeedback();
                    setFulfillmentMode(value);
                    if (value !== "delivery") {
                      setDeliveryLocation(null);
                      setDeliveryQuote(null);
                    } else {
                      setBranchId("");
                    }
                  }}
                  className="grid gap-2"
                >
                  {cart.fulfillmentOptions.map((option) => (
                    <div
                      key={option.mode}
                      className={cn(
                        "flex items-start gap-3 rounded-xl border border-border/80 px-3 py-2.5 transition-colors",
                        fulfillmentMode === option.mode &&
                          "border-secondary/70 bg-secondary/10 dark:border-primary/50 dark:bg-primary/10",
                      )}
                    >
                      <RadioGroupItem
                        value={option.mode}
                        id={`fulfillment-${option.mode}`}
                        className="mt-1"
                      />
                      <div className="min-w-0 space-y-0.5">
                        <Label
                          htmlFor={`fulfillment-${option.mode}`}
                          className="cursor-pointer text-sm font-semibold leading-none"
                        >
                          {option.label}
                        </Label>
                        <p className="text-xs leading-snug text-muted-foreground">
                          {STORE_FULFILLMENT_CUSTOMER_HINTS[option.mode]}
                        </p>
                      </div>
                    </div>
                  ))}
                </RadioGroup>
              </div>
            ) : (
              <div />
            )}

            <div className="space-y-3 rounded-2xl border border-border/70 bg-card p-3.5 sm:space-y-4 sm:p-4">
              <div>
                <h3 className="text-sm font-semibold">
                  {isImportCatalog ? "Importar" : "Método de pago"}
                </h3>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {isImportCatalog
                    ? "Este pedido se gestiona por WhatsApp como solicitud de importación."
                    : "Elige cómo vas a pagar."}
                </p>
              </div>

              {isImportCatalog ? (
                <div className="rounded-xl border border-border/70 bg-muted/20 px-3 py-3 text-sm">
                  <p className="font-medium">Importar</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Al confirmar te redirigimos al WhatsApp de la tienda con el detalle del pedido.
                    No se crea orden en el sistema.
                  </p>
                </div>
              ) : cart.paymentMethods.length === 0 ? (
                <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-700 dark:text-amber-400">
                  Esta tienda aún no tiene métodos de pago registrados.
                </p>
              ) : cart.paymentMethods.length === 1 ? (
                <div className="space-y-2">
                  <p className="font-medium">{selectedPaymentMethod?.name ?? cart.paymentMethods[0].name}</p>
                  <PaymentMethodDetails method={selectedPaymentMethod ?? cart.paymentMethods[0]} />
                </div>
              ) : (
                <Tabs
                  value={effectivePaymentMethodId}
                  onValueChange={(value) => {
                    clearFormFeedback();
                    setPaymentMethodId(value);
                  }}
                >
                  <TabsList className="grid h-auto w-full grid-cols-1 gap-2 rounded-2xl bg-muted/50 p-2 sm:grid-cols-2">
                    {cart.paymentMethods.map((method) => {
                      const active = effectivePaymentMethodId === String(method.id);
                      const methodGateway = parseStorePaymentGatewayKind(method.gatewayKind);
                      const methodSubtitle = method.isCashea
                        ? null
                        : methodGateway
                          ? `Pago en línea · ${STORE_PAYMENT_GATEWAY_LABELS[methodGateway]}`
                          : method.extraFields?.[0]?.value || method.accountNumber || "Método de pago disponible";
                      return (
                        <TabsTrigger
                          key={method.id}
                          value={String(method.id)}
                          disabled={saving}
                          className={cn(
                            "group h-auto min-h-[4.25rem] flex-col items-start justify-center gap-1 rounded-xl border px-4 py-3 text-left transition-all",
                            "data-[state=inactive]:bg-background/90 data-[state=inactive]:text-foreground",
                            "data-[state=inactive]:hover:border-border data-[state=inactive]:hover:bg-background",
                            method.isCashea || methodGateway
                              ? "border-secondary/20 data-[state=active]:border-secondary/40 data-[state=active]:bg-secondary/10 dark:data-[state=active]:border-primary/40 dark:data-[state=active]:bg-primary/10"
                              : "border-border/70 data-[state=active]:border-primary/30 data-[state=active]:bg-primary/5",
                          )}
                        >
                          <span className="flex w-full items-center justify-between gap-2">
                            <span className="flex items-center gap-2">
                              <span
                                className={cn(
                                  "rounded-full p-1.5",
                                  method.isCashea || methodGateway
                                    ? "bg-secondary/15 text-secondary dark:bg-primary/15 dark:text-primary"
                                    : "bg-muted text-muted-foreground",
                                )}
                              >
                                {method.isCashea ? (
                                  <Wallet className="h-3.5 w-3.5" />
                                ) : methodGateway ? (
                                  <CreditCard className="h-3.5 w-3.5" />
                                ) : (
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                )}
                              </span>
                              <span className="font-medium">{method.name}</span>
                            </span>
                            {active ? <CheckCircle2 className="h-4 w-4 text-secondary dark:text-primary" /> : null}
                          </span>
                          {methodSubtitle ? (
                            <span className="line-clamp-2 text-xs text-muted-foreground">
                              {methodSubtitle}
                            </span>
                          ) : null}
                        </TabsTrigger>
                      );
                    })}
                  </TabsList>
                  {cart.paymentMethods.map((method) => (
                    <TabsContent key={method.id} value={String(method.id)} className="mt-3">
                      <PaymentMethodDetails method={method} />
                    </TabsContent>
                  ))}
                </Tabs>
              )}
            </div>
          </div>



          {isDelivery ? (
            deliveryOrigin ? (
              <StoreCheckoutDeliverySection
                storeLocation={{
                  ...deliveryOrigin,
                  label: nearestDeliveryBranch
                    ? `${nearestDeliveryBranch.name} · ${deliveryOrigin.label}`
                    : deliveryOrigin.label,
                }}
                branches={branches}
                deliveryFares={cart.deliveryFares}
                itemCount={cart.itemCount}
                cartWeightKg={cart.cartWeightKg ?? 0}
                merchandiseTotalVisual={cart.subtotal}
                value={deliveryLocation}
                disabled={saving}
                mapEnabled={open}
                onChange={(value) => {
                  clearFormFeedback();
                  setDeliveryLocation(value);
                  if (!value) setDeliveryQuote(null);
                }}
                onQuoteChange={handleDeliveryQuoteChange}
              />
            ) : (
              <Alert variant="destructive">
                <AlertCircle className="h-4 w-4" />
                <AlertTitle>Sin ubicación de tienda</AlertTitle>
                <AlertDescription>
                  Esta tienda aún no tiene registrada su ubicación. No es posible calcular el delivery.
                </AlertDescription>
              </Alert>
            )
          ) : locatedBranches.length > 0 ? (
            <div className="space-y-3 rounded-2xl border border-border/70 bg-card p-3.5 sm:space-y-4 sm:p-4">
              <div>
                <h3 className="text-sm font-semibold">Sucursal</h3>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Elige en qué sucursal recogerás o retirarás el pedido.
                </p>
              </div>
              <RadioGroup
                value={branchId}
                disabled={saving}
                onValueChange={(value) => {
                  clearFormFeedback();
                  setBranchId(value);
                }}
                className="grid gap-2"
              >
                {locatedBranches.map((branch) => (
                  <div
                    key={branch.id}
                    className={cn(
                      "flex items-start gap-3 rounded-xl border border-border/80 px-3 py-2.5 transition-colors",
                      branchId === branch.id &&
                        "border-secondary/70 bg-secondary/10 dark:border-primary/50 dark:bg-primary/10",
                    )}
                  >
                    <RadioGroupItem value={branch.id} id={`branch-${branch.id}`} className="mt-1" />
                    <div className="min-w-0 space-y-0.5">
                      <Label
                        htmlFor={`branch-${branch.id}`}
                        className="cursor-pointer text-sm font-semibold leading-none"
                      >
                        {branch.name}
                      </Label>
                      <p className="text-xs leading-snug text-muted-foreground">{branch.location.label}</p>
                    </div>
                  </div>
                ))}
              </RadioGroup>
            </div>
          ) : null}

          <div className="space-y-3 rounded-2xl border border-border/70 bg-card p-3.5 sm:space-y-4 sm:p-4">
            <div>
              <h3 className="text-sm font-semibold">Indicaciones del pedido</h3>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Agrega una nota para la tienda o una referencia adicional para el delivery.
              </p>
            </div>
            <Textarea
              value={customerNote}
              disabled={saving}
              maxLength={1000}
              placeholder={
                isDelivery
                  ? "Ej. Casa azul con portón negro, tocar el timbre de la derecha."
                  : "Ej. Sin cebolla, retirar después de las 7:00 pm."
              }
              className="min-h-[96px] rounded-2xl resize-none"
              onChange={(e) => {
                clearFormFeedback();
                setCustomerNote(e.target.value);
              }}
            />
            <p className="text-right text-[11px] text-muted-foreground">
              {customerNote.trim().length}/1000
            </p>
          </div>

          <div className={cn("grid gap-4 sm:gap-6", !skipProof && "lg:grid-cols-2")}>
            {!skipProof ? (
            <div className="space-y-3 rounded-2xl border border-border/70 bg-card p-3.5 sm:space-y-4 sm:p-4">
              <div>
                <h3 className="text-sm font-semibold">Comprobante de pago</h3>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Referencia, monto y foto del comprobante.
                </p>
              </div>

              <div className="space-y-2">
                <Label htmlFor="checkout-reference">Referencia</Label>
                <Input
                  id="checkout-reference"
                  value={reference}
                  maxLength={120}
                  disabled={saving}
                  placeholder="Número de transferencia o referencia"
                  className="h-11 rounded-2xl"
                  onChange={(e) => {
                    clearFormFeedback();
                    setReference(e.target.value);
                  }}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="checkout-amount-paid">Monto pagado</Label>
                <Input
                  id="checkout-amount-paid"
                  inputMode="numeric"
                  autoComplete="off"
                  value={formatAmountInput(amountPaid)}
                  disabled={saving}
                  placeholder="0,00"
                  className="h-11 rounded-2xl"
                  onChange={(e) => {
                    clearFormFeedback();
                    setAmountPaid(amountFromCentsInput(e.target.value));
                  }}
                />
                <p className="text-[11px] text-muted-foreground">
                  Total a pagar a la tienda:{" "}
                  <span className="font-medium text-foreground">{formatPrice(storePaymentDue)}</span>
                  {isDelivery && estimatedDeliveryFee != null ? (
                    <span> (incluye envío {formatPrice(estimatedDeliveryFee)}).</span>
                  ) : null}
                </p>
                {showBsConversion ? <CheckoutBsEquivalent amountBs={storePaymentDueBs} /> : null}
              </div>

              <StoreCoverPhotoPicker
                label="Comprobante de pago"
                draft={proofDraft}
                disabled={saving}
                enableFrameCrop={false}
                onDraftChange={handleProofDraftChange}
              />
            </div>
            ) : null}

            <div
              className={cn(
                "space-y-3 rounded-2xl border border-border/70 bg-card p-3.5 sm:space-y-4 sm:p-4",
                skipProof && "lg:col-span-2",
              )}
            >
              <div>
                <h3 className="text-sm font-semibold">Resumen a pagar</h3>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {isDelivery
                    ? "Productos y envío se pagan a la tienda."
                    : "El monto total se paga a la tienda."}
                </p>
              </div>

              <div className="space-y-2.5 text-sm">
                <div className="flex items-center justify-between gap-4">
                  <span className="text-muted-foreground">Subtotal productos</span>
                  <span className="font-medium">{formatPrice(cart.subtotal)}</span>
                </div>
                {isDelivery ? (
                  <div className="flex items-start justify-between gap-4">
                    <span className="text-muted-foreground">Envío</span>
                    <span className="text-right font-medium">
                      {estimatedDeliveryFee != null ? formatPrice(estimatedDeliveryFee) : "—"}
                    </span>
                  </div>
                ) : null}
                <div className="flex items-center justify-between gap-4 border-t border-border pt-2.5">
                  <span className="font-semibold">Total a la tienda</span>
                  <div className="text-right">
                    <span className="text-lg font-bold text-secondary dark:text-primary">
                      {storePaymentDueBs != null
                        ? formatAmountBs(storePaymentDueBs)
                        : formatPrice(storePaymentDue)}
                    </span>
                    {storePaymentDueBs != null ? (
                      <p className="text-xs font-medium text-muted-foreground">
                        {formatPrice(storePaymentDue)}
                      </p>
                    ) : null}
                  </div>
                </div>
              </div>

              {cart.items.length > 0 ? (
                <ul className="max-h-36 space-y-2 overflow-y-auto border-t border-border pt-2 text-xs text-muted-foreground">
                  {cart.items.map((item, idx) => (
                    <li
                      key={`${item.kind}-${item.productId ?? item.promotionId ?? idx}`}
                      className="flex justify-between gap-2"
                    >
                      <span className="truncate">
                        {item.quantity}× {item.name}
                      </span>
                      <span className="shrink-0 font-medium text-foreground">
                        {formatPrice(item.lineTotal)}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          </div>

          {formFeedback ? (
            <Alert ref={formFeedbackRef} variant="destructive">
              <AlertCircle className="h-4 w-4" />
              <AlertTitle>{formFeedback.title}</AlertTitle>
              <AlertDescription>{formFeedback.description}</AlertDescription>
            </Alert>
          ) : null}
          <p className="text-xs text-muted-foreground">
            Al confirmar aceptas los{" "}
            <Link href="/terminos" target="_blank" rel="noopener" className="underline underline-offset-2">
              Términos y condiciones
            </Link>{" "}
            y la{" "}
            <Link href="/privacidad" target="_blank" rel="noopener" className="underline underline-offset-2">
              Política de privacidad
            </Link>
            .
          </p>
          </div>

          <DialogFooter
            className={cn(
              "shrink-0 flex-col gap-3 border-t border-border/60 bg-background/95 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-sm",
              "sm:flex-row sm:items-center sm:justify-between sm:gap-3 sm:px-6 sm:py-4 sm:pb-4",
            )}
          >
            <div className="flex w-full items-center justify-between gap-3 sm:w-auto sm:min-w-[12rem]">
              <span className="text-sm text-muted-foreground">Total</span>
              <div className="text-right">
                <span className="text-lg font-bold tracking-tight">
                  {storePaymentDueBs != null
                    ? formatAmountBs(storePaymentDueBs)
                    : formatPrice(storePaymentDue)}
                </span>
                {storePaymentDueBs != null ? (
                  <p className="text-xs font-medium text-muted-foreground">
                    {formatPrice(storePaymentDue)}
                  </p>
                ) : null}
              </div>
            </div>
            <div className="flex w-full flex-col-reverse gap-2 sm:w-auto sm:flex-row sm:justify-end">
              <Button
                type="button"
                variant="outline"
                disabled={saving}
                className="h-11 rounded-full sm:min-w-[7rem]"
                onClick={() => handleClose(false)}
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={
                  saving ||
                  simulateOnly ||
                  (!isImportCatalog &&
                    (cart.paymentMethods.length === 0 || !effectivePaymentMethodId))
                }
                className="h-11 rounded-full font-semibold sm:min-w-[10rem]"
              >
                {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                {simulateOnly
                  ? "Simulación (admin)"
                  : isImportCatalog
                  ? "Continuar importación"
                  : isGatewaySelected
                    ? `Pagar con ${STORE_PAYMENT_GATEWAY_LABELS[selectedGatewayKind]}`
                    : "Confirmar compra"}
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>

      <Dialog open={casheaRedirectOpen} onOpenChange={setCasheaRedirectOpen}>
        <DialogContent
          layer="priority"
          className="max-w-md rounded-2xl border-border/70 p-0 overflow-hidden"
          overlayClassName="bg-black/65 backdrop-blur-[2px]"
        >
          <div className="space-y-0">
            <div className="border-b border-border/60 px-5 pb-4 pt-5">
              <div className="flex items-start gap-3">
                <div className="rounded-full bg-secondary/15 p-2 text-secondary dark:bg-primary/15 dark:text-primary">
                  <MessageCircleMore className="h-4 w-4" />
                </div>
                <div className="space-y-1">
                  <DialogTitle className="text-base">Continuar por WhatsApp</DialogTitle>
                  <DialogDescription className="text-sm leading-relaxed">
                    {isImportCatalog
                      ? IMPORT_WHATSAPP_REDIRECT_NOTICE
                      : CASHEA_WHATSAPP_REDIRECT_NOTICE}
                  </DialogDescription>
                </div>
              </div>
            </div>
            <DialogFooter className="px-5 py-4 sm:justify-end">
              <Button variant="outline" onClick={() => setCasheaRedirectOpen(false)}>
                Cancelar
              </Button>
              <Button
                onClick={(e) => {
                  e.preventDefault();
                  openWhatsAppOrder(isImportCatalog ? "import" : "cashea");
                }}
                className="gap-2"
              >
                <MessageCircleMore className="h-4 w-4" />
                Continuar
              </Button>
            </DialogFooter>
          </div>
        </DialogContent>
      </Dialog>

    </Dialog>

  );

}


