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

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import userEvent from "@testing-library/user-event";
import { HttpError } from "@api/http";
import type { AdminContentPage, AdminContentRow, FlightDeckRoute, FlightDeckSection } from "../api/flightDeckTypes";

vi.setConfig({ testTimeout: 20_000 });

// Stand-ins for the data hooks: they pull Asgardeo in, which does not resolve under vitest's ESM loader.
const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  mustRead: vi.fn(),
  createTag: vi.fn(),
  deleteTag: vi.fn(),
  remove: vi.fn(),
  refetch: vi.fn(),
  basis: { configured: true },
  gate: { isAdmin: true, isResolving: false, isError: false, retry: vi.fn() },
  data: {} as Record<string, unknown>,
  routes: {} as Record<string, unknown>,
  sections: {} as Record<string, unknown>,
  transcript: {} as Record<string, unknown>,
}));

vi.mock("../api/useFlightDeckHome", () => ({ useFlightDeckBasis: () => mocks.basis }));
vi.mock("../admin/useHomeUsage", () => ({ useHomeUsage: () => ({ isPending: false, isError: false, data: [] }) }));
vi.mock("../admin/useFlightDeckAdminGate", () => ({ useFlightDeckAdminGate: () => mocks.gate }));
vi.mock("../api/useFlightDeckPages", () => ({ useRoutes: () => mocks.routes, usePageSections: () => mocks.sections }));
vi.mock("../admin/useStructureAdmin", () => ({ useCreateTag: () => ({ mutateAsync: mocks.createTag, isPending: false }), useDeleteTag: () => ({ mutateAsync: mocks.deleteTag, isPending: false }) }));
vi.mock("../api/useLibrary", () => ({ useTags: () => ({ data: [{ tagName: "APIM", color: "#f00" }, { tagName: "Banking", color: "#0f0" }] }) }));
vi.mock("../admin/useAdminContent", () => ({
  ADMIN_PAGE_SIZE: 15,
  useAdminContents: (query: unknown, enabled: boolean) => {
    mocks.list(query, enabled);
    return mocks.data;
  },
  useCreateContent: () => ({ mutateAsync: mocks.create, isPending: false }),
  useUpdateContent: () => ({ mutateAsync: mocks.update, isPending: false }),
  useDeleteContent: () => ({ mutateAsync: mocks.remove, isPending: false }),
  useSetMustRead: () => ({ mutateAsync: mocks.mustRead, isPending: false }),
  useTranscriptLink: () => mocks.transcript,
}));

vi.mock("../admin/FlightDeckLayoutTab", () => ({ default: () => <div>The layout tab</div> }));
vi.mock("../admin/RichNoteField", () => ({
  default: ({ label, value, onChange }: { label: string; value: string; onChange: (html: string) => void }) => <textarea aria-label={label} defaultValue={value} onChange={(e) => onChange(e.target.value)} />,
}));
vi.mock("../admin/ButtonsDialog", () => ({ default: ({ contentId, title }: { contentId: number; title: string }) => <div>{`Buttons dialog for ${contentId}: ${title}`}</div> }));
vi.mock("../admin/PagesAdminTab", () => ({ default: () => <div>The pages tab</div> }));
vi.mock("../admin/SectionsAdminTab", () => ({ default: () => <div>The sections tab</div> }));
vi.mock("../admin/TestimonialsAdminTab", () => ({ default: () => <div>The testimonials tab</div> }));

import FlightDeckAdminPage from "./FlightDeckAdminPage";

