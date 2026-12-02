import type {PlatformState} from '@anygrok/domain';
import {NormalizedMappingContext} from './normalized-mapper.js';
import {financeMappings} from './normalized-finance-mapper.js';
import {settlementMappings} from './normalized-settlement-mapper.js';
import {operationalMappings} from './normalized-operational-mapper.js';
import {nativeKeyMappings} from './normalized-key-mapper.js';
import {usageScanMappings} from './usage-scan-mapper.js';
import {auditMappings} from './audit-mapper.js';
import {evidenceMappings} from './normalized-evidence-mapper.js';
import {buildNormalizedUnit,type NormalizedUnit,type NormalizedUnitOptions} from './normalized-unit.js';
/** Public factory re-derives all typed columns from frozen business records; no table/SQL input from HTTP. */
export function createNormalizedStoreUnit(before:PlatformState,after:PlatformState,options:NormalizedUnitOptions):NormalizedUnit{
 const c=new NormalizedMappingContext(before,after,options.environment,options.issuedAt);financeMappings(c);settlementMappings(c);operationalMappings(c);nativeKeyMappings(c);usageScanMappings(c);evidenceMappings(c);auditMappings(c);return buildNormalizedUnit(before,after,c.output(),options);
}
