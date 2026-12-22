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

// The Next Steps resources of echo-backend (its openapi.yaml, "Next Steps").

import type { EvidenceQuote } from "../meddpicc/types";

/** Whose Salesforce Next Step field a lane feeds. */
export type NextStepLane = "AM" | "SE" | "PARTNER";

/** The sync advisor's verdict on a Salesforce Next Step field. */
export type NextStepVerdict = "OK" | "EMPTY" | "OUT_OF_STEP" | "VAGUE" | "STALE" | "NOT_APPLICABLE";

export type NextStepStatus = "OPEN" | "DONE" | "CANCELLED";

/** Where a task came from: typed in, said on a call, or recommended from the deal's state. */
export type NextStepOrigin = "MANUAL" | "CALL" | "RECOMMENDED";

/** A person a lane or task is with. `source` says whether Salesforce or Echo named them. */
export interface NextStepPerson {
  name?: string;
  email: string;
  source: "SALESFORCE" | "ECHO";
}

/** Someone on the customer's or partner's side a task is with. */
export interface Stakeholder {
  contactId?: string;
  name: string;
  title?: string;
  email?: string;
}

/** Something to ask or cover; `fieldKey` names the MEDDPICC field it would help close. */
export interface AskPoint {
  text: string;
  fieldKey?: string;
}

/** One Salesforce Next Step field of a lane, with the advisor's verdict and Echo's draft. */
export interface NextStepField {
  field: string;
  label: string;
  value: string | null;
  maxLength: number;
  /** The org's Opportunity has no such field; it cannot be synced. */
  missing: boolean;
  /** When Echo first saw the present value. */
  unchangedSince: string | null;
  verdict: NextStepVerdict;
  reason: string;
  /** The text Echo drafts; null when this field's verdict suggests no update. */
  suggested: string | null;
  /** What a call suggests for the field, waiting for approval; null (or absent, from an older backend) when nothing waits. */
  suggestion?: NextStepSuggestion | null;
}

/**
 * A field's text as heard on a call, with the quotes it came from, each checked against the
 * transcript. For Next Steps (Long), a log, `value` is the new entry and `appends` is true:
 * approving puts it above what the field holds.
 */
export interface NextStepSuggestion {
  id: number;
  value: string;
  appends: boolean;
  confidence: number;
  evidence: EvidenceQuote[];
  /**
   * The steps in `value`, in order, each with the quotes it was heard in. Empty for a suggestion
   * stored before quotes were kept by line, and absent from an older backend: `evidence` then holds them all.
   */
  lines?: NextStepSuggestionLine[];
  meetingId: number;
  callStart: string;
  createdAt: string;
}

/** One step of a suggestion's text, with the quotes behind it. */
export interface NextStepSuggestionLine {
  text: string;
  evidence: EvidenceQuote[];
}

/** A next step: one task in a lane. */
export interface NextStepTask {
  id: number;
  opportunityId: string;
  lane: NextStepLane;
  action: string;
  responsible: NextStepPerson | null;
  stakeholders: Stakeholder[];
  /** yyyy-MM-dd. */
  dueDate: string | null;
  askPoints: AskPoint[];
  status: NextStepStatus;
  origin: NextStepOrigin;
  /** OPEN with a due date before today (UTC). */
  overdue: boolean;
  createdBy: string;
  createdAt: string;
  updatedBy: string;
  updatedAt: string;
  completedBy: string | null;
  completedAt: string | null;
  canEdit: boolean;
}

/** One lane of a deal's Next Steps. */
export interface NextStepLaneView {
  lane: NextStepLane;
  label: string;
  /** The PARTNER lane applies only when a partner is involved. */
  applies: boolean;
  owner: NextStepPerson | null;
  fields: NextStepField[];
  /** The verdict on the lane's first field, which stands for the lane in brief. */
  verdict: NextStepVerdict;
  reason: string;
  /** Open first, soonest due first; then the closed ones, latest first. */
  tasks: NextStepTask[];
  canEdit: boolean;
  canSync: boolean;
}

/** GET /deals/{id}/next-steps. */
export interface DealNextSteps {
  opportunityId: string;
  name: string | null;
  accountName: string | null;
  stageName: string | null;
  isClosed: boolean;
  partnerName: string | null;
  /** Echo may write Next Step fields to Salesforce. */
  syncEnabled: boolean;
  /** The user may name the Partner lane's owner (the CDM). */
  canAssignPartner: boolean;
  /** The call suggestions waiting on the deal's fields; absent from an older backend. */
  toReview?: number;
  lanes: NextStepLaneView[];
}

/** One lane of a deal in brief, for the list. */
export interface NextStepLaneSummary {
  lane: NextStepLane;
  applies: boolean;
  owner: NextStepPerson | null;
  /** The Salesforce text of the lane's first field. */
  value: string | null;
  verdict: NextStepVerdict;
  reason: string;
  openTasks: number;
  overdueTasks: number;
}

/** A deal's Next Steps in brief. */
export interface DealNextStepsSummary {
  opportunityId: string;
  lanes: NextStepLaneSummary[];
}

/** One call suggestion to write. `value` is the user's own wording; absent writes it as heard. */
export interface ApproveSuggestion {
  id: number;
  value?: string;
  /** The field as the user last saw it; null for empty. A field changed since is not written. */
  expected: string | null;
}

/** POST /deals/{id}/next-steps/approve: Approve all. */
export interface NextStepsApproveRequest {
  suggestions: ApproveSuggestion[];
}

/** A suggestion that was not written, and why. `stale`: reading the deal again shows what is there now. */
export interface NotApproved {
  id: number;
  field: string;
  label: string;
  reason: string;
  stale: boolean;
}

/** What Approve all wrote, what it did not and why, and the deal read again. */
export interface NextStepsApproveResult {
  written: string[];
  notWritten: NotApproved[];
  deal: DealNextSteps;
}
