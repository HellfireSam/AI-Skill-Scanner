/**
 * Declarative Provider/Model catalog (ADR-0030, ticket #31).
 *
 * One deployment-owned declaration says which Providers exist, which Models each
 * serves and what each Model can do and costs. The Agent Under Test, the judging
 * worker and the fixture generator all resolve a Model to its Provider through
 * `resolveModelConnection`, so a second OpenAI-compatible Provider (OpenRouter) is
 * configuration, not a second adapter stack.
 *
 * The catalog is pure data plus validation: no database, no network and no
 * vendor SDK. It is validated at boot with the rest of the typed configuration
 * (`src/lib/db/config.ts`) and again wherever an operator saves a Question, so a
 * malformed catalog or an unsupported Model/Capability pair fails fast instead of
 * failing an examinee's Session later.
 */

import { loadEnv } from "../env";
import type { QuestionCapabilities } from "../types";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type ProviderKind = "openai-compatible";

/** Declared capabilities a Question's Capabilities are checked against. */
export interface ModelCapabilities {
  /** Accepts image content parts (Images In). */
  vision: boolean;
  /** Supports the tool loop (Files Out and Skills). */
  tools: boolean;
  /** Accepts a reasoning-effort setting (Harness Profile). */
  reasoning: boolean;
}

/** The deployment's declared price for a Model. Stored per token, USD by default. */
export interface ModelPricing {
  currency: string;
  inputPerToken: number;
  /** Discounted price for a cache-hit prompt, when the Provider reports one. */
  cachedInputPerToken?: number;
  outputPerToken: number;
}

export interface ProviderDefinition {
  id: string;
  kind: ProviderKind;
  /** Base URL without `/chat/completions`. */
  baseUrl: string;
  /** Name of the environment variable holding this Provider's credential. */
  apiKeyEnv: string;
  /** Optional attribution/tenant headers sent on every request. */
  extraHeaders?: Record<string, string>;
}

export interface ModelDefinition {
  /** Catalog id the Harness Profile stores (e.g. `deepseek-flash`). */
  id: string;
  providerId: string;
  /** The id the Provider itself expects on the wire. */
  providerModelId: string;
  capabilities: ModelCapabilities;
  contextWindow: number;
  pricing: ModelPricing;
}

export interface ProviderCatalog {
  providers: ProviderDefinition[];
  models: ModelDefinition[];
}

/** The resolved connection for one Model: where to send it and with what headers. */
export interface ModelConnection {
  model: ModelDefinition;
  provider: ProviderDefinition;
  /** The wire model id (`model.providerModelId`). */
  providerModelId: string;
  baseUrl: string;
  apiKey: string;
  extraHeaders: Record<string, string>;
}

/** A catalog row rendered for the read-only Platform record (never a secret value). */
export interface PlatformCatalogProvider {
  id: string;
  kind: ProviderKind;
  baseUrl: string;
  apiKeyEnv: string;
  credentialConfigured: boolean;
  extraHeaderNames: string[];
}

export interface PlatformCatalogModel {
  id: string;
  providerId: string;
  providerModelId: string;
  capabilities: ModelCapabilities;
  contextWindow: number;
  pricing: ModelPricing;
}

export interface PlatformCatalog {
  providers: PlatformCatalogProvider[];
  models: PlatformCatalogModel[];
}

// ---------------------------------------------------------------------------
// Defaults
// ---------------------------------------------------------------------------

/** The default Agent Under Test Model id; the approved list always includes it. */
export const DEFAULT_AGENT_MODEL_ID = "deepseek-flash";
export const DEFAULT_PROVIDER_ID = "deepseek";
export const DEFAULT_API_KEY_ENV = "LLM_API_KEY";
const DEFAULT_DEEPSEEK_BASE_URL = "https://api.deepseek.com";
const DEFAULT_CONTEXT_WINDOW = 131_072;

/**
 * DeepSeek's published per-token prices for the approved Models, expressed in
 * USD. They are deployment defaults, not a billing integration: a deployment
 * overrides them in `PROVIDER_CATALOG_JSON`, and a later price change never
 * rewrites an already-recorded Cost Snapshot.
 */
