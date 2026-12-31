import type { ProviderModelFields } from "@toonflow/providers/model";

export type MediaProviderModel = ProviderModelFields & Record<string, unknown>;

export type MediaProvider = {
  fileName: string;
  id: string;
  label: string;
  icon?: string;
  version?: string;
  readme?: string;
  modelsUrl?: string;
  supportsPrice?: boolean;
  rules?: Record<string, unknown>[];
  models: MediaProviderModel[];
  revision: string;
  loadError?: string;
};
