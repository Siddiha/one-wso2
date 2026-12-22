// Copyright (c) 2026 WSO2 LLC. (https://www.wso2.com).
//
// WSO2 LLC. licenses this file to you under the Apache License,
// Version 2.0 (the "License"); you may not use this file except
// in compliance with the License.
// You may obtain a copy of the License at
//
// http://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing,
// software distributed under the License is distributed on an
// "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY
// KIND, either express or implied.  See the License for the
// specific language governing permissions and limitations
// under the License.

import { splitParticipants } from "./salesTime";

/**
 * Our own mail domains. Staff moved from wso2.com to choreolabs.com, and both are in use
 * until wso2.com is retired, so an address on either, or on a subdomain of either, is ours.
 */
export const INTERNAL_EMAIL_DOMAINS = ["choreolabs.com", "wso2.com"] as const;

/** Whether an email address is on one of INTERNAL_EMAIL_DOMAINS. */
export function isInternalEmail(email: string): boolean {
  const at = email.lastIndexOf("@");
  if (at === -1) return false;
  const domain = email
    .slice(at + 1)
    .trim()
    .toLowerCase();
  return INTERNAL_EMAIL_DOMAINS.some((d) => domain === d || domain.endsWith(`.${d}`));
}

/**
 * A meeting's participants, as ours and the customer's. Meetings from ONE_WSO2_REVOPS_BACKEND_URL
 * recorded before choreolabs.com counted as internal list those colleagues with the external
 * participants: they are moved to ours. The internal list is kept as it is.
 */
export function groupParticipants(
  internal: string | null | undefined,
  external: string | null | undefined,
): { internal: string[]; external: string[] } {
  const theirs = splitParticipants(external);
  return {
    internal: [...splitParticipants(internal), ...theirs.filter(isInternalEmail)],
    external: theirs.filter((email) => !isInternalEmail(email)),
  };
}
