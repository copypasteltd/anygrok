const startedAt = new Date().toISOString();
try {
 const response = await fetch('https://api.osv.dev/v1/querybatch', { method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify({queries:[{package:{name:'vitest',ecosystem:'npm'},version:'4.1.12'}]}), signal:AbortSignal.timeout(15000),redirect:'error' });
 console.log(JSON.stringify({startedAt,status:response.status,body:await response.json()}));
} catch(error) { console.log(JSON.stringify({startedAt,name:error.name,message:error.message,cause: {code:error.cause?.code,syscall:error.cause?.syscall,message:error.cause?.message}})); process.exitCode=2; }
