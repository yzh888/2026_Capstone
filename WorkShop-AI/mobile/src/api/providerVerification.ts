import { apiClient } from './client';
import type { VerificationApi } from '../components/verification/useProviderVerification';
const path='/providers/me/verification-submissions';
export const providerVerificationApi:VerificationApi = {
 business:(force=false)=>(force?apiClient.getFresh:apiClient.get)('/providers/me/business-details'),
 save:body=>apiClient.put('/providers/me/business-details',{body}),
 list:(page,limit,status,force=false)=>(force?apiClient.getFresh:apiClient.get)(path,{query:{page,limit,status}}),
 submit:body=>apiClient.post(path,{body}),
};