const DEEPSEEK_PRICING: ModelPricing = {
  currency: "USD",
  inputPerToken: 0.00000028,
  cachedInputPerToken: 0.000000028,
  outputPerToken: 0.00000042,
};

/**
 * The catalog a deployment gets without extra configuration. `LLM_BASE_URL`
 * keeps pointing the default Provider at a proxy or an OpenAI-compatible gateway;
 * `PROVIDER_CATALOG_JSON` extends or overrides this declaration.
 */
export function defaultProviderCatalog(env: NodeJS.ProcessEnv = process.env): ProviderCatalog {
  const baseUrl = (env.LLM_BASE_URL ?? "").trim() || DEFAULT_DEEPSEEK_BASE_URL;
  return {
    providers: [
      {
        id: DEFAULT_PROVIDER_ID,
        kind: "openai-compatible",
        baseUrl,
        apiKeyEnv: DEFAULT_API_KEY_ENV,
      },
    ],
    models: [
      {
        id: DEFAULT_AGENT_MODEL_ID,
        providerId: DEFAULT_PROVIDER_ID,
        providerModelId: "deepseek-flash",
        capabilities: { vision: true, tools: true, reasoning: true },
        contextWindow: DEFAULT_CONTEXT_WINDOW,
        pricing: { ...DEEPSEEK_PRICING },
      },
      {
        id: "deepseek-chat",
        providerId: DEFAULT_PROVIDER_ID,
        providerModelId: "deepseek-chat",
        capabilities: { vision: false, tools: true, reasoning: true },
        contextWindow: DEFAULT_CONTEXT_WINDOW,
        pricing: { ...DEEPSEEK_PRICING },
      },
    ],
  };
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

/** Raised when the catalog (or a Model reference into it) is invalid. */
export class ProviderCatalogError extends Error {
  readonly issues: string[];
  constructor(message: string, issues: string[] = []) {
    super(message);
    this.name = "ProviderCatalogError";
    this.issues = issues;
  }
}

function fail(issues: string[]): never {
  throw new ProviderCatalogError(`Invalid provider catalog:\n- ${issues.join("\n- ")}`, issues);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requireString(value: unknown, label: string, issues: string[]): string | null {
  if (typeof value !== "string" || value.trim() === "") {
    issues.push(`${label} must be a non-empty string.`);
    return null;
  }
  return value.trim();
}

function requireNonNegative(value: unknown, label: string, issues: string[]): number | null {
  const numeric = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(numeric) || numeric < 0) {
    issues.push(`${label} must be a non-negative number.`);
    return null;
  }
  return numeric;
}

function requirePositiveInteger(value: unknown, label: string, issues: string[]): number | null {
  const numeric = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(numeric) || numeric <= 0) {
    issues.push(`${label} must be a positive whole number.`);
    return null;
  }
  return numeric;
}

function httpUrl(value: string): boolean {
  return /^https?:\/\/[^\s]+$/.test(value);
}

function parseProvider(raw: unknown, index: number, issues: string[]): ProviderDefinition | null {
  if (!isRecord(raw)) {
    issues.push(`providers[${index}] must be an object.`);
    return null;
  }
  const id = requireString(raw.id, `providers[${index}].id`, issues);
  if (raw.kind !== "openai-compatible") {
    issues.push(`providers[${index}].kind must be "openai-compatible".`);
  }
  const baseUrl = requireString(raw.baseUrl, `providers[${index}].baseUrl`, issues);
  if (baseUrl !== null && !httpUrl(baseUrl)) {
    issues.push(`providers[${index}].baseUrl must be an http(s) URL.`);
  }
  const apiKeyEnv = requireString(raw.apiKeyEnv, `providers[${index}].apiKeyEnv`, issues);
  let extraHeaders: Record<string, string> | undefined;
  if (raw.extraHeaders !== undefined) {
    if (!isRecord(raw.extraHeaders)) {
      issues.push(`providers[${index}].extraHeaders must be an object.`);
    } else {
      extraHeaders = {};
      for (const [name, value] of Object.entries(raw.extraHeaders)) {
        if (typeof value !== "string") {
          issues.push(`providers[${index}].extraHeaders.${name} must be a string.`);
        } else {
          extraHeaders[name] = value;
        }
      }
    }
  }
  if (id === null || baseUrl === null || apiKeyEnv === null) return null;
  return {
    id,
    kind: "openai-compatible",
    baseUrl,
    apiKeyEnv,
    ...(extraHeaders && Object.keys(extraHeaders).length > 0 ? { extraHeaders } : {}),
  };
}

