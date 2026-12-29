import { ref } from 'vue';

const active=new Set<AbortController>();
const listeners=new Set<()=>void>();
export const workCount=ref(0);
let generation=0;
export const workEpoch=()=>generation;
export function onStopWork(stop:()=>void) {
  listeners.add(stop);
  return ()=>listeners.delete(stop);
}
export function trackWork(controller:AbortController) {
  if(controller.signal.aborted)return ()=>{};
  active.add(controller);
  workCount.value=active.size;
  const done=()=>{
    controller.signal.removeEventListener('abort',done);
    active.delete(controller);
    workCount.value=active.size;
  };
  controller.signal.addEventListener('abort',done,{once:true});
  return done;
}
export async function withWork<T>(signal:AbortSignal|undefined, run:(signal:AbortSignal)=>Promise<T>):Promise<T>{
  const controller=new AbortController(), cancel=()=>controller.abort();
  if(signal?.aborted)cancel();
  signal?.addEventListener('abort',cancel,{once:true});
  const done=trackWork(controller);
  try{
    controller.signal.throwIfAborted();
    const value=await run(controller.signal);
    if(controller.signal.aborted){
      (value as {result?:{revoke?:()=>void}})?.result?.revoke?.();
      controller.signal.throwIfAborted();
    }
    return value;
  }finally{
    signal?.removeEventListener('abort',cancel);
    done();
  }
}
export function stopWork(){
  generation++;
  for(const stop of listeners)stop();
  for(const controller of [...active])controller.abort();
}
