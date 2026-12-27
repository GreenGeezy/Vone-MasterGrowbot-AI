import { beforeEach, describe, expect, it, vi } from 'vitest';
const invoke=vi.hoisted(()=>vi.fn());
vi.mock('./supabaseClient',()=>({supabase:{functions:{invoke}}}));
import { diagnosePlant } from './geminiService';
beforeEach(()=>{
  invoke.mockReset();
  invoke.mockResolvedValue({data:{result:JSON.stringify({diagnosis:'Healthy',healthScore:95})},error:null});
});
describe('diagnosis request uses explicit Plant Health context',()=>{
  it('preserves a zero health score instead of substituting a healthy score',async()=>{
    invoke.mockResolvedValue({data:{result:JSON.stringify({diagnosis:'Severe damage',healthScore:0})},error:null});
    expect((await diagnosePlant('data:image/jpeg;base64,fixture',{growMethod:'Indoor'})).healthScore).toBe(0);
  });
  it.each(['Indoor','Outdoor','Greenhouse'] as const)('passes %s and the selected strain to the AI request',async growMethod=>{
    await diagnosePlant('data:image/png;base64,fixture',{strain:'My selected strain',growMethod,userProfile:{experience:'Novice',grow_mode:'Indoor'}});
    const [name,{body}]=invoke.mock.calls[0];
    expect(name).toBe('gemini-v3');
    expect(body.image).toBe('data:image/png;base64,fixture');
    expect(body.prompt).toContain('- Method: '+growMethod+'.');
    expect(body.prompt).toContain('- Strain: My selected strain');
  });
  it('never repeats a check that timed out, and stops after three quick failures',async()=>{
    vi.useFakeTimers();
    try {
      invoke.mockReset();invoke.mockImplementation(()=>new Promise(()=>{}));
      const slow=expect(diagnosePlant('data:image/jpeg;base64,fixture',{growMethod:'Indoor'})).rejects.toThrow(/took too long/);
      await vi.advanceTimersByTimeAsync(200000);await slow;expect(invoke).toHaveBeenCalledTimes(1);
      invoke.mockReset();invoke.mockResolvedValue({data:null,error:new Error('offline')});
      const down=expect(diagnosePlant('data:image/jpeg;base64,fixture',{growMethod:'Indoor'})).rejects.toThrow(/offline/);
      await vi.advanceTimersByTimeAsync(20000);await down;expect(invoke).toHaveBeenCalledTimes(3);
    } finally { vi.useRealTimers(); }
  });
});