function parsePricing(raw: unknown, label: string, issues: string[]): ModelPricing | null {
  if (!isRecord(raw)) {
    issues.push(`${label} must be an object.`);
    return null;
  }
  const currency = requireString(raw.currency ?? "USD", `${label}.currency`, issues) ?? "USD";
  const inputPerToken = requireNonNegative(raw.inputPerToken, `${label}.inputPerToken`, issues);
  const outputPerToken = requireNonNegative(raw.outputPerToken, `${label}.outputPerToken`, issues);
  const cachedInputPerToken =
    raw.cachedInputPerToken === undefined
      ? undefined
      : requireNonNegative(raw.cachedInputPerToken, `${label}.cachedInputPerToken`, issues);
  if (inputPerToken === null || outputPerToken === null) return null;
  return {
    currency,
    inputPerToken,
    outputPerToken,
    ...(cachedInputPerToken !== null && cachedInputPerToken !== undefined ? { cachedInputPerToken } : {}),
  };
}

function parseCapabilities(raw: unknown, label: string, issues: string[]): ModelCapabilities | null {
  if (!isRecord(raw)) {
    issues.push(`${label} must be an object with vision, tools and reasoning booleans.`);
    return null;
  }
  const result: ModelCapabilities = { vision: false, tools: false, reasoning: false };
  let ok = true;
  for (const key of ["vision", "tools", "reasoning"] as const) {
    if (typeof raw[key] !== "boolean") {
      issues.push(`${label}.${key} must be a boolean.`);
      ok = false;
    } else {
      result[key] = raw[key];
    }
  }
  return ok ? result : null;
}

function parseModel(raw: unknown, index: number, providerIds: Set<string>, issues: string[]): ModelDefinition | null {
  if (!isRecord(raw)) {
    issues.push(`models[${index}] must be an object.`);
    return null;
  }
  const id = requireString(raw.id, `models[${index}].id`, issues);
  const providerId = requireString(raw.providerId, `models[${index}].providerId`, issues);
  if (providerId !== null && !providerIds.has(providerId)) {
    issues.push(`models[${index}].providerId "${providerId}" does not name a declared Provider.`);
  }
  const providerModelId = requireString(raw.providerModelId, `models[${index}].providerModelId`, issues);
  const capabilities = parseCapabilities(raw.capabilities, `models[${index}].capabilities`, issues);
  const contextWindow = requirePositiveInteger(raw.contextWindow, `models[${index}].contextWindow`, issues);
  const pricing = parsePricing(raw.pricing, `models[${index}].pricing`, issues);
  if (id === null || providerId === null || providerModelId === null || capabilities === null || contextWindow === null || pricing === null) {
    return null;
  }
  return { id, providerId, providerModelId, capabilities, contextWindow, pricing };
}

/**
 * Validates and normalises a catalog document. Aggregates every issue into one
 * error so an operator fixes the whole declaration in one pass.
 */
