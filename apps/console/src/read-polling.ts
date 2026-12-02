import {useEffect,useRef} from 'react';
/** A bounded read observer: unchanged structurally-shared DTOs must not stop polling. */
export function startReadPolling({read,visible,listen,maxAttempts,intervalMs}:{read:()=>Promise<unknown>;visible:()=>boolean;listen:(resume:()=>void)=>()=>void;maxAttempts:number;intervalMs:number}):()=>void {
 let alive=true,attempts=0,running=false,timer:ReturnType<typeof setTimeout>|null=null;
 function schedule(){if(!alive||running||timer||attempts>=maxAttempts||!visible())return;timer=setTimeout(async()=>{timer=null;if(!alive||!visible())return;running=true;attempts++;try{await read();}catch{/* read failures remain query errors; never resend a business write */}finally{running=false;schedule();}},intervalMs);}
 const unlisten=listen(schedule);schedule();return()=>{alive=false;if(timer)clearTimeout(timer);timer=null;unlisten();};
}
export function useBoundedReadPoll(id:string,enabled:boolean,finished:boolean,read:()=>Promise<unknown>,maxAttempts=30,intervalMs=2500):void {
 const latest=useRef(read);latest.current=read;
 useEffect(()=>{if(!id||!enabled||finished)return;return startReadPolling({read:()=>latest.current(),visible:()=>document.visibilityState==='visible',listen:resume=>{document.addEventListener('visibilitychange',resume);return()=>document.removeEventListener('visibilitychange',resume);},maxAttempts,intervalMs});},[id,enabled,finished,maxAttempts,intervalMs]);
}
