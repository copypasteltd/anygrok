import {envelopeSchema,consumerSchema} from './schemas.js';
import {idSchema,parseNative} from './safety.js';
/** Verify exact original native HTTP success bytes. This is not an upstream transaction ID or bonus bucket. */
export function decodeBonusIssueAcknowledgement(raw:Uint8Array,expectedUserId:string):{userId:string;role:'user';status:'active'}{
 idSchema.parse(expectedUserId);if(!raw.byteLength||raw.byteLength>1048576)throw Error('BONUS_ORIGINAL_RESPONSE_REJECTED');const envelope=envelopeSchema.parse(parseNative(new TextDecoder('utf-8',{fatal:true}).decode(raw)));if(envelope.code!=='0')throw Error('BONUS_ORIGINAL_RESPONSE_REJECTED');const user=consumerSchema.parse(envelope.data);if(user.id!==expectedUserId||user.status!=='active'||user.role!=='user'||!Number.isFinite(Number(user.balance))||!/^(?:0|[1-9][0-9]*)(?:[.][0-9]+)?(?:[eE][+-]?[0-9]+)?$/.test(user.balance))throw Error('BONUS_ORIGINAL_RESPONSE_REJECTED');return{userId:user.id,role:'user',status:'active'};
}