export function parseProviderCatalog(raw: unknown): ProviderCatalog {
  if (!isRecord(raw)) fail(["the catalog must be an object with providers and models arrays."]);
  const issues: string[] = [];
  const rawProviders = Array.isArray(raw.providers) ? raw.providers : [];
  const rawModels = Array.isArray(raw.models) ? raw.models : [];
  if (!Array.isArray(raw.providers)) issues.push("providers must be an array.");
  if (!Array.isArray(raw.models)) issues.push("models must be an array.");

  const providers: ProviderDefinition[] = [];
  const providerIds = new Set<string>();
  rawProviders.forEach((entry, index) => {
    const provider = parseProvider(entry, index, issues);
    if (!provider) return;
    if (providerIds.has(provider.id)) {
      issues.push(`providers[${index}].id "${provider.id}" is declared more than once.`);
      return;
    }
    providerIds.add(provider.id);
    providers.push(provider);
  });

  const models: ModelDefinition[] = [];
  const modelIds = new Set<string>();
  rawModels.forEach((entry, index) => {
    const model = parseModel(entry, index, providerIds, issues);
    if (!model) return;
    if (modelIds.has(model.id)) {
      issues.push(`models[${index}].id "${model.id}" is declared more than once.`);
      return;
    }
    modelIds.add(model.id);
    models.push(model);
  });

  if (providers.length === 0) issues.push("at least one Provider must be declared.");
  if (models.length === 0) issues.push("at least one Model must be declared.");
  if (issues.length > 0) fail(issues);
  return { providers, models };
}

function cloneProvider(provider: ProviderDefinition): Record<string, unknown> {
  return {
    ...provider,
    ...(provider.extraHeaders ? { extraHeaders: { ...provider.extraHeaders } } : {}),
  };
}

function cloneModel(model: ModelDefinition): Record<string, unknown> {
  return {
    ...model,
    capabilities: { ...model.capabilities },
    pricing: { ...model.pricing },
  };
}

/**
 * Applies a `PROVIDER_CATALOG_JSON` overlay to the resolved base catalog and
 * returns the document to validate. An entry with a matching id is merged over
 * the declared entry — the fields it sets replace, and `capabilities`, `pricing`
 * and `extraHeaders` merge one level deeper, so a deployment can override just a
 * price or add attribution headers — while an id that does not exist is appended
 * as a full entry. A partial document (only `providers` or only `models`) is
 * valid. The merged result is validated as a whole, so an inherited required
 * field is never skipped.
 */
export function applyProviderCatalogOverlay(base: ProviderCatalog, overlay: unknown): Record<string, unknown> {
  if (!isRecord(overlay)) {
    throw new ProviderCatalogError("Invalid provider catalog overlay:\n- PROVIDER_CATALOG_JSON must be an object.");
  }
  const issues: string[] = [];
  const readEntries = (value: unknown, label: string): Record<string, unknown>[] => {
    if (value === undefined) return [];
    if (!Array.isArray(value)) {
      issues.push(`${label} must be an array.`);
      return [];
    }
    const entries = value.map((entry, index) => {
      if (!isRecord(entry)) {
        issues.push(`${label}[${index}] must be an object.`);
        return {};
      }
      const id = typeof entry.id === "string" ? entry.id.trim() : "";
      if (id === "") issues.push(`${label}[${index}].id must be a non-empty string.`);
      return entry;
    });
    const seen = new Set<string>();
    for (const entry of entries) {
      if (typeof entry.id !== "string" || entry.id.trim() === "") continue;
      if (seen.has(entry.id)) {
        issues.push(`${label} declares "${entry.id}" more than once.`);
      }
      seen.add(entry.id);
    }
    return entries;
  };
  const overlayProviders = readEntries(overlay.providers, "providers");
  const overlayModels = readEntries(overlay.models, "models");
  if (issues.length > 0) fail(issues);
  if (overlayProviders.length === 0 && overlayModels.length === 0) {
    fail(["PROVIDER_CATALOG_JSON must declare at least one Provider or Model."]);
  }

  const providers = base.providers.map(cloneProvider);
  const providerIndex = new Map(providers.map((provider, index) => [provider.id, index]));
  for (const entry of overlayProviders) {
    const index = providerIndex.get(entry.id as string);
    if (index === undefined) {
      providers.push(entry);
      providerIndex.set(entry.id as string, providers.length - 1);
      continue;
    }
    const current = providers[index];
    const merged: Record<string, unknown> = { ...current, ...entry };
    if (isRecord(current.extraHeaders) || isRecord(entry.extraHeaders)) {
      merged.extraHeaders = {
        ...(isRecord(current.extraHeaders) ? current.extraHeaders : {}),
        ...(isRecord(entry.extraHeaders) ? entry.extraHeaders : {}),
      };
    }
    providers[index] = merged;
  }

  const models = base.models.map(cloneModel);
  const modelIndex = new Map(models.map((model, index) => [model.id, index]));
  for (const entry of overlayModels) {
    const index = modelIndex.get(entry.id as string);
    if (index === undefined) {
      models.push(entry);
      modelIndex.set(entry.id as string, models.length - 1);
      continue;
    }
    const current = models[index];
    const merged: Record<string, unknown> = { ...current, ...entry };
    for (const key of ["capabilities", "pricing"] as const) {
      if (isRecord(current[key]) || isRecord(entry[key])) {
        merged[key] = {
          ...(isRecord(current[key]) ? current[key] : {}),
          ...(isRecord(entry[key]) ? entry[key] : {}),
        };
      }
    }
    models[index] = merged;
  }
  return { providers, models };
}

