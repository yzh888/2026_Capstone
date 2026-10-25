const express=require('express');
const {authenticate}=require('../middleware/authenticate');
const {requireRole}=require('../middleware/require-role');
const {asyncHandler}=require('../utils/async-handler');
const {validateRequest}=require('../middleware/validate-request');
const {z}=require('zod');
const {withTransaction}=require('../config/database');
const {createRegistryLifecycle,draftSchema,approvalSchema,deploymentSchema,admissionSchema}=require('../pricing/authority-registry');
function createPricingRegistryRouter(service=createRegistryLifecycle({transaction:withTransaction,instanceId:process.env.AI_V3_PRICING_INSTANCE_ID})){
 const router=express.Router(),params=z.object({id:z.string().uuid()}).strict();
 router.use(authenticate,requireRole('admin'));
 router.get('/versions',asyncHandler(async(req,res)=>res.json({versions:await service.list(req.auth.userId)})));
 router.get('/versions/:id',validateRequest({params}),asyncHandler(async(req,res)=>res.json(await service.inspect(req.auth.userId,req.params.id))));
 router.post('/versions',validateRequest({body:draftSchema}),asyncHandler(async(req,res)=>res.status(201).json(await service.draft(req.auth.userId,req.body))));
 router.post('/versions/:id/approvals',validateRequest({params,body:approvalSchema}),asyncHandler(async(req,res)=>res.json(await service.approve(req.auth.userId,req.params.id,req.body))));
 router.post('/versions/:id/revoke',validateRequest({params,body:z.object({purpose:approvalSchema.shape.purpose}).strict()}),asyncHandler(async(req,res)=>res.json(await service.revoke(req.auth.userId,req.params.id,req.body.purpose))));
 router.put('/deployment',validateRequest({body:deploymentSchema}),asyncHandler(async(req,res)=>res.json(await service.deploy(req.auth.userId,req.body))));
 router.put('/admissions/:id',validateRequest({params,body:admissionSchema}),asyncHandler(async(req,res)=>res.json(await service.admit(req.auth.userId,req.params.id,req.body))));
 router.delete('/admissions/:id',validateRequest({params,body:z.object({}).strict()}),asyncHandler(async(req,res)=>res.json(await service.revokeAdmission(req.auth.userId,req.params.id))));
 return router;
}
module.exports={createPricingRegistryRouter};
