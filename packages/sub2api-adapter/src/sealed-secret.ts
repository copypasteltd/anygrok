import { constants, createCipheriv, createDecipheriv, createPublicKey, privateDecrypt, publicEncrypt, randomBytes } from 'node:crypto';
import { z } from 'zod';
const schema=z.object({v:z.literal(1),key:z.string().min(1).max(2048),iv:z.string().regex(/^[a-f0-9]{24}$/),tag:z.string().regex(/^[a-f0-9]{32}$/),data:z.string().max(131072)}).strict();
/** BFF holds only the public key. Only the dedicated supply process can decrypt a callback. */
export function sealNativeSecret(value:string,reference:string,publicKey:string):string{
    if(!reference||value.length>65536)throw new Error('Sealed callback rejected');const pub=createPublicKey(publicKey);if(pub.asymmetricKeyType!=='rsa'||(pub.asymmetricKeyDetails?.modulusLength??0)<3072)throw new Error('Callback public key rejected');
    const key=randomBytes(32),iv=randomBytes(12);try{const cipher=createCipheriv('aes-256-gcm',key,iv);cipher.setAAD(Buffer.from(reference));const data=Buffer.concat([cipher.update(value,'utf8'),cipher.final()]);return JSON.stringify({v:1,key:publicEncrypt({key:pub,padding:constants.RSA_PKCS1_OAEP_PADDING,oaepHash:'sha256'},key).toString('base64'),iv:iv.toString('hex'),tag:cipher.getAuthTag().toString('hex'),data:data.toString('base64')});}finally{key.fill(0);}
}
export function openNativeSecret(value:string,reference:string,privateKey:string):string{
    const blob=schema.parse(JSON.parse(value));const key=privateDecrypt({key:privateKey,padding:constants.RSA_PKCS1_OAEP_PADDING,oaepHash:'sha256'},Buffer.from(blob.key,'base64'));try{const decipher=createDecipheriv('aes-256-gcm',key,Buffer.from(blob.iv,'hex'));decipher.setAAD(Buffer.from(reference));decipher.setAuthTag(Buffer.from(blob.tag,'hex'));return Buffer.concat([decipher.update(Buffer.from(blob.data,'base64')),decipher.final()]).toString('utf8');}finally{key.fill(0);}
}
