import { apiRequest, cachedApiRead } from './client';
import type { VerificationApi } from '../components/verification/useProviderVerification';
const path='/providers/me/verification-submissions';
export const providerVerificationApi:VerificationApi = {
 business:(force=false)=>cachedApiRead('/providers/me/business-details',undefined,force),
 save:body=>apiRequest('/providers/me/business-details',{method:'PUT',body:JSON.stringify(body)}),
 list:(page,limit,status,force=false)=>cachedApiRead(`${path}?${new URLSearchParams({page:String(page),limit:String(limit),...(status?{status}:{})})}`,undefined,force),
 submit:body=>apiRequest(path,{method:'POST',body:JSON.stringify(body)}),
};
