import {AccountError} from './account-policy.mjs';
import {INQUIRY_CAPABILITY} from '../dist/account-model.mjs';

// Call only with discussions projected for this reader or changes supplied
// by that reader. A hidden conversation must never cause an update prompt.
export function requireInquirySupport(capable,discussions=[],changes=[]){
  if(capable)return;
  const usesNewChoices=r=>r?.interaction?.version===8;
  const newer=r=>usesNewChoices(r)||Array.isArray(r?.history)&&r.history.some(usesNewChoices);
  if(!discussions.some(newer)&&!(Array.isArray(changes)&&changes.some(c=>c?.kind==='discussion'&&newer(c.value))))return;
  const error=new AccountError('This conversation uses newer questions. Keep this page open to preserve your unsaved work and reopen Harmonious in a new tab.',409);
  error.code='CLIENT_UPDATE_REQUIRED';
  error.requiredCapability=INQUIRY_CAPABILITY;
  throw error;
}
