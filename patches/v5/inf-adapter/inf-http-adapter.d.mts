export type ModelRef = Readonly<{ providerID: string; id: string; variant?: string }>;
export interface InfSession {
  id: string;
  title: string;
  directory: string;
  model: ModelRef | null;
  outcome: "succeeded" | "failed" | "interrupted" | null;
  updatedAt: number | null;
}
export interface InfPage<T> { items: T[]; next: string | null }
export interface InfMessage { id: string; role: "user" | "assistant"; text: string }
export interface InfContext { usedTokens: number; windowTokens: number; source: "live" | "estimated" }
export interface InfStatus { id: string; state: "working" | "idle" }
export interface InfIdentity { pid: number; version: string; directory: string }
export interface InfOptions {
  endpoint: string;
  /** Local server's documented Basic username, not a provider API account. */
  username?: string;
  /** Local server's password or owner-authorized pairing session token. Never expose back to UI. */
  password: string;
  /** Trusted host path; never allow remote request bodies to override it. */
  projectRoot?: string;
  /** Exact model allowlist provided by validated backend, not by untrusted UI input. */
  allowedModels?: ReadonlyArray<ModelRef>;
  /** Hard-false unless actual native INF enforces permissions and allowed provider/model at execution time. */
  writePolicyVerified?: boolean;
}
export class InfError extends Error {
  constructor(code: string, message: string, status?: number);
  code: string;
  status?: number;
}
export function redeemPairingCode(input:{endpoint:string;code:string;confirmed?:boolean}):Promise<string>;
export class InfHttpAdapter {
  constructor(options: InfOptions);
  connect(selectedProject:string):Promise<InfIdentity>;
  disconnect():void;
  listSessions(pagination?:{limit?:number;cursor?:string|null}):Promise<InfPage<InfSession>>;
  listSessionStatuses(pagination?:{limit?:number;cursor?:string|null}):Promise<InfPage<InfSession & {state:'working'|'idle'}>>;
  getSession(sessionId:string):Promise<InfSession>;
  status(sessionId:string):Promise<InfStatus>;
  messages(sessionId:string,pagination?:{limit?:number;cursor?:string|null}):Promise<InfPage<InfMessage>>;
  context(sessionId:string):Promise<InfContext|null>;
  linkSession(sessionId:string,approval?:{confirmed?:boolean}):Promise<InfSession>;
  createSession(input:{title:string;model:ModelRef;confirmed?:boolean}):Promise<InfSession>;
  sendPrompt(sessionId:string,input:{text:string;messageId:string;confirmed?:boolean}):Promise<{status:"queued";sessionId:string;messageId:string}>;
  interrupt(sessionId:string,approval?:{confirmed?:boolean}):Promise<{sessionId:string;interrupted:boolean}>;
}
