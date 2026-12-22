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

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import type { NextStepsClient } from "../api/nextStepsClient";

const client = vi.hoisted(() => ({
  deal: vi.fn(),
  approve: vi.fn(),
  rejectSuggestion: vi.fn(),
  search: vi.fn(),
}));

vi.mock("@config/apiConfig", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@config/apiConfig")>()),
  isEchoBackendConfigured: () => true,
}));
vi.mock("../api/nextStepsClient", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../api/nextStepsClient")>()),
  httpNextStepsClient: (): NextStepsClient => client,
}));
vi.mock("@asgardeo/react", () => ({ useAsgardeo: () => ({ isSignedIn: true }) }));
vi.mock("@hooks/useAsgardeoSub", () => ({
  useAsgardeoSub: () => ({ state: { status: "ready", sub: "user-under-test" }, retry: () => {} }),
  foldIdentityError: (query: unknown) => query,
}));
vi.mock("@hooks/useAccessToken", () => ({ useAccessToken: () => async () => "test-access" }));

import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import NextStepsReview from "./NextStepsReview";
import type { DealNextSteps, NextStepSuggestion } from "../types";
import { OPPORTUNITY_ID, deal, field, lane } from "../testing/fixtures";

function suggestion(overrides: Partial<NextStepSuggestion> = {}): NextStepSuggestion {
  return {
    id: 11,
    value: "Send revised pricing to Priya — Amal — by 21 Dec 2026",
    appends: false,
    confidence: 0.9,
    evidence: [
      {
        meetingId: 41,
        meetingTitle: "Acme discovery",
        callStart: "2026-12-18T10:00:00Z",
        speaker: "Amal Perera",
        quote: "I'll get you the revised numbers before Monday",
        offsetSeconds: 761,
        authorRole: "WSO2",
      },
    ],
    meetingId: 41,
    callStart: "2026-12-18T10:00:00Z",
    createdAt: "2026-12-18T10:40:00Z",
    ...overrides,
  };
}

function quoteOf(quote: string, offsetSeconds: number, speaker = "Amal Perera") {
  return {
    meetingId: 41,
    meetingTitle: "Acme discovery",
    callStart: "2026-12-18T10:00:00Z",
    speaker,
    quote,
    offsetSeconds,
    authorRole: "WSO2" as const,
  };
}

/** The AM's two fields and the SE's field each wait on a call suggestion; the user is the AM's. */
function reviewDeal(overrides: Partial<DealNextSteps> = {}): DealNextSteps {
  const base = deal();
  return {
    ...base,
    toReview: 3,
    lanes: [
      lane({
        fields: [
          field({ suggestion: suggestion() }),
          field({
            field: "Next_Steps_N__c",
            label: "Next Steps (Long)",
            value: "12 Dec 2026\n• Book the discovery call",
            maxLength: 131072,
            suggestion: suggestion({ id: 12, appends: true, value: "18 Dec 2026 (from Echo)\n• Send revised pricing" }),
          }),
        ],
      }),
      {
        ...base.lanes[1],
        fields: [
          { ...base.lanes[1].fields[0], suggestion: suggestion({ id: 13, value: "• Architecture review — Kasun" }) },
        ],
      },
      base.lanes[2],
    ],
    ...overrides,
  };
}

function newQueryClient() {
  return new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } });
}

function renderReview(queryClient = newQueryClient()) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <MemoryRouter>
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    </MemoryRouter>
  );
  return render(<NextStepsReview opportunityId={OPPORTUNITY_ID} />, { wrapper });
}

const saved = window.config;

beforeEach(() => {
  window.config = { ...(saved ?? {}), ONE_WSO2_PREVIEW_FEATURES: { echoNextSteps: true } } as Window["config"];
  for (const fn of Object.values(client)) fn.mockReset();
  client.deal.mockResolvedValue(reviewDeal());
});

afterEach(() => {
  window.config = saved;
});

