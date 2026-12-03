import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {isolatedBuildEnvironment,cleanRebuild} from '../clean-rebuild.mjs';
test('isolated rebuild excludes financial, auth and module-resolution values and user package configuration',()=>{
 const root=path.resolve('synthetic-rebuild');const e=isolatedBuildEnvironment({PATH:'system-bin',DATABASE_URL:'SYNTHETIC_ONLY_NOT_VALID_DATABASE',SESSION_HMAC_KEY:'SYNTHETIC_ONLY_NOT_VALID_SESSION',NATIVE_SOURCE_PRIVATE_KEY:'SYNTHETIC_ONLY_NOT_VALID_SIGNER',NODE_OPTIONS:'--require unsafe',NODE_PATH:'old-dependencies',HOME:'original-profile',npm_config_userconfig:'original-npmrc',HTTPS_PROXY:'https://proxy.invalid'},root);
 assert.equal(e.PATH,'system-bin');assert.equal(e.HTTPS_PROXY,'https://proxy.invalid');for(const name of ['DATABASE_URL','SESSION_HMAC_KEY','NATIVE_SOURCE_PRIVATE_KEY','NODE_OPTIONS','NODE_PATH'])assert.equal(e[name],undefined);
 assert.equal(e.HOME,path.join(root,'home'));assert.equal(e.USERPROFILE,path.join(root,'home'));assert.equal(e.npm_config_userconfig,path.join(root,'empty.npmrc'));assert.equal(e.npm_config_globalconfig,path.join(root,'empty-global.npmrc'));assert.equal(e.npm_config_registry,'https://registry.npmjs.org');assert.equal(e.PRISMA_SKIP_POSTINSTALL_GENERATE,'true');assert.match(e.ANYGROK_BUNDLE_CANARY,/^SYNTHETIC_ONLY_NOT_VALID_BUNDLE_CANARY_[A-F0-9]{32}$/);assert.notEqual(e.ANYGROK_BUNDLE_CANARY,isolatedBuildEnvironment({},root).ANYGROK_BUNDLE_CANARY);
});
test('dependency installation is explicit and relative archive/report paths fail before extraction',async()=>{
 await assert.rejects(cleanRebuild({}),/explicit/);
 await assert.rejects(cleanRebuild({allowInstall:true,archive:'relative',validation:'relative',python:'relative',reportPath:'relative'}),/absolute/);
 const p=path.resolve('missing');await assert.rejects(cleanRebuild({allowInstall:true,archive:p,validation:p,python:p,reportPath:p}),/new distinct JSON/);await assert.rejects(cleanRebuild({allowInstall:true,archive:p,validation:p,python:p,reportPath:p+'.report.json',commandTimeoutMs:0}),/deadline/);
});
