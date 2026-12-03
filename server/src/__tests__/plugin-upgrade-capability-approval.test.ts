import { describe, it, expect } from 'vitest';
import { hasExactCapabilityApproval as exact } from '../services/upgrade-capability-approval.js';
describe('explicit admin capability delta approval',()=>{
 it('keeps default closed and rejects wildcard, extra and duplicate approvals',()=>{expect(exact(['issues.create'])).toBe(false);expect(exact(['issues.create'],['*'])).toBe(false);expect(exact(['issues.create'],['issues.create','issues.wakeup'])).toBe(false);expect(exact(['issues.create'],['issues.create','issues.create'])).toBe(false);});
 it('accepts only the complete exact capability delta',()=>{expect(exact(['issues.create','issues.wakeup'],['issues.wakeup','issues.create'])).toBe(true);expect(exact(['issues.create','issues.wakeup'],['issues.create'])).toBe(false);});
});
