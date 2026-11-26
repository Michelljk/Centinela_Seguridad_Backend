import pg from 'pg';
import { opcionesConexion } from '../src/config.js';
import { spawnSync } from 'node:child_process';
const {Client}=pg; const client=new Client(opcionesConexion());
try { await client.connect(); const r=await client.query("SELECT count(*)::int AS total FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE'"); if(r.rows[0].total>0) throw new Error('La base ya contiene tablas. Se cancela para no sobrescribir datos; usa una base vacía o respalda antes de reinicializar.'); await client.end(); } catch(e) { await client.end().catch(()=>{}); console.error(e.message); process.exit(1); }
const run=(args)=>{const r=spawnSync('npm',args,{stdio:'inherit',shell:process.platform==='win32'}); if(r.status!==0) process.exit(r.status??1);};
run(['run','db:esquema']); run(['run','db:credenciales']); run(['run','db:datos']);
