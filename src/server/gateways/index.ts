import { caktoAdapter } from "./cakto/adapter";
import type { GatewayAdapter } from "./types";

export type { GatewayAdapter, TranslatedEvent } from "./types";

const adapters: Record<string, GatewayAdapter> = { cakto: caktoAdapter };

export function getAdapter(name: string): GatewayAdapter | null {
  return Object.hasOwn(adapters, name) ? adapters[name]! : null;
}