const row = (id: number, over: Partial<AdminContentRow> = {}): AdminContentRow => ({
  contentId: id,
  description: `Item ${id}`,
  contentLink: `https://example.com/${id}`,
  contentType: "slides",
  contentSubtype: null,
  tags: "APIM",
  note: null,
  thumbnail: null,
  isVisible: true,
  createdOn: "2026-10-31 09:00:00.000000",
  createdBy: "owner@example.com",
  lastVerifiedOn: "2026-11-01 09:00:00.000000",
  lastVerifiedBy: null,
  stylingInfo: null,
  mustReadSince: null,
  sectionId: 9,
  sectionTitle: "Decks",
  pageId: 3,
  pageName: "Products",
  pagePath: "/products",
  ...over,
});
const route = (routeId: number, path: string, menuItem: string, children: FlightDeckRoute[] = []): FlightDeckRoute => ({ routeId, path, menuItem, routeOrder: routeId, children, isRouteVisible: true });
const page = (items: AdminContentRow[], over: Partial<AdminContentPage> = {}): AdminContentPage => ({ items, total: items.length, published: items.length, hidden: 0, toReview: 0, mustReads: 0, ...over });
const q = (over: Record<string, unknown>) => ({ data: undefined, isPending: false, isError: false, isPlaceholderData: false, refetch: mocks.refetch, ...over });
const section = (sectionId: number, title: string, sectionType = "section"): FlightDeckSection => ({ sectionId, title, sectionType, sectionOrder: sectionId });

