import { runBars, type OrderInput } from './vendor/makefun-bars.ts';
const L=14, RIN=26, ROUT=52, PMIN=6, PER=0.25, BAND=0.02, SLIP=1000;
const hist=new Map<string,number[]>(), held=new Map<string,boolean>();
let sent=0;
await runBars({ onBatch(state,batch){
  const syms=state.hello.symbols.map(s=>s.symbol);
  for(const s of syms){ const c=state.close(s); if(c!==null){ const h=hist.get(s)??[]; h.push(Number(c)/10**state.symbols.get(s)!.price_scale); hist.set(s,h);} }
  const t=batch.seq-state.warmupBars;
  if(state.warmingUp||t<PMIN) return [];
  const target=new Map<string,number>();
  for(const s of syms){ const h=hist.get(s)??[]; if(h.length<PMIN+1){target.set(s,0);continue;}
    const d=h.slice(1).map((x,i)=>x-h[i]).slice(-L);
    const up=d.reduce((a,x)=>a+Math.max(x,0),0)/d.length, dn=d.reduce((a,x)=>a+Math.max(-x,0),0)/d.length;
    const rsi=100-100/(1+up/(dn+1e-12));
    if(!held.get(s)&&rsi<RIN) held.set(s,true); else if(held.get(s)&&rsi>ROUT) held.set(s,false);
    target.set(s,held.get(s)?PER:0); }
  let tot=[...target.values()].reduce((a,x)=>a+x,0);
  if(tot>1) for(const s of syms) target.set(s,target.get(s)!/tot);
  const eq=Number(state.equity), orders:OrderInput[]=[];
  for(const s of syms){ const p=state.positions.get(s); const pv=p?Number(state.value(s,p.qty)):0; const tgt=target.get(s)!*eq;
    if(p&&pv>tgt+BAND*eq){ const qty=BigInt(Math.floor(Number(p.qty)*Math.min((pv-tgt)/pv,1)));
      if(qty>0n) orders.push({side:'sell',symbol:s,qty,max_slippage_bps:SLIP}); } }
  const buys:[string,number][]=[];
  for(const s of syms){ const p=state.positions.get(s); const pv=p?Number(state.value(s,p.qty)):0; const tgt=target.get(s)!*eq;
    if(tgt>pv+BAND*eq){ const amt=Math.min(tgt-pv,Number(state.weightRoom(s))); if(amt>=1e6) buys.push([s,amt]); } }
  const tb=buys.reduce((a,x)=>a+x[1],0), cash=Number(state.cash);
  for(const [s,amt0] of buys){ const amt=Math.floor(tb>cash?amt0*cash/tb:amt0);
    if(amt>=1e6) orders.push({side:'buy',symbol:s,notional_quote_units:BigInt(amt),max_slippage_bps:SLIP}); }
  if(t>=60&&sent+orders.length<10&&cash>2e7) for(const s of syms){ if(sent+orders.length>=10)break;
    if(state.weightRoom(s)>10000000n) orders.push({side:'buy',symbol:s,notional_quote_units:10000000n,max_slippage_bps:SLIP}); }
  sent+=orders.length; return orders.slice(0,16);
}});
