const test=require('node:test'),assert=require('node:assert/strict');
const {normalizeError}=require('./src/utils/httpErrors');
test('SQL and Prisma details never reach user responses',()=>{
 for(const error of [Object.assign(new Error('Invalid prisma.$queryRawUnsafe() invocation: column updatedAt does not exist'),{code:'P2010',meta:{code:'42703'}}),new Error('SQLSTATE 42703: column updatedAt does not exist'),new Error('secret internal path')]){
   const result=normalizeError(error);assert.equal(result.status,500);assert.equal(result.message,'Une erreur interne est survenue.');
 }
});
test('business errors and known conflict or timeout messages remain useful',()=>{
 assert.deepEqual(normalizeError({status:409,message:'Le plan a changé.'}),{status:409,message:'Le plan a changé.'});
 assert.equal(normalizeError({code:'P2028',message:'Invalid prisma invocation Transaction already closed'}).status,503);
 assert.equal(normalizeError({code:'P2002',meta:{target:['email']},message:'Invalid prisma.user.create() invocation'}).message,'Cet email existe deja.');
});