const lastQuery = () => mocks.list.mock.calls[mocks.list.mock.calls.length - 1][0] as { search: string; status: string; area: string; page: number };
const renderPage = () => {
  const result = render(<MemoryRouter><FlightDeckAdminPage /></MemoryRouter>);
  const tab = screen.queryByRole("tab", { name: "Content" });
  if (tab) fireEvent.click(tab);
  return result;
};
let openSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  openSpy = vi.spyOn(window, "open").mockReturnValue(null);
  mocks.basis = { configured: true };
  mocks.gate = { isAdmin: true, isResolving: false, isError: false, retry: vi.fn() };
  mocks.data = q({ data: page([row(1), row(2, { isVisible: false, description: "Hidden one", sectionTitle: null, pageName: null })], { published: 1, hidden: 1, total: 2 }) });
  mocks.routes = q({ data: [route(3, "/products", "Products", [route(31, "/products/api", "API Platform")]), route(2, "/essential", "Essential")] });
  mocks.sections = q({ data: [section(9, "Decks"), section(10, "Banner", "image")] });
  mocks.transcript = q({ data: "", isPending: false });
  [mocks.list, mocks.create, mocks.update, mocks.remove, mocks.mustRead, mocks.createTag, mocks.deleteTag, mocks.refetch].forEach((m) => m.mockReset());
  mocks.createTag.mockResolvedValue(undefined);
  mocks.deleteTag.mockResolvedValue(undefined);
  mocks.create.mockResolvedValue(undefined);
  mocks.update.mockResolvedValue(undefined);
  mocks.remove.mockResolvedValue(undefined);
  mocks.mustRead.mockResolvedValue(undefined);
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-26T12:00:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("who sees the screen", () => {
  it("links an admin to the Smart Search Index from the editor", () => {
    renderPage();
    expect(screen.getByRole("link", { name: "Smart Search Index" })).toHaveAttribute("href", "/sales/admin-panel/smart-search-index");
  });

  it("shows it to a Flight Deck admin", () => {
    renderPage();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Flight Deck Editor");
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["Flight Deck layout", "Content", "Pages", "Sections", "Customer testimonials"]);
    expect(screen.getByRole("table", { name: "Contents" })).toBeInTheDocument();
  });

  it("opens on the Flight Deck layout, and shows each tab's own screen", async () => {
    const user = userEvent.setup();
    render(<MemoryRouter><FlightDeckAdminPage /></MemoryRouter>);
    expect(screen.getByText("The layout tab")).toBeInTheDocument();
    for (const [tab, text] of [["Pages", "The pages tab"], ["Sections", "The sections tab"], ["Customer testimonials", "The testimonials tab"]]) {
      await user.click(screen.getByRole("tab", { name: tab }));
      expect(screen.getByText(text)).toBeInTheDocument();
    }
    await user.click(screen.getByRole("tab", { name: "Content" }));
    expect(screen.getByRole("table", { name: "Contents" })).toBeInTheDocument();
  });

  it("says it's for admins to anyone else, and asks for no contents", () => {
    mocks.gate = { ...mocks.gate, isAdmin: false };
    renderPage();
    expect(screen.getByText(/for flight deck admins/i)).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(mocks.list).not.toHaveBeenCalled();
  });

  it("waits while the access check is on its way, and offers a retry when it fails", async () => {
    const user = userEvent.setup();
    mocks.gate = { ...mocks.gate, isAdmin: false, isResolving: true };
    const first = renderPage();
    expect(screen.getByLabelText("Checking your access")).toBeInTheDocument();
    first.unmount();
    mocks.gate = { ...mocks.gate, isResolving: false, isError: true };
    renderPage();
    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(mocks.gate.retry).toHaveBeenCalledTimes(1);
  });

  it("says Flight Deck isn't connected when there is no backend", () => {
    mocks.basis = { configured: false };
    renderPage();
    expect(screen.getByText(/isn't connected yet/i)).toBeInTheDocument();
  });
});

describe("the list", () => {
  it("shows each content with its type, where it is, owner, verified date and status", () => {
    renderPage();
    const first = screen.getByRole("row", { name: /Item 1/ });
    expect(within(first).getByText(/Google Slides · added 31 Oct 2026/)).toBeInTheDocument();
    expect(within(first).getByText("Products › Decks")).toBeInTheDocument();
    expect(within(first).getByText("owner@example.com")).toBeInTheDocument();
    expect(within(first).getByText("Verified")).toBeInTheDocument();
    expect(within(first).getByText("1 Nov 2026")).toBeInTheDocument();
    expect(within(first).getByText("Due 1 Dec 2026")).toBeInTheDocument();
    expect(within(first).getByText("Published")).toBeInTheDocument();
    const second = screen.getByRole("row", { name: /Hidden one/ });
    expect(within(second).getByText("Retired")).toBeInTheDocument();
    expect(within(second).getByText("Not on a page")).toBeInTheDocument();
  });

  it("shows when a content was verified, by whom and when it is next due, with no Verify button", () => {
    renderPage();
    expect(screen.getAllByText("Verified").length).toBeGreaterThan(0);
    expect(screen.getAllByText("1 Nov 2026").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Due 1 Dec 2026").length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: /as verified/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/days? (ago|overdue)/)).not.toBeInTheDocument();
  });

  it("shows an overdue content with its dates instead of a count of days, and marks it verified", async () => {
    const user = userEvent.setup();
    mocks.data = q({ data: page([row(1, { lastVerifiedOn: "2026-02-01 09:00:00.000000", lastVerifiedBy: "ann@x.com" })]) });
    renderPage();
    expect(screen.getByText("Overdue")).toBeInTheDocument();
    expect(screen.getByText("1 Feb 2026 by ann@x.com")).toBeInTheDocument();
    expect(screen.getByText("Was due 3 Mar 2026")).toBeInTheDocument();
    expect(screen.queryByText(/days? overdue/)).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Mark Item 1 as verified" }));
    expect(mocks.update).toHaveBeenCalledWith({ contentId: 1, payload: { verifyContent: true } });
    expect(await screen.findByText("Marked as verified.")).toBeInTheDocument();
  });

  it("says so when it can't mark one as verified", async () => {
    const user = userEvent.setup();
    mocks.data = q({ data: page([row(1, { lastVerifiedOn: null })]) });
    mocks.update.mockRejectedValueOnce(new HttpError("u", 403, "Not allowed"));
    renderPage();
    await user.click(screen.getByRole("button", { name: "Mark Item 1 as verified" }));
    expect(await screen.findByText("Not allowed")).toBeInTheDocument();
  });

  it("shows 'Never' when a content was never verified, and a placeholder for a missing title", () => {
    mocks.data = q({ data: page([row(1, { lastVerifiedOn: null, description: null, createdBy: null })]) });
    renderPage();
    expect(screen.getByText("Never verified")).toBeInTheDocument();
    expect(screen.getByText("(No title)")).toBeInTheDocument();
  });

  it("shows counts for the status filter", () => {
    renderPage();
    expect(screen.getByRole("button", { name: "All (2)" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Retired (1)" })).toBeInTheDocument();
    // There is no filter for the published ones: they are what All shows besides the retired.
    expect(screen.queryByRole("button", { name: /^Published/ })).not.toBeInTheDocument();
  });

  it("shows loading, an error with a retry, and an empty state", async () => {
    const user = userEvent.setup();
    mocks.data = q({ isPending: true });
    const first = renderPage();
    expect(screen.getByLabelText("Loading the contents")).toBeInTheDocument();
    first.unmount();
    mocks.data = q({ isError: true });
    const second = renderPage();
    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(mocks.refetch).toHaveBeenCalledTimes(1);
    second.unmount();
    mocks.data = q({ data: page([]) });
    renderPage();
    expect(screen.getByText("There is no content yet.")).toBeInTheDocument();
  });

  it("keeps the list and warns when a refresh fails", () => {
    mocks.data = q({ data: page([row(1)]), isError: true });
    renderPage();
    expect(screen.getByText(/may be out of date/i)).toBeInTheDocument();
    expect(screen.getByRole("row", { name: /Item 1/ })).toBeInTheDocument();
  });
});

describe("filters and pages", () => {
  it("has a To verify filter with its count, and asks the backend for the contents that are due", async () => {
    const user = userEvent.setup();
    mocks.data = q({ data: page([row(1)], { toReview: 3 }) });
    renderPage();
    await user.click(screen.getByRole("button", { name: "To verify (3)" }));
    expect(lastQuery().status).toBe("review");
  });

  it("says so when nothing needs verifying", async () => {
    const user = userEvent.setup();
    mocks.data = q({ data: page([], { toReview: 0 }) });
    renderPage();
    await user.click(screen.getByRole("button", { name: "To verify (0)" }));
    expect(screen.getByText(/nothing needs verifying/i)).toBeInTheDocument();
  });

  it("has a Must-reads filter with its count, and asks the backend for the must-reads", async () => {
    const user = userEvent.setup();
    mocks.data = q({ data: page([row(1, { mustReadSince: "2026-11-20 10:00:00" })], { mustReads: 2 }) });
    renderPage();
    await user.click(screen.getByRole("button", { name: "Must-reads (2)" }));
    expect(lastQuery().status).toBe("mustread");
  });

  it("says so when no content is marked as a must-read", async () => {
    const user = userEvent.setup();
    mocks.data = q({ data: page([], { mustReads: 0 }) });
    renderPage();
    await user.click(screen.getByRole("button", { name: "Must-reads (0)" }));
    expect(screen.getByText("Nothing is marked as a must-read yet.")).toBeInTheDocument();
  });

  it("keeps a retired content out of the Reviewed button, whatever its date", () => {
    mocks.data = q({ data: page([row(1, { isVisible: false, lastVerifiedOn: "2025-01-01 00:00:00.000000" })], { published: 0, hidden: 1 }) });
    renderPage();
    expect(screen.queryByRole("button", { name: /as reviewed/i })).not.toBeInTheDocument();
  });

  it("searches after a pause, from the first page", async () => {
    const user = userEvent.setup();
    renderPage();
    await user.type(screen.getByRole("textbox", { name: "Search the contents" }), "  pitch  ");
    await waitFor(() => expect(lastQuery().search).toBe("pitch"));
    expect(lastQuery().page).toBe(0);
  });

  it("filters by status and by area", async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole("button", { name: "Retired (1)" }));
    expect(lastQuery().status).toBe("hidden");
    await user.click(screen.getByRole("combobox", { name: "Area" }));
    await user.click(await screen.findByRole("option", { name: "Essential" }));
    expect(lastQuery()).toMatchObject({ area: "/essential", status: "hidden", page: 0 });
  });

  it("pages through the list, 15 at a time, and goes back to the first page when a filter changes", async () => {
    const user = userEvent.setup();
    const items = Array.from({ length: 15 }, (_, i) => row(i + 1));
    mocks.data = q({ data: page(items, { total: 40, published: 40, hidden: 0 }) });
    renderPage();
    expect(screen.getByText("Showing 1–15 of 40")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /go to page 2/i }));
    expect(lastQuery().page).toBe(1);
    await user.click(screen.getByRole("button", { name: "Retired (0)" }));
    expect(lastQuery()).toMatchObject({ status: "hidden", page: 0 });
  });

  it("says when nothing matches the filters", () => {
    mocks.data = q({ data: page([]) });
    renderPage();
    expect(screen.getByText("There is no content yet.")).toBeInTheDocument();
  });
});

describe("buttons", () => {
  it("opens a content's buttons from its row", async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole("button", { name: "Buttons for Item 1" }));
    expect(screen.getByText("Buttons dialog for 1: Item 1")).toBeInTheDocument();
  });

  it("offers no buttons for a page tile, which isn't a card", () => {
    mocks.data = q({ data: page([row(1, { contentType: "route_content" })]) });
    renderPage();
    expect(screen.queryByRole("button", { name: "Buttons for Item 1" })).not.toBeInTheDocument();
  });
});

