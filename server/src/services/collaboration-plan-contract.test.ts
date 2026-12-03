import assert from 'node:assert/strict';
import {assertAcceptedWorkPackages} from './collaboration-plan-contract.js';
import {normalizeIssueExecutionPolicy} from './issue-execution-policy.js';
import {test} from 'vitest';
test('accepted plan binds all execution authority and survives generated policy IDs',()=>{
const a='11111111-1111-4111-8111-111111111111';
const package1={title:'只读检查',description:'核查任务接口',assigneeAgentId:a,status:'backlog',blockedByIssueIds:[],blockParentUntilDone:true,executionWorkspaceSettings:{mode:'shared_workspace',sharedWorkspaceConcurrency:'serialize',fileAccess:{readOnly:true,writePaths:[]}},executionPolicy:{mode:'normal',commentRequired:true,stages:[{type:'approval',participants:[{type:'user',userId:'user'}]}]}};
const body='说明\n```paperclip-work-packages\n'+JSON.stringify([package1])+'\n```';
assertAcceptedWorkPackages(body,[package1],true);
assertAcceptedWorkPackages(body,[{...package1,id:a,executionPolicy:normalizeIssueExecutionPolicy(package1.executionPolicy)}],true);
for(const delta of [{status:'todo'},{description:'扩大范围'},{assigneeAgentId:'22222222-2222-4222-8222-222222222222'},{executionPolicy:null},{blockedByIssueIds:[a]}])assert.throws(()=>assertAcceptedWorkPackages(body,[{...package1,...delta}],true));
assert.throws(()=>assertAcceptedWorkPackages('旧文本计划',[{...package1,status:'todo'}],true));
assertAcceptedWorkPackages('旧文本计划',[package1],true);
assert.throws(()=>assertAcceptedWorkPackages(body+'\n'+body,[package1],true));
console.log('ACCEPTED_PLAN_BINDING_PASSED');

});
