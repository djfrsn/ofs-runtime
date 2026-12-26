/** What the runtime's permission policy answered to the request of a tool call, as its record keeps it. */

/** Whose a rule or the default of the policy is: the runtime's own, or that of an override. */
export type PolicyOwner = "runtime" | "machine" | "factory";

/** Every field is absent for a call the agent did not ask about. */
export interface PermissionRecord {
  permission?: "allowed" | "denied";
  /** Why, and what decided (`decidingRule` in `src/harness/permissions.ts`) unless a default did. */
  permissionReason?: string;
  permissionRule?: string;
  /** Whose that rule or default is; absent in turns stored before it was recorded. */
  permissionFrom?: PolicyOwner;
  permissionAt?: string;
}
