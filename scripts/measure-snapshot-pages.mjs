// Replay the production cursor loop against the disposable database. Capture
// the actual page bodies before the Worker combines records or drops cursors.
import {readAccountSnapshot} from '../worker/supabase-store.mjs';

export const pageQuery='select public.harmonious_account_snapshot($1,$2,$3,$4) as data';
export async function snapshotPages(db,actorId,changes=[]){
  const pages=[];
  let bytes=0;
  const snapshot=await readAccountSnapshot(async input=>{
    const {p_actor,p_changes,p_after,p_limit}=input;
    const params=[p_actor,JSON.stringify(p_changes),p_after==null?null:JSON.stringify(p_after),p_limit];
    const {rows}=await db.query(pageQuery,params);
    const page=rows[0].data,body=JSON.stringify(page);
    pages.push({input,params,body});
    bytes+=Buffer.byteLength(body);
    return page;
  },actorId,changes);
  return {snapshot,pages,bytes};
}
