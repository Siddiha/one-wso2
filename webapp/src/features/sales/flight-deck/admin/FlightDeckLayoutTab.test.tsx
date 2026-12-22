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
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { HttpError } from "@api/http";
import type { AdminContentRow, FlightDeckRoute } from "../api/flightDeckTypes";
import { DEFAULT_HOME_LAYOUT, type HomeLayout } from "../layout/homeLayout";
import { SIX_CARD_LAYOUT } from "../layout/testLayouts";

vi.setConfig({ testTimeout: 20_000 });

// Mocked: the Asgardeo package does not resolve under vitest's ESM loader.
const mocks = vi.hoisted(() => ({
  published: {} as Record<string, unknown>,
  routes: {} as Record<string, unknown>,
  contents: {} as Record<string, unknown>,
  recent: {} as Record<string, unknown>,
  must: {} as Record<string, unknown>,
  publish: vi.fn(),
  basedOn: undefined as unknown,
  refetch: vi.fn(),
  list: vi.fn(),
  hasNext: false,
  fetchNext: vi.fn(),
}));

// No custom buttons here: a card asks for them, and that needs the sign-in.
vi.mock("../api/useContentButtons", () => ({ useContentButtons: () => ({ data: [] }) }));
vi.mock("../api/useLinkCheck", () => ({ useBlockedFrames: () => ({ data: [] }), useLinkCheck: () => ({ isPending: false, data: undefined }) }));

vi.mock("../api/useHomeLayout", () => ({ useHomeLayout: () => mocks.published, usePublishHomeLayout: (basedOn: string | null) => { mocks.basedOn = basedOn; return { mutateAsync: mocks.publish, isPending: false }; } }));
vi.mock("../api/useFlightDeckPages", () => ({ useRoutes: () => mocks.routes }));
vi.mock("../api/useFlightDeckHome", () => ({ useRecentlyViewed: () => mocks.recent, useMustReadsCard: () => mocks.must, useTrackView: () => vi.fn() }));
vi.mock("./useAdminContent", () => ({
  // The picker reads the list a page at a time; `mocks.contents` is the first page, and `hasNext` says there are more.
  useAdminContentPicker: (search: string) => {
    mocks.list({ search, status: "published" });
    const c = mocks.contents as { data?: unknown };
    return { ...c, data: c.data ? { pages: [c.data] } : undefined, hasNextPage: mocks.hasNext, isFetchingNextPage: false, fetchNextPage: mocks.fetchNext };
  },
}));

import FlightDeckLayoutTab from "./FlightDeckLayoutTab";
import { aiJourneyOn, restoreFlags, setAiJourney } from "../testFlags";

beforeEach(aiJourneyOn);
afterEach(restoreFlags);

const route = (routeId: number, path: string, menuItem: string, over: Partial<FlightDeckRoute> = {}): FlightDeckRoute => ({ routeId, path, menuItem, routeOrder: routeId, children: [], isRouteVisible: true, ...over });
const row = (contentId: number, over: Partial<AdminContentRow> = {}): AdminContentRow => ({
  contentId,
  description: `Material ${contentId}`,
  contentLink: `https://example.com/${contentId}`,
  contentType: "slides",
  contentSubtype: null,
  tags: null,
  note: null,
  thumbnail: null,
  isVisible: true,
  createdOn: null,
  createdBy: null,
  lastVerifiedOn: null,
  lastVerifiedBy: null,
  stylingInfo: null,
  mustReadSince: null,
  sectionId: null,
  sectionTitle: null,
  pageId: null,
  pageName: null,
  pagePath: null,
  ...over,
});
const q = (over: Record<string, unknown>) => ({ data: undefined, isPending: false, isError: false, refetch: mocks.refetch, ...over });
const published = (layout: HomeLayout, by: string | null = "admin@example.com") => q({ data: { layout, publishedBy: by, publishedAt: by ? "2026-11-20 10:00:00.000000" : null } });

const newerLayout = () => ({ layout: SIX_CARD_LAYOUT, publishedBy: "someone@example.com", publishedAt: "2026-11-21 09:00:00.000000" });

const onMessage = vi.fn();
const renderTab = () => render(<MemoryRouter><FlightDeckLayoutTab onMessage={onMessage} /></MemoryRouter>);
const publishButton = () => screen.getByRole("button", { name: "Publish" });
const discardButton = () => screen.getByRole("button", { name: "Discard changes" });

beforeEach(() => {
  mocks.published = published(SIX_CARD_LAYOUT);
  mocks.recent = q({ data: [] });
  mocks.must = q({ data: [] });
  mocks.routes = q({
    data: [
      route(2, "/essential", "Essential"),
      route(3, "/products", "Products", { children: [route(31, "/products/api", "API Platform")] }),
      route(4, "/rebrand", "Rebranding Assets"),
      route(5, "/events", "Events"),
      route(6, "/stories", "Customer stories"),
      route(7, "/secret", "Secret", { isRouteVisible: false }),
    ],
  });
  mocks.contents = q({ data: { items: [row(1), row(2, { description: "Plain link", contentLink: "http://insecure.example.com/x" })], total: 2, published: 2, hidden: 0 } });
  [mocks.publish, mocks.refetch, mocks.list, mocks.fetchNext, onMessage].forEach((m) => m.mockReset());
  mocks.hasNext = false;
  mocks.publish.mockResolvedValue(undefined);
  mocks.refetch.mockResolvedValue({ isError: false, data: newerLayout() });
});
afterEach(() => vi.restoreAllMocks());

