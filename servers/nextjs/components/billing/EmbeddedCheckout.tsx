"use client";

import { useEffect, useRef, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";

const STRIPE_JS = "https://js.stripe.com/endive/stripe.js";

type StripeCheckout = { mount: (selector: string | HTMLElement) => void; destroy: () => void };
type StripeInstance = {
  createEmbeddedCheckoutPage?: (options: { clientSecret: string }) => Promise<StripeCheckout>;
  initEmbeddedCheckout?: (options: { clientSecret: string }) => Promise<StripeCheckout>;
};
type StripeFactory = (publishableKey: string) => StripeInstance;

function loadStripe(): Promise<StripeFactory> {
  const w = window as unknown as { Stripe?: StripeFactory };
  if (w.Stripe) return Promise.resolve(w.Stripe);
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = STRIPE_JS;
    script.async = true;
    script.onload = () => (w.Stripe ? resolve(w.Stripe) : reject(new Error("Stripe indisponível")));
    script.onerror = () => reject(new Error("Não foi possível carregar o Stripe."));
    document.head.appendChild(script);
  });
}

interface Props {
  clientSecret: string;
  publishableKey: string;
  onClose: () => void;
  title?: string;
}

/** Formulário de pagamento do Stripe dentro da página (cartão), sem sair do site. */
export default function EmbeddedCheckout({ clientSecret, publishableKey, onClose, title = "Pagamento da assinatura" }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let checkout: StripeCheckout | null = null;
    let cancelled = false;
    (async () => {
      try {
        const Stripe = await loadStripe();
        const stripe = Stripe(publishableKey);
        const create = stripe.createEmbeddedCheckoutPage ?? stripe.initEmbeddedCheckout;
        if (!create) throw new Error("Versão do Stripe.js sem checkout embutido.");
        const created = await create.call(stripe, { clientSecret });
        if (cancelled) {
          created.destroy();
          return;
        }
        checkout = created;
        if (container.current) created.mount(container.current);
      } catch (loadError) {
        if (!cancelled) setError(loadError instanceof Error ? loadError.message : "Falha ao abrir o pagamento.");
      }
    })();
    return () => {
      cancelled = true;
      try {
        checkout?.destroy();
      } catch {
        /* já destruído */
      }
    };
  }, [clientSecret, publishableKey]);

  return (
    <Dialog open onOpenChange={(open) => (!open ? onClose() : undefined)}>
      <DialogContent className="max-h-[92vh] max-w-xl overflow-y-auto font-syne">
        <DialogTitle className="sr-only">{title}</DialogTitle>
        <DialogDescription className="sr-only">Pague com cartão sem sair da página.</DialogDescription>
        {error ? (
          <p role="alert" className="py-6 text-sm text-red-600">
            {error}
          </p>
        ) : (
          <div ref={container} className="min-h-[320px]" />
        )}
      </DialogContent>
    </Dialog>
  );
}