/** Reads the deployment's `PROVIDER_CATALOG_JSON` overlay, when present. */
export function readProviderCatalogOverlay(env: NodeJS.ProcessEnv = process.env): unknown | null {
  const raw = (env.PROVIDER_CATALOG_JSON ?? "").trim();
  if (raw === "") return null;
  try {
    return JSON.parse(raw);
  } catch (error) {
    throw new ProviderCatalogError(
      `PROVIDER_CATALOG_JSON is not valid JSON: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

function catalogEnvCacheKey(env: NodeJS.ProcessEnv): string {
  return [
    env.LLM_BASE_URL ?? "",
    env.PROVIDER_CATALOG_JSON ?? "",
    env.APPROVED_AGENT_MODELS ?? "",
    env.LLM_MODEL ?? "",
  ].join("\u0000");
}

let cached: { key: string; catalog: ProviderCatalog } | null = null;

/**
 * Resolves the effective catalog: the default declaration, extended/overridden by
 * `PROVIDER_CATALOG_JSON`, validated. Memoised on the inputs that shape it so a
 * page render does not re-parse the JSON on every request.
 */
export function resolveProviderCatalog(env: NodeJS.ProcessEnv = process.env): ProviderCatalog {
  loadEnv();
  const key = catalogEnvCacheKey(env);
  if (cached && cached.key === key) return cached.catalog;
  const base = parseProviderCatalog(defaultProviderCatalog(env));
  const overlay = readProviderCatalogOverlay(env);
  const catalog = overlay === null ? base : parseProviderCatalog(applyProviderCatalogOverlay(base, overlay));
  validateApprovedModels(catalog, env);
  cached = { key, catalog };
  return catalog;
}

/** Clears the memoised catalog; tests mutate the environment between cases. */
export function resetProviderCatalogCache(): void {
  cached = null;
}

/** The Models the config workbench may offer, in declared order. */
export function catalogModelIds(catalog: ProviderCatalog): string[] {
  return catalog.models.map((model) => model.id);
}

export function findCatalogModel(catalog: ProviderCatalog, modelId: string): ModelDefinition | null {
  return catalog.models.find((model) => model.id === modelId) ?? null;
}

/** One clear error for an unknown Model id, shared by every resolve/save path. */
export function missingCatalogModelError(catalog: ProviderCatalog, modelId: string): ProviderCatalogError {
  return new ProviderCatalogError(
    `Model "${modelId}" is not declared in the provider catalog (${catalogModelIds(catalog).join(", ")}).`,
    [`model "${modelId}" is not in the provider catalog.`],
  );
}

/** The deployment's default Agent Under Test Model id. */
export function resolveDefaultModelId(catalog: ProviderCatalog, env: NodeJS.ProcessEnv = process.env): string {
  const configured = (env.LLM_MODEL ?? "").trim();
  if (configured !== "" && findCatalogModel(catalog, configured)) return configured;
  return catalog.models.some((model) => model.id === DEFAULT_AGENT_MODEL_ID)
    ? DEFAULT_AGENT_MODEL_ID
    : (catalog.models[0]?.id ?? DEFAULT_AGENT_MODEL_ID);
}

/**
 * The approved-model allowlist: the deployment's configured list, validated
 * against the catalog, always including the deployment default. An entry that
 * does not name a catalog Model is a configuration error, never silently ignored.
 */
export function resolveApprovedAgentModels(catalog: ProviderCatalog, env: NodeJS.ProcessEnv = process.env): string[] {
  const defaultModel = resolveDefaultModelId(catalog, env);
  const raw = (env.APPROVED_AGENT_MODELS ?? "").trim();
  const configured =
    raw === ""
      ? []
      : raw
          .split(",")
          .map((model) => model.trim())
          .filter((model) => model.length > 0);
  const candidates = Array.from(new Set([...configured, defaultModel]));
  const unknown = candidates.filter((modelId) => findCatalogModel(catalog, modelId) === null);
  if (unknown.length > 0) {
    throw new ProviderCatalogError(
      `Approved model${unknown.length === 1 ? "" : "s"} ${unknown
        .map((modelId) => `"${modelId}"`)
        .join(", ")} not declared in the provider catalog (${catalogModelIds(catalog).join(", ")}).`,
      unknown.map((modelId) => `approved model "${modelId}" is not in the provider catalog.`),
    );
  }
  return candidates.sort();
}

/** Boot validation: an explicitly configured `LLM_MODEL` must exist in the catalog. */
export function validateApprovedModels(catalog: ProviderCatalog, env: NodeJS.ProcessEnv = process.env): void {
  const configuredDefault = (env.LLM_MODEL ?? "").trim();
  // An explicit LLM_MODEL that is not in the catalog is a boot error: the
  // deployment believes it configured a Model the platform cannot resolve.
  if (configuredDefault !== "" && findCatalogModel(catalog, configuredDefault) === null) {
    throw new ProviderCatalogError(
      `LLM_MODEL "${configuredDefault}" is not declared in the provider catalog (${catalogModelIds(catalog).join(", ")}).`,
      [`LLM_MODEL "${configuredDefault}" is not in the provider catalog.`],
    );
  }
  resolveApprovedAgentModels(catalog, env);
}

// ---------------------------------------------------------------------------
// Resolution
// ---------------------------------------------------------------------------

/**
 * Resolves a catalog Model to the Provider connection used on the wire. This is
 * the one function the Agent Under Test, the judge path and the fixture generator
 * share, so they can never disagree about which Provider serves a Model.
 */
export function resolveModelConnection(
  catalog: ProviderCatalog,
  modelId: string,
  env: NodeJS.ProcessEnv = process.env,
): ModelConnection {
  const model = findCatalogModel(catalog, modelId);
  if (!model) throw missingCatalogModelError(catalog, modelId);
  const provider = catalog.providers.find((candidate) => candidate.id === model.providerId);
  if (!provider) {
    throw new ProviderCatalogError(
      `Model "${modelId}" names Provider "${model.providerId}", which is not declared in the catalog.`,
      [`model "${modelId}" references unknown provider "${model.providerId}".`],
    );
  }
  return {
    model,
    provider,
    providerModelId: model.providerModelId,
    baseUrl: provider.baseUrl,
    apiKey: (env[provider.apiKeyEnv] ?? "").trim(),
    extraHeaders: { ...(provider.extraHeaders ?? {}) },
  };
}

/** Resolves the connection for the deployment's default Model. */
export function resolveDefaultModelConnection(env: NodeJS.ProcessEnv = process.env): ModelConnection {
  const catalog = resolveProviderCatalog(env);
  return resolveModelConnection(catalog, resolveDefaultModelId(catalog, env), env);
}

// ---------------------------------------------------------------------------
// Capability enforcement
// ---------------------------------------------------------------------------

/**
 * Explains why a Model cannot support a Question's saved Capabilities, or null
 * when it can. Pure: the save path, Ready and the Session start all use it.
 *
 * - Images In needs vision.
 * - Files Out and Skills need the tool loop.
 * - A non-empty reasoning effort needs a reasoning-capable Model.
 */
export function capabilityCompatibilityError(
  model: ModelDefinition,
  capabilities: QuestionCapabilities,
  reasoningEffort?: string | null,
  /** True when a Material Item disclosed in the Agent's context is an image (#44). */
  imageMaterialInContext = false,
  /**
   * True when a Single prompt's Reference prompt carries an image attachment
   * (#410). Replaying it needs a vision-capable Model even though Single prompt
   * authors no Images In capability.
   */
  imageReferencePromptAttachment = false,
): string | null {
  const gaps: string[] = [];
  const visionRequiredBy = [
    capabilities.imagesIn ? "Images In" : null,
    imageMaterialInContext ? "Image Materials in the Agent context" : null,
    imageReferencePromptAttachment ? "Image Reference prompt attachments" : null,
  ].filter((label): label is string => label !== null);
  if (visionRequiredBy.length > 0 && !model.capabilities.vision) {
    gaps.push(
      `${visionRequiredBy.join(" and ")} ${visionRequiredBy.length === 1 ? "requires" : "require"} a vision-capable Model; "${model.id}" does not declare vision.`,
    );
  }
  if (capabilities.filesOut && !model.capabilities.tools) {
    gaps.push(`Files Out requires a tool-capable Model; "${model.id}" does not declare tools.`);
  }
  if (capabilities.skills.length > 0 && !model.capabilities.tools) {
    gaps.push(`Skills require a tool-capable Model; "${model.id}" does not declare tools.`);
  }
  const effort = (reasoningEffort ?? "").trim().toLowerCase();
  if (effort !== "" && effort !== "none" && !model.capabilities.reasoning) {
    gaps.push(`Reasoning effort "${reasoningEffort}" requires a reasoning-capable Model; "${model.id}" does not declare reasoning.`);
  }
  return gaps.length === 0 ? null : gaps.join(" ");
}

/**
 * Save-time check for a Question's Capabilities against its Harness Profile's
 * Model. Throws `ProviderCatalogError` so the caller maps it to the API's
 * `{ ok: false, code, error }` contract.
 */
export function assertModelSupportsCapabilities(
  capabilities: QuestionCapabilities,
  modelId: string,
  reasoningEffort?: string | null,
  imageMaterialInContext = false,
  env: NodeJS.ProcessEnv = process.env,
  imageReferencePromptAttachment = false,
): void {
  const catalog = resolveProviderCatalog(env);
  const model = findCatalogModel(catalog, modelId);
  if (!model) throw missingCatalogModelError(catalog, modelId);
  const gap = capabilityCompatibilityError(
    model,
    capabilities,
    reasoningEffort,
    imageMaterialInContext,
    imageReferencePromptAttachment,
  );
  if (gap !== null) throw new ProviderCatalogError(gap, [gap]);
}

// ---------------------------------------------------------------------------
// Platform record projection
// ---------------------------------------------------------------------------

/**
 * Masks the catalog for the read-only Platform record: Providers show the
 * credential's environment-variable name and whether it is configured, never a
 * value; extra headers show names only.
 */
export function maskProviderCatalog(
  catalog: ProviderCatalog,
  env: NodeJS.ProcessEnv = process.env,
): PlatformCatalog {
  return {
    providers: catalog.providers.map((provider) => ({
      id: provider.id,
      kind: provider.kind,
      baseUrl: provider.baseUrl,
      apiKeyEnv: provider.apiKeyEnv,
      credentialConfigured: (env[provider.apiKeyEnv] ?? "").trim() !== "",
      extraHeaderNames: Object.keys(provider.extraHeaders ?? {}).sort(),
    })),
    models: catalog.models.map((model) => ({
      id: model.id,
      providerId: model.providerId,
      providerModelId: model.providerModelId,
      capabilities: { ...model.capabilities },
      contextWindow: model.contextWindow,
      pricing: { ...model.pricing },
    })),
  };
}