describe("the layout tab", () => {
  it("shows who published the layout, and nothing to publish yet", () => {
    renderTab();
    expect(screen.getByText(/Published by admin@example.com on 20 Nov 2026/)).toBeInTheDocument();
    expect(screen.getByText(/Nothing has changed since then, so there is nothing to publish/)).toBeInTheDocument();
    expect(publishButton()).toBeDisabled();
    expect(discardButton()).toBeDisabled();
  });

  it("says the standard Home is in use when nothing was published", () => {
    mocks.published = published(SIX_CARD_LAYOUT, null);
    renderTab();
    expect(screen.getByText(/Nothing has been published yet, so people see the standard Home/)).toBeInTheDocument();
  });

  it("shows loading, and a retry when the layout can't be loaded", async () => {
    const user = userEvent.setup();
    mocks.published = q({ isPending: true });
    const first = renderTab();
    expect(screen.getByLabelText("Loading the layout")).toBeInTheDocument();
    first.unmount();
    mocks.published = q({ isError: true });
    renderTab();
    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(mocks.refetch).toHaveBeenCalledTimes(1);
  });

  it("lists the sections, the cards and the quick links", () => {
    renderTab();
    expect(screen.getByLabelText("Show Quick links")).toBeChecked();
    expect(screen.getByLabelText("Show Customer spotlight")).toBeChecked();
    expect(screen.getByLabelText("Show Recently viewed")).toBeChecked();
    expect(screen.getAllByText("My Board").length).toBeGreaterThan(0);
    expect(screen.getByText(/Always shown, first/)).toBeInTheDocument();
    expect(screen.getByText(/Always shown, last/)).toBeInTheDocument();
    expect(screen.getAllByText("Products").length).toBeGreaterThan(0);
  });

  it("keeps the Sales journey card and the Sales journeys quick link in the editor while the AI Sales Journey is switched off, as coming soon", async () => {
    setAiJourney(false);
    const user = userEvent.setup();
    renderTab();
    expect(screen.getByText("Always shown, last. Coming soon.")).toBeInTheDocument();
    expect(screen.getByText("The tiles under the Ask bar. My Board and Sales journeys are always there.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete Sales journey" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Add card/ }));
    expect(screen.getByRole("menuitem", { name: /Sales journey/ })).toHaveTextContent("Already on the briefing");
  });

  it("says what the Sales journey card and tile do while the AI Sales Journey is switched on", async () => {
    const user = userEvent.setup();
    renderTab();
    expect(screen.getByText("Always shown, last. Opens the Sales journeys.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Delete Sales journey" }));
    await user.click(screen.getByRole("button", { name: /Add card/ }));
    expect(screen.getByRole("menuitem", { name: /Sales journey/ })).toHaveTextContent("A path for each product");
  });
});