describe("NextStepsReview", () => {
  it("lays each suggestion out as MEDDPICC does: Salesforce beside the call, with the quote", async () => {
    renderReview();

    const review = await screen.findByRole("region", { name: "Needs your review" });
    expect(within(review).getByText("3")).toBeInTheDocument();
    expect(within(review).getByText("Follow up")).toBeInTheDocument();
    expect(within(review).getAllByText("Heard on the call")).toHaveLength(3);
    expect(within(review).getByText("Send revised pricing to Priya — Amal — by 21 Dec 2026")).toBeInTheDocument();
    expect(within(review).getByText("Added on top; the earlier entries stay.")).toBeInTheDocument();
    expect(within(review).getAllByText("“I'll get you the revised numbers before Monday”")).toHaveLength(3);
    expect(within(review).getAllByText("AM · Amal")).toHaveLength(2);

    const settled = screen.getByRole("region", { name: "In Salesforce" });
    expect(within(settled).getByText("Not needed for this opportunity")).toBeInTheDocument();
  });

  it("shows each step of a list with its own quote", async () => {
    client.deal.mockResolvedValue(
      reviewDeal({
        lanes: [
          lane({
            fields: [
              field({
                suggestion: suggestion({
                  value: "• Send revised pricing — Amal\n• Confirm the security owner — Priya",
                  evidence: [
                    quoteOf("before Monday", 761),
                    quoteOf("who owns the security review", 1450, "Priya Nair"),
                  ],
                  lines: [
                    { text: "• Send revised pricing — Amal", evidence: [quoteOf("before Monday", 761)] },
                    {
                      text: "• Confirm the security owner — Priya",
                      evidence: [quoteOf("who owns the security review", 1450, "Priya Nair")],
                    },
                  ],
                }),
              }),
            ],
          }),
          ...reviewDeal().lanes.slice(1),
        ],
      }),
    );
    renderReview();

    const review = await screen.findByRole("region", { name: "Needs your review" });
    // Each quote sits with its own step, not just somewhere in the review.
    const pricing = within(review).getByText("Send revised pricing — Amal").parentElement as HTMLElement;
    const security = within(review).getByText("Confirm the security owner — Priya").parentElement as HTMLElement;
    expect(within(pricing).getByText("“before Monday”")).toBeInTheDocument();
    expect(within(pricing).queryByText("“who owns the security review”")).not.toBeInTheDocument();
    expect(within(security).getByText("“who owns the security review”")).toBeInTheDocument();
    expect(within(security).queryByText("“before Monday”")).not.toBeInTheDocument();
  });

  it("offers Approve all, Edit and Reject only on the fields the user may approve", async () => {
    renderReview();

    expect(await screen.findByRole("button", { name: "Approve all (2)" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Edit Next Step" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reject the suggestion for Next Steps (Long)" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Edit SE Next Step" })).not.toBeInTheDocument();
  });

  it("names who may approve when the user may approve none of it", async () => {
    const base = reviewDeal();
    client.deal.mockResolvedValue({ ...base, lanes: base.lanes.map((l) => ({ ...l, canSync: false })) });
    renderReview();

    expect(
      await screen.findByText("Waiting for Amal or sena to approve: only a field's owner or the Account Manager can."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Approve all/ })).not.toBeInTheDocument();
  });

  it("approves all at once, with the user's own wording and the values as they were read", async () => {
    const user = userEvent.setup();
    client.approve.mockResolvedValue({
      written: ["NextStep"],
      notWritten: [
        {
          id: 12,
          field: "Next_Steps_N__c",
          label: "Next Steps (Long)",
          reason: "it changed in Salesforce since you opened the page",
          stale: true,
        },
      ],
      deal: reviewDeal(),
    });
    renderReview();

    await user.click(await screen.findByRole("button", { name: "Edit Next Step" }));
    const box = screen.getByRole("textbox", { name: "Your text for Next Step" });
    await user.clear(box);
    await user.type(box, "Send pricing by 22 Dec");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByText("Your value")).toBeInTheDocument();
    expect(screen.getByText("Edited by you")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Approve all (2)" }));

    await waitFor(() => expect(client.approve).toHaveBeenCalledTimes(1));
    expect(client.approve).toHaveBeenCalledWith(OPPORTUNITY_ID, {
      suggestions: [
        { id: 11, expected: "Follow up", value: "Send pricing by 22 Dec" },
        { id: 12, expected: "12 Dec 2026\n• Book the discovery call" },
      ],
    });
    expect(
      await screen.findByText("Not written: Next Steps (Long) (it changed in Salesforce since you opened the page)."),
    ).toBeInTheDocument();
  });

  it("puts an edit back with Undo", async () => {
    const user = userEvent.setup();
    renderReview();

    await user.click(await screen.findByRole("button", { name: "Edit Next Step" }));
    await user.type(screen.getByRole("textbox", { name: "Your text for Next Step" }), " please");
    await user.click(screen.getByRole("button", { name: "Save" }));
    await user.click(screen.getByRole("button", { name: "Undo edit to Next Step" }));

    expect(screen.queryByText("Your value")).not.toBeInTheDocument();
    expect(screen.getByText("Send revised pricing to Priya — Amal — by 21 Dec 2026")).toBeInTheDocument();
  });

  it("rejects one suggestion, leaving Salesforce alone", async () => {
    const user = userEvent.setup();
    client.rejectSuggestion.mockResolvedValue(reviewDeal());
    renderReview();

    await user.click(await screen.findByRole("button", { name: "Reject the suggestion for Next Step" }));

    await waitFor(() => expect(client.rejectSuggestion).toHaveBeenCalledWith(OPPORTUNITY_ID, 11));
    expect(client.approve).not.toHaveBeenCalled();
  });

  it("writes an edit only over the Salesforce text it was made against", async () => {
    const user = userEvent.setup();
    const changed = reviewDeal();
    changed.lanes[0].fields[0] = { ...changed.lanes[0].fields[0], value: "Call Priya" };
    client.rejectSuggestion.mockResolvedValue(changed);
    client.approve.mockResolvedValue({ written: [], notWritten: [], deal: changed });
    renderReview();

    await user.click(await screen.findByRole("button", { name: "Edit Next Step" }));
    const box = screen.getByRole("textbox", { name: "Your text for Next Step" });
    await user.clear(box);
    await user.type(box, "Send pricing by 22 Dec");
    await user.click(screen.getByRole("button", { name: "Save" }));
    // Another write brings the board back with Next Step changed in Salesforce.
    await user.click(screen.getByRole("button", { name: "Reject the suggestion for Next Steps (Long)" }));

    expect(await screen.findByText(/Salesforce changed since you edited this/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Approve all (2)" }));

    await waitFor(() => expect(client.approve).toHaveBeenCalledTimes(1));
    expect(client.approve.mock.calls[0][1].suggestions[0]).toEqual({
      id: 11,
      expected: "Follow up",
      value: "Send pricing by 22 Dec",
    });
  });

  it("keeps an edit Salesforce refused as changed, to keep over the new text, edit or undo", async () => {
    const user = userEvent.setup();
    const changed = reviewDeal();
    changed.lanes[0].fields[0] = { ...changed.lanes[0].fields[0], value: "Call Priya" };
    client.approve.mockResolvedValueOnce({
      written: [],
      notWritten: [{ id: 11, field: "NextStep", label: "Next Step", reason: "it changed in Salesforce", stale: true }],
      deal: changed,
    });
    renderReview();

    await user.click(await screen.findByRole("button", { name: "Edit Next Step" }));
    await user.clear(screen.getByRole("textbox", { name: "Your text for Next Step" }));
    await user.type(screen.getByRole("textbox", { name: "Your text for Next Step" }), "Send pricing by 22 Dec");
    await user.click(screen.getByRole("button", { name: "Save" }));
    await user.click(screen.getByRole("button", { name: "Approve all (2)" }));

    expect(await screen.findByText(/Salesforce changed since you edited this/)).toBeInTheDocument();
    expect(screen.getByText("Send pricing by 22 Dec")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Keep your text for Next Step" }));
    expect(screen.getByText("Edited by you")).toBeInTheDocument();

    client.approve.mockResolvedValueOnce({ written: ["NextStep"], notWritten: [], deal: changed });
    await user.click(screen.getByRole("button", { name: "Approve all (2)" }));
    await waitFor(() => expect(client.approve).toHaveBeenCalledTimes(2));
    expect(client.approve.mock.calls[1][1].suggestions[0]).toEqual({
      id: 11,
      expected: "Call Priya",
      value: "Send pricing by 22 Dec",
    });
  });

  it("holds Approve all while an editor is open, so unsaved text is not lost", async () => {
    const user = userEvent.setup();
    renderReview();

    await user.click(await screen.findByRole("button", { name: "Edit Next Step" }));
    await user.type(screen.getByRole("textbox", { name: "Your text for Next Step" }), " please");

    expect(screen.getByRole("button", { name: "Approve all (2)" })).toBeDisabled();
    expect(screen.getByText("Save or cancel the edit you have open, then approve.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("button", { name: "Approve all (2)" })).toBeEnabled();
  });

  it("bases an edit on Salesforce as it was when the editor opened", async () => {
    const user = userEvent.setup();
    const changed = reviewDeal();
    changed.lanes[0].fields[0] = { ...changed.lanes[0].fields[0], value: "Call Priya" };
    client.rejectSuggestion.mockResolvedValue(changed);
    renderReview();

    await user.click(await screen.findByRole("button", { name: "Edit Next Step" }));
    // Salesforce changes while the editor is open.
    await user.click(screen.getByRole("button", { name: "Reject the suggestion for Next Steps (Long)" }));
    await waitFor(() => expect(client.rejectSuggestion).toHaveBeenCalled());
    await user.clear(screen.getByRole("textbox", { name: "Your text for Next Step" }));
    await user.type(screen.getByRole("textbox", { name: "Your text for Next Step" }), "Send pricing by 22 Dec");
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByText(/Salesforce changed since you edited this/)).toBeInTheDocument();
  });

  it("keeps an empty field as an edit's base when Salesforce fills it while the editor is open", async () => {
    const user = userEvent.setup();
    const empty = reviewDeal();
    empty.lanes[0].fields[0] = { ...empty.lanes[0].fields[0], value: null };
    const filled = reviewDeal();
    filled.lanes[0].fields[0] = { ...filled.lanes[0].fields[0], value: "Call Priya" };
    client.deal.mockResolvedValue(empty);
    client.rejectSuggestion.mockResolvedValue(filled);
    client.approve.mockResolvedValue({ written: [], notWritten: [], deal: filled });
    renderReview();

    await user.click(await screen.findByRole("button", { name: "Edit Next Step" }));
    // Salesforce fills the field while the editor is open.
    await user.click(screen.getByRole("button", { name: "Reject the suggestion for Next Steps (Long)" }));
    await waitFor(() => expect(client.rejectSuggestion).toHaveBeenCalled());
    await user.clear(screen.getByRole("textbox", { name: "Your text for Next Step" }));
    await user.type(screen.getByRole("textbox", { name: "Your text for Next Step" }), "Send pricing by 22 Dec");
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByText(/Salesforce changed since you edited this/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Approve all (2)" }));
    await waitFor(() => expect(client.approve).toHaveBeenCalledTimes(1));
    expect(client.approve.mock.calls[0][1].suggestions[0]).toEqual({
      id: 11,
      expected: null,
      value: "Send pricing by 22 Dec",
    });
  });

  it("still shows the outcome when the tab was left before the answer came", async () => {
    const user = userEvent.setup();
    let answer: (result: unknown) => void = () => {};
    client.approve.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const queryClient = newQueryClient();
    const first = renderReview(queryClient);

    await user.click(await screen.findByRole("button", { name: "Approve all (2)" }));
    first.unmount();
    answer({
      written: ["Next_Steps_N__c"],
      notWritten: [{ id: 11, field: "NextStep", label: "Next Step", reason: "too long for the field", stale: false }],
      deal: reviewDeal(),
    });
    await waitFor(() => expect(queryClient.isMutating()).toBe(0));

    renderReview(queryClient);
    expect(await screen.findByText("Not written: Next Step (too long for the field).")).toBeInTheDocument();
  });

  it("still shows what was not written once nothing is left to approve", async () => {
    const user = userEvent.setup();
    client.approve.mockResolvedValue({
      written: ["Next_Steps_N__c"],
      notWritten: [{ id: 11, field: "NextStep", label: "Next Step", reason: "too long for the field", stale: false }],
      deal: deal(),
    });
    renderReview();

    await user.click(await screen.findByRole("button", { name: "Approve all (2)" }));

    expect(await screen.findByText(/^Nothing is waiting for approval\./)).toBeInTheDocument();
    expect(screen.getByText("Not written: Next Step (too long for the field).")).toBeInTheDocument();
  });

  it("offers no approval, edit or reject while writing to Salesforce is off, and says so", async () => {
    client.deal.mockResolvedValue(reviewDeal({ syncEnabled: false }));
    renderReview();

    expect(await screen.findByText(/isn't switched on yet/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Approve all/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Edit / })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Reject / })).not.toBeInTheDocument();
  });

  it("says when nothing waits, and lists every field as Salesforce has it", async () => {
    client.deal.mockResolvedValue(deal());
    renderReview();

    expect(await screen.findByText("Nothing is waiting for approval.")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Needs your review" })).not.toBeInTheDocument();
    const settled = screen.getByRole("region", { name: "In Salesforce" });
    expect(within(settled).getByText("Next Step")).toBeInTheDocument();
    expect(within(settled).getByText("SE Next Step")).toBeInTheDocument();
  });
});
