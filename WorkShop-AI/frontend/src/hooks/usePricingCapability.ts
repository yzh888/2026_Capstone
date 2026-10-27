import { useEffect, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { aiV3Api } from '../api/aiV3';
export type PricingCapability={enabled:boolean;response_version:'pricing-product-v2';environment:'synthetic_development_only'|'approved_pilot'};
export function usePricingCapability(){
 const {user}=useAuth(),[value,setValue]=useState<{owner:string;capability:PricingCapability}|null>(null);
 useEffect(()=>{
  setValue(null);if(!user)return;
  const controller=new AbortController(),owner=user.id;
  void aiV3Api.pricingCapabilities(controller.signal).then(c=>{if(c&&!controller.signal.aborted)setValue({owner,capability:c});}).catch(()=>{});
  return ()=>controller.abort();
 },[user?.id]);
 return value?.owner===user?.id?value?.capability:null;
}
