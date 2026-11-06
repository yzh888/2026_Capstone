'use strict';
const fs=require('node:fs'),path=require('node:path');
const {createEvents}=require('./events');

// Explicit diagnostic opt-in. No environment reads or default runtime wiring.
// The caller supplies an existing private directory; never overwrite a file.
// Windows inherits directory ACLs: 0600 is not a Windows privacy guarantee.
// Deployment must restrict that directory to the service identity and operators.
// I/O failure disables logging, never the Agent. Partial records are not resumed
// after failure; status().failed must be monitored outside the Turn path.
function createFileSink({directory,filename,mode}){
  if(!['scripted_replay','interactive_diagnostic'].includes(mode)
    ||typeof directory!=='string'||!path.isAbsolute(directory)
    ||typeof filename!=='string'||!/^[A-Za-z0-9][A-Za-z0-9._-]{0,100}\.jsonl$/.test(filename)){
    throw new TypeError('Explicit diagnostic destination and mode required.');
  }
  let file=null,fd=null,closed=false,written=0,failed=false;
  try {
    const root=fs.realpathSync(directory);
    if(!fs.statSync(root).isDirectory())throw new TypeError('Diagnostic directory required.');
    file=path.join(root,filename);fd=fs.openSync(file,'ax',0o600);
  } catch(error) {
    // Refuse invalid/occupied destinations; operational I/O errors fail open.
    if(error instanceof TypeError||error.code==='EEXIST')throw error;
    failed=true;
  }
  // Reapply the same event/field allowlist even if the sink is called directly.
  const project=createEvents(event=>{
    try {
      const record=Buffer.from(JSON.stringify({timestamp:new Date().toISOString(),mode,...event})+'\n');
      let offset=0;
      while(offset<record.length){
        const count=fs.writeSync(fd,record,offset,record.length-offset);
        if(!Number.isInteger(count)||count<=0||count>record.length-offset){failed=true;return;}
        offset+=count;
      }
      written++;
    } catch { failed=true; }
  });
  const sink=event=>{
    if(closed||failed||typeof event?.event!=='string'||!event.event.startsWith('ai_v3.'))return;
    project(event.event.slice(6),event);
  };
  Object.defineProperties(sink,{
    file:{value:file},
    status:{value:()=>({written,failed,closed})},
    close:{value:()=>{if(!closed){closed=true;if(fd!==null){try{fs.closeSync(fd);}catch{failed=true;}}}}},
  });
  return sink;
}
module.exports={createFileSink};
