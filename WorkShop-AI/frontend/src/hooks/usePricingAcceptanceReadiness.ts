import { useEffect, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { aiV3Api } from '../api/aiV3';
import { isPricingAcceptanceEnvironment } from '../utils/pricingAcceptance';

export function usePricingAcceptanceReadiness() {
  const { user } = useAuth(), required = isPricingAcceptanceEnvironment();
  const [result, setResult] = useState<{owner:string;ready:boolean;failed:boolean}|null>(null);
  useEffect(() => {
    if (!required || !user) { setResult(null); return; }
    const owner=user.id;
    let controller:AbortController;
    const verify=() => {
      controller?.abort(); controller=new AbortController();
      const current=controller;
      setResult({owner,ready:false,failed:false});
      void aiV3Api.verifyPricingAcceptance(current.signal).then(value => {
        if (!current.signal.aborted) setResult({owner,ready:value.customer_id===owner,failed:value.customer_id!==owner});
      }).catch(() => { if (!current.signal.aborted) setResult({owner,ready:false,failed:true}); });
    };
    verify(); window.addEventListener('focus',verify);
    return () => { controller.abort(); window.removeEventListener('focus',verify); };
  },[required,user?.id]);
  const current=result?.owner===user?.id?result:null;
  return {required,ready:!required||Boolean(current?.ready),
    error:required&&(!user||current?.failed)?'Open the approved Pricing test session to enable sending.':null};
}