describe("must-reads", () => {
  it("marks a content as a must-read", async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole("button", { name: "Mark Item 1 as a must-read" }));
    expect(mocks.mustRead).toHaveBeenCalledWith({ contentId: 1, mark: true });
    expect(await screen.findByText("Marked as a must-read. It shows on Home.")).toBeInTheDocument();
  });

  it("shows a must-read as one, and takes it off", async () => {
    const user = userEvent.setup();
    mocks.data = q({ data: page([row(1, { mustReadSince: "2026-11-20 10:00:00" })]) });
    renderPage();
    expect(screen.getByText("Must-read")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Take Item 1 off the must-reads" }));
    expect(mocks.mustRead).toHaveBeenCalledWith({ contentId: 1, mark: false });
    expect(await screen.findByText("Taken off the must-reads.")).toBeInTheDocument();
  });

  it("says why when it can't change one", async () => {
    const user = userEvent.setup();
    mocks.mustRead.mockRejectedValueOnce(new HttpError("u", 403, "Not allowed"));
    renderPage();
    await user.click(screen.getByRole("button", { name: "Mark Item 1 as a must-read" }));
    expect(await screen.findByText("Not allowed")).toBeInTheDocument();
  });

  it("doesn't offer to mark a retired content, but does offer to take a marked one off", () => {
    mocks.data = q({ data: page([row(1, { isVisible: false }), row(2, { isVisible: false, mustReadSince: "2026-11-20 10:00:00" })], { published: 0, hidden: 2 }) });
    renderPage();
    expect(screen.queryByRole("button", { name: "Mark Item 1 as a must-read" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Take Item 2 off the must-reads" })).toBeInTheDocument();
  });
});

describe("retiring, opening and deleting", () => {
  it("retires a published content and restores a retired one", async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole("button", { name: "Retire Item 1" }));
    expect(mocks.update).toHaveBeenCalledWith({ contentId: 1, payload: { isVisible: false } });
    expect(await screen.findByText(/retired\. people no longer see it/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Restore Hidden one" }));
    expect(mocks.update).toHaveBeenLastCalledWith({ contentId: 2, payload: { isVisible: true } });
  });

  it("says so when it can't change one, with the backend's reason", async () => {
    const user = userEvent.setup();
    mocks.update.mockRejectedValueOnce(new HttpError("u", 403, "Not allowed"));
    renderPage();
    await user.click(screen.getByRole("button", { name: "Retire Item 1" }));
    expect(await screen.findByText("Not allowed")).toBeInTheDocument();
  });

  it("opens the link in a new tab, only when it is https", async () => {
    const user = userEvent.setup();
    mocks.data = q({ data: page([row(1), row(2, { contentLink: "javascript:alert(1)" })]) });
    renderPage();
    await user.click(screen.getByRole("button", { name: "Open Item 1" }));
    expect(openSpy).toHaveBeenCalledWith("https://example.com/1", "_blank", "noopener,noreferrer");
    expect(screen.getByRole("button", { name: "Open Item 2" })).toBeDisabled();
  });

  it("asks before deleting, then deletes", async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole("button", { name: "Delete Item 1" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText(/never shown again/)).toBeInTheDocument();
    expect(mocks.remove).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole("button", { name: "Delete" }));
    expect(mocks.remove).toHaveBeenCalledWith({ contentId: 1 });
    expect(await screen.findByText(/deleted\. it is gone for good/i)).toBeInTheDocument();
  });

  it("backs out of deleting", async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole("button", { name: "Delete Item 1" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }));
    expect(mocks.remove).not.toHaveBeenCalled();
  });

  it("keeps the dialog's content and says why when deleting fails", async () => {
    const user = userEvent.setup();
    mocks.remove.mockRejectedValueOnce(new Error("nope"));
    renderPage();
    await user.click(screen.getByRole("button", { name: "Delete Item 1" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete" }));
    expect(await screen.findByText(/couldn't delete it/i)).toBeInTheDocument();
  });
});

describe("adding a content", () => {
  const openAdd = async (user = userEvent.setup()) => {
    renderPage();
    await user.click(screen.getByRole("button", { name: "Add content" }));
    return { user, dialog: screen.getByRole("dialog") };
  };
  const choose = async (user: ReturnType<typeof userEvent.setup>, dialog: HTMLElement, field: string, option: string) => {
    await user.click(within(dialog).getByRole("combobox", { name: field }));
    await user.click(await screen.findByRole("option", { name: option }));
  };

  it("asks for what is missing and sends nothing", async () => {
    const { user, dialog } = await openAdd();
    await user.click(within(dialog).getByRole("button", { name: "Add content" }));
    expect(within(dialog).getByText("Give it a title.")).toBeInTheDocument();
    expect(within(dialog).getByText("Add the link.")).toBeInTheDocument();
    expect(within(dialog).getByText("Choose the page and the section.")).toBeInTheDocument();
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("adds a content with a rich-text note", async () => {
    const { user, dialog } = await openAdd();
    await choose(user, dialog, "Page", "Products › API Platform");
    await choose(user, dialog, "Section", "Decks");
    await user.type(within(dialog).getByRole("textbox", { name: /title/i }), "New deck");
    await user.type(within(dialog).getByRole("textbox", { name: /link/i }), "https://example.com/new");
    await user.click(within(dialog).getByRole("textbox", { name: /note/i }));
    await user.paste("<p>Read <strong>this</strong></p>");
    await user.click(within(dialog).getByRole("button", { name: "Add content" }));
    expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({ note: "Read this", customContentTheme: { note: { richText: true, htmlContent: "<p>Read <strong>this</strong></p>" } } }));
  });

  it("adds a content to a section of a page", async () => {
    const { user, dialog } = await openAdd();
    await choose(user, dialog, "Page", "Products › API Platform");
    await choose(user, dialog, "Section", "Decks");
    await user.type(within(dialog).getByRole("textbox", { name: /title/i }), "New deck");
    await user.type(within(dialog).getByRole("textbox", { name: /link/i }), "https://example.com/new");
    await user.click(within(dialog).getByRole("button", { name: "Add content" }));
    expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({ sectionId: 9, contentLink: "https://example.com/new", contentType: "slides", description: "New deck", isReused: false }));
    expect(await screen.findByText("Content added.")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("doesn't offer image sections, but offers a tile on the page itself", async () => {
    const { user, dialog } = await openAdd();
    await choose(user, dialog, "Page", "Products");
    await user.click(within(dialog).getByRole("combobox", { name: "Section" }));
    expect(screen.queryByRole("option", { name: "Banner" })).not.toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Redirection link" })).toBeInTheDocument();
  });

  it("adds a tile to the page, without type fields", async () => {
    const { user, dialog } = await openAdd();
    await choose(user, dialog, "Page", "Products");
    await choose(user, dialog, "Section", "Redirection link");
    expect(within(dialog).queryByRole("combobox", { name: "Type" })).not.toBeInTheDocument();
    await user.type(within(dialog).getByRole("textbox", { name: /title/i }), "Price list");
    await user.type(within(dialog).getByRole("textbox", { name: /link/i }), "https://example.com/prices");
    await user.click(within(dialog).getByRole("button", { name: "Add content" }));
    expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({ routeId: 3, contentType: "route_content" }));
  });

  it("shows the stand-in document field for a video link", async () => {
    const { user, dialog } = await openAdd();
    await choose(user, dialog, "Type", "Link");
    await choose(user, dialog, "Kind of link", "Video");
    expect(within(dialog).getByLabelText(/video transcript/i)).toBeInTheDocument();
  });

  it("stays open and shows the backend's reason when it refuses", async () => {
    mocks.create.mockRejectedValueOnce(new HttpError("u", 400, "A Google Doc link is required for this content type"));
    const { user, dialog } = await openAdd();
    await choose(user, dialog, "Page", "Products");
    await choose(user, dialog, "Section", "Decks");
    await user.type(within(dialog).getByRole("textbox", { name: /title/i }), "T");
    await user.type(within(dialog).getByRole("textbox", { name: /link/i }), "https://example.com/x");
    await user.click(within(dialog).getByRole("button", { name: "Add content" }));
    expect(await within(dialog).findByText("A Google Doc link is required for this content type")).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("cancels without adding", async () => {
    const { user, dialog } = await openAdd();
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(mocks.create).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });
});

describe("editing a content", () => {
  const openEdit = async (name = "Edit Item 1") => {
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole("button", { name }));
    return { user, dialog: screen.getByRole("dialog") };
  };

  it("shows the content's details and where it is, and has nothing to save until something changes", async () => {
    const { dialog } = await openEdit();
    expect(within(dialog).getByRole("textbox", { name: /title/i })).toHaveValue("Item 1");
    expect(within(dialog).getByRole("textbox", { name: /link/i })).toHaveValue("https://example.com/1");
    expect(within(dialog).getByText("Products › Decks")).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Save changes" })).toBeDisabled();
    expect(within(dialog).getByText("Nothing has changed yet.")).toBeInTheDocument();
  });

  it("opens a content's rich-text note, and has nothing to save until it is changed", async () => {
    mocks.data = q({ data: page([row(1, { note: "Rich note", stylingInfo: JSON.stringify({ note: { richText: true, htmlContent: "<p>Rich <strong>note</strong></p>" } }) })]) });
    const { dialog } = await openEdit();
    expect(within(dialog).getByRole("textbox", { name: /note/i })).toHaveValue("<p>Rich <strong>note</strong></p>");
    expect(within(dialog).getByRole("button", { name: "Save changes" })).toBeDisabled();
  });

  it("opens a plain note, from before rich text, as paragraphs", async () => {
    mocks.data = q({ data: page([row(1, { note: "First\n\nSecond", stylingInfo: null })]) });
    const { dialog } = await openEdit();
    expect(within(dialog).getByRole("textbox", { name: /note/i })).toHaveValue("<p>First</p><p>Second</p>");
  });

  it("saves a changed note as plain words and rich text, keeping the rest of the content's styling", async () => {
    mocks.data = q({ data: page([row(1, { note: "Old", stylingInfo: JSON.stringify({ title: { color: "#112233" }, note: { richText: true, htmlContent: "<p>Old</p>" } }) })]) });
    const { dialog, user } = await openEdit();
    const note = within(dialog).getByRole("textbox", { name: /note/i });
    await user.clear(note);
    await user.type(note, "<p>New <em>words</em></p>");
    await user.click(within(dialog).getByRole("button", { name: "Save changes" }));
    expect(mocks.update).toHaveBeenCalledWith({ contentId: 1, payload: { note: "New words", customContentTheme: { title: { color: "#112233" }, note: { richText: true, htmlContent: "<p>New <em>words</em></p>" } } } });
  });

  it("saves only the title it changed", async () => {
    const { user, dialog } = await openEdit();
    const title = within(dialog).getByRole("textbox", { name: /title/i });
    await user.clear(title);
    await user.type(title, "Renamed");
    await user.click(within(dialog).getByRole("button", { name: "Save changes" }));
    expect(mocks.update).toHaveBeenCalledWith({ contentId: 1, payload: { description: "Renamed" } });
    expect(await screen.findByText("Changes saved.")).toBeInTheDocument();
  });

  it("saves a flight picture as the content's picture", async () => {
    const { user, dialog } = await openEdit();
    await user.click(within(dialog).getByRole("button", { name: "Image library" }));
    await user.click(within(dialog).getByRole("radio", { name: "Night approach" }));
    await user.click(within(dialog).getByRole("button", { name: "Save changes" }));
    expect(mocks.update).toHaveBeenCalledWith({ contentId: 1, payload: { thumbnail: "scene:radar" } });
  });

  it("saves a picture address, and asks for https", async () => {
    const { user, dialog } = await openEdit();
    await user.click(within(dialog).getByRole("button", { name: "Picture address" }));
    await user.type(within(dialog).getByRole("textbox", { name: "Picture address" }), "http://x.com/a.png");
    await user.click(within(dialog).getByRole("button", { name: "Save changes" }));
    expect(await within(dialog).findByText("A picture address must start with https://")).toBeInTheDocument();
    expect(mocks.update).not.toHaveBeenCalled();
    const box = within(dialog).getByRole("textbox", { name: "Picture address" });
    await user.clear(box);
    await user.type(box, "https://x.com/a.png");
    await user.click(within(dialog).getByRole("button", { name: "Save changes" }));
    expect(mocks.update).toHaveBeenCalledWith({ contentId: 1, payload: { thumbnail: "https://x.com/a.png" } });
  });

  it("marks a content verified", async () => {
    const { user, dialog } = await openEdit();
    await user.click(within(dialog).getByRole("checkbox", { name: /mark as verified/i }));
    await user.click(within(dialog).getByRole("button", { name: "Save changes" }));
    expect(mocks.update).toHaveBeenCalledWith({ contentId: 1, payload: { verifyContent: true } });
  });

  it("won't save an empty title or a bad link", async () => {
    const { user, dialog } = await openEdit();
    await user.clear(within(dialog).getByRole("textbox", { name: /title/i }));
    await user.clear(within(dialog).getByRole("textbox", { name: /link/i }));
    await user.type(within(dialog).getByRole("textbox", { name: /link/i }), "nope");
    await user.click(within(dialog).getByRole("button", { name: "Save changes" }));
    expect(within(dialog).getByText("Give it a title.")).toBeInTheDocument();
    expect(within(dialog).getByText(/doesn't look like a web address/i)).toBeInTheDocument();
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("shows the backend's reason and stays open when it refuses", async () => {
    mocks.update.mockRejectedValueOnce(new HttpError("u", 400, "Update the transcript link too - it should describe the new content link."));
    const { user, dialog } = await openEdit();
    const title = within(dialog).getByRole("textbox", { name: /title/i });
    await user.type(title, "!");
    await user.click(within(dialog).getByRole("button", { name: "Save changes" }));
    expect(await within(dialog).findByText(/update the transcript link too/i)).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("loads the stand-in document of a video before it can be saved, and shows no field when Smart Search is off", async () => {
    mocks.data = q({ data: page([row(7, { description: "A video", contentType: "external", contentSubtype: "video" })]) });
    mocks.transcript = q({ data: undefined, isPending: true });
    const first = await openEdit("Edit A video");
    expect(within(first.dialog).getByRole("button", { name: "Save changes" })).toBeDisabled();
    expect(within(first.dialog).getByLabelText(/video transcript/i)).toBeDisabled();
  });

  it("hides the stand-in document field when the backend has Smart Search off", async () => {
    mocks.data = q({ data: page([row(7, { description: "A video", contentType: "external", contentSubtype: "video" })]) });
    mocks.transcript = q({ data: null, isPending: false });
    const { dialog } = await openEdit("Edit A video");
    expect(within(dialog).queryByLabelText(/video transcript/i)).not.toBeInTheDocument();
  });

  it("fills in the current stand-in document and saves a new one", async () => {
    mocks.data = q({ data: page([row(7, { description: "A video", contentType: "external", contentSubtype: "video" })]) });
    mocks.transcript = q({ data: "https://docs.google.com/document/d/old", isPending: false });
    const { user, dialog } = await openEdit("Edit A video");
    const field = within(dialog).getByLabelText(/video transcript/i);
    expect(field).toHaveValue("https://docs.google.com/document/d/old");
    await user.clear(field);
    await user.type(field, "https://docs.google.com/document/d/new");
    await user.click(within(dialog).getByRole("button", { name: "Save changes" }));
    expect(mocks.update).toHaveBeenCalledWith({ contentId: 7, payload: { transcriptLink: "https://docs.google.com/document/d/new" } });
  });
});
