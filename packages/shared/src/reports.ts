import { z } from './zod-config.ts';
import { sealed, token } from './fields.ts';
import { shareState } from './shares.ts';

export const REPORT_REASONS = ['malware', 'fraud', 'illegal', 'copyright', 'other'] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

export const REPORT_LIMITS = { details: 2000, contact: 254 } as const;

/** What someone tells us about a file. Unlike the file itself, we can read all of this. */
export const reportRequest = z.strictObject({
  /** Proves the reporter holds the link, and opens nothing. Left out for a file in one's inbox. */
  linkToken: token.optional(),
  reason: z.enum(REPORT_REASONS),
  details: z.string().trim().min(1).max(REPORT_LIMITS.details).optional(),
  contact: z.string().trim().pipe(z.email().max(REPORT_LIMITS.contact)).optional(),
  /** The file's key, sealed for the operator. Only sent when the reporter chose to. */
  sealedKey: sealed(1, 4096).optional(),
});
export type ReportRequest = z.infer<typeof reportRequest>;

/** The code in the link that the operator gets by email. */
export const reviewTokenRequest = z.strictObject({ token });

export const REVIEW_ACTIONS = ['dismiss', 'remove', 'remove_and_block'] as const;
export const decideReviewRequest = z.strictObject({ action: z.enum(REVIEW_ACTIONS) });
export type ReviewAction = (typeof REVIEW_ACTIONS)[number];

export const reviewResponse = z.object({
  shareId: z.string(),
  /** "gone" means that nothing is left of the file. */
  state: z.union([shareState, z.literal('gone')]),
  size: z.number().nullable(),
  partCount: z.number().nullable(),
  opens: z.number().nullable(),
  sentAt: z.iso.datetime().nullable(),
  sealedMetadata: z.string().nullable(),
  /** Whether a reporter shared the key and our copy still exists. */
  canOpen: z.boolean(),
  /** Whether the file was opened. Only then can its sender be blocked. */
  checked: z.boolean(),
  earlierBlocks: z.number(),
  endsAt: z.iso.datetime(),
  reports: z.array(
    z.object({
      reason: z.enum(REPORT_REASONS),
      details: z.string().nullable(),
      contact: z.string().nullable(),
      createdAt: z.iso.datetime(),
      sealedKey: z.string().nullable(),
    }),
  ),
});
export type ReviewResponse = z.infer<typeof reviewResponse>;

/**
 * The public half of the operator's report key. Browsers seal a file's key with it when a reporter
 * chooses to share that file. The private half is REPORT_KEY, on the operator's computer only.
 */
export const REPORT_RECIPIENT =
  'age1pq15xd6g6yrwqyxtzwcced75qyer4vetvwfj506quguaye8pcf7m2qqfue8cqn6edydyau6yfngrr2vff3fcnpccz3t7qn85644vlfggdf406fpqpnkwagc3amcv9p3rq53fzhads2x7s43s4mjd9wpw3rjt54npnag6c9yff570u6yugltz3kwg55fkg9x27ta3njkhrw30xx8ywrku379xay7y6fevtx22n8kqq226tyzjz546q2x2pgk8grzgz34j3plfx6hncv9a7csyz3688hzsjz32vmkpf3jpp5kz7hq92ky6clk7w3dqrw2j5ns439v4vck42a9uvdph59u0gqyp3futnpaxkynl970mwjcq3kf9pu93s6c6fq8v7kx3sp3qukss7h25xy0wdcehj3c87zznh0694k220ngq4yccwjsn5qf6cpshdpufyjdxy9cf2qgdk5rmw4rhkl80vhykzxth9qw7s5xk8k8skukghl7ad84t24nn63pceac4pln5hgggwaqq5t4kkt3uk5enrec98rhmz6273q33p366jvzxww8ezy7z3a9sx5qjqxr8r6z9qtwgluxfjghkfs4t0x9uma6hk6690qzg274h9czphdjr08cw06eh0hnewxqf64tl35vdw3g93efw34klffsrvvt6xs2tekc9r4a8xglwcgjlqu0kf2zjx8rdpcpt89txwsa04jfn7un862xv4msk06lgekkg3akxu55ncy3rx3xc5m0ue8c0jfqhldzul5fyjym2kuptfg2acuq7lm3krngqfvkfw772zhxhsz6shutm8qs5ulrz4vkggz5muc0m85gfn6hdrcl5fwxqzamapp3lpqu3par0y8mw5m9q2tq46qu4gqpcm5fcu6lxmsmpnyqx9jxqrqg63s245euyg7ldgcu43e3h0uq4yx3fygc8sf8sar6nz2usxvu4lvkjndzrdvqrqemhc6t2yrptgq9ewcvqeqkdsx5pwswdpe5cc32q5tqezfgqwcmzv3v7v3s9sxhvh2tn09875gn0ezh7p26dpys8rktxwy7u38f7u43wq9cfqnqh9jspzkydfmj3s3gjj4twzuczm3z2vm79jhgxh9vle5vvt9eqmjlwxl94qxtjva6kxvtjmgsj8xzjcd5vwdrhsfxp5ur3gde48w9qy2ptrp544uysngewan28harr2y4d92drqrut22xjt2e47dvej2zxrrsseqydt4g9neec25wg5g2g5d585w83qvgynu9jcgesw03rd5sjnzx4raj8vy5kcdp4q89cqx30framsa65wkkch8kjajknfhmreyzamnue3rx96xf9twjcxmlm4w26xcfapujhdcanq4q6jla5pnz0xft4d4jrdpnc99mz8zs5ju7r7sczr0cc49ukakad3kypj9usc4equkuk9j4txx2ltyxu255mwwfqu9tkesujhjdx6s5j43qepgqunm53qsyzt4zmqunduttym9sgzvuyxvkxf6v0ju8sd6ejuff50qqtavhw6ts70xxa4s4pvq3r9m9z7rcwe5v64wplxuzmc2u8m6hdmjw5azqcyec5u3kgzrxu6x33auttnp28zqn2v9pc7ajxkxjdux53v5q5hycksfafhepdaghgfzns8jdsuj05a5ydj46cpzq8dmgk07dyqrwxwq8ncjs8c6mg4tafxknuwsagevp8v5nq3aeqsz8jtcfnw9pukq4am6n9gscn7423gjzfjs09arkeqgqgfayhjfdfs5js20mwk9e429c4fv2rheakknrjtq5rqp2r7m4sap8vdkmyvfp24dvrsc3ueprsvmzf8h0vp7m4e0aq7kwq7lnmfh7fu884x4zrg0zu64nyl4vhjuwyk27ftwqh0gpy4ryz5hm20mrygux62m4lta9lkjhzcvueqc6';
