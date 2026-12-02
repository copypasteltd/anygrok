/** Regenerate reviewed contract snapshots only. No install/network/real API calls. */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const source = new URL('../../../docs/technical/contracts/platform-openapi.json', import.meta.url);
const target = new URL('./', import.meta.url);
const document = JSON.parse(readFileSync(source, 'utf8'));
const components = Object.keys(document.components.schemas);
const write = (name, text) => writeFileSync(new URL(name, target), text, 'utf8');
const operations = Object.entries(document.paths).flatMap(([path, item]) => Object.entries(item).filter(([method]) => ['get', 'post', 'put', 'patch', 'delete', 'head', 'options'].includes(method)).map(([method, definition]) => ({ path, method, ...definition })));
if (operations.length !== 100 || new Set(operations.map(o => o.operationId)).size !== operations.length) throw new Error('Expected exactly 100 unique operations');
const typeOf = schema => {
  if (!schema) return 'undefined';
  if (schema.$ref) { const name = schema.$ref.split('/').at(-1); if (!components.includes(name)) throw new Error('Unresolved schema ref ' + schema.$ref); return name === 'Error' ? 'ApiError' : name; }
  if (Object.hasOwn(schema, 'const')) return JSON.stringify(schema.const);
  if (schema.enum) return schema.enum.map(value => JSON.stringify(value)).join(' | ');
  if (schema.anyOf) return '(' + schema.anyOf.map(typeOf).join(' | ') + ')';
  if (schema.type === 'null') return 'null';
  if (schema.type === 'string') return 'string';
  if (schema.type === 'number' || schema.type === 'integer') return 'number';
  if (schema.type === 'boolean') return 'boolean';
  if (schema.type === 'array') return '(' + typeOf(schema.items) + ')[]';
  if (schema.type === 'object') return '{ ' + Object.entries(schema.properties ?? {}).map(([key, value]) => JSON.stringify(key) + (schema.required?.includes(key) ? '' : '?') + ': ' + typeOf(value)).join('; ') + ' }';
  throw new Error('Unrepresentable HTTP schema');
};
write('openapi.generated.ts', '// Generated snapshot of docs/technical/contracts/platform-openapi.json. Do not edit by hand.\nexport const openapi = ' + JSON.stringify(document, null, 2) + ' as const;\n');
write('dto.generated.ts', "// Generated DTO exports: each component is inferred from its strict Zod schema.\nimport type { z } from 'zod';\nimport type { schemas } from './schemas.js';\n\n" + components.map(name => 'export type ' + (name === 'Error' ? 'ApiError' : name) + ' = z.infer<typeof schemas.' + name + '>;').join('\n') + "\nexport type User = UserView;\nexport type Key = KeyRef;\nexport type Usage = UsageObservation;\nexport type { JsonValue, JsonPrimitive, JsonObject } from './schema-engine.js';\n");
write('routes.generated.ts', '// Generated operationId -> OpenAPI relative route templates.\nexport const routes = Object.freeze({\n' + operations.map(o => '  ' + o.operationId + ': ' + JSON.stringify(o.path) + ',').join('\n') + '\n} as const);\nexport type OperationId = keyof typeof routes;\n');
const inputs = [], responses = [], imports = new Set(['JsonValue']);
for (const operation of operations) {
  const parameters = operation.parameters.map(p => p.$ref ? document.components.parameters[p.$ref.split('/').at(-1)] : p);
  const parameterType = location => '{ ' + parameters.filter(p => p.in === location).map(p => JSON.stringify(p.name) + (p.required ? '' : '?') + ': ' + typeOf(p.schema)).join('; ') + ' }';
  const body = operation['x-authentication'] ? 'Uint8Array' : operation.requestBody ? typeOf(operation.requestBody.content['application/json'].schema) : 'undefined';
  const success = Object.entries(operation.responses).find(([status]) => /^[23]/.test(status))?.[1];
  const response = success?.content?.['application/json']?.schema ? typeOf(success.content['application/json'].schema) : 'JsonValue';
  for (const name of components) if (new RegExp('\\b' + name + '\\b').test(body + ' ' + response)) imports.add(name === 'Error' ? 'ApiError' : name);
  inputs.push('  ' + operation.operationId + ': { body' + (operation.requestBody ? '' : '?') + ': ' + body + '; query: ' + parameterType('query') + '; params: ' + parameterType('path') + ' };');
  responses.push('  ' + operation.operationId + ': ' + response + ';');
}
write('operation-types.generated.ts', "// Generated HTTP-only DTO type maps; no domain types are imported.\nimport type { " + [...imports].join(', ') + " } from './dto.generated.js';\nimport type { OperationId } from './routes.generated.js';\nexport interface OperationInputMap {\n" + inputs.join('\n') + "\n}\nexport interface OperationResponseMap {\n" + responses.join('\n') + "\n}\nexport type OperationRequest<Id extends OperationId> = OperationInputMap[Id];\nexport type OperationResponse<Id extends OperationId> = OperationResponseMap[Id];\nexport type ApiResponse<Id extends OperationId> = OperationResponseMap[Id];\n");
console.log('Generated ' + operations.length + ' operations and ' + components.length + ' schema DTOs from ' + fileURLToPath(source));
