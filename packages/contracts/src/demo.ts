import { z } from 'zod';
import { openapi } from './openapi.generated.js';
import { schemaCompiler } from './schemas.js';
import type { Catalog } from './dto.generated.js';
/** Explicit demo-only extension; never substitutes for a canonical production DTO. */
export const demoOptionsSchema = z.strictObject({
    currency_config_id: z.uuid(), monetary_scale_version_id: z.uuid(), channel_config_id: z.uuid(),
    access_profile_id: z.uuid(), region_config_id: z.uuid(), product_scope_id: z.uuid(),
    agreement_version_ids: z.array(z.uuid()), consent_digest: z.string().regex(/^sha256:[a-f0-9]{64}$/),
    callback_config_id: z.uuid(), legal_terms_version_id: z.uuid(),
    currency_label: z.string().min(1).max(80), sharing_rule_version_id: z.uuid(), timezone_config_id: z.uuid(),
    payout_channel_config_id: z.uuid().optional(), beneficiary_verification_id: z.uuid().optional(),
    hosted_setup_reference: z.string().min(1).max(512).optional(),
});
export type DemoOptions = z.infer<typeof demoOptionsSchema>;
export type DemoCatalog = Catalog & {
    simulation: true;
    options: DemoOptions;
};
const catalogShape: Record<string, z.ZodType> = Object.fromEntries(Object.entries(openapi.components.schemas.Catalog.properties).map(([key, schema]) => [key, schemaCompiler.compile(schema)]));
export const demoCatalogSchema: z.ZodType<DemoCatalog> = z.strictObject(catalogShape).extend({ simulation: z.literal(true), options: demoOptionsSchema }) as unknown as z.ZodType<DemoCatalog>;

