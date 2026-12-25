export type AttackResult = {
  id: string; title: string; story: string; attempt: string; blocked: boolean; code: string; answer: string;
};
export type Lab = { ran_at: string; blocked: number; total: number; results: AttackResult[] };
