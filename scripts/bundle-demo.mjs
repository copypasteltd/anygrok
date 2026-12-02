import {createRequire} from 'node:module';
const {build}=createRequire(import.meta.resolve('tsx'))('esbuild');
import {mkdir} from 'node:fs/promises';
await mkdir('.runtime/bundles',{recursive:true});
await build({entryPoints:['scripts/demo-api-entry.ts'],bundle:true,platform:'node',target:'node24',format:'cjs',outfile:'.runtime/bundles/api-demo.cjs',sourcemap:false,external:['@nestjs/platform-express','@nestjs/microservices','@nestjs/microservices/*','@nestjs/websockets','@nestjs/websockets/*','@nestjs/platform-socket.io','@fastify/static','@fastify/view','class-transformer','class-validator','cache-manager','bufferutil','utf-8-validate'],logLevel:'warning'});
console.log('Built a LOCAL DEMO ONLY bundled entrypoint. Native PostgreSQL uses the regular compiled service.');
