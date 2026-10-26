'use strict';
// Credentials come from the caller's private disposable environment, never a file in Git.
const path = require('node:path');
const {spawn} = require('node:child_process');
require('../tests/helpers/delivery-network-guard.cjs');
const {Client} = require('pg');
async function run() {
  const client = new Client({host:process.env.DB_HOST,port:Number(process.env.DB_PORT),database:process.env.DB_NAME,user:process.env.DB_USER,password:process.env.DB_PASSWORD});
  await client.connect();
  try {
    const row=(await client.query("SELECT current_database() db,shobj_description(oid,'pg_database') marker FROM pg_database WHERE datname=current_database()")).rows[0];
    if(row.db!==process.env.V3_DELIVERY_DATABASE || row.marker!==process.env.V3_DELIVERY_MARKER) throw Error('Disposable database marker mismatch');
  } finally { await client.end(); }
  const env={...process.env,NODE_OPTIONS:'--require='+JSON.stringify(path.resolve(__dirname,'../tests/helpers/delivery-network-guard.cjs'))};
  for(const key of Object.keys(env)) if(/API_KEY|SECRET_KEY|REFERENCE_SECRET/.test(key)) delete env[key];
  env.AI_V3_ENABLED='false';env.AI_V3_PRICING_ENABLED='false';env.AI_V3_API_KEY='synthetic-never-sent';
  const args=process.argv.slice(2);
  const child=spawn(process.execPath,[require.resolve('jest/bin/jest'), '--runInBand', ...(args.length?args:['--runTestsByPath','tests/v3-pricing-delivery.integration.test.js'])],{cwd:path.resolve(__dirname,'..'),env,stdio:'inherit',windowsHide:true});
  child.on('error',()=>{console.error('Could not start isolated delivery tests');process.exitCode=1;});
  child.on('exit',code=>{process.exitCode=code??1;});
}
run().catch(error=>{console.error('Isolated test preflight failed:',error.code||error.message);process.exitCode=1;});
