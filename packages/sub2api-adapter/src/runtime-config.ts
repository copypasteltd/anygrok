import { readFile, lstat } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { nativeConfigDigest, verifyNativeCapabilityManifest, type RuntimeBinding } from './capability-manifest.js';
const id=z.string().regex(/^[1-9][0-9]{0,18}$/).refine(v=>BigInt(v)<=9223372036854775807n);
const schema=z.object({schema_version:z.literal('anygrok.native-runtime.v2'),profile:z.enum(['bff','read','provision','supply','credit','refund_control','bonus_issue']),base_url:z.string().url(),environment:z.string().min(1),instance:z.string().min(1),epoch:z.string().min(1),native_commit:z.string().regex(/^[a-f0-9]{40}$/),native_artifact_sha256:z.string().regex(/^[a-f0-9]{64}$/),manifest_path:z.string().min(1),groups:z.object({official:id,market:id,quarantine:id}).strict(),access_profiles:z.record(z.string().uuid(),z.object({group:z.enum(['official','market'])}).strict()).default({}),credential_version_ref:z.string().min(1).max(200).optional(),secret_directory:z.string().optional(),allow_private_http:z.boolean().default(false),grok:z.object({redirectURI:z.string().url(),authorizationOrigins:z.array(z.string().url()).min(1),proxyId:id.optional()}).strict().optional(),quarantine:z.object({saasMode:z.literal(true),ungroupedIsolation:z.literal(true),allEntrypointsGroupBound:z.literal(true),noSubscriptionOrComposite:z.literal(true),quarantineExclusive:z.literal(true),noConsumerQuarantineAccess:z.literal(true)}).strict().optional(),supply_observation:z.object({enabled:z.literal(true),max_snapshot_age_ms:z.number().int().min(1000).max(600000)}).strict().optional(),scan:z.object({page_size:z.number().int().min(1).max(1000),max_pages_per_tick:z.number().int().min(1).max(100),overlap_ms:z.number().int().min(1000).max(604800000),mature_days:z.number().int().min(1).max(90)}).strict().optional()}).strict();
export async function readBoundedNativeJSON(file:string):Promise<unknown>{if(!path.isAbsolute(file))throw new Error('Native policy needs absolute path');const st=await lstat(file);if(!st.isFile()||st.isSymbolicLink()||st.size>262144)throw new Error('Unsafe native policy file');return JSON.parse(await readFile(file,'utf8'));}
export async function loadNativeRuntimePolicy(file:string,profile:RuntimeBinding['profile'],publicKeys:Readonly<Record<string,string>>,options:{allowSynthetic?:boolean;now?:string}={}){
    const policy=schema.parse(await readBoundedNativeJSON(file));
    if(policy.profile!==profile||new Set(Object.values(policy.groups)).size!==3)throw new Error('Native process profile mismatch');
    if(profile!=='supply'&&(policy.grok||policy.quarantine))throw new Error('Grok policy belongs only in supply worker');
    if(policy.supply_observation&&profile!=='supply')throw new Error('Supply observation configuration belongs only in supply worker');
    const {manifest_path,...config}=policy;
    const binding:RuntimeBinding={profile,environment:policy.environment,instance:policy.instance,epoch:policy.epoch,native_commit:policy.native_commit,native_artifact_sha256:policy.native_artifact_sha256,config_sha256:nativeConfigDigest(config),adapter_version:'anygrok-sub2api-v0.5',schema_version:'native-http-v1'};
    const capabilities=verifyNativeCapabilityManifest(await readBoundedNativeJSON(manifest_path),binding,publicKeys,options);
    if(policy.supply_observation&&!capabilities.scopes.includes('native.supply.observation'))throw new Error('Explicit native supply observation capability required');
    return {policy,capabilities,binding};
}
