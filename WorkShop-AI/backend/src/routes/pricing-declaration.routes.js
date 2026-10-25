const express=require('express');
const {authenticate}=require('../middleware/authenticate');
const {requireRole}=require('../middleware/require-role');
const {asyncHandler}=require('../utils/async-handler');
const {validateRequest}=require('../middleware/validate-request');
const {z}=require('zod');
const {withTransaction}=require('../config/database');
const {createDeclarationService}=require('../pricing/declaration.service');
const {declarationInputSchema,reviewInputSchema}=require('../pricing/declaration-contract');
function createPricingDeclarationRouter(service=createDeclarationService({transaction:withTransaction})){
  const router=express.Router(),params=z.object({kind:z.enum(['service','quote']),id:z.string().uuid()}).strict();
  router.use(authenticate);
  router.get('/:kind/:id/review',requireRole('admin'),validateRequest({params}),asyncHandler(async(req,res)=>
    res.json({pricing:await service.getReview(req.params.kind,req.params.id,req.auth.userId)})));
  router.get('/:kind/:id',requireRole('provider'),validateRequest({params}),asyncHandler(async(req,res)=>
    res.json({pricing:await service.get(req.params.kind,req.params.id,req.auth.userId)})));
  router.put('/:kind/:id',requireRole('provider'),validateRequest({params,body:declarationInputSchema}),asyncHandler(async(req,res)=>
    res.json({pricing:await service.confirm(req.params.kind,req.params.id,req.auth.userId,req.body)})));
  router.post('/:kind/:id/review',requireRole('admin'),validateRequest({params,body:reviewInputSchema}),asyncHandler(async(req,res)=>
    res.json({pricing:await service.review(req.params.kind,req.params.id,req.auth.userId,req.body)})));
  return router;
}
module.exports={createPricingDeclarationRouter};
