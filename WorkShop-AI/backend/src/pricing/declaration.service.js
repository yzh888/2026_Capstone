'use strict';
const {AppError}=require('../utils/app-error');
const repository=require('./declaration.repository');
const {declarationInputSchema,reviewInputSchema}=require('./declaration-contract');
function createDeclarationService({transaction,repo=repository}){
  if(typeof transaction!=='function')throw new TypeError('Backend transaction required.');
  return {
    getReview(kind,id,userId){return transaction(async client=>{
      const row=await repo.readSource(kind,id,userId,client,{reviewer:true});
      return {declaration_id:row.declaration_id,source_revision:row.source_revision,amount_minor:row.amount_minor,
        currency:row.currency,details:repo.currentDeclaration(row),confirmed_at:row.confirmed_at,
        review_status:repo.currentDeclaration(row)?row.review_status:'unknown'};
    });},
    get(kind,id,userId){return transaction(async client=>{
      const row=await repo.readSource(kind,id,userId,client,{provider:true});
      return {source_revision:row.source_revision,amount_minor:row.amount_minor,currency:row.currency,
        details:repo.currentDeclaration(row),review_status:repo.currentDeclaration(row)?row.review_status:'unknown'};
    });},
    confirm(kind,id,userId,input){return transaction(async client=>{
      const body=declarationInputSchema.parse(input),row=await repo.readSource(kind,id,userId,client,{provider:true,lock:true});
      if(!row.category_id)throw new AppError(409,'PRICE_CONTEXT_REQUIRED','A confirmed request category is required.');
      if(row.source_revision!==body.expected_revision||row.amount_minor!==body.expected_amount_minor
        ||row.currency!==body.details.currency.code)throw new AppError(409,'PRICE_CHANGED','Reload and confirm the current price.');
      return repo.declare(kind,row,userId,body.details,client);
    });},
    review(kind,id,userId,input){return transaction(async client=>{
      const body=reviewInputSchema.parse(input),row=await repo.readSource(kind,id,userId,client,{reviewer:true,lock:true});
      if(!repo.currentDeclaration(row)||row.declaration_id!==body.declaration_id||row.source_revision!==body.expected_revision
        ||row.confirmed_by===userId)throw new AppError(409,'PRICE_REVIEW_CONFLICT','A current declaration and a separate reviewer are required.');
      return repo.review(kind,row,userId,body,client);
    });},
  };
}
module.exports={createDeclarationService};
