import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
const require=createRequire(import.meta.url);
const app=spawn(process.execPath,['--require',resolve('e2e/server-network-guard.cjs'),require.resolve('next/dist/bin/next'),'start','--hostname','127.0.0.1','--port','3210'],{
  stdio:'inherit',env:{...process.env,CRSS_BROWSER_TEST:'1',NEXT_PUBLIC_SUPABASE_URL:'http://127.0.0.1:54329',NEXT_PUBLIC_SUPABASE_ANON_KEY:'test-only-publishable-key',SUPABASE_SERVICE_ROLE_KEY:'test-only-service-key',NEXT_TELEMETRY_DISABLED:'1'},
});
app.on('exit',code=>process.exit(code??1));
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>app.kill(signal));