describe("changing the layout", () => {
  it("hiding a section is a draft until it is published, and can be discarded", async () => {
    const user = userEvent.setup();
    renderTab();
    await user.click(screen.getByLabelText("Show Customer spotlight"));
    expect(publishButton()).toBeEnabled();
    expect(screen.getByText(/You have changes people don't see yet/)).toBeInTheDocument();
    expect(screen.queryByTestId("preview-spotlight")).not.toBeInTheDocument();
    await user.click(discardButton());
    expect(screen.getByLabelText("Show Customer spotlight")).toBeChecked();
    expect(publishButton()).toBeDisabled();
    expect(screen.getByTestId("preview-spotlight")).toBeInTheDocument();
  });

  it("moves sections and cards, and not past the ends", async () => {
    const user = userEvent.setup();
    renderTab();
    expect(screen.getByRole("button", { name: "Move Quick links up" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Move Customer spotlight down" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Move Customer spotlight up" }));
    const ids = () => screen.getAllByTestId(/^preview-/).map((e) => e.getAttribute("data-testid"));
    expect(ids()).toEqual(["preview-quick", "preview-today", "preview-spotlight", "preview-feed"]);
    await user.click(screen.getByRole("button", { name: "Move Recently viewed up" }));
    await user.click(publishButton());
    const sent = mocks.publish.mock.calls[0][0] as HomeLayout;
    expect(sent.sections.map((s) => s.id)).toEqual(["quick", "today", "spotlight", "feed"]);
    expect(sent.today.map((c) => c.id).slice(0, 2)).toEqual(["recent", "launch"]);
  });

  it("hides a card, and the preview leaves it out", async () => {
    const user = userEvent.setup();
    renderTab();
    const shown = () => screen.getByTestId("preview-today").querySelectorAll(".mission").length;
    const before = shown();
    await user.click(screen.getByLabelText("Show Recently viewed"));
    expect(screen.getByText("Hidden")).toBeInTheDocument();
    expect(shown()).toBe(before - 1);
  });

  it("deletes a card, and a self-filling card can then be added back", async () => {
    const user = userEvent.setup();
    renderTab();
    await user.click(screen.getByRole("button", { name: "Delete Recently viewed" }));
    expect(screen.queryByLabelText("Show Recently viewed")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Add card" }));
    const item = screen.getByRole("menuitem", { name: /Recently viewed/ });
    expect(item).not.toHaveAttribute("aria-disabled", "true");
    await user.click(item);
    expect(screen.getByLabelText("Show Recently viewed")).toBeInTheDocument();
  });

  it("won't add a second Recently viewed, Must-reads or Sales journey card", async () => {
    const user = userEvent.setup();
    renderTab();
    await user.click(screen.getByRole("button", { name: "Add card" }));
    for (const name of [/Recently viewed/, /Must-reads/, /Sales journey/]) expect(screen.getByRole("menuitem", { name })).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByRole("menuitem", { name: /Page card/ })).not.toHaveAttribute("aria-disabled", "true");
  });

  it("says Home leaves the briefing out when every card is deleted", async () => {
    const user = userEvent.setup();
    renderTab();
    for (const name of ["Launch", "Recently viewed", "Event hub", "Must-reads", "Deal win", "Sales journey"]) await user.click(screen.getByRole("button", { name: `Delete ${name}` }));
    expect(screen.getByText(/No cards, so Today's briefing is left out of Home/)).toBeInTheDocument();
    expect(within(screen.getByTestId("preview-today")).queryByText("Today's briefing")).not.toBeInTheDocument();
  });
});

describe("when there is nothing to publish, or a repeat", () => {
  it("says why Publish is greyed out, in the header and on hover", async () => {
    const user = userEvent.setup();
    renderTab();
    expect(screen.getByText(/Nothing has changed since then, so there is nothing to publish/)).toBeInTheDocument();
    await user.hover(publishButton().parentElement as HTMLElement);
    expect(await screen.findByText("Nothing has changed yet, so there is nothing to publish")).toBeInTheDocument();
  });

  it("turns Publish on with a change, and off again when the change is undone", async () => {
    const user = userEvent.setup();
    renderTab();
    const feed = screen.getByLabelText("Show Content feed");
    await user.click(feed);
    expect(publishButton()).toBeEnabled();
    expect(screen.queryByText(/nothing to publish/)).not.toBeInTheDocument();
    await user.click(feed);
    expect(publishButton()).toBeDisabled();
    expect(screen.getByText(/Nothing has changed since then, so there is nothing to publish/)).toBeInTheDocument();
  });

  it("doesn't offer a quick-link page that is already chosen, so it can't be added twice", async () => {
    const user = userEvent.setup();
    renderTab();
    await user.click(screen.getByRole("combobox", { name: "Other tiles" }));
    expect(await screen.findByRole("option", { name: "Essential" })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "Products" })).not.toBeInTheDocument();
  });

  it("explains at the limit that the rest are greyed out", async () => {
    const user = userEvent.setup();
    mocks.published = published({ ...DEFAULT_HOME_LAYOUT, quick: { extra: ["/products", "/essential", "/rebrand", "/events"] } });
    renderTab();
    expect(screen.getByText(/That's the most: remove one to choose another/)).toBeInTheDocument();
    await user.click(screen.getByRole("combobox", { name: "Other tiles" }));
    expect(await screen.findByRole("option", { name: "Customer stories" })).toHaveAttribute("aria-disabled", "true");
  });

  it("says the pages couldn't load, and offers Retry, instead of saying no page matches", async () => {
    const user = userEvent.setup();
    mocks.routes = q({ data: undefined, isError: true });
    renderTab();
    await user.click(screen.getByRole("button", { name: "Add card" }));
    await user.click(screen.getByRole("menuitem", { name: /Page card/ }));
    const dialog = screen.getByRole("dialog");
    await user.click(within(dialog).getByRole("combobox", { name: "Page or folder" }));
    expect((await screen.findAllByText(/Couldn't load the pages/)).length).toBeGreaterThan(0);
    expect(screen.queryByText("No page matches that.")).not.toBeInTheDocument();
    mocks.refetch.mockClear();
    await user.click(screen.getAllByRole("button", { name: "Retry" })[0]);
    expect(mocks.refetch).toHaveBeenCalledTimes(1);
  });

  it("says the pages couldn't load, with Retry, for a card that already has a page, and doesn't call that page missing", async () => {
    const user = userEvent.setup();
    mocks.published = published({ ...DEFAULT_HOME_LAYOUT, today: [{ id: "a", type: "featured", visible: true, size: "small", title: "First", pagePath: "/events" }] });
    mocks.routes = q({ data: undefined, isError: true });
    renderTab();
    await user.click(screen.getByRole("button", { name: "Edit First" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText(/Couldn't load the pages/)).toBeInTheDocument();
    expect(within(dialog).getByRole("combobox", { name: "Page or folder" })).toHaveValue("/events");
    expect(screen.queryByText(/not found/)).not.toBeInTheDocument();
    mocks.refetch.mockClear();
    await user.click(within(dialog).getByRole("button", { name: "Retry" }));
    expect(mocks.refetch).toHaveBeenCalledTimes(1);
  });

  it("warns, without stopping, when a new card opens a page another card already opens", async () => {
    const user = userEvent.setup();
    mocks.published = published({ ...DEFAULT_HOME_LAYOUT, today: [{ id: "a", type: "featured", visible: true, size: "small", title: "First", pagePath: "/events" }] });
    renderTab();
    await user.click(screen.getByRole("button", { name: "Add card" }));
    await user.click(screen.getByRole("menuitem", { name: /Page card/ }));
    const dialog = screen.getByRole("dialog");
    await user.click(within(dialog).getByRole("combobox", { name: "Page or folder" }));
    await user.click(await screen.findByRole("option", { name: "Events" }));
    expect(within(dialog).getByText("Another card already opens this page.")).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Add card" })).toBeEnabled();
    await user.click(within(dialog).getByRole("button", { name: "Add card" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getAllByText("Events").length).toBeGreaterThan(0);
  });

  it("doesn't warn about a page no other card opens, nor about the card being edited itself", async () => {
    const user = userEvent.setup();
    mocks.published = published({ ...DEFAULT_HOME_LAYOUT, today: [{ id: "a", type: "featured", visible: true, size: "small", title: "First", pagePath: "/events" }] });
    renderTab();
    await user.click(screen.getByRole("button", { name: "Edit First" }));
    expect(within(screen.getByRole("dialog")).queryByText("Another card already opens this page.")).not.toBeInTheDocument();
  });

  it("warns when a new card opens a material another card already opens", async () => {
    const user = userEvent.setup();
    mocks.published = published({ ...DEFAULT_HOME_LAYOUT, today: [{ id: "m", type: "material", visible: true, size: "wide", material: { contentId: 1, title: "Material 1", link: "https://example.com/1", type: "slides" } }] });
    renderTab();
    await user.click(screen.getByRole("button", { name: "Add card" }));
    await user.click(screen.getByRole("menuitem", { name: /Material card/ }));
    const dialog = screen.getByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: /Material 1/ }));
    expect(within(dialog).getByText("Another card already opens this material.")).toBeInTheDocument();
  });
});

describe("quick links", () => {
  it("offers every page of the navigation, sub-folders too, and shows what is chosen", async () => {
    const user = userEvent.setup();
    renderTab();
    await user.click(screen.getByRole("combobox", { name: "Other tiles" }));
    expect(await screen.findByRole("option", { name: "Products › API Platform" })).toBeInTheDocument();
  });

  it("narrows the list as the admin types, by any part of a page's name", async () => {
    const user = userEvent.setup();
    renderTab();
    const box = screen.getByRole("combobox", { name: "Other tiles" });
    await user.type(box, "api");
    expect(await screen.findByRole("option", { name: "Products › API Platform" })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "Events" })).not.toBeInTheDocument();
    await user.clear(box);
    await user.type(box, "products api");
    expect(await screen.findByRole("option", { name: "Products › API Platform" })).toBeInTheDocument();
    await user.clear(box);
    await user.type(box, "zzz");
    expect(await screen.findByText("No page matches that.")).toBeInTheDocument();
  });

  it("clears what was typed once a page is chosen", async () => {
    const user = userEvent.setup();
    renderTab();
    const box = screen.getByRole("combobox", { name: "Other tiles" });
    await user.type(box, "events");
    await user.click(await screen.findByRole("option", { name: "Events" }));
    expect(box).toHaveValue("");
    expect(screen.getByText("2 of 4 chosen.", { exact: false })).toBeInTheDocument();
  });

  it("only invites a search while there is room for another page", async () => {
    const user = userEvent.setup();
    renderTab();
    const box = screen.getByRole("combobox", { name: "Other tiles" });
    expect(box).toHaveAttribute("placeholder", "Search for another page");
    for (const name of ["Essential", "Rebranding Assets", "Events"]) {
      await user.click(box);
      await user.click(await screen.findByRole("option", { name }));
    }
    expect(box).toHaveAttribute("placeholder", "");
  });

  it("lists a hidden page but won't let it be chosen, since Home can't show it", async () => {
    const user = userEvent.setup();
    renderTab();
    await user.click(screen.getByRole("combobox", { name: "Other tiles" }));
    expect(await screen.findByRole("option", { name: "Secret (hidden)" })).toHaveAttribute("aria-disabled", "true");
  });

  it("shows what is chosen", () => {
    renderTab();
    expect(screen.getByRole("combobox", { name: "Other tiles" })).toBeInTheDocument();
    expect(screen.getByText("1 of 4 chosen.", { exact: false })).toBeInTheDocument();
  });

  it("lets an admin choose pages, up to four", async () => {
    const user = userEvent.setup();
    renderTab();
    const box = screen.getByRole("combobox", { name: "Other tiles" });
    for (const name of ["Essential", "Rebranding Assets", "Events"]) {
      await user.click(box);
      await user.click(await screen.findByRole("option", { name }));
    }
    expect(screen.getByText("4 of 4 chosen.", { exact: false })).toBeInTheDocument();
    await user.click(box);
    expect(await screen.findByRole("option", { name: "Customer stories" })).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByRole("option", { name: "Secret (hidden)" })).toHaveAttribute("aria-disabled", "true");
    await user.click(publishButton());
    expect((mocks.publish.mock.calls[0][0] as HomeLayout).quick.extra).toEqual(["/products", "/essential", "/rebrand", "/events"]);
  });

  it("removes a chosen page", async () => {
    const user = userEvent.setup();
    renderTab();
    expect(screen.getByText("1 of 4 chosen.", { exact: false })).toBeInTheDocument();
    await user.click(screen.getByTestId("CancelIcon"));
    expect(screen.getByText("0 of 4 chosen.", { exact: false })).toBeInTheDocument();
    await user.click(publishButton());
    expect((mocks.publish.mock.calls[0][0] as HomeLayout).quick.extra).toEqual([]);
  });

  it("keeps a chosen page that has left the navigation, so it can be seen and removed", () => {
    mocks.published = published({ ...DEFAULT_HOME_LAYOUT, quick: { extra: ["/gone"] } });
    renderTab();
    expect(screen.getByText("/gone (not found)")).toBeInTheDocument();
  });
});

describe("adding a page card", () => {
  const openDialog = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(screen.getByRole("button", { name: "Add card" }));
    await user.click(screen.getByRole("menuitem", { name: /Page card/ }));
    return screen.getByRole("dialog");
  };

  it("needs a page, then adds the card with the words typed", async () => {
    const user = userEvent.setup();
    renderTab();
    const dialog = await openDialog(user);
    await user.click(within(dialog).getByRole("button", { name: "Add card" }));
    expect(within(dialog).getByText("Choose the page or folder this card opens.")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("combobox", { name: "Page or folder" }));
    await user.click(await screen.findByRole("option", { name: "Products › API Platform" }));
    await user.type(within(dialog).getByRole("textbox", { name: "Small heading" }), "  Launch  ");
    await user.type(within(dialog).getByRole("textbox", { name: "Title" }), "Big news");
    await user.click(within(dialog).getByRole("button", { name: "Add card" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getAllByText("Big news").length).toBeGreaterThan(0);
    await user.click(publishButton());
    const added = (mocks.publish.mock.calls[0][0] as HomeLayout).today.at(-1);
    expect(added).toMatchObject({ type: "featured", visible: true, size: "small", pagePath: "/products/api", eyebrow: "Launch", title: "Big news" });
    expect(added).not.toHaveProperty("text");
  });

  it("gives each new card the next number as its id, and never the same twice", async () => {
    const user = userEvent.setup();
    renderTab();
    for (let i = 0; i < 2; i++) {
      await user.click(screen.getByRole("button", { name: "Add card" }));
      await user.click(screen.getByRole("menuitem", { name: /Page card/ }));
      const dialog = screen.getByRole("dialog");
      await user.click(within(dialog).getByRole("combobox", { name: "Page or folder" }));
      await user.click(await screen.findByRole("option", { name: "Events" }));
      await user.click(within(dialog).getByRole("button", { name: "Add card" }));
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    }
    await user.click(publishButton());
    expect((mocks.publish.mock.calls[0][0] as HomeLayout).today.slice(-2).map((c) => c.id)).toEqual(["1", "2"]);
  });

  it("lists every page, including folders inside pages, and not an unwanted one twice", async () => {
    const user = userEvent.setup();
    renderTab();
    const dialog = await openDialog(user);
    await user.click(within(dialog).getByRole("combobox", { name: "Page or folder" }));
    expect(await screen.findByRole("option", { name: "Products › API Platform" })).toBeInTheDocument();
    expect(screen.getAllByRole("option", { name: "Products" })).toHaveLength(1);
  });

  it("cancels without adding", async () => {
    const user = userEvent.setup();
    renderTab();
    const dialog = await openDialog(user);
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(publishButton()).toBeDisabled();
  });

  it("edits a page card that is already there, and warns when one isn't set up", async () => {
    const user = userEvent.setup();
    renderTab();
    expect(screen.getAllByText("Not set up: shows Coming soon").length).toBe(3);
    await user.click(screen.getByRole("button", { name: "Edit Event hub" }));
    const dialog = screen.getByRole("dialog");
    await user.click(within(dialog).getByRole("combobox", { name: "Page or folder" }));
    await user.click(await screen.findByRole("option", { name: "Events" }));
    await user.click(within(dialog).getByRole("button", { name: "Done" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getAllByText("Not set up: shows Coming soon").length).toBe(2);
  });
});

describe("a card's picture and dates", () => {
  const addPageCard = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(screen.getByRole("button", { name: "Add card" }));
    await user.click(screen.getByRole("menuitem", { name: /Page card/ }));
    const dialog = screen.getByRole("dialog");
    await user.click(within(dialog).getByRole("combobox", { name: "Page or folder" }));
    await user.click(await screen.findByRole("option", { name: "Events" }));
    return dialog;
  };
  const last = () => (mocks.publish.mock.calls[0][0] as HomeLayout).today.at(-1);

  afterEach(() => vi.useRealTimers());

  it("offers eight pictures, chosen for you until one is picked", async () => {
    const user = userEvent.setup();
    renderTab();
    const dialog = await addPageCard(user);
    const group = within(dialog).getByRole("radiogroup", { name: "Picture" });
    expect(within(group).getAllByRole("radio")).toHaveLength(8);
    expect(within(group).getAllByRole("radio").filter((r) => r.getAttribute("aria-checked") === "true")).toHaveLength(0);
    expect(within(dialog).getByRole("button", { name: "Chosen for you" })).toBeDisabled();
  });

  it("saves the picture that was picked, and goes back to automatic when asked", async () => {
    const user = userEvent.setup();
    renderTab();
    const dialog = await addPageCard(user);
    await user.click(within(dialog).getByRole("radio", { name: "Night approach" }));
    expect(within(dialog).getByRole("radio", { name: "Night approach" })).toHaveAttribute("aria-checked", "true");
    await user.click(within(dialog).getByRole("button", { name: "Choose for me" }));
    expect(within(dialog).getByRole("radio", { name: "Night approach" })).toHaveAttribute("aria-checked", "false");
    await user.click(within(dialog).getByRole("radio", { name: "Launch signal" }));
    await user.click(within(dialog).getByRole("button", { name: "Add card" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await user.click(publishButton());
    expect(last()).toMatchObject({ type: "featured", scene: "launch" });
  });

  it("leaves the picture and dates out when none were chosen", async () => {
    const user = userEvent.setup();
    renderTab();
    const dialog = await addPageCard(user);
    await user.click(within(dialog).getByRole("button", { name: "Add card" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await user.click(publishButton());
    const added = last();
    for (const field of ["scene", "showFrom", "showUntil"]) expect(added).not.toHaveProperty(field);
  });

  it("saves the dates, and shows them on the card", async () => {
    const user = userEvent.setup();
    renderTab();
    const dialog = await addPageCard(user);
    await user.type(within(dialog).getByLabelText("Show from"), "2026-11-02");
    await user.type(within(dialog).getByLabelText("Show until"), "2026-11-30");
    await user.click(within(dialog).getByRole("button", { name: "Add card" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByText("2 Nov 2026 to 30 Nov 2026")).toBeInTheDocument();
    await user.click(publishButton());
    expect(last()).toMatchObject({ showFrom: "2026-11-02", showUntil: "2026-11-30" });
  });

  it("won't save an end date before the start date", async () => {
    const user = userEvent.setup();
    renderTab();
    const dialog = await addPageCard(user);
    await user.type(within(dialog).getByLabelText("Show from"), "2026-11-30");
    await user.type(within(dialog).getByLabelText("Show until"), "2026-11-02");
    expect(within(dialog).getByText("Can't be before the day it starts.")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Add card" }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(within(screen.getByRole("dialog")).queryByText(/Add a page card/)).toBeInTheDocument();
    expect(mocks.publish).not.toHaveBeenCalled();
  });

  it("flags a card that is not showing today, and leaves it out of the preview", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 10, 15, 12) });
    const dated: HomeLayout = { ...DEFAULT_HOME_LAYOUT, today: [{ id: "old", type: "featured", visible: true, size: "small", title: "Over", pagePath: "/events", showUntil: "2026-11-01" }, { id: "new", type: "featured", visible: true, size: "small", title: "Current", pagePath: "/events", showFrom: "2026-11-10" }] };
    mocks.published = published(dated);
    renderTab();
    expect(screen.getAllByText("Not showing today")).toHaveLength(1);
    const preview = screen.getByTestId("preview-today");
    expect(within(preview).queryByText(/Over/)).not.toBeInTheDocument();
    expect(within(preview).getByText(/Current/)).toBeInTheDocument();
    expect(screen.getByText("Until 1 Nov 2026")).toBeInTheDocument();
    expect(screen.getByText("From 10 Nov 2026")).toBeInTheDocument();
  });

  it("keeps the picture and dates of a card that is edited", async () => {
    const user = userEvent.setup();
    mocks.published = published({ ...DEFAULT_HOME_LAYOUT, today: [{ id: "x", type: "featured", visible: true, size: "small", title: "Held", pagePath: "/events", scene: "hud", showFrom: "2026-11-02" }] });
    renderTab();
    await user.click(screen.getByRole("button", { name: "Edit Held" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("radio", { name: "Heads-up display" })).toHaveAttribute("aria-checked", "true");
    expect(within(dialog).getByLabelText("Show from")).toHaveValue("2026-11-02");
    await user.type(within(dialog).getByRole("textbox", { name: "Small heading" }), "News");
    await user.click(within(dialog).getByRole("button", { name: "Done" }));
    await user.click(publishButton());
    expect((mocks.publish.mock.calls[0][0] as HomeLayout).today[0]).toMatchObject({ scene: "hud", showFrom: "2026-11-02", eyebrow: "News" });
  });
});

describe("adding a material card", () => {
  it("shows how many there are, and loads more of them when asked", async () => {
    const user = userEvent.setup();
    mocks.hasNext = true;
    mocks.contents = q({ data: { items: [row(1), row(2)], total: 40, published: 40, hidden: 0 } });
    renderTab();
    await user.click(screen.getByRole("button", { name: "Add card" }));
    await user.click(screen.getByRole("menuitem", { name: /Material card/ }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("Showing 2 of 40")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Show more" }));
    expect(mocks.fetchNext).toHaveBeenCalledTimes(1);
  });

  it("offers no 'Show more' when everything is already listed", async () => {
    const user = userEvent.setup();
    renderTab();
    await user.click(screen.getByRole("button", { name: "Add card" }));
    await user.click(screen.getByRole("menuitem", { name: /Material card/ }));
    expect(within(screen.getByRole("dialog")).queryByRole("button", { name: "Show more" })).not.toBeInTheDocument();
  });

  it("searches for a material, only offers one with an https link, and sets it on the card", async () => {
    const user = userEvent.setup();
    renderTab();
    await user.click(screen.getByRole("button", { name: "Add card" }));
    await user.click(screen.getByRole("menuitem", { name: /Material card/ }));
    const dialog = screen.getByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Add card" }));
    expect(within(dialog).getByText("Choose the material this card opens.")).toBeInTheDocument();
    expect(within(dialog).getByText(/its link isn't https/)).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: /Plain link/ })).toHaveAttribute("aria-disabled", "true");
    await user.type(within(dialog).getByRole("textbox", { name: "Search for the material" }), "Mat");
    await waitFor(() => expect(mocks.list).toHaveBeenLastCalledWith(expect.objectContaining({ search: "Mat", status: "published" })));
    await user.click(within(dialog).getByRole("button", { name: /Material 1/ }));
    await user.click(within(dialog).getByRole("button", { name: "Add card" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await user.click(publishButton());
    const added = (mocks.publish.mock.calls[0][0] as HomeLayout).today.at(-1);
    expect(added).toMatchObject({ type: "material", size: "wide", material: { contentId: 1, title: "Material 1", link: "https://example.com/1", type: "slides" } });
  });

  it("shows a retry when the contents can't be loaded", async () => {
    const user = userEvent.setup();
    mocks.contents = q({ isError: true });
    renderTab();
    await user.click(screen.getByRole("button", { name: "Add card" }));
    await user.click(screen.getByRole("menuitem", { name: /Material card/ }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Retry" }));
    expect(mocks.refetch).toHaveBeenCalledTimes(1);
  });
});

describe("publishing", () => {
  it("publishes the draft and says so", async () => {
    const user = userEvent.setup();
    renderTab();
    await user.click(screen.getByLabelText("Show Content feed"));
    await user.click(publishButton());
    expect(mocks.publish).toHaveBeenCalledTimes(1);
    expect((mocks.publish.mock.calls[0][0] as HomeLayout).sections.find((s) => s.id === "feed")?.visible).toBe(false);
    expect(onMessage).toHaveBeenCalledWith("Published. Everyone sees the new Home now.", "success");
  });

  it("keeps the draft and shows the backend's reason when publishing fails", async () => {
    const user = userEvent.setup();
    mocks.publish.mockRejectedValueOnce(new HttpError("u", 400, JSON.stringify({ message: "At most four quick links can be added." })));
    renderTab();
    await user.click(screen.getByLabelText("Show Content feed"));
    await user.click(publishButton());
    expect(onMessage).toHaveBeenCalledWith("At most four quick links can be added.", "error");
    expect(publishButton()).toBeEnabled();
  });

  it("publishes on top of the layout it started from, so a newer one made by someone else isn't overwritten", () => {
    renderTab();
    expect(mocks.basedOn).toBe("2026-11-20 10:00:00.000000");
  });

  it("says it started from nothing when no layout was published yet", () => {
    mocks.published = published(SIX_CARD_LAYOUT, null);
    renderTab();
    expect(mocks.basedOn).toBeNull();
  });

  it("explains a refused publish: someone else published first", async () => {
    const user = userEvent.setup();
    mocks.publish.mockRejectedValueOnce(new HttpError("u", 409, JSON.stringify({ message: "Someone else published a newer Home layout. Load it again, then make your changes again." })));
    renderTab();
    await user.click(screen.getByLabelText("Show Content feed"));
    await user.click(publishButton());
    expect(mocks.refetch).toHaveBeenCalledTimes(1);
    expect(onMessage).toHaveBeenCalledWith("Someone else published a newer Home layout. It is loaded now, so make your changes again.", "error");
  });

  it("does not say the newer layout is loaded when reading it again failed", async () => {
    const user = userEvent.setup();
    mocks.publish.mockRejectedValueOnce(new HttpError("u", 409, ""));
    mocks.refetch.mockResolvedValue({ isError: true, data: { layout: SIX_CARD_LAYOUT, publishedBy: "admin@example.com", publishedAt: "2026-11-20 10:00:00.000000" } });
    renderTab();
    await user.click(screen.getByLabelText("Show Content feed"));
    await user.click(publishButton());
    expect(onMessage).toHaveBeenCalledWith("Someone else published a newer Home layout, but it couldn't be loaded. Use Reload above, then make your changes again.", "error");
    expect(onMessage).not.toHaveBeenCalledWith(expect.stringContaining("It is loaded now"), "error");
  });

  it("says the newer layout is loaded when an earlier read already brought it in, even though this read failed", async () => {
    const user = userEvent.setup();
    mocks.publish.mockRejectedValueOnce(new HttpError("u", 409, ""));
    mocks.refetch.mockResolvedValue({ isError: true, data: newerLayout() });
    renderTab();
    await user.click(screen.getByLabelText("Show Content feed"));
    await user.click(publishButton());
    expect(onMessage).toHaveBeenCalledWith("Someone else published a newer Home layout. It is loaded now, so make your changes again.", "error");
  });

  it("does not say it is loaded when nothing was read at all", async () => {
    const user = userEvent.setup();
    mocks.publish.mockRejectedValueOnce(new HttpError("u", 409, ""));
    mocks.refetch.mockResolvedValue({ isError: true, data: undefined });
    renderTab();
    await user.click(screen.getByLabelText("Show Content feed"));
    await user.click(publishButton());
    expect(onMessage).toHaveBeenCalledWith("Someone else published a newer Home layout, but it couldn't be loaded. Use Reload above, then make your changes again.", "error");
  });

  it("offers a Reload above the editor while the newest layout could not be read, and reads it again from there", async () => {
    const user = userEvent.setup();
    mocks.published = { ...published(SIX_CARD_LAYOUT), isError: true };
    renderTab();
    expect(screen.getByText(/Couldn't load the newest Home layout, so what you see may be out of date/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Reload" }));
    expect(mocks.refetch).toHaveBeenCalledTimes(1);
  });

  it("shows no such notice when the layout was read fine", () => {
    renderTab();
    expect(screen.queryByText(/Couldn't load the newest Home layout/)).not.toBeInTheDocument();
  });

  it("falls back to plain words when the failure has no message", async () => {
    const user = userEvent.setup();
    mocks.publish.mockRejectedValueOnce(new Error("network"));
    renderTab();
    await user.click(screen.getByLabelText("Show Content feed"));
    await user.click(publishButton());
    expect(onMessage).toHaveBeenCalledWith("Couldn't publish. Try again.", "error");
  });
});

describe("the preview of Home", () => {
  const item = (id: number, over: Record<string, unknown> = {}) => ({ contentId: id, contentLink: `https://example.com/${id}`, contentType: "slides", contentSubtype: null, description: `Item ${id}`, likesCount: 0, commentCount: 0, createdOn: "2026-11-01 10:00:00.000000", ...over });
  const preview = () => screen.getByTestId("home-preview");

  it("is the real Home: the Ask bar, then the sections in the layout's order", () => {
    renderTab();
    expect(within(preview()).getByText("AI Wingman on standby")).toBeInTheDocument();
    expect(within(preview()).getByLabelText("Ask your Wingman anything")).toBeInTheDocument();
    const ids = Array.from(preview().querySelectorAll("[data-testid^='preview-']")).map((e) => e.getAttribute("data-testid"));
    expect(ids).toEqual(["preview-quick", "preview-today", "preview-feed", "preview-spotlight"]);
  });

  it("shows the quick links exactly as chosen, between My Board and Sales journeys", () => {
    renderTab();
    const quick = within(screen.getByTestId("preview-quick"));
    expect(quick.getAllByRole("link", { hidden: true }).map((l) => l.textContent)).toEqual(["My Board", "Products", "Sales journeys"]);
  });

  it("shows the content feed and the customer spotlight with sample content", () => {
    renderTab();
    expect(within(screen.getByTestId("preview-feed")).getAllByText("Sample content title").length).toBeGreaterThan(0);
    expect(within(screen.getByTestId("preview-feed")).getByText("What's new")).toBeInTheDocument();
    expect(within(screen.getByTestId("preview-spotlight")).getByText("Customer Spotlight")).toBeInTheDocument();
    expect(within(screen.getByTestId("preview-spotlight")).getAllByText("Customer name").length).toBeGreaterThan(0);
  });

  it("shows Today's briefing's own cards, with this admin's recent views and the real must-reads as pictures", () => {
    mocks.recent = q({ data: [item(1), item(2)] });
    mocks.must = q({ data: [item(3), item(4), item(5)] });
    renderTab();
    const briefing = within(screen.getByTestId("preview-today"));
    expect(briefing.getByText("Recently viewed")).toBeInTheDocument();
    expect(briefing.getByText("Must-reads")).toBeInTheDocument();
    expect(briefing.getByLabelText("View Item 1")).toBeInTheDocument();
    expect(briefing.getByLabelText("View Item 5")).toBeInTheDocument();
  });

  it("follows the draft: a hidden section, a removed quick link and a hidden card are gone at once", async () => {
    const user = userEvent.setup();
    renderTab();
    await user.click(screen.getByLabelText("Show Customer spotlight"));
    expect(screen.queryByTestId("preview-spotlight")).not.toBeInTheDocument();
    await user.click(screen.getByTestId("CancelIcon"));
    expect(within(screen.getByTestId("preview-quick")).queryByText("Products")).not.toBeInTheDocument();
    const shown = () => screen.getByTestId("preview-today").querySelectorAll(".mission").length;
    const before = shown();
    await user.click(screen.getByLabelText("Show Recently viewed"));
    expect(shown()).toBe(before - 1);
  });

  it("can't be clicked or tabbed into", () => {
    renderTab();
    expect(preview()).toHaveAttribute("inert");
    expect(preview()).toHaveStyle({ pointerEvents: "none" });
  });
});

describe("choosing the page of a page card", () => {
  const openPicker = async () => {
    const user = userEvent.setup();
    renderTab();
    await user.click(screen.getByRole("button", { name: "Add card" }));
    await user.click(screen.getByRole("menuitem", { name: /Page card/ }));
    const dialog = screen.getByRole("dialog");
    const box = within(dialog).getByRole("combobox", { name: "Page or folder" });
    return { user, dialog, box };
  };

  it("lets the admin type, and narrows the pages to those with every word typed", async () => {
    const { user, box } = await openPicker();
    await user.type(box, "products api");
    expect(await screen.findByRole("option", { name: "Products › API Platform" })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "Events" })).not.toBeInTheDocument();
  });

  it("groups the pages by main page, so the list is easy to scan", async () => {
    const { user, box } = await openPicker();
    await user.click(box);
    const list = await screen.findByRole("listbox");
    expect(within(list).getByText("Products", { selector: "li > div, ul > div, div" })).toBeInTheDocument();
    expect(within(list).getByRole("option", { name: "Products › API Platform" })).toBeInTheDocument();
  });

  it("says when nothing matches", async () => {
    const { user, box } = await openPicker();
    await user.type(box, "zzz");
    expect(await screen.findByText("No page matches that.")).toBeInTheDocument();
  });

  it("lists a hidden page but won't let it be chosen", async () => {
    const { user, box } = await openPicker();
    await user.click(box);
    expect(await screen.findByRole("option", { name: "Secret (hidden)" })).toHaveAttribute("aria-disabled", "true");
  });

  it("chooses the page that was typed for and clicked", async () => {
    const { user, dialog, box } = await openPicker();
    await user.type(box, "events");
    await user.click(await screen.findByRole("option", { name: "Events" }));
    expect(box).toHaveValue("Events");
    await user.click(within(dialog).getByRole("button", { name: "Add card" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await user.click(publishButton());
    expect((mocks.publish.mock.calls[0][0] as HomeLayout).today.at(-1)).toMatchObject({ type: "featured", pagePath: "/events" });
  });
});

describe("the hero banner", () => {
  const sentLayout = () => mocks.publish.mock.calls[0][0] as HomeLayout;

  it("is off until an admin adds one, then is a draft that shows in the preview and is sent when published", async () => {
    const user = userEvent.setup();
    renderTab();
    expect(screen.getByText("No banner.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Add a banner" }));
    const dialog = screen.getByRole("dialog");
    await user.type(within(dialog).getByLabelText("Tag"), "New");
    await user.type(within(dialog).getByLabelText("Message"), "PQC is here");
    await user.click(within(dialog).getByRole("combobox", { name: "The link opens" }));
    await user.click(await screen.findByRole("option", { name: "A web address" }));
    await user.type(within(dialog).getByLabelText("Web address"), "https://example.com/pqc");
    await user.click(within(dialog).getByRole("button", { name: "Done" }));
    expect(publishButton()).toBeEnabled();
    expect(within(screen.getByTestId("home-preview")).getByText("PQC is here")).toBeInTheDocument();
    await user.click(publishButton());
    expect(sentLayout().banner).toEqual({ visible: true, tag: "New", text: "PQC is here", kind: "external", url: "https://example.com/pqc" });
  });

  it("won't take a message with nothing in it, nor a web address that isn't https", async () => {
    const user = userEvent.setup();
    renderTab();
    await user.click(screen.getByRole("button", { name: "Add a banner" }));
    const dialog = screen.getByRole("dialog");
    await user.click(within(dialog).getByRole("combobox", { name: "The link opens" }));
    await user.click(await screen.findByRole("option", { name: "A web address" }));
    await user.type(within(dialog).getByLabelText("Web address"), "http://example.com");
    await user.click(within(dialog).getByRole("button", { name: "Done" }));
    expect(within(dialog).getByText("Write the message.")).toBeInTheDocument();
    expect(within(dialog).getByText("Use a full address that starts with https://")).toBeInTheDocument();
    expect(screen.getByText("No banner.")).toBeInTheDocument();
  });

  it.each(["http://example.com", "javascript:alert(1)"])("keeps the dialog open and adds nothing for a message with the address %s", async (address) => {
    const user = userEvent.setup();
    renderTab();
    await user.click(screen.getByRole("button", { name: "Add a banner" }));
    const dialog = screen.getByRole("dialog");
    await user.type(within(dialog).getByLabelText("Message"), "PQC is here");
    await user.click(within(dialog).getByRole("combobox", { name: "The link opens" }));
    await user.click(await screen.findByRole("option", { name: "A web address" }));
    await user.type(within(dialog).getByLabelText("Web address"), address);
    await user.click(within(dialog).getByRole("button", { name: "Done" }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(within(dialog).getByText("Use a full address that starts with https://")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(screen.getByText("No banner.")).toBeInTheDocument();
    expect(publishButton()).toBeDisabled();
  });

  it("keeps the message on one line, whatever was typed or pasted", async () => {
    const user = userEvent.setup();
    renderTab();
    await user.click(screen.getByRole("button", { name: "Add a banner" }));
    const dialog = screen.getByRole("dialog");
    await user.type(within(dialog).getByLabelText("Message"), "one{Enter}two");
    expect(within(dialog).getByLabelText("Message")).toHaveValue("one two");
  });

  it.each([["U+200E", "\u200E"], ["U+200F", "\u200F"], ["U+061C", "\u061C"], ["U+202E", "\u202E"]])("drops the reading-direction character %s from a pasted tag, message and link words", async (_name, mark) => {
    const user = userEvent.setup();
    renderTab();
    await user.click(screen.getByRole("button", { name: "Add a banner" }));
    const dialog = screen.getByRole("dialog");
    for (const label of ["Tag", "Message", "Link words"]) {
      await user.click(within(dialog).getByLabelText(label));
      await user.paste(`New${mark}release`);
      expect(within(dialog).getByLabelText(label)).toHaveValue("Newrelease");
    }
  });

  it("can be switched off, and removed, as a draft", async () => {
    const user = userEvent.setup();
    mocks.published = published({ ...SIX_CARD_LAYOUT, banner: { visible: true, text: "Hello", kind: "page", pagePath: "/products" } });
    renderTab();
    await user.click(screen.getByLabelText("Show the banner"));
    await user.click(publishButton());
    expect(sentLayout().banner?.visible).toBe(false);
    mocks.publish.mockClear();
    await user.click(screen.getByRole("button", { name: "Remove" }));
    await user.click(publishButton());
    expect(sentLayout().banner).toBeUndefined();
  });

  describe("editing a banner whose page is gone or hidden", () => {
    const GONE = "What it opens is gone or hidden, so it isn't shown.";
    const goneBanner = () => {
      mocks.published = published({ ...SIX_CARD_LAYOUT, banner: { visible: true, text: "Hello", kind: "page", pagePath: "/products", available: false } });
    };

    it("keeps saying so when only the message is changed", async () => {
      const user = userEvent.setup();
      goneBanner();
      renderTab();
      await user.click(screen.getByRole("button", { name: "Edit" }));
      const dialog = screen.getByRole("dialog");
      await user.type(within(dialog).getByLabelText("Message"), " again");
      await user.click(within(dialog).getByRole("button", { name: "Done" }));
      expect(screen.getByText(GONE)).toBeInTheDocument();
    });

    it("keeps saying so when Done is pressed with nothing changed, and does not turn Publish on", async () => {
      const user = userEvent.setup();
      goneBanner();
      renderTab();
      await user.click(screen.getByRole("button", { name: "Edit" }));
      await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Done" }));
      expect(screen.getByText(GONE)).toBeInTheDocument();
      expect(publishButton()).toBeDisabled();
    });

    it("stops saying so once a different page is chosen", async () => {
      const user = userEvent.setup();
      goneBanner();
      renderTab();
      await user.click(screen.getByRole("button", { name: "Edit" }));
      const dialog = screen.getByRole("dialog");
      const box = within(dialog).getByRole("combobox", { name: "Page or folder" });
      await user.clear(box);
      await user.type(box, "events");
      await user.click(await screen.findByRole("option", { name: "Events" }));
      await user.click(within(dialog).getByRole("button", { name: "Done" }));
      expect(screen.queryByText(GONE)).not.toBeInTheDocument();
      expect(screen.getByText("Opens a page")).toBeInTheDocument();
    });
  });

  it("says when what the banner opens is gone, so Home leaves it out", () => {
    mocks.published = published({ ...SIX_CARD_LAYOUT, banner: { visible: true, text: "Hello", kind: "page", pagePath: "/gone", available: false } });
    renderTab();
    expect(screen.getByText("What it opens is gone or hidden, so it isn't shown.")).toBeInTheDocument();
  });
});
