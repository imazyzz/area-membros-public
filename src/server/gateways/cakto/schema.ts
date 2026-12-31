import { z } from "zod";

const iso = z.string().pipe(z.coerce.date()).refine((d) => !Number.isNaN(d.getTime()));
const opt = <T extends z.ZodType>(t: T) => t.nullish();

/** Fields the adapter reads from a Cakto order; everything else is ignored. */
export const orderSchema = z.object({
  id: z.string().min(1),
  amount: opt(z.number()),
  baseAmount: opt(z.number()),
  currency: z.string().length(3),
  customer: z.object({ email: z.string().min(1), name: opt(z.string()) }),
  offer: opt(z.object({ id: z.string().min(1) })),
  subscription: opt(z.object({ id: z.string().min(1), next_payment_date: opt(iso) })),
  subscription_period: opt(z.number()),
  createdAt: iso,
  paidAt: opt(iso),
  canceledAt: opt(iso),
});
export type CaktoOrder = z.infer<typeof orderSchema>;

export const abandonmentSchema = z.object({
  offer: z.object({ id: z.string().min(1) }),
  customerEmail: z.string().min(1),
  createdAt: z.string().min(1),
});

export const envelopeSchema = z.object({ event: z.string().min(1), data: z.unknown() });
