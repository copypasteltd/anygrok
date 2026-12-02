import {createHash} from 'node:crypto';
import {assert} from './utils.js';
function namespace(instance:string|null|undefined,epoch:string|null|undefined):{instance:string;epoch:string}|undefined{if(instance==null&&epoch==null)return undefined;assert(typeof instance==='string'&&instance.length>0&&instance.length<=100&&typeof epoch==='string'&&epoch.length>0&&epoch.length<=100&&!/[\u0000-\u001f\u007f]/.test(instance+epoch),'RECEIPT_NAMESPACE_INVALID',422);return{instance,epoch};}
function hash(value:string):string{return createHash('sha256').update(value).digest('hex');}
function uuid(domain:string,value:string):string{const h=hash(domain+'\u0000'+value);return h.slice(0,8)+'-'+h.slice(8,12)+'-5'+h.slice(13,16)+'-a'+h.slice(17,20)+'-'+h.slice(20,32);}
/** Full scoped identity includes instance and epoch. Legacy receipts without either retain their original ID. */
export function signedReceiptEvidenceId(issuer:string,environment:string,eventId:string,kind:string,instance?:string|null,epoch?:string|null):string{const ns=namespace(instance,epoch);return ns?uuid('signed-evidence-receipt/v3',JSON.stringify([issuer,environment,ns.instance,ns.epoch,eventId,kind])):uuid('signed-evidence-receipt/v2',JSON.stringify([issuer,environment,eventId,kind]));}
export function receiptInboxKey(issuer:string,environment:string,eventId:string,instance?:string|null,epoch?:string|null):string{const ns=namespace(instance,epoch);return 'signed-receipt/'+hash(JSON.stringify(ns?[issuer,environment,ns.instance,ns.epoch,eventId]:[issuer,environment,eventId]));}
export function receiptOriginalScopeKey(issuer:string,environment:string,instance:string|null,epoch:string|null,sourceRef:string,kind:string):string{return hash(JSON.stringify([issuer,environment,instance,epoch,kind,sourceRef]));}
