'use strict';

// This explicit Jest setup is only for the scoped offline pricing/V3 invocation.
// Do not let importing legacy repositories load credentials or create a pool.
jest.mock('../../src/config/database',()=>({
  getPool(){throw new Error('Offline tests forbid database pools.');},
  withTransaction(){throw new Error('Offline tests require an injected transaction.');},
}));
jest.mock('dotenv',()=>({config(){throw new Error('Offline tests forbid environment-file loading.');}}));
jest.mock('pg',()=>{throw new Error('Offline tests forbid PostgreSQL clients.');});
jest.mock('openai',()=>{throw new Error('Offline tests forbid the OpenAI SDK.');});
jest.mock('stripe',()=>{throw new Error('Offline tests forbid the Stripe SDK.');},{virtual:true});
const deny=()=>{throw new Error('Offline tests forbid network calls or listeners.');};
for(const moduleName of ['node:http','node:https']){
  const module=require(moduleName);
  jest.spyOn(module,'request').mockImplementation(deny);
  jest.spyOn(module,'get').mockImplementation(deny);
}
const net=require('node:net');
jest.spyOn(net.Socket.prototype,'connect').mockImplementation(deny);
jest.spyOn(net.Server.prototype,'listen').mockImplementation(deny);
global.fetch=jest.fn(deny);
