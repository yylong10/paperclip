import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {dependency,hostRoot} from './scripts/toolchain.mjs';
const {build}=dependency('esbuild');
const root=path.dirname(fileURLToPath(import.meta.url));
const source=fs.readFileSync(hostRoot+'/server/src/services/plugin-database.ts','utf8');
// Compile the actual host's pure validator section without importing its DB
// service or initializing another server. No policy is reimplemented here.
const pure="import {createHash} from 'node:crypto';\n"+source.slice(source.indexOf('const IDENTIFIER_RE'),source.indexOf('export interface ApplyPluginMigrationsOptions'));
await build({stdin:{contents:pure,loader:'ts'},bundle:true,platform:'node',format:'esm',outfile:root+'/dist/host-validator.mjs'});
const validator=await import(pathToFileURL(root+'/dist/host-validator.mjs'));
const statements=[...JSON.parse(fs.readFileSync(root+'/sql-statements.json')),...JSON.parse(fs.readFileSync(root+'/memory-sql-statements.json')),...JSON.parse(fs.readFileSync(root+'/controls-sql-statements.json')),...JSON.parse(fs.readFileSync(root+'/workflow-sql-statements.json'))];
for(const {kind,q,namespace}of statements){
 try{if(kind==='query')validator.validatePluginRuntimeQuery(q,namespace,['companies','heartbeat_runs','cost_events','agents','issues']);else validator.validatePluginRuntimeExecute(q,namespace);}
 catch(error){console.error(q);throw error;}
}
for(const file of ['003_discussion_routing.sql','004_discussion_memory.sql','005_round_interventions.sql','006_workflow_finish.sql'])for(const statement of fs.readFileSync(root+'/migrations/'+file,'utf8').split(';').map(s=>s.trim()).filter(Boolean))validator.validatePluginMigrationStatement(statement,'plugin_boardroom_79f8e138fc',['companies','heartbeat_runs','cost_events','agents','issues']);
const report={passed:true,hostRuntimeStatements:statements.length,migrationValidated:true};fs.writeFileSync(root+'/host-sql-results.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report));
