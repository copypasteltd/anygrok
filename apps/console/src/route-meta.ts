import { routes } from './access';
export type ConsoleRoute = typeof routes[number];
/** Exact route-to-operation metadata: role names never grant navigation rights. */
export const opsRouteOperations = {
    '/ops': 'opsDashboard', '/ops/supply':'listSupplyReviewQueue', '/ops/payouts':'listOpsPayouts', '/ops/refunds':'listOpsRefunds', '/ops/settlements':'getOpsSettlement', '/ops/reconciliation':'listReconciliationCases', '/ops/risk':'listRiskCases', '/ops/config':'listConfigVersions', '/ops/audit':'listAudit', '/ops/support':'listOpsSupportTickets'
} as const satisfies Partial<Record<ConsoleRoute,string>>;
export function opsRouteOperationsFor(path:string):readonly string[] { if(path==='/ops/governance')return ['listEvidence','listApprovals','requestApproval','registerConfigArtifact'];if(path==='/ops/identity')return ['listOpsBootstrapRequests','listOpsRecoveryCases'];if(path==='/ops')return ['listSupplyReviewQueue','listOpsPayouts','listOpsRefunds','listRiskCases','listConfigVersions','listAudit','listOpsSupportTickets'];return [opsRouteOperation(path)]; }
export function opsRouteOperation(path:string):string { return (opsRouteOperations as Record<string,string>)[path] ?? ''; }
